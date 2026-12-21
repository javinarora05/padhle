from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base_helpers import generate_uuid, utc_now


class TopicMastery(Base):
    __tablename__ = "topic_mastery"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    topic_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("syllabus_nodes.id", ondelete="SET NULL"), index=True, nullable=True
    )
    topic_name: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    mastery_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    status: Mapped[str] = mapped_column(
        String(32), default="needs_revision", nullable=False
    )  # strong, moderate, weak, misunderstood, needs_revision
    attempts_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    consecutive_mistakes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    practice_accuracy_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    evaluation_quality_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    difficulty_weighted_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    recency_score: Mapped[float] = mapped_column(Float, default=100.0, nullable=False)
    revision_score: Mapped[float] = mapped_column(Float, default=50.0, nullable=False)
    mistake_penalty: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    misconceptions_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    last_practiced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    user = relationship("User", back_populates="topic_masteries")
