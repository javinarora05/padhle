from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.syllabus import SyllabusNode
from app.models.user import User
from app.repositories.document_repository import DocumentRepository
from app.repositories.syllabus_repository import SyllabusRepository
from app.schemas.syllabus import (
    SyllabusGenerateRequest,
    SyllabusNodeCreate,
    SyllabusNodeOut,
    SyllabusNodeUpdate,
)
from app.services.syllabus_service import SyllabusService

router = APIRouter(prefix="/api/syllabus", tags=["syllabus"])


@router.get("", response_model=list[SyllabusNodeOut])
def get_syllabus(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return SyllabusService(db).build_tree(current_user.id)


@router.post("/generate")
async def generate_syllabus(
    payload: SyllabusGenerateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return await SyllabusService(db).generate_from_documents(
            user_id=current_user.id,
            document_ids=payload.document_ids or None,
            replace_existing=payload.replace_existing,
            model=payload.model or current_user.preferred_model,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/nodes", response_model=SyllabusNodeOut, status_code=status.HTTP_201_CREATED)
def create_node(
    payload: SyllabusNodeCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = SyllabusRepository(db)
    if payload.parent_id:
        parent = repo.get_for_user(payload.parent_id, current_user.id)
        if not parent:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Parent topic not found."
            )

    if payload.source_document_id:
        doc = DocumentRepository(db).get_for_user(payload.source_document_id, current_user.id)
        if not doc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Source document not found."
            )

    node = repo.create(
        SyllabusNode(
            user_id=current_user.id,
            parent_id=payload.parent_id,
            title=payload.title.strip(),
            description=payload.description,
            node_type=payload.node_type,
            order_index=payload.order_index,
            is_ai_suggested=payload.is_ai_suggested,
            source_document_id=payload.source_document_id,
            estimated_minutes=payload.estimated_minutes,
        )
    )
    return SyllabusNodeOut.model_validate(node)


@router.patch("/nodes/{node_id}", response_model=SyllabusNodeOut)
def update_node(
    node_id: str,
    payload: SyllabusNodeUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = SyllabusRepository(db)
    node = repo.get_for_user(node_id, current_user.id)
    if not node:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Syllabus node not found."
        )

    updates = payload.model_dump(exclude_unset=True)
    if "parent_id" in updates and updates["parent_id"] is not None:
        if updates["parent_id"] == node.id:
            raise HTTPException(status_code=400, detail="A node cannot be its own parent.")
        parent = repo.get_for_user(updates["parent_id"], current_user.id)
        if not parent:
            raise HTTPException(status_code=404, detail="Target parent node not found.")

    for k, v in updates.items():
        setattr(node, k, v)
    saved = repo.save(node)
    return SyllabusNodeOut.model_validate(saved)


@router.delete("/nodes/{node_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_node(
    node_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = SyllabusRepository(db)
    node = repo.get_for_user(node_id, current_user.id)
    if not node:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Syllabus node not found."
        )
    repo.delete(node)
