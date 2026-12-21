import asyncio
import io
import ipaddress
import re
import shutil
import socket
from pathlib import Path
from typing import Any
from urllib.parse import ParseResult, urljoin, urlparse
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
MAX_URL_REDIRECTS = 3
GENERIC_PROCESSING_ERROR = (
    "We couldn't process this material. Try re-uploading it or using a different format."
)


class IngestionError(ValueError):
    """A processing failure whose message is safe to show to the user."""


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


def _is_public_ip(ip_str: str) -> bool:
    ip_obj = ipaddress.ip_address(ip_str.split("%")[0])
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped:
        ip_obj = ip_obj.ipv4_mapped
    return ip_obj.is_global and not ip_obj.is_multicast


def _resolve_public_target(raw_url: str) -> tuple[ParseResult, str]:
    """Validate scheme/host and resolve to a single vetted public IP to pin the connection to."""
    parsed = urlparse(raw_url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http and https URLs are allowed.")
    host = parsed.hostname
    if not host:
        raise ValueError("URL must include a valid hostname.")
    if parsed.username or parsed.password:
        raise ValueError("URLs with embedded credentials are not allowed.")
    if host.lower() in {"localhost", "localhost.localdomain"}:
        raise ValueError("Localhost and loopback URLs are blocked for security.")
    try:
        port = parsed.port
    except ValueError as exc:
        raise ValueError("URL has an invalid port.") from exc
    if port is not None and port not in (80, 443, 8080, 8443):
        raise ValueError("Only standard web ports (80, 443, 8080, 8443) are allowed.")

    try:
        infos = socket.getaddrinfo(host, port or (443 if parsed.scheme == "https" else 80))
    except socket.gaierror as exc:
        raise ValueError(f"Could not resolve URL hostname '{host}'.") from exc

    addresses = [info[4][0] for info in infos]
    if not addresses:
        raise ValueError(f"Could not resolve URL hostname '{host}'.")
    # Every resolved address must be public, otherwise a split-horizon record could sneak through.
    for addr in addresses:
        if not _is_public_ip(addr):
            raise ValueError("Private or internal network URLs are blocked for security.")
    return parsed, addresses[0].split("%")[0]


def validate_safe_url(raw_url: str) -> str:
    """Prevent SSRF by allowing only public http/https targets."""
    _resolve_public_target(raw_url)
    return raw_url


async def fetch_public_url(
    url: str,
    max_bytes: int | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[bytes, str, str]:
    """Fetch a public URL safely: DNS is resolved once and the TCP connection is pinned to the
    vetted IP (no DNS-rebinding window), every redirect hop is re-validated, and the body is
    streamed with a hard byte cap. Returns (body, content_type, final_url)."""
    limit = max_bytes or settings.MAX_URL_FETCH_BYTES
    current = url
    async with httpx.AsyncClient(
        timeout=httpx.Timeout(20.0, connect=5.0), follow_redirects=False, transport=transport
    ) as client:
        for _ in range(MAX_URL_REDIRECTS + 1):
            parsed, ip = _resolve_public_target(current)
            ip_host = f"[{ip}]" if ":" in ip else ip
            netloc = f"{ip_host}:{parsed.port}" if parsed.port else ip_host
            pinned = parsed._replace(netloc=netloc).geturl()
            host_header = parsed.hostname + (f":{parsed.port}" if parsed.port else "")
            extensions = {"sni_hostname": parsed.hostname} if parsed.scheme == "https" else {}
            request = client.build_request(
                "GET",
                pinned,
                headers={"Host": host_header, "User-Agent": "PadhleBeta-StudyImporter/1.0"},
                extensions=extensions,
            )
            resp = await client.send(request, stream=True)
            try:
                if resp.is_redirect and resp.headers.get("location"):
                    current = urljoin(current, resp.headers["location"])
                    continue
                if resp.status_code >= 400:
                    raise ValueError(f"The page returned HTTP {resp.status_code}.")
                declared = resp.headers.get("content-length")
                if declared and declared.isdigit() and int(declared) > limit:
                    raise ValueError(f"Web page exceeds the {limit // (1024 * 1024)} MB limit.")
                buf = bytearray()
                async for chunk in resp.aiter_bytes():
                    buf.extend(chunk)
                    if len(buf) > limit:
                        raise ValueError(f"Web page exceeds the {limit // (1024 * 1024)} MB limit.")
                return bytes(buf), resp.headers.get("content-type", ""), current
            finally:
                await resp.aclose()
    raise ValueError("Too many redirects while fetching the URL.")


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

    ocr_skipped: list[int] = []
    with pymupdf.open(str(file_path)) as doc:
        if doc.needs_pass:
            raise IngestionError("Password-protected PDFs are not supported.")
        if doc.page_count > settings.MAX_PDF_PAGES:
            raise IngestionError(
                f"PDF has {doc.page_count} pages; the limit is {settings.MAX_PDF_PAGES}. "
                "Split it into smaller files."
            )
        pdf_meta = doc.metadata or {}
        for idx, page in enumerate(doc, start=1):
            text = (page.get_text("text") or "").strip()
            needs_ocr = len(text) < 40 and ocr_ready and pytesseract is not None
            if needs_ocr and len(ocr_pages) >= settings.MAX_OCR_PAGES:
                ocr_skipped.append(idx)
                needs_ocr = False
            if needs_ocr:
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
        "ocr_skipped_pages": ocr_skipped,
        "ocr_available": ocr_ready,
    }
    return pages, meta


def extract_from_image(file_path: Path) -> tuple[list[tuple[int, str]], dict[str, Any]]:
    if not is_ocr_available():
        raise IngestionError(
            "OCR engine (Tesseract) is not installed on this machine. "
            "Install Tesseract OCR or upload text/digital PDFs."
        )
    pytesseract = _configure_pytesseract()
    with Image.open(file_path) as img:
        text = pytesseract.image_to_string(img).strip()
        meta = {"width": img.width, "height": img.height, "ocr_used": True, "ocr_pages": [1]}
    return [(1, text)], meta


async def extract_from_url(
    url: str,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[str, list[tuple[int, str]], dict[str, Any]]:
    try:
        body, content_type, final_url = await fetch_public_url(url, transport=transport)
    except httpx.HTTPError as exc:
        raise IngestionError(
            "Could not download that web page. Check the URL and try again."
        ) from exc
    except ValueError as exc:
        raise IngestionError(str(exc)) from exc

    text_body = body.decode("utf-8", errors="replace")
    if "html" in content_type or "<html" in text_body[:500].lower():
        soup = BeautifulSoup(text_body, "html.parser")
        for tag in soup(["script", "style", "noscript", "nav", "footer", "aside"]):
            tag.decompose()
        page_title = soup.title.string.strip() if soup.title and soup.title.string else url
        text = soup.get_text(separator="\n")
    else:
        page_title = url
        text = text_body

    cleaned = clean_extracted_text(text)
    return page_title, [(1, cleaned)], {"content_type": content_type, "source_url": final_url}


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
        raise IngestionError("No readable text could be extracted from this material.")

    raw_chunks = chunk_pages(pages)
    if not raw_chunks:
        raise IngestionError("Document produced no usable text chunks.")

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

    # Relational rows are the source of truth: write them first, then mirror into Chroma.
    # If the vector write fails the document is marked failed and can be reprocessed.
    repo.replace_chunks(doc.id, chunk_models)
    store = get_vector_store()
    store.delete_document_chunks(doc.user_id, doc.id)
    store.upsert_chunks(chroma_ids, embeddings, chroma_docs, chroma_metas)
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


def _read_text_file(path: Path) -> list[tuple[int, str]]:
    raw = path.read_bytes()
    try:
        txt = raw.decode("utf-8")
    except UnicodeDecodeError:
        txt = raw.decode("latin-1")
    return [(1, txt)]


async def process_document_job(db: Session, doc_id: str, user_id: str) -> Document | None:
    """Process an uploaded file, URL, or raw note document end-to-end.

    CPU/IO-heavy steps (PDF parsing, OCR, embedding, vector writes) run in a worker thread so
    the event loop keeps serving other users.
    """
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
            pages, extra_meta = await asyncio.to_thread(extract_from_pdf, Path(doc.storage_path))
        elif doc.source_type == "image" and doc.storage_path:
            pages, extra_meta = await asyncio.to_thread(extract_from_image, Path(doc.storage_path))
        elif doc.source_type == "text" and doc.storage_path:
            pages = await asyncio.to_thread(_read_text_file, Path(doc.storage_path))
        elif doc.source_type == "url" and doc.source_url:
            fetched_title, pages, extra_meta = await extract_from_url(doc.source_url)
            if not doc.title or doc.title == doc.source_url:
                doc.title = fetched_title[:255]
        elif doc.source_type in ("notes", "text") and doc.raw_text:
            pages = [(1, doc.raw_text)]
        else:
            raise IngestionError("Document source content is missing.")

        return await asyncio.to_thread(index_document_pages, db, doc, pages, extra_meta)
    except Exception as exc:
        if isinstance(exc, IngestionError):
            message = str(exc)
            logger.warning("Document %s rejected: %s", doc_id, message)
        else:
            message = GENERIC_PROCESSING_ERROR
            logger.exception("Document processing failed for %s", doc_id)
        db.rollback()
        doc = repo.get_for_user(doc_id, user_id)
        if not doc:
            return None
        doc.status = "failed"
        doc.error_message = message
        return repo.save(doc)
