from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.chat import ChatSession
from app.models.study_session import StudySession
from app.models.user import User
from app.repositories.study_repository import StudyRepository
from app.repositories.tutor_repository import TutorRepository
from app.schemas.tutor import (
    ChatMessageOut,
    ChatSessionCreate,
    ChatSessionDetailOut,
    ChatSessionOut,
    TutorAskRequest,
)
from app.services.rag_service import RAGService

router = APIRouter(prefix="/api/tutor", tags=["tutor"])


@router.get("/sessions", response_model=list[ChatSessionOut])
def list_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sessions = TutorRepository(db).list_sessions(current_user.id)
    return [ChatSessionOut.model_validate(s) for s in sessions]


@router.post("/sessions", response_model=ChatSessionOut, status_code=status.HTTP_201_CREATED)
def create_session(
    payload: ChatSessionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = TutorRepository(db).create_session(
        ChatSession(
            user_id=current_user.id,
            title=payload.title.strip(),
            syllabus_node_id=payload.syllabus_node_id,
            difficulty_level=payload.difficulty_level,
        )
    )
    return ChatSessionOut.model_validate(session)


@router.get("/sessions/{session_id}", response_model=ChatSessionDetailOut)
def get_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = TutorRepository(db).get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found.")
    return ChatSessionDetailOut.model_validate(session)


@router.post("/sessions/{session_id}/ask")
async def ask_tutor(
    session_id: str,
    payload: TutorAskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = TutorRepository(db)
    session = repo.get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found.")

    session.difficulty_level = payload.difficulty_level
    if session.title == "New Study Session" and len(session.messages) == 0:
        session.title = payload.question[:60].strip()

    user_msg, assistant_msg = await RAGService(db).ask(
        user_id=current_user.id,
        session=session,
        question=payload.question,
        difficulty_level=payload.difficulty_level,
        step_by_step=payload.step_by_step,
        include_examples=payload.include_examples,
        document_ids=payload.document_ids or None,
        model=payload.model or current_user.preferred_model,
    )

    now = datetime.now(UTC)
    StudyRepository(db).create(
        StudySession(
            user_id=current_user.id,
            activity_type="tutor",
            topic_name=session.title,
            duration_minutes=5,
            started_at=now - timedelta(minutes=5),
            ended_at=now,
        )
    )
    return {
        "user_message": ChatMessageOut.model_validate(user_msg),
        "assistant_message": ChatMessageOut.model_validate(assistant_msg),
    }


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = TutorRepository(db)
    session = repo.get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found.")
    repo.delete_session(session)
