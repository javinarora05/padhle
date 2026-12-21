import io
import ipaddress
import re
import shutil
import socket
from pathlib import Path
from typing import Any
from urllib.parse import urlparse
from uuid import uuid4

import httpx
import pymupdf
from bs4 import BeautifulSoup
from PIL import Image
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.logging import get_logger
from app.models.document import Document, DocumentChunk
from app.repositories.document_repository import DocumentRepository
from app.services.embedding_service import get_embedding_service
from app.services.vector_store import get_vector_store

logger = get_logger(__name__)

ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md"}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def _find_tesseract_cmd() -> str | None:
    if settings.TESSERACT_CMD and Path(settings.TESSERACT_CMD).exists():
        return settings.TESSERACT_CMD
    on_path = shutil.which("tesseract")
    if on_path:
        return on_path
    common_windows_paths = [
        Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
        Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
        Path.home() / "AppData" / "Local" / "Programs" / "Tesseract-OCR" / "tesseract.exe",
    ]
    for candidate in common_windows_paths:
        if candidate.exists():
            return str(candidate)
    return None


def is_ocr_available() -> bool:
    return _find_tesseract_cmd() is not None


def _configure_pytesseract():
    import pytesseract

    cmd = _find_tesseract_cmd()
    if cmd:
        pytesseract.pytesseract.tesseract_cmd = cmd
    return pytesseract


def validate_upload_bytes(filename: str, content: bytes) -> tuple[str, str]:
    """Validate file extension, size, and magic bytes. Returns (source_type, ext)."""
    if not content:
        raise ValueError("Uploaded file is empty.")
    if len(content) > settings.max_upload_bytes:
        raise ValueError(f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB.")

    ext = Path(filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(
            f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS))}"
        )

    if ext == ".pdf":
        if not content.lstrip()[:8].startswith(b"%PDF-"):
            raise ValueError("Invalid PDF file signature.")
        return "pdf", ext

    if ext in IMAGE_EXTENSIONS:
        try:
            with Image.open(io.BytesIO(content)) as img:
                img.verify()
        except Exception as exc:
            raise ValueError("Invalid or corrupted image file.") from exc
        return "image", ext

    # Text / Markdown
    try:
        content.decode("utf-8")
    except UnicodeDecodeError:
        try:
            content.decode("latin-1")
        except UnicodeDecodeError as exc:
            raise ValueError("Text file must be UTF-8 or Latin-1 encoded.") from exc
    return "text", ext


def validate_safe_url(raw_url: str) -> str:
    """Prevent SSRF by allowing only public http/https targets."""
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http and https URLs are allowed.")
    host = parsed.hostname
    if not host:
        raise ValueError("URL must include a valid hostname.")
    if host.lower() in {"localhost", "127.0.0.1", "::1", "0.0.0.0"}:
        raise ValueError("Localhost and loopback URLs are blocked for security.")

    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve URL hostname '{host}'.") from exc

    for info in infos:
        ip_str = info[4][0].split("%")[0]
        ip_obj = ipaddress.ip_address(ip_str)
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError("Private or internal network URLs are blocked for security.")
    return raw_url


def clean_extracted_text(text: str) -> str:
    """Normalize whitespace while preserving paragraph breaks and headings."""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    cleaned = "\n".join(lines)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


def _detect_heading(paragraph: str) -> str | None:
    first_line = paragraph.split("\n", 1)[0].strip()
    if not first_line or len(first_line) > 90:
        return None
    if first_line.startswith("#"):
        return first_line.lstrip("# ").strip()
    if re.match(r"^(chapter|unit|module|section|\d+(\.\d+)*)[.:\s-]+[A-Za-z]", first_line, re.I):
        return first_line
    if first_line.istitle() and len(first_line.split()) <= 10 and not first_line.endswith("."):
        return first_line
    return None


