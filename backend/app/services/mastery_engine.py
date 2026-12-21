import math
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.models.mastery import TopicMastery
from app.models.practice import PracticeQuestion
from app.repositories.mastery_repository import MasteryRepository
from app.schemas.mastery_revision import MasteryBreakdownOut

DIFFICULTY_WEIGHT = {"easy": 0.85, "medium": 1.0, "hard": 1.2}


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


class MasteryEngineService:
    """Explainable deterministic mastery calculation & knowledge gap detection."""

    def __init__(self, db: Session):
        self.db = db
        self.repo = MasteryRepository(db)

    @staticmethod
    def _compute_recency_score(last_practiced_at: datetime | None) -> float:
        aware = _ensure_aware(last_practiced_at)
        if aware is None:
            return 50.0
        days_ago = max(0.0, (datetime.now(UTC) - aware).total_seconds() / 86400.0)
        return round(100.0 * math.exp(-days_ago / 14.0), 1)

    @staticmethod
    def _classify_status(
        mastery_score: float,
        attempts_count: int,
        consecutive_mistakes: int,
        recency_score: float,
        misconceptions: list[str],
    ) -> str:
        if consecutive_mistakes >= 2 or (
            attempts_count >= 2 and mastery_score < 45.0 and len(misconceptions) > 0
        ):
            return "misunderstood"
        if mastery_score < 55.0:
            return "weak"
        if recency_score < 50.0:
            return "needs_revision"
        if mastery_score >= 80.0:
            return "strong"
        return "moderate"

    @staticmethod
    def _recompute_total(item: TopicMastery) -> float:
        raw = (
            0.40 * item.practice_accuracy_score
            + 0.25 * item.evaluation_quality_score
            + 0.15 * item.difficulty_weighted_score
            + 0.10 * item.recency_score
            + 0.10 * item.revision_score
            - item.mistake_penalty
        )
        return round(max(0.0, min(100.0, raw)), 1)

    def record_practice_outcome(
        self,
        user_id: str,
        topic_name: str,
        topic_id: str | None,
        questions: list[PracticeQuestion],
    ) -> TopicMastery:
        item = self.repo.get_by_topic(user_id, topic_name, topic_id)
        if item is None:
            item = TopicMastery(
                user_id=user_id,
                topic_id=topic_id,
                topic_name=topic_name,
                attempts_count=0,
                correct_count=0,
                consecutive_mistakes=0,
                practice_accuracy_score=0.0,
                evaluation_quality_score=0.0,
                difficulty_weighted_score=0.0,
                recency_score=100.0,
                revision_score=60.0,
                mistake_penalty=0.0,
                misconceptions_json=[],
            )

        new_attempts = len(questions)
        if new_attempts == 0:
            return self.repo.upsert(item)

        batch_correct = sum(1 for q in questions if q.is_correct)
        batch_marks_ratio = (
            sum((q.earned_marks or 0.0) / max(0.5, q.marks) for q in questions) / new_attempts
        )
        diff_weighted_ratio = (
            sum(
                ((q.earned_marks or 0.0) / max(0.5, q.marks))
                * DIFFICULTY_WEIGHT.get(q.difficulty, 1.0)
                for q in questions
            )
            / new_attempts
        )

        prev_attempts = item.attempts_count
        total_attempts = prev_attempts + new_attempts
        item.attempts_count = total_attempts
        item.correct_count += batch_correct

        # Track consecutive mistakes across evaluated questions
        consec = item.consecutive_mistakes
        misconceptions = list(item.misconceptions_json or [])
        for q in questions:
            if q.is_correct:
                consec = 0
            else:
                consec += 1
                eval_data = q.evaluation_json or {}
                for mc in eval_data.get("misconceptions", []):
                    if mc and mc not in misconceptions:
                        misconceptions.append(mc)
        item.consecutive_mistakes = consec
        item.misconceptions_json = misconceptions[-8:]

        # Blend historical averages with current batch (more weight on recent attempts)
        batch_acc_pct = (batch_correct / new_attempts) * 100.0
        batch_qual_pct = min(100.0, batch_marks_ratio * 100.0)
        batch_diff_pct = min(100.0, diff_weighted_ratio * 100.0)

        if prev_attempts == 0:
            item.practice_accuracy_score = round(batch_acc_pct, 1)
            item.evaluation_quality_score = round(batch_qual_pct, 1)
            item.difficulty_weighted_score = round(batch_diff_pct, 1)
        else:
            item.practice_accuracy_score = round(
                0.55 * item.practice_accuracy_score + 0.45 * batch_acc_pct, 1
            )
            item.evaluation_quality_score = round(
                0.55 * item.evaluation_quality_score + 0.45 * batch_qual_pct, 1
            )
            item.difficulty_weighted_score = round(
                0.55 * item.difficulty_weighted_score + 0.45 * batch_diff_pct, 1
            )

        item.last_practiced_at = datetime.now(UTC)
        item.recency_score = 100.0
        item.mistake_penalty = round(min(20.0, item.consecutive_mistakes * 5.0), 1)
        item.mastery_score = self._recompute_total(item)
        item.status = self._classify_status(
            item.mastery_score,
            item.attempts_count,
            item.consecutive_mistakes,
            item.recency_score,
            item.misconceptions_json,
        )
        return self.repo.upsert(item)

    def record_revision_recall(
        self,
        user_id: str,
        topic_name: str,
        topic_id: str | None,
        recall_quality: int,
    ) -> TopicMastery:
        item = self.repo.get_by_topic(user_id, topic_name, topic_id)
        if item is None:
            item = TopicMastery(
                user_id=user_id,
                topic_id=topic_id,
                topic_name=topic_name,
                attempts_count=0,
                correct_count=0,
                consecutive_mistakes=0,
                practice_accuracy_score=65.0,
                evaluation_quality_score=65.0,
                difficulty_weighted_score=65.0,
                recency_score=100.0,
                revision_score=(recall_quality / 5.0) * 100.0,
                mistake_penalty=0.0,
                misconceptions_json=[],
            )
        else:
            new_rev = (recall_quality / 5.0) * 100.0
            item.revision_score = round(0.4 * item.revision_score + 0.6 * new_rev, 1)
            item.recency_score = 100.0
            if recall_quality >= 4 and item.consecutive_mistakes > 0:
                item.consecutive_mistakes = max(0, item.consecutive_mistakes - 1)
                item.mistake_penalty = round(min(20.0, item.consecutive_mistakes * 5.0), 1)

        item.last_practiced_at = datetime.now(UTC)
        item.mastery_score = self._recompute_total(item)
        item.status = self._classify_status(
            item.mastery_score,
            item.attempts_count,
            item.consecutive_mistakes,
            item.recency_score,
            item.misconceptions_json,
        )
        return self.repo.upsert(item)

    def list_explainable(self, user_id: str) -> list[MasteryBreakdownOut]:
        items = self.repo.list_for_user(user_id)
        out: list[MasteryBreakdownOut] = []
        for item in items:
            recency = self._compute_recency_score(item.last_practiced_at)
            item.recency_score = recency
            score = self._recompute_total(item)
            status = self._classify_status(
                score,
                item.attempts_count,
                item.consecutive_mistakes,
                recency,
                list(item.misconceptions_json or []),
            )
            explanation = (
                f"Mastery {score}/100 = 40% Accuracy ({item.practice_accuracy_score}) + "
                f"25% Answer Quality ({item.evaluation_quality_score}) + "
                f"15% Difficulty ({item.difficulty_weighted_score}) + "
                f"10% Recency ({recency}) + "
                f"10% Revision ({item.revision_score}) - "
                f"Penalty ({item.mistake_penalty} for {item.consecutive_mistakes} recent mistakes)."
            )
            out.append(
                MasteryBreakdownOut(
                    id=item.id,
                    topic_id=item.topic_id,
                    topic_name=item.topic_name,
                    mastery_score=score,
                    status=status,
                    attempts_count=item.attempts_count,
                    correct_count=item.correct_count,
                    consecutive_mistakes=item.consecutive_mistakes,
                    practice_accuracy_score=item.practice_accuracy_score,
                    evaluation_quality_score=item.evaluation_quality_score,
                    difficulty_weighted_score=item.difficulty_weighted_score,
                    recency_score=recency,
                    revision_score=item.revision_score,
                    mistake_penalty=item.mistake_penalty,
                    misconceptions_json=list(item.misconceptions_json or []),
                    last_practiced_at=item.last_practiced_at,
                    explanation=explanation,
                )
            )
        return out
