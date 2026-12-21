from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.document import Document
from app.models.user import User
from app.repositories.document_repository import DocumentRepository
from app.schemas.document import (
    DocumentDetailOut,
    DocumentNotesCreate,
    DocumentOut,
    DocumentUrlCreate,
)
from app.services.document_processor import (
    save_uploaded_file,
    validate_safe_url,
    validate_upload_bytes,
)
from app.services.vector_store import get_vector_store
from app.workers.ingestion_worker import run_ingestion_worker

router = APIRouter(prefix="/api/documents", tags=["documents"])

_ACCEPTED = status.HTTP_202_ACCEPTED


def _enqueue(background: BackgroundTasks, doc: Document, user_id: str) -> DocumentOut:
    """Queue ingestion to run after the response is sent; clients poll the document status."""
    background.add_task(run_ingestion_worker, doc.id, user_id)
    return DocumentOut.model_validate(doc)


@router.get("", response_model=list[DocumentOut])
def list_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    docs = DocumentRepository(db).list_for_user(current_user.id)
    return [DocumentOut.model_validate(d) for d in docs]


@router.post("/upload", response_model=DocumentOut, status_code=_ACCEPTED)
async def upload_document(
    background: BackgroundTasks,
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Read at most limit+1 bytes so an oversized body can't exhaust memory.
    content = await file.read(settings.max_upload_bytes + 1)
    if len(content) > settings.max_upload_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"File exceeds maximum allowed size of {settings.MAX_UPLOAD_SIZE_MB} MB.",
        )
    try:
        source_type, ext = await run_in_threadpool(
            validate_upload_bytes, file.filename or "", content
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    saved_path = await run_in_threadpool(save_uploaded_file, current_user.id, ext, content)
    doc_title = (title or Path(file.filename or "Untitled").stem).strip()[:255] or "Study Material"

    doc = DocumentRepository(db).create(
        Document(
            user_id=current_user.id,
            title=doc_title,
            source_type=source_type,
            original_filename=file.filename,
            storage_path=str(saved_path),
            mime_type=file.content_type,
            file_size_bytes=len(content),
            status="pending",
        )
    )
    return _enqueue(background, doc, current_user.id)


@router.post("/notes", response_model=DocumentOut, status_code=_ACCEPTED)
def create_notes_document(
    payload: DocumentNotesCreate,
    background: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = DocumentRepository(db).create(
        Document(
            user_id=current_user.id,
            title=payload.title.strip(),
            source_type=payload.source_type,
            mime_type="text/plain",
            file_size_bytes=len(payload.content.encode("utf-8")),
            raw_text=payload.content,
            status="pending",
        )
    )
    return _enqueue(background, doc, current_user.id)


@router.post("/url", response_model=DocumentOut, status_code=_ACCEPTED)
async def import_url_document(
    payload: DocumentUrlCreate,
    background: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    url_str = str(payload.url)
    try:
        await run_in_threadpool(validate_safe_url, url_str)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    doc = DocumentRepository(db).create(
        Document(
            user_id=current_user.id,
            title=(payload.title or url_str).strip()[:255],
            source_type="url",
            source_url=url_str,
            status="pending",
        )
    )
    return _enqueue(background, doc, current_user.id)


@router.get("/{document_id}", response_model=DocumentDetailOut)
def get_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = DocumentRepository(db).get_for_user(document_id, current_user.id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    out = DocumentDetailOut.model_validate(doc)
    out.raw_text_preview = (doc.raw_text or "")[:2000]
    out.chunks = sorted(doc.chunks, key=lambda c: c.chunk_index)
    return out


@router.post("/{document_id}/reprocess", response_model=DocumentOut, status_code=_ACCEPTED)
def reprocess_document(
    document_id: str,
    background: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = DocumentRepository(db).get_for_user(document_id, current_user.id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    if doc.status in ("pending", "processing"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This document is already being processed.",
        )
    doc.status = "pending"
    doc.error_message = None
    doc = DocumentRepository(db).save(doc)
    return _enqueue(background, doc, current_user.id)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = DocumentRepository(db)
    doc = repo.get_for_user(document_id, current_user.id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")

    storage_path = doc.storage_path
    repo.delete(doc)
    # DB row is gone first so nothing can cite it; then clean vectors and the file.
    get_vector_store().delete_document_chunks(current_user.id, document_id)
    if storage_path:
        Path(storage_path).unlink(missing_ok=True)