def chunk_pages(
    pages: list[tuple[int, str]],
    chunk_size: int = 900,
    overlap: int = 150,
) -> list[dict[str, Any]]:
    """Split page-tagged text into overlapping semantic chunks preserving metadata."""
    chunks: list[dict[str, Any]] = []
    current_section: str | None = None

    for page_num, page_text in pages:
        cleaned = clean_extracted_text(page_text)
        if not cleaned:
            continue
        paragraphs = [p.strip() for p in cleaned.split("\n\n") if p.strip()]
        buffer = ""
        for para in paragraphs:
            heading = _detect_heading(para)
            if heading:
                current_section = heading
            if len(buffer) + len(para) + 2 <= chunk_size:
                buffer = f"{buffer}\n\n{para}".strip()
            else:
                if buffer:
                    chunks.append(
                        {
                            "page_number": page_num,
                            "section_title": current_section,
                            "content": buffer,
                        }
                    )
                    tail = buffer[-overlap:] if len(buffer) > overlap else buffer
                    buffer = f"{tail}\n\n{para}".strip()
                else:
                    # Single paragraph exceeds chunk_size; slice with overlap
                    start = 0
                    while start < len(para):
                        part = para[start : start + chunk_size].strip()
                        if part:
                            chunks.append(
                                {
                                    "page_number": page_num,
                                    "section_title": current_section,
                                    "content": part,
                                }
                            )
                        if start + chunk_size >= len(para):
                            break
                        start += max(100, chunk_size - overlap)
                    buffer = ""
        if buffer:
            chunks.append(
                {
                    "page_number": page_num,
                    "section_title": current_section,
                    "content": buffer,
                }
            )
    return chunks


def extract_from_pdf(file_path: Path) -> tuple[list[tuple[int, str]], dict[str, Any]]:
    """Extract per-page text from PDF using PyMuPDF, falling back to OCR on scanned pages."""
    pages: list[tuple[int, str]] = []
    ocr_pages: list[int] = []
    ocr_ready = is_ocr_available()
    pytesseract = _configure_pytesseract() if ocr_ready else None

    with pymupdf.open(str(file_path)) as doc:
        pdf_meta = doc.metadata or {}
        for idx, page in enumerate(doc, start=1):
            text = (page.get_text("text") or "").strip()
            if len(text) < 40 and ocr_ready and pytesseract is not None:
                try:
                    pix = page.get_pixmap(dpi=200)
                    img = Image.open(io.BytesIO(pix.tobytes("png")))
                    ocr_text = pytesseract.image_to_string(img)
                    if len(ocr_text.strip()) > len(text):
                        text = ocr_text.strip()
                        ocr_pages.append(idx)
                except Exception as exc:
                    logger.warning("OCR failed on page %d of %s: %s", idx, file_path.name, exc)
            pages.append((idx, text))

    meta = {
        "author": pdf_meta.get("author") or None,
        "pdf_title": pdf_meta.get("title") or None,
        "ocr_used": len(ocr_pages) > 0,
        "ocr_pages": ocr_pages,
        "ocr_available": ocr_ready,
    }
    return pages, meta


def extract_from_image(file_path: Path) -> tuple[list[tuple[int, str]], dict[str, Any]]:
    if not is_ocr_available():
        raise RuntimeError(
            "OCR engine (Tesseract) is not installed on this machine. "
            "Install Tesseract OCR or upload text/digital PDFs."
        )
    pytesseract = _configure_pytesseract()
    with Image.open(file_path) as img:
        text = pytesseract.image_to_string(img).strip()
        meta = {"width": img.width, "height": img.height, "ocr_used": True, "ocr_pages": [1]}
    return [(1, text)], meta


async def extract_from_url(url: str) -> tuple[str, list[tuple[int, str]], dict[str, Any]]:
    validate_safe_url(url)
    headers = {"User-Agent": "PadhleBeta-StudyImporter/1.0"}
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=False) as client:
        resp = await client.get(url, headers=headers)
        if 300 <= resp.status_code < 400 and resp.headers.get("location"):
            redirect_target = resp.headers["location"]
            validate_safe_url(redirect_target)
            resp = await client.get(redirect_target, headers=headers)
        resp.raise_for_status()
        if len(resp.content) > 5 * 1024 * 1024:
            raise ValueError("Web page content exceeds 5 MB limit.")

    content_type = resp.headers.get("content-type", "")
    if "html" in content_type or "<html" in resp.text[:500].lower():
        soup = BeautifulSoup(resp.text, "html.parser")
        for tag in soup(["script", "style", "noscript", "nav", "footer", "aside"]):
            tag.decompose()
        page_title = soup.title.string.strip() if soup.title and soup.title.string else url
        text = soup.get_text(separator="\n")
    else:
        page_title = url
        text = resp.text

    cleaned = clean_extracted_text(text)
    return page_title, [(1, cleaned)], {"content_type": content_type, "source_url": url}


