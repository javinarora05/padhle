from app.core.database import SessionLocal
from app.services.document_processor import process_document_job


async def run_ingestion_worker(document_id: str, user_id: str) -> None:
    """Isolated DB-session worker for asynchronous document ingestion."""
    db = SessionLocal()
    try:
        await process_document_job(db, document_id, user_id)
    finally:
        db.close()
