import re
from typing import Any

from sqlalchemy.orm import Session

from app.repositories.document_repository import DocumentRepository
from app.repositories.revision_repository import RevisionRepository
from app.repositories.syllabus_repository import SyllabusRepository
from app.services.mastery_engine import MasteryEngineService
from app.services.revision_scheduler import RevisionSchedulerService


class ResourceService:
    """Builds study cheat-sheets, active-recall flashcards, and Markdown study exports."""

    def __init__(self, db: Session):
        self.db = db
        self.doc_repo = DocumentRepository(db)
        self.revision_repo = RevisionRepository(db)
        self.syllabus_repo = SyllabusRepository(db)
        self.mastery_engine = MasteryEngineService(db)
        self.revision_scheduler = RevisionSchedulerService(db)

    def build_study_pack(self, user_id: str) -> dict[str, Any]:
        docs = [
            d for d in self.doc_repo.list_for_user(user_id, limit=50) if d.status == "completed"
        ]
        chunks = self.doc_repo.get_chunks_for_user(user_id, limit=60)
        nodes = self.syllabus_repo.list_for_user(user_id)
        masteries = self.mastery_engine.list_explainable(user_id)
        revisions = [
            self.revision_scheduler.to_out(r) for r in self.revision_repo.list_for_user(user_id)
        ]

        doc_map = {d.id: d.title for d in docs}
        flashcards: list[dict[str, Any]] = []
        for ch in chunks[:18]:
            sentences = [
                s.strip()
                for s in re.split(r"(?<=[.!?])\s+", ch.content.replace("\n", " "))
                if len(s.strip()) > 25
            ]
            if not sentences:
                continue
            topic_label = ch.section_title or doc_map.get(ch.document_id, "Study Note")
            front = f"Key takeaway on {topic_label} (Page {ch.page_number or 1})?"
            back = " ".join(sentences[:2])[:360]
            flashcards.append(
                {
                    "id": ch.id,
                    "topic": topic_label,
                    "document_title": doc_map.get(ch.document_id, "Study Material"),
                    "page_number": ch.page_number or 1,
                    "front": front,
                    "back": back,
                }
            )

        weak_topics = [
            {
                "topic_name": m.topic_name,
                "mastery_score": m.mastery_score,
                "status": m.status,
                "misconceptions": m.misconceptions_json,
                "explanation": m.explanation,
            }
            for m in masteries
            if m.status in ("weak", "misunderstood", "needs_revision")
        ]

        return {
            "documents_count": len(docs),
            "syllabus_topics_count": len(nodes),
            "flashcards": flashcards,
            "weak_topics_guide": weak_topics,
            "revisions_due": len([r for r in revisions if r.bucket in ("overdue", "today")]),
        }

    def export_markdown(self, user_id: str) -> str:
        docs = self.doc_repo.list_for_user(user_id, limit=50)
        nodes = self.syllabus_repo.list_for_user(user_id)
        masteries = self.mastery_engine.list_explainable(user_id)

        lines = ["# Padhle-Beta Personal Study Pack", ""]
        lines.append("## Study Materials")
        if docs:
            for d in docs:
                lines.append(
                    f"- **{d.title}** ({d.source_type}, {d.word_count} words, status: {d.status})"
                )
        else:
            lines.append("- No documents uploaded yet.")

        lines.extend(["", "## Syllabus Outline"])
        if nodes:
            children_map: dict[str | None, list] = {}
            for n in nodes:
                children_map.setdefault(n.parent_id, []).append(n)

            def _emit(parent_id: str | None, indent: int) -> None:
                for node in children_map.get(parent_id, []):
                    mark = "[x]" if node.is_completed else "[ ]"
                    tag = " _(AI suggested)_" if node.is_ai_suggested else ""
                    lines.append(
                        f"{'  ' * indent}- {mark} **{node.title}** ({node.node_type}){tag}"
                    )
                    _emit(node.id, indent + 1)

            _emit(None, 0)
        else:
            lines.append("- No syllabus generated yet.")

        lines.extend(["", "## Mastery & Knowledge Gaps"])
        if masteries:
            for m in masteries:
                lines.append(
                    f"- **{m.topic_name}**: {m.mastery_score}/100 ({m.status}) — {m.explanation}"
                )
        else:
            lines.append("- Complete a practice session to compute topic mastery.")

        return "\n".join(lines) + "\n"
