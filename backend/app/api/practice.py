import asyncio
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.api.deps import ensure_owned_syllabus_node, get_current_user
from app.core.config import settings
from app.core.database import get_db
from app.models.study_session import StudySession
from app.models.user import User
from app.repositories.practice_repository import PracticeRepository
from app.repositories.study_repository import StudyRepository
from app.schemas.practice import (
    PracticeGenerateRequest,
    PracticeSessionEvaluatedDetailOut,
    PracticeSessionOut,
    PracticeSessionPublicDetailOut,
    PracticeSubmitRequest,
)
from app.services.answer_evaluator import AnswerEvaluatorService
from app.services.mastery_engine import MasteryEngineService
from app.services.question_generator import QuestionGeneratorService
from app.services.revision_scheduler import RevisionSchedulerService

router = APIRouter(prefix="/api/practice", tags=["practice"])


@router.get("/sessions", response_model=list[PracticeSessionOut])
def list_practice_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sessions = PracticeRepository(db).list_sessions(current_user.id)
    return [PracticeSessionOut.model_validate(s) for s in sessions]


@router.post(
    "/generate",
    response_model=PracticeSessionPublicDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def generate_practice(
    payload: PracticeGenerateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ensure_owned_syllabus_node(db, payload.topic_id, current_user.id)
    session = await QuestionGeneratorService(db).generate_session(
        user_id=current_user.id,
        topic_name=payload.topic_name.strip(),
        topic_id=payload.topic_id,
        difficulty=payload.difficulty,
        question_type=payload.question_type,
        num_questions=payload.num_questions,
        document_ids=payload.document_ids or None,
        model=payload.model or current_user.preferred_model,
    )
    return PracticeSessionPublicDetailOut.model_validate(session)


@router.get("/sessions/{session_id}")
def get_practice_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    session = PracticeRepository(db).get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Practice session not found."
        )
    if session.status == "submitted":
        return PracticeSessionEvaluatedDetailOut.model_validate(session)
    return PracticeSessionPublicDetailOut.model_validate(session)


@router.post("/sessions/{session_id}/submit", response_model=PracticeSessionEvaluatedDetailOut)
async def submit_practice(
    session_id: str,
    payload: PracticeSubmitRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = PracticeRepository(db)
    session = repo.get_session(session_id, current_user.id)
    if not session:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Practice session not found."
        )
    if session.status == "submitted":
        return PracticeSessionEvaluatedDetailOut.model_validate(session)

    answers_map = {a.question_id: a.answer for a in payload.answers}
    evaluator = AnswerEvaluatorService()
    model = payload.model or current_user.preferred_model
    total_earned = 0.0

    # Grade questions concurrently (bounded) instead of one LLM round-trip after another.
    slots = asyncio.Semaphore(max(1, settings.LLM_REQUEST_CONCURRENCY))
    questions = list(session.questions)

    async def _grade(question):
        async with slots:
            return await evaluator.evaluate_question(
                question, answers_map.get(question.id, ""), model=model
            )

    results = await asyncio.gather(*(_grade(q) for q in questions))
    for q, (is_correct, earned, feedback) in zip(questions, results, strict=True):
        ans = answers_map.get(q.id, "")
        q.user_answer = ans
        q.is_correct = is_correct
        q.earned_marks = earned
        q.evaluation_json = feedback
        total_earned += earned

    now = datetime.now(UTC)
    session.earned_marks = round(total_earned, 2)
    session.status = "submitted"
    session.submitted_at = now
    repo.save()

    mastery = MasteryEngineService(db).record_practice_outcome(
        user_id=current_user.id,
        topic_name=session.topic_name,
        topic_id=session.topic_id,
        questions=list(session.questions),
    )
    RevisionSchedulerService(db).auto_schedule_from_mastery(
        user_id=current_user.id,
        topic_name=session.topic_name,
        topic_id=session.topic_id,
        mastery_score=mastery.mastery_score,
    )
    StudyRepository(db).create(
        StudySession(
            user_id=current_user.id,
            activity_type="practice",
            topic_name=session.topic_name,
            duration_minutes=payload.duration_minutes,
            notes=f"Practice score {session.earned_marks}/{session.total_marks}",
            started_at=now - timedelta(minutes=payload.duration_minutes),
            ended_at=now,
        )
    )
    return PracticeSessionEvaluatedDetailOut.model_validate(session)
