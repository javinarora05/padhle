from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.study_session import StudySession


class StudyRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id: str, limit: int = 200) -> list[StudySession]:
        stmt = (
            select(StudySession)
            .where(StudySession.user_id == user_id)
            .order_by(StudySession.started_at.desc())
            .limit(limit)
        )
        return list(self.db.scalars(stmt).all())

    def create(self, session: StudySession) -> StudySession:
        self.db.add(session)
        self.db.commit()
        self.db.refresh(session)
        return session
