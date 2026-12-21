from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import ensure_owned_syllabus_node, get_current_user
from app.core.database import get_db
from app.models.user import User
from app.repositories.revision_repository import RevisionRepository
from app.schemas.mastery_revision import (
    RevisionItemOut,
    RevisionLogOut,
    RevisionReviewRequest,
    RevisionScheduleCreate,
)
from app.services.revision_scheduler import RevisionSchedulerService

router = APIRouter(prefix="/api/revision", tags=["revision"])


@router.get("", response_model=list[RevisionItemOut])
def list_revisions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    scheduler = RevisionSchedulerService(db)
    items = RevisionRepository(db).list_for_user(current_user.id)
    return [scheduler.to_out(item) for item in items]


@router.get("/logs", response_model=list[RevisionLogOut])
def list_revision_logs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    logs = RevisionRepository(db).list_logs_for_user(current_user.id)
    return [RevisionLogOut.model_validate(log_item) for log_item in logs]


@router.post("/schedule", response_model=RevisionItemOut, status_code=status.HTTP_201_CREATED)
def schedule_revision(
    payload: RevisionScheduleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ensure_owned_syllabus_node(db, payload.topic_id, current_user.id)
    scheduler = RevisionSchedulerService(db)
    item = scheduler.schedule_topic(
        user_id=current_user.id,
        topic_name=payload.topic_name.strip(),
        topic_id=payload.topic_id,
        due_in_days=0,
        notes=payload.notes,
    )
    return scheduler.to_out(item)


@router.post("/{item_id}/review", response_model=RevisionItemOut)
def review_revision(
    item_id: str,
    payload: RevisionReviewRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = RevisionRepository(db)
    item = repo.get_for_user(item_id, current_user.id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Revision item not found."
        )
    return RevisionSchedulerService(db).record_review(
        user_id=current_user.id,
        item=item,
        recall_quality=payload.recall_quality,
        duration_minutes=payload.duration_minutes,
        notes=payload.notes,
    )
