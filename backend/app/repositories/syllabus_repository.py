from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models.syllabus import SyllabusNode


class SyllabusRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_for_user(self, user_id: str) -> list[SyllabusNode]:
        stmt = (
            select(SyllabusNode)
            .where(SyllabusNode.user_id == user_id)
            .order_by(SyllabusNode.order_index.asc(), SyllabusNode.created_at.asc())
        )
        return list(self.db.scalars(stmt).all())

    def get_for_user(self, node_id: str, user_id: str) -> SyllabusNode | None:
        stmt = select(SyllabusNode).where(
            SyllabusNode.id == node_id,
            SyllabusNode.user_id == user_id,
        )
        return self.db.scalar(stmt)

    def create(self, node: SyllabusNode) -> SyllabusNode:
        self.db.add(node)
        self.db.commit()
        self.db.refresh(node)
        return node

    def create_many(self, nodes: list[SyllabusNode]) -> list[SyllabusNode]:
        for node in nodes:
            self.db.add(node)
        self.db.commit()
        for node in nodes:
            self.db.refresh(node)
        return nodes

    def save(self, node: SyllabusNode) -> SyllabusNode:
        self.db.commit()
        self.db.refresh(node)
        return node

    def delete(self, node: SyllabusNode) -> None:
        self.db.delete(node)
        self.db.commit()

    def clear_for_user(self, user_id: str) -> None:
        self.db.execute(delete(SyllabusNode).where(SyllabusNode.user_id == user_id))
        self.db.commit()
