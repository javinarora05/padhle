from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ChatSessionCreate(BaseModel):
    title: str = Field(default="New Study Session", min_length=1, max_length=255)
    syllabus_node_id: str | None = None
    difficulty_level: str = Field(
        default="intermediate", pattern="^(beginner|intermediate|advanced)$"
    )


class TutorAskRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    difficulty_level: str = Field(
        default="intermediate", pattern="^(beginner|intermediate|advanced)$"
    )
    step_by_step: bool = False
    include_examples: bool = True
    document_ids: list[str] = Field(default_factory=list)
    model: str | None = None


class CitationOut(BaseModel):
    chunk_id: str
    document_id: str
    document_title: str
    page_number: int | None = None
    section_title: str | None = None
    excerpt: str
    similarity: float


class ChatMessageOut(BaseModel):
    id: str
    session_id: str
    role: str
    content: str
    grounding_status: str | None = None
    citations_json: list[dict[str, Any]] = Field(default_factory=list)
    model_used: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ChatSessionOut(BaseModel):
    id: str
    title: str
    syllabus_node_id: str | None = None
    difficulty_level: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ChatSessionDetailOut(ChatSessionOut):
    messages: list[ChatMessageOut] = Field(default_factory=list)
