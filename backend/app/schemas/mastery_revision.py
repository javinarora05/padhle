from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.types import UTCDatetime


class MasteryBreakdownOut(BaseModel):
    id: str
    topic_id: str | None = None
    topic_name: str
    mastery_score: float
    status: str
    attempts_count: int
    correct_count: int
    consecutive_mistakes: int
    practice_accuracy_score: float
    evaluation_quality_score: float
    difficulty_weighted_score: float
    recency_score: float
    revision_score: float
    mistake_penalty: float
    misconceptions_json: list[str] = Field(default_factory=list)
    last_practiced_at: datetime | None = None
    explanation: str


class RevisionScheduleCreate(BaseModel):
    topic_id: str | None = None
    topic_name: str = Field(min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=1000)


class RevisionReviewRequest(BaseModel):
    recall_quality: int = Field(ge=0, le=5)
    duration_minutes: int = Field(default=10, ge=1, le=180)
    notes: str | None = Field(default=None, max_length=1000)


class RevisionItemOut(BaseModel):
    id: str
    topic_id: str | None = None
    topic_name: str
    repetition_count: int
    interval_days: int
    ease_factor: float
    last_recall_quality: int | None = None
    last_reviewed_at: UTCDatetime | None = None
    next_review_at: UTCDatetime
    status: str
    bucket: str  # overdue, today, upcoming, completed
    notes: str | None = None

    model_config = {"from_attributes": True}


class RevisionLogOut(BaseModel):
    id: str
    revision_item_id: str
    topic_name: str
    recall_quality: int
    previous_interval_days: int
    new_interval_days: int
    duration_minutes: int
    reviewed_at: UTCDatetime

    model_config = {"from_attributes": True}


class StudySessionCreate(BaseModel):
    activity_type: str = Field(default="study", pattern="^(study|tutor|practice|revision|reading)$")
    topic_name: str | None = Field(default=None, max_length=255)
    duration_minutes: int = Field(ge=1, le=480)
    notes: str | None = Field(default=None, max_length=1000)


class StudySessionOut(BaseModel):
    id: str
    activity_type: str
    topic_name: str | None = None
    duration_minutes: int
    notes: str | None = None
    started_at: UTCDatetime
    ended_at: UTCDatetime

    model_config = {"from_attributes": True}
