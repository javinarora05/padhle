from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import engine, get_db
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.schemas.analytics import AIHealthStatusOut
from app.schemas.auth import UserOut, UserSettingsUpdate
from app.services.document_processor import is_ocr_available
from app.services.embedding_service import get_embedding_service
from app.services.llm_provider import get_llm_provider
from app.services.vector_store import get_vector_store

router = APIRouter(prefix="/api/settings", tags=["settings"])


@router.get("/ai-health", response_model=AIHealthStatusOut)
async def get_ai_health(current_user: User = Depends(get_current_user)):
    provider = get_llm_provider()
    llm_health = await provider.health_check(preferred_model=current_user.preferred_model)
    embedder = get_embedding_service()
    vector_count = get_vector_store().count_for_user(current_user.id)

    return AIHealthStatusOut(
        ollama_available=llm_health.available,
        ollama_base_url=llm_health.base_url,
        active_model=llm_health.active_model,
        available_models=llm_health.available_models,
        embedding_model=embedder.model_name,
        embedding_device=embedder.device,
        embedding_backend=embedder.backend_name,
        ocr_available=is_ocr_available(),
        vector_count=vector_count,
        database_dialect=engine.dialect.name,
    )


@router.patch("/preferences", response_model=UserOut)
def update_preferences(
    payload: UserSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = UserRepository(db)
    updates = payload.model_dump(exclude_unset=True)
    # Allow explicit clearing of preferred_model to revert to server default
    if "preferred_model" in updates and updates["preferred_model"] == "":
        current_user.preferred_model = None
        updates.pop("preferred_model")
    updated = repo.update(current_user, **updates)
    return UserOut.model_validate(updated)
