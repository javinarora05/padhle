from fastapi import APIRouter, Depends
from fastapi.responses import PlainTextResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.user import User
from app.services.resource_service import ResourceService

router = APIRouter(prefix="/api/resources", tags=["resources"])


@router.get("/study-pack")
def get_study_pack(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ResourceService(db).build_study_pack(current_user.id)


@router.get("/export-markdown", response_class=PlainTextResponse)
def export_markdown(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return ResourceService(db).export_markdown(current_user.id)
