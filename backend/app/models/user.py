from datetime import datetime

from sqlalchemy import DateTime, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.base_helpers import generate_uuid, utc_now


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    preferred_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    study_goal_minutes_per_day: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now
    )

    documents = relationship("Document", back_populates="user", cascade="all, delete-orphan")
    syllabus_nodes = relationship(
        "SyllabusNode", back_populates="user", cascade="all, delete-orphan"
    )
    chat_sessions = relationship("ChatSession", back_populates="user", cascade="all, delete-orphan")
    practice_sessions = relationship(
        "PracticeSession", back_populates="user", cascade="all, delete-orphan"
    )
    topic_masteries = relationship(
        "TopicMastery", back_populates="user", cascade="all, delete-orphan"
    )
    revision_items = relationship(
        "RevisionItem", back_populates="user", cascade="all, delete-orphan"
    )
    study_sessions = relationship(
        "StudySession", back_populates="user", cascade="all, delete-orphan"
    )
    auth_sessions = relationship("AuthSession", back_populates="user", cascade="all, delete-orphan")