def save_uploaded_file(user_id: str, ext: str, content: bytes) -> Path:
    user_dir = Path(settings.UPLOAD_DIR) / user_id
    user_dir.mkdir(parents=True, exist_ok=True)
    safe_name = f"{uuid4().hex}{ext}"
    dest = user_dir / safe_name
    dest.write_bytes(content)
    return dest


def index_document_pages(
    db: Session,
    doc: Document,
    pages: list[tuple[int, str]],
    extra_meta: dict[str, Any] | None = None,
) -> Document:
    """Persist cleaned text, chunks, embeddings, and Chroma vectors for a document."""
    repo = DocumentRepository(db)
    full_text = "\n\n".join(clean_extracted_text(p_text) for _, p_text in pages if p_text.strip())
    if not full_text:
        raise ValueError("No readable text could be extracted from this material.")

    raw_chunks = chunk_pages(pages)
    if not raw_chunks:
        raise ValueError("Document produced no usable text chunks.")

    embedder = get_embedding_service()
    texts = [c["content"] for c in raw_chunks]
    embeddings = embedder.embed_texts(texts)

    chunk_models: list[DocumentChunk] = []
    chroma_ids: list[str] = []
    chroma_docs: list[str] = []
    chroma_metas: list[dict[str, Any]] = []

    for idx, c in enumerate(raw_chunks):
        cid = uuid4().hex
        chunk_models.append(
            DocumentChunk(
                id=cid,
                document_id=doc.id,
                user_id=doc.user_id,
                chunk_index=idx,
                page_number=c["page_number"],
                section_title=c["section_title"],
                content=c["content"],
                token_estimate=max(1, len(c["content"].split())),
                embedding_model=embedder.model_name,
            )
        )
        chroma_ids.append(cid)
        chroma_docs.append(c["content"])
        chroma_metas.append(
            {
                "user_id": doc.user_id,
                "document_id": doc.id,
                "document_title": doc.title,
                "chunk_index": idx,
                "page_number": c["page_number"] or 1,
                "section_title": c["section_title"] or "",
            }
        )

    store = get_vector_store()
    store.delete_document_chunks(doc.user_id, doc.id)
    store.upsert_chunks(chroma_ids, embeddings, chroma_docs, chroma_metas)

    repo.replace_chunks(doc.id, chunk_models)
    doc.raw_text = full_text
    doc.page_count = max(1, len(pages))
    doc.word_count = len(full_text.split())
    doc.chunk_count = len(chunk_models)
    doc.status = "completed"
    doc.error_message = None
    merged_meta = dict(doc.metadata_json or {})
    if extra_meta:
        merged_meta.update(extra_meta)
    merged_meta["embedding_backend"] = embedder.backend_name
    doc.metadata_json = merged_meta
    return repo.save(doc)


async def process_document_job(db: Session, doc_id: str, user_id: str) -> Document | None:
    """Process an uploaded file, URL, or raw note document end-to-end."""
    repo = DocumentRepository(db)
    doc = repo.get_for_user(doc_id, user_id)
    if not doc:
        return None

    doc.status = "processing"
    doc.error_message = None
    repo.save(doc)

    try:
        extra_meta: dict[str, Any] = {}
        if doc.source_type == "pdf" and doc.storage_path:
            pages, extra_meta = extract_from_pdf(Path(doc.storage_path))
        elif doc.source_type == "image" and doc.storage_path:
            pages, extra_meta = extract_from_image(Path(doc.storage_path))
        elif doc.source_type == "text" and doc.storage_path:
            raw = Path(doc.storage_path).read_bytes()
            try:
                txt = raw.decode("utf-8")
            except UnicodeDecodeError:
                txt = raw.decode("latin-1")
            pages = [(1, txt)]
        elif doc.source_type == "url" and doc.source_url:
            fetched_title, pages, extra_meta = await extract_from_url(doc.source_url)
            if not doc.title or doc.title == doc.source_url:
                doc.title = fetched_title[:255]
        elif doc.source_type in ("notes", "text") and doc.raw_text:
            pages = [(1, doc.raw_text)]
        else:
            raise ValueError("Document source content is missing.")

        return index_document_pages(db, doc, pages, extra_meta=extra_meta)
    except Exception as exc:
        logger.error("Document processing failed for %s: %s", doc_id, exc)
        doc.status = "failed"
        doc.error_message = str(exc)
        return repo.save(doc)
