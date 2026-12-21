from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.mastery import TopicMastery


class MasteryRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id: str) -> list[TopicMastery]:
        stmt = (
            select(TopicMastery)
            .where(TopicMastery.user_id == user_id)
            .order_by(TopicMastery.mastery_score.asc())
        )
        return list(self.db.scalars(stmt).all())

    def get_by_topic(
        self, user_id: str, topic_name: str, topic_id: str | None = None
    ) -> TopicMastery | None:
        if topic_id:
            stmt = select(TopicMastery).where(
                TopicMastery.user_id == user_id,
                TopicMastery.topic_id == topic_id,
            )
            found = self.db.scalar(stmt)
            if found:
                return found
        stmt = select(TopicMastery).where(
            TopicMastery.user_id == user_id,
            TopicMastery.topic_name == topic_name,
        )
        return self.db.scalar(stmt)

    def upsert(self, item: TopicMastery) -> TopicMastery:
        if item not in self.db:
            self.db.add(item)
        self.db.commit()
        self.db.refresh(item)
        return item
