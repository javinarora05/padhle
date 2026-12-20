from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.practice import PracticeQuestion, PracticeSession


class PracticeRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_sessions(self, user_id: str, limit: int = 50) -> list[PracticeSession]:
        stmt = (
            select(PracticeSession)
            .where(PracticeSession.user_id == user_id)
            .order_by(PracticeSession.created_at.desc())
            .limit(limit)
        )
        return list(self.db.scalars(stmt).all())

    def get_session(self, session_id: str, user_id: str) -> PracticeSession | None:
        stmt = select(PracticeSession).where(
            PracticeSession.id == session_id,
            PracticeSession.user_id == user_id,
        )
        return self.db.scalar(stmt)

    def create_session(self, session: PracticeSession) -> PracticeSession:
        self.db.add(session)
        self.db.commit()
        self.db.refresh(session)
        return session

    def save(self) -> None:
        self.db.commit()

    def get_question(self, question_id: str, user_id: str) -> PracticeQuestion | None:
        stmt = select(PracticeQuestion).where(
            PracticeQuestion.id == question_id,
            PracticeQuestion.user_id == user_id,
        )
        return self.db.scalar(stmt)
