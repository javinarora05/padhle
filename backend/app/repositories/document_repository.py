from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.document import Document, DocumentChunk


class DocumentRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id: str, limit: int = 100) -> list[Document]:
        stmt = (
            select(Document)
            .where(Document.user_id == user_id)
            .order_by(Document.created_at.desc())
            .limit(limit)
        )
        return list(self.db.scalars(stmt).all())

    def get_for_user(self, document_id: str, user_id: str) -> Document | None:
        stmt = select(Document).where(
            Document.id == document_id,
            Document.user_id == user_id,
        )
        return self.db.scalar(stmt)

    def get_many_for_user(self, document_ids: list[str], user_id: str) -> list[Document]:
        if not document_ids:
            return []
        stmt = select(Document).where(
            Document.user_id == user_id,
            Document.id.in_(document_ids),
        )
        return list(self.db.scalars(stmt).all())

    def create(self, doc: Document) -> Document:
        self.db.add(doc)
        self.db.commit()
        self.db.refresh(doc)
        return doc

    def save(self, doc: Document) -> Document:
        self.db.commit()
        self.db.refresh(doc)
        return doc

    def replace_chunks(self, document_id: str, chunks: list[DocumentChunk]) -> None:
        self.db.execute(delete(DocumentChunk).where(DocumentChunk.document_id == document_id))
        for chunk in chunks:
            self.db.add(chunk)
        self.db.commit()

    def get_chunks_for_user(
        self,
        user_id: str,
        document_ids: list[str] | None = None,
        limit: int = 500,
    ) -> list[DocumentChunk]:
        stmt = select(DocumentChunk).where(DocumentChunk.user_id == user_id)
        if document_ids:
            stmt = stmt.where(DocumentChunk.document_id.in_(document_ids))
        stmt = stmt.order_by(DocumentChunk.chunk_index.asc()).limit(limit)
        return list(self.db.scalars(stmt).all())

    def get_chunks_by_ids(self, chunk_ids: list[str], user_id: str) -> list[DocumentChunk]:
        if not chunk_ids:
            return []
        stmt = select(DocumentChunk).where(
            DocumentChunk.user_id == user_id,
            DocumentChunk.id.in_(chunk_ids),
        )
        return list(self.db.scalars(stmt).all())

    def delete(self, doc: Document) -> None:
        self.db.delete(doc)
        self.db.commit()
