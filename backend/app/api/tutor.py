import json

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import ensure_owned_syllabus_node, get_current_user
from app.core.database import SessionLocal, get_db
from app.core.logging import get_logger
from app.models.chat import ChatSession
from app.models.user import User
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
logger = get_logger(__name__)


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
    ensure_owned_syllabus_node(db, payload.syllabus_node_id, current_user.id)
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found."
        )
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
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found."
        )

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
    # Study time is recorded by the client's focus timer, not fabricated per question.
    return {
        "user_message": ChatMessageOut.model_validate(user_msg),
        "assistant_message": ChatMessageOut.model_validate(assistant_msg),
    }


def _sse(event: str, data: object) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.post("/sessions/{session_id}/ask/stream")
async def ask_tutor_stream(
    session_id: str,
    payload: TutorAskRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Server-Sent Events version of /ask: the answer arrives token by token.

    Events: user_message, delta {"text"}, assistant_message, error {"detail"}.
    """
    if not TutorRepository(db).get_session(session_id, current_user.id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found."
        )
    user_id = current_user.id
    model = payload.model or current_user.preferred_model

    async def events():
        # Own DB session: the request-scoped one may be closed while we're still streaming.
        stream_db = SessionLocal()
        try:
            repo = TutorRepository(stream_db)
            session = repo.get_session(session_id, user_id)
            if session is None:
                yield _sse("error", {"detail": "Tutor session not found."})
                return
            session.difficulty_level = payload.difficulty_level
            if session.title == "New Study Session" and len(session.messages) == 0:
                session.title = payload.question[:60].strip()
            stream = RAGService(stream_db).ask_stream(
                user_id=user_id,
                session=session,
                question=payload.question,
                difficulty_level=payload.difficulty_level,
                step_by_step=payload.step_by_step,
                include_examples=payload.include_examples,
                document_ids=payload.document_ids or None,
                model=model,
            )
            try:
                async for kind, value in stream:
                    if kind == "delta":
                        yield _sse("delta", {"text": value})
                    else:
                        out = ChatMessageOut.model_validate(value).model_dump(mode="json")
                        yield _sse(kind, out)
            finally:
                await stream.aclose()
        except Exception:
            logger.exception("Tutor stream failed for session %s", session_id)
            yield _sse("error", {"detail": "The tutor hit an error. Please try again."})
        finally:
            stream_db.close()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = TutorRepository(db)
    session = repo.get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tutor session not found."
        )
    repo.delete_session(session)
