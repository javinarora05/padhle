from datetime import datetime

from pydantic import BaseModel, Field


class SyllabusGenerateRequest(BaseModel):
    document_ids: list[str] = Field(default_factory=list)
    replace_existing: bool = False
    model: str | None = None


class SyllabusNodeCreate(BaseModel):
    parent_id: str | None = None
    title: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    node_type: str = Field(default="topic", pattern="^(subject|chapter|topic|subtopic)$")
    order_index: int = Field(default=0, ge=0)
    is_ai_suggested: bool = False
    source_document_id: str | None = None
    estimated_minutes: int = Field(default=30, ge=5, le=600)


class SyllabusNodeUpdate(BaseModel):
    parent_id: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=1000)
    node_type: str | None = Field(default=None, pattern="^(subject|chapter|topic|subtopic)$")
    order_index: int | None = Field(default=None, ge=0)
    is_completed: bool | None = None
    estimated_minutes: int | None = Field(default=None, ge=5, le=600)


class SyllabusNodeOut(BaseModel):
    id: str
    parent_id: str | None = None
    title: str
    description: str | None = None
    node_type: str
    order_index: int
    is_ai_suggested: bool
    is_completed: bool
    source_document_id: str | None = None
    source_chunk_ids: list[str] = Field(default_factory=list)
    estimated_minutes: int
    mastery_score: float | None = None
    mastery_status: str | None = None
    created_at: datetime
    updated_at: datetime
    children: list["SyllabusNodeOut"] = Field(default_factory=list)

    model_config = {"from_attributes": True}
