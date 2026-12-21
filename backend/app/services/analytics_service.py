from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.orm import Session

from app.repositories.document_repository import DocumentRepository
from app.repositories.practice_repository import PracticeRepository
from app.repositories.revision_repository import RevisionRepository
from app.repositories.study_repository import StudyRepository
from app.repositories.syllabus_repository import SyllabusRepository
from app.schemas.analytics import (
    ActionableInsight,
    DailyActivityPoint,
    DashboardSummaryOut,
    ProgressAnalyticsOut,
)
from app.services.mastery_engine import MasteryEngineService
from app.services.revision_scheduler import RevisionSchedulerService


def _as_utc_date(dt: datetime) -> date:
    if dt.tzinfo is None:
        return dt.date()
    return dt.astimezone(UTC).date()


class AnalyticsService:
    """Computes dashboard insights and progress analytics strictly from stored activity."""

    def __init__(self, db: Session):
        self.db = db
        self.doc_repo = DocumentRepository(db)
        self.syllabus_repo = SyllabusRepository(db)
        self.practice_repo = PracticeRepository(db)
        self.revision_repo = RevisionRepository(db)
        self.study_repo = StudyRepository(db)
        self.mastery_engine = MasteryEngineService(db)
        self.revision_scheduler = RevisionSchedulerService(db)

    def _compute_streaks(self, active_dates: set[date]) -> tuple[int, int]:
        if not active_dates:
            return 0, 0
        today = datetime.now(UTC).date()
        # Current streak: allow today or yesterday as starting anchor
        current = 0
        cursor = today if today in active_dates else (today - timedelta(days=1))
        while cursor in active_dates:
            current += 1
            cursor -= timedelta(days=1)

        sorted_dates = sorted(active_dates)
        longest = 1
        run = 1
        for i in range(1, len(sorted_dates)):
            if (sorted_dates[i] - sorted_dates[i - 1]).days == 1:
                run += 1
                longest = max(longest, run)
            else:
                run = 1
        return current, longest

    def _build_weekly_activity(self, user_id: str) -> tuple[list[DailyActivityPoint], set[date]]:
        study_logs = self.study_repo.list_for_user(user_id, limit=500)
        practice_sessions = self.practice_repo.list_sessions(user_id, limit=200)
        revision_logs = self.revision_repo.list_logs_for_user(user_id, limit=500)

        minutes_by_day: dict[date, int] = defaultdict(int)
        q_count_by_day: dict[date, int] = defaultdict(int)
        marks_earned_by_day: dict[date, float] = defaultdict(float)
        marks_total_by_day: dict[date, float] = defaultdict(float)
        rev_by_day: dict[date, int] = defaultdict(int)
        active_dates: set[date] = set()

        for s in study_logs:
            d = _as_utc_date(s.started_at)
            minutes_by_day[d] += s.duration_minutes
            active_dates.add(d)

        for ps in practice_sessions:
            if ps.status == "submitted" and ps.submitted_at:
                d = _as_utc_date(ps.submitted_at)
                q_count_by_day[d] += ps.total_questions
                marks_earned_by_day[d] += ps.earned_marks or 0.0
                marks_total_by_day[d] += ps.total_marks or 0.0
                active_dates.add(d)

        for rl in revision_logs:
            d = _as_utc_date(rl.reviewed_at)
            rev_by_day[d] += 1
            active_dates.add(d)

        today = datetime.now(UTC).date()
        points: list[DailyActivityPoint] = []
        for offset in range(6, -1, -1):
            d = today - timedelta(days=offset)
            total_m = marks_total_by_day[d]
            acc = round((marks_earned_by_day[d] / total_m) * 100.0, 1) if total_m > 0 else 0.0
            points.append(
                DailyActivityPoint(
                    date=d.isoformat(),
                    study_minutes=minutes_by_day[d],
                    practice_questions=q_count_by_day[d],
                    accuracy_pct=acc,
                    revisions_completed=rev_by_day[d],
                )
            )
        return points, active_dates

    def get_dashboard(self, user_id: str) -> DashboardSummaryOut:
        docs = self.doc_repo.list_for_user(user_id, limit=50)
        nodes = self.syllabus_repo.list_for_user(user_id)
        masteries = self.mastery_engine.list_explainable(user_id)
        revisions = [
            self.revision_scheduler.to_out(r) for r in self.revision_repo.list_for_user(user_id)
        ]
        study_logs = self.study_repo.list_for_user(user_id, limit=500)
        weekly, active_dates = self._build_weekly_activity(user_id)
        current_streak, _ = self._compute_streaks(active_dates)

        total_minutes = sum(s.duration_minutes for s in study_logs)
        total_topics = len(nodes)
        topics_completed = sum(1 for n in nodes if n.is_completed)
        avg_mastery = sum(m.mastery_score for m in masteries) / len(masteries) if masteries else 0.0
        if total_topics > 0:
            syllabus_pct = (topics_completed / total_topics) * 100.0
            overall_progress = (
                round(0.5 * syllabus_pct + 0.5 * avg_mastery, 1)
                if masteries
                else round(syllabus_pct, 1)
            )
        else:
            overall_progress = round(avg_mastery, 1)

        attention = [
            m for m in masteries if m.status in ("weak", "misunderstood", "needs_revision")
        ]
        overdue = [r for r in revisions if r.bucket == "overdue"]
        due_today = [r for r in revisions if r.bucket == "today"]
        upcoming = [r for r in revisions if r.bucket in ("overdue", "today", "upcoming")][:5]

        recommended_practice = [
            {
                "topic_id": m.topic_id,
                "topic_name": m.topic_name,
                "mastery_score": m.mastery_score,
                "status": m.status,
                "recommended_difficulty": "easy" if m.mastery_score < 50 else "medium",
                "reason": (
                    f"Consecutive mistakes ({m.consecutive_mistakes}) detected"
                    if m.status == "misunderstood"
                    else f"Current mastery is {m.mastery_score}%"
                ),
            }
            for m in attention[:4]
        ]
        if not recommended_practice and nodes:
            for n in [x for x in nodes if not x.is_completed][:3]:
                recommended_practice.append(
                    {
                        "topic_id": n.id,
                        "topic_name": n.title,
                        "mastery_score": 0.0,
                        "status": "untested",
                        "recommended_difficulty": "medium",
                        "reason": "Not yet practiced from your syllabus",
                    }
                )

        insights: list[ActionableInsight] = []
        if not docs:
            insights.append(
                ActionableInsight(
                    id="upload-first-doc",
                    severity="action",
                    title="Upload your first study material",
                    description="Add PDFs, lecture notes, or a web article to build your personalized syllabus and local AI tutor.",
                    action_label="Upload Material",
                    action_route="/materials",
                )
            )
        if overdue:
            insights.append(
                ActionableInsight(
                    id="overdue-revisions",
                    severity="warning",
                    title=f"{len(overdue)} overdue revision{'s' if len(overdue) > 1 else ''}",
                    description=f"Review '{overdue[0].topic_name}' now to prevent memory decay.",
                    action_label="Start Revision",
                    action_route="/revision",
                )
            )
        if attention:
            weakest = attention[0]
            insights.append(
                ActionableInsight(
                    id="weak-topic-focus",
                    severity="warning" if weakest.status == "misunderstood" else "info",
                    title=f"Focus needed on {weakest.topic_name}",
                    description=f"Mastery is {weakest.mastery_score}% ({weakest.status.replace('_', ' ')}). A targeted practice set will strengthen recall.",
                    action_label="Practice Topic",
                    action_route="/practice",
                )
            )
        if docs and not nodes:
            insights.append(
                ActionableInsight(
                    id="generate-syllabus",
                    severity="action",
                    title="Generate your syllabus tree",
                    description=f"You have {len(docs)} uploaded document(s) ready to structure into chapters and topics.",
                    action_label="Build Syllabus",
                    action_route="/syllabus",
                )
            )
        if current_streak >= 3:
            insights.append(
                ActionableInsight(
                    id="streak-momentum",
                    severity="success",
                    title=f"{current_streak}-day learning streak active",
                    description="Consistent daily sessions compound long-term retention.",
                    action_label="View Progress",
                    action_route="/progress",
                )
            )

        return DashboardSummaryOut(
            total_study_minutes=total_minutes,
            overall_progress_pct=overall_progress,
            topics_completed=topics_completed,
            total_topics=total_topics,
            topics_requiring_attention=len(attention),
            current_streak_days=current_streak,
            upcoming_revisions_count=len(due_today)
            + len([r for r in revisions if r.bucket == "upcoming"]),
            overdue_revisions_count=len(overdue),
            documents_count=len(docs),
            recent_documents=[
                {
                    "id": d.id,
                    "title": d.title,
                    "source_type": d.source_type,
                    "status": d.status,
                    "word_count": d.word_count,
                    "chunk_count": d.chunk_count,
                    "created_at": d.created_at.isoformat(),
                }
                for d in docs[:5]
            ],
            upcoming_revisions=[r.model_dump(mode="json") for r in upcoming],
            recommended_practice=recommended_practice,
            weekly_activity=weekly,
            insights=insights,
        )

    def get_progress_analytics(self, user_id: str) -> ProgressAnalyticsOut:
        masteries = self.mastery_engine.list_explainable(user_id)
        weekly, active_dates = self._build_weekly_activity(user_id)
        current_streak, longest_streak = self._compute_streaks(active_dates)
        study_logs = self.study_repo.list_for_user(user_id, limit=500)
        sessions = [
            s
            for s in self.practice_repo.list_sessions(user_id, limit=50)
            if s.status == "submitted" and s.total_marks > 0
        ]
        revisions = [
            self.revision_scheduler.to_out(r) for r in self.revision_repo.list_for_user(user_id)
        ]

        accuracy_trend = [
            {
                "session_id": s.id,
                "topic": s.topic_name,
                "date": (s.submitted_at or s.created_at).strftime("%Y-%m-%d"),
                "accuracy_pct": round(((s.earned_marks or 0.0) / s.total_marks) * 100.0, 1),
                "difficulty": s.difficulty,
            }
            for s in reversed(sessions[:15])
        ]

        avg_acc = (
            round(sum(a["accuracy_pct"] for a in accuracy_trend) / len(accuracy_trend), 1)
            if accuracy_trend
            else 0.0
        )

        completed_revs = sum(1 for r in revisions if r.last_reviewed_at is not None)
        rev_rate = round((completed_revs / len(revisions)) * 100.0, 1) if revisions else 0.0

        weak_trends = [
            {
                "topic": m.topic_name,
                "mastery_score": m.mastery_score,
                "status": m.status,
                "consecutive_mistakes": m.consecutive_mistakes,
                "misconceptions": m.misconceptions_json,
            }
            for m in masteries
            if m.mastery_score < 70.0 or m.status in ("weak", "misunderstood", "needs_revision")
        ]

        return ProgressAnalyticsOut(
            topic_masteries=[m.model_dump(mode="json") for m in masteries],
            weekly_performance=weekly,
            accuracy_trend=accuracy_trend,
            weak_topic_trends=weak_trends,
            current_streak_days=current_streak,
            longest_streak_days=longest_streak,
            total_study_minutes=sum(s.duration_minutes for s in study_logs),
            revision_completion_rate_pct=rev_rate,
            total_practice_sessions=len(sessions),
            average_accuracy_pct=avg_acc,
        )
