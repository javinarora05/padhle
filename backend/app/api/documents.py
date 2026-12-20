from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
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
    process_document_job,
    save_uploaded_file,
    validate_safe_url,
    validate_upload_bytes,
)
from app.services.vector_store import get_vector_store

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.get("", response_model=list[DocumentOut])
def list_documents(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    docs = DocumentRepository(db).list_for_user(current_user.id)
    return [DocumentOut.model_validate(d) for d in docs]


@router.post("/upload", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    title: str | None = Form(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    content = await file.read()
    try:
        source_type, ext = validate_upload_bytes(file.filename or "", content)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    saved_path = save_uploaded_file(current_user.id, ext, content)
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
    processed = await process_document_job(db, doc.id, current_user.id)
    return DocumentOut.model_validate(processed or doc)


@router.post("/notes", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def create_notes_document(
    payload: DocumentNotesCreate,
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
    processed = await process_document_job(db, doc.id, current_user.id)
    return DocumentOut.model_validate(processed or doc)


@router.post("/url", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def import_url_document(
    payload: DocumentUrlCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    url_str = str(payload.url)
    try:
        validate_safe_url(url_str)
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
    processed = await process_document_job(db, doc.id, current_user.id)
    return DocumentOut.model_validate(processed or doc)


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


@router.post("/{document_id}/reprocess", response_model=DocumentOut)
async def reprocess_document(
    document_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = DocumentRepository(db).get_for_user(document_id, current_user.id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    processed = await process_document_job(db, doc.id, current_user.id)
    return DocumentOut.model_validate(processed or doc)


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

    get_vector_store().delete_document_chunks(current_user.id, doc.id)
    if doc.storage_path:
        Path(doc.storage_path).unlink(missing_ok=True)
    repo.delete(doc)
