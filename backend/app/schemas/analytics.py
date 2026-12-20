from pydantic import BaseModel, Field


class DailyActivityPoint(BaseModel):
    date: str
    study_minutes: int
    practice_questions: int
    accuracy_pct: float
    revisions_completed: int


class ActionableInsight(BaseModel):
    id: str
    severity: str  # info, warning, success, action
    title: str
    description: str
    action_label: str
    action_route: str


class DashboardSummaryOut(BaseModel):
    total_study_minutes: int
    overall_progress_pct: float
    topics_completed: int
    total_topics: int
    topics_requiring_attention: int
    current_streak_days: int
    upcoming_revisions_count: int
    overdue_revisions_count: int
    documents_count: int
    recent_documents: list[dict] = Field(default_factory=list)
    upcoming_revisions: list[dict] = Field(default_factory=list)
    recommended_practice: list[dict] = Field(default_factory=list)
    weekly_activity: list[DailyActivityPoint] = Field(default_factory=list)
    insights: list[ActionableInsight] = Field(default_factory=list)


class ProgressAnalyticsOut(BaseModel):
    topic_masteries: list[dict] = Field(default_factory=list)
    weekly_performance: list[DailyActivityPoint] = Field(default_factory=list)
    accuracy_trend: list[dict] = Field(default_factory=list)
    weak_topic_trends: list[dict] = Field(default_factory=list)
    current_streak_days: int
    longest_streak_days: int
    total_study_minutes: int
    revision_completion_rate_pct: float
    total_practice_sessions: int
    average_accuracy_pct: float


class AIHealthStatusOut(BaseModel):
    ollama_available: bool
    ollama_base_url: str
    active_model: str
    available_models: list[str] = Field(default_factory=list)
    embedding_model: str
    embedding_device: str
    embedding_backend: str
    ocr_available: bool
    vector_count: int
    database_dialect: str
