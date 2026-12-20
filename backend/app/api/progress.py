from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.study_session import StudySession
from app.models.user import User
from app.repositories.study_repository import StudyRepository
from app.schemas.analytics import ProgressAnalyticsOut
from app.schemas.mastery_revision import (
    MasteryBreakdownOut,
    StudySessionCreate,
    StudySessionOut,
)
from app.services.analytics_service import AnalyticsService
from app.services.mastery_engine import MasteryEngineService

router = APIRouter(prefix="/api/progress", tags=["progress"])


@router.get("/mastery", response_model=list[MasteryBreakdownOut])
def get_mastery(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return MasteryEngineService(db).list_explainable(current_user.id)


@router.get("/analytics", response_model=ProgressAnalyticsOut)
def get_analytics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return AnalyticsService(db).get_progress_analytics(current_user.id)


@router.get("/study-sessions", response_model=list[StudySessionOut])
def list_study_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = StudyRepository(db).list_for_user(current_user.id)
    return [StudySessionOut.model_validate(r) for r in rows]


@router.post("/study-sessions", response_model=StudySessionOut, status_code=status.HTTP_201_CREATED)
def log_study_session(
    payload: StudySessionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(UTC)
    row = StudyRepository(db).create(
        StudySession(
            user_id=current_user.id,
            activity_type=payload.activity_type,
            topic_name=payload.topic_name,
            duration_minutes=payload.duration_minutes,
            notes=payload.notes,
            started_at=now - timedelta(minutes=payload.duration_minutes),
            ended_at=now,
        )
    )
    return StudySessionOut.model_validate(row)
