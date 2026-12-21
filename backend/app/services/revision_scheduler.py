from datetime import UTC, datetime, timedelta

from sqlalchemy.orm import Session

from app.models.revision import RevisionItem, RevisionLog
from app.models.study_session import StudySession
from app.repositories.revision_repository import RevisionRepository
from app.repositories.study_repository import StudyRepository
from app.schemas.mastery_revision import RevisionItemOut
from app.services.mastery_engine import MasteryEngineService


def _ensure_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


class RevisionSchedulerService:
    """Deterministic SM-2 spaced repetition scheduler."""

    def __init__(self, db: Session):
        self.db = db
        self.repo = RevisionRepository(db)
        self.study_repo = StudyRepository(db)
        self.mastery_engine = MasteryEngineService(db)

    @staticmethod
    def compute_next_sm2(
        repetition_count: int,
        interval_days: int,
        ease_factor: float,
        recall_quality: int,
    ) -> tuple[int, int, float]:
        """Pure deterministic SM-2 calculation."""
        q = max(0, min(5, recall_quality))
        if q < 3:
            new_rep = 0
            new_interval = 1
        else:
            if repetition_count == 0:
                new_interval = 1
            elif repetition_count == 1:
                new_interval = 6
            else:
                new_interval = max(1, round(interval_days * ease_factor))
            new_rep = repetition_count + 1

        new_ef = ease_factor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
        new_ef = round(max(1.3, min(3.0, new_ef)), 2)
        return new_rep, new_interval, new_ef

    @staticmethod
    def classify_bucket(item: RevisionItem, now: datetime | None = None) -> str:
        ref = now or datetime.now(UTC)
        today_end = ref.replace(hour=23, minute=59, second=59, microsecond=999999)
        today_start = ref.replace(hour=0, minute=0, second=0, microsecond=0)
        due = _ensure_aware(item.next_review_at)
        last_rev = _ensure_aware(item.last_reviewed_at) if item.last_reviewed_at else None

        if item.status == "completed" and last_rev and last_rev >= today_start and due > today_end:
            return "completed"
        if due < today_start:
            return "overdue"
        if due <= today_end:
            return "today"
        return "upcoming"

    def to_out(self, item: RevisionItem) -> RevisionItemOut:
        return RevisionItemOut(
            id=item.id,
            topic_id=item.topic_id,
            topic_name=item.topic_name,
            repetition_count=item.repetition_count,
            interval_days=item.interval_days,
            ease_factor=item.ease_factor,
            last_recall_quality=item.last_recall_quality,
            last_reviewed_at=item.last_reviewed_at,
            next_review_at=item.next_review_at,
            status=item.status,
            bucket=self.classify_bucket(item),
            notes=item.notes,
        )

    def schedule_topic(
        self,
        user_id: str,
        topic_name: str,
        topic_id: str | None = None,
        due_in_days: int = 0,
        notes: str | None = None,
    ) -> RevisionItem:
        existing = self.repo.get_by_topic(user_id, topic_name)
        now = datetime.now(UTC)
        due_at = now + timedelta(days=due_in_days)
        if existing:
            if due_in_days == 0 and _ensure_aware(existing.next_review_at) > now:
                existing.next_review_at = now
            if notes:
                existing.notes = notes
            existing.status = "scheduled"
            return self.repo.save_item(existing)

        item = RevisionItem(
            user_id=user_id,
            topic_id=topic_id,
            topic_name=topic_name,
            repetition_count=0,
            interval_days=max(1, due_in_days or 1),
            ease_factor=2.5,
            next_review_at=due_at,
            status="scheduled",
            notes=notes,
        )
        return self.repo.save_item(item)

    def auto_schedule_from_mastery(
        self,
        user_id: str,
        topic_name: str,
        topic_id: str | None,
        mastery_score: float,
    ) -> RevisionItem:
        if mastery_score < 55.0:
            due_days = 0  # Due today for weak/misunderstood topics
        elif mastery_score < 80.0:
            due_days = 2
        else:
            due_days = 5

        existing = self.repo.get_by_topic(user_id, topic_name)
        now = datetime.now(UTC)
        if existing is None:
            return self.schedule_topic(user_id, topic_name, topic_id, due_in_days=due_days)

        # Pull review forward if mastery dropped
        if mastery_score < 55.0 and _ensure_aware(existing.next_review_at) > now + timedelta(
            hours=12
        ):
            existing.next_review_at = now
            existing.status = "scheduled"
            return self.repo.save_item(existing)
        return existing

    def record_review(
        self,
        user_id: str,
        item: RevisionItem,
        recall_quality: int,
        duration_minutes: int = 10,
        notes: str | None = None,
    ) -> RevisionItemOut:
        prev_interval = item.interval_days
        new_rep, new_interval, new_ef = self.compute_next_sm2(
            item.repetition_count,
            item.interval_days,
            item.ease_factor,
            recall_quality,
        )
        now = datetime.now(UTC)
        item.repetition_count = new_rep
        item.interval_days = new_interval
        item.ease_factor = new_ef
        item.last_recall_quality = recall_quality
        item.last_reviewed_at = now
        item.next_review_at = now + timedelta(days=new_interval)
        item.status = "completed"
        if notes is not None:
            item.notes = notes
        saved = self.repo.save_item(item)

        self.repo.add_log(
            RevisionLog(
                revision_item_id=saved.id,
                user_id=user_id,
                topic_name=saved.topic_name,
                recall_quality=recall_quality,
                previous_interval_days=prev_interval,
                new_interval_days=new_interval,
                duration_minutes=duration_minutes,
                reviewed_at=now,
            )
        )
        self.study_repo.create(
            StudySession(
                user_id=user_id,
                activity_type="revision",
                topic_name=saved.topic_name,
                duration_minutes=duration_minutes,
                notes=f"Revision recall score: {recall_quality}/5",
                started_at=now - timedelta(minutes=duration_minutes),
                ended_at=now,
            )
        )
        self.mastery_engine.record_revision_recall(
            user_id=user_id,
            topic_name=saved.topic_name,
            topic_id=saved.topic_id,
            recall_quality=recall_quality,
        )
        return self.to_out(saved)
