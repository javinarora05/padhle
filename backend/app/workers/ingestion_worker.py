import asyncio

from sqlalchemy import update

from app.core.database import SessionLocal
from app.core.logging import get_logger
from app.models.document import Document
from app.services.document_processor import process_document_job

logger = get_logger(__name__)

# Ingestion is CPU and memory heavy (OCR, embeddings); bound how many run at once per process.
_INGESTION_SLOTS = asyncio.Semaphore(2)

INTERRUPTED_MESSAGE = "Processing was interrupted by a server restart. Click reprocess to retry."


async def run_ingestion_worker(document_id: str, user_id: str) -> None:
    """Background ingestion with its own DB session (the request's session is closed by now)."""
    async with _INGESTION_SLOTS:
        db = SessionLocal()
        try:
            await process_document_job(db, document_id, user_id)
        except Exception:
            logger.exception("Ingestion worker crashed for document %s", document_id)
        finally:
            db.close()


def recover_interrupted_jobs() -> int:
    """Mark documents left mid-flight by a crash/restart as failed so users can retry them."""
    db = SessionLocal()
    try:
        result = db.execute(
            update(Document)
            .where(Document.status.in_(("pending", "processing")))
            .values(status="failed", error_message=INTERRUPTED_MESSAGE)
        )
        db.commit()
        count = result.rowcount or 0
        if count:
            logger.warning("Marked %d interrupted ingestion job(s) as failed", count)
        return count
    except Exception:
        # Tables may not exist yet if migrations have not been run; don't block startup.
        db.rollback()
        logger.warning("Skipped ingestion recovery (database not migrated yet?)", exc_info=True)
        return 0
    finally:
        db.close()
