from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, HttpUrl


class DocumentNotesCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    content: str = Field(min_length=10, max_length=200000)
    source_type: str = Field(default="notes", pattern="^(text|notes)$")


class DocumentUrlCreate(BaseModel):
    title: str | None = Field(default=None, max_length=255)
    url: HttpUrl


class DocumentChunkOut(BaseModel):
    id: str
    chunk_index: int
    page_number: int | None = None
    section_title: str | None = None
    content: str
    token_estimate: int

    model_config = {"from_attributes": True}


class DocumentOut(BaseModel):
    id: str
    title: str
    source_type: str
    original_filename: str | None = None
    source_url: str | None = None
    mime_type: str | None = None
    file_size_bytes: int
    page_count: int
    word_count: int
    chunk_count: int
    status: str
    error_message: str | None = None
    metadata_json: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class DocumentDetailOut(DocumentOut):
    raw_text_preview: str = ""
    chunks: list[DocumentChunkOut] = Field(default_factory=list)
