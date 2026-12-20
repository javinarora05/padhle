from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.revision import RevisionItem, RevisionLog


class RevisionRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id: str) -> list[RevisionItem]:
        stmt = (
            select(RevisionItem)
            .where(RevisionItem.user_id == user_id)
            .order_by(RevisionItem.next_review_at.asc())
        )
        return list(self.db.scalars(stmt).all())

    def get_for_user(self, item_id: str, user_id: str) -> RevisionItem | None:
        stmt = select(RevisionItem).where(
            RevisionItem.id == item_id,
            RevisionItem.user_id == user_id,
        )
        return self.db.scalar(stmt)

    def get_by_topic(self, user_id: str, topic_name: str) -> RevisionItem | None:
        stmt = select(RevisionItem).where(
            RevisionItem.user_id == user_id,
            RevisionItem.topic_name == topic_name,
        )
        return self.db.scalar(stmt)

    def list_logs_for_user(self, user_id: str, limit: int = 100) -> list[RevisionLog]:
        stmt = (
            select(RevisionLog)
            .where(RevisionLog.user_id == user_id)
            .order_by(RevisionLog.reviewed_at.desc())
            .limit(limit)
        )
        return list(self.db.scalars(stmt).all())

    def save_item(self, item: RevisionItem) -> RevisionItem:
        if item not in self.db:
            self.db.add(item)
        self.db.commit()
        self.db.refresh(item)
        return item

    def add_log(self, log: RevisionLog) -> RevisionLog:
        self.db.add(log)
        self.db.commit()
        self.db.refresh(log)
        return log
