from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class PracticeGenerateRequest(BaseModel):
    topic_id: str | None = None
    topic_name: str = Field(min_length=1, max_length=255)
    difficulty: str = Field(default="medium", pattern="^(easy|medium|hard)$")
    question_type: str = Field(
        default="mixed",
        pattern="^(mixed|mcq|true_false|short_answer|long_answer|conceptual|application|coding)$",
    )
    num_questions: int = Field(default=5, ge=1, le=15)
    document_ids: list[str] = Field(default_factory=list)
    model: str | None = None


class PracticeAnswerItem(BaseModel):
    question_id: str
    answer: str = Field(max_length=10000)


class PracticeSubmitRequest(BaseModel):
    answers: list[PracticeAnswerItem]
    duration_minutes: int = Field(default=10, ge=1, le=240)
    model: str | None = None


class PracticeQuestionPublicOut(BaseModel):
    """Returned BEFORE submission: hides expected_answer and explanation."""

    id: str
    topic_id: str | None = None
    topic_name: str
    question_type: str
    difficulty: str
    question_text: str
    options_json: list[str] | None = None
    marks: float
    order_index: int

    model_config = {"from_attributes": True}


class PracticeQuestionEvaluatedOut(PracticeQuestionPublicOut):
    """Returned ONLY AFTER submission."""

    expected_answer: str
    explanation: str
    source_references_json: list[dict[str, Any]] = Field(default_factory=list)
    user_answer: str | None = None
    is_correct: bool | None = None
    earned_marks: float | None = None
    evaluation_json: dict[str, Any] | None = None


class PracticeSessionOut(BaseModel):
    id: str
    topic_id: str | None = None
    topic_name: str
    difficulty: str
    question_type: str
    total_questions: int
    total_marks: float
    earned_marks: float | None = None
    status: str
    created_at: datetime
    submitted_at: datetime | None = None

    model_config = {"from_attributes": True}


class PracticeSessionPublicDetailOut(PracticeSessionOut):
    questions: list[PracticeQuestionPublicOut] = Field(default_factory=list)


class PracticeSessionEvaluatedDetailOut(PracticeSessionOut):
    questions: list[PracticeQuestionEvaluatedOut] = Field(default_factory=list)
