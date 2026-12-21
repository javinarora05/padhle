import re
from typing import Any

from pydantic import BaseModel, Field

from app.core.logging import get_logger
from app.models.practice import PracticeQuestion
from app.services.llm_provider import LLMUnavailableError, get_llm_provider

logger = get_logger(__name__)

STOPWORDS = {
    "about",
    "after",
    "again",
    "against",
    "because",
    "before",
    "being",
    "between",
    "could",
    "during",
    "every",
    "first",
    "found",
    "great",
    "having",
    "however",
    "other",
    "should",
    "since",
    "small",
    "something",
    "state",
    "still",
    "study",
    "their",
    "there",
    "these",
    "thing",
    "think",
    "those",
    "through",
    "under",
    "using",
    "where",
    "which",
    "while",
    "whose",
    "within",
    "without",
    "would",
}


class SubjectiveEvaluationSchema(BaseModel):
    score_ratio: float = Field(
        ge=0.0, le=1.0, description="Overall fractional score from 0.0 to 1.0"
    )
    conceptual_correctness: int = Field(
        ge=0, le=100, description="Percentage score from 0 to 100 (e.g., 85)"
    )
    completeness: int = Field(ge=0, le=100, description="Percentage score from 0 to 100 (e.g., 75)")
    terminology: int = Field(ge=0, le=100, description="Percentage score from 0 to 100 (e.g., 80)")
    logical_reasoning: int = Field(
        ge=0, le=100, description="Percentage score from 0 to 100 (e.g., 90)"
    )
    what_was_correct: list[str] = Field(default_factory=list)
    what_was_missing: list[str] = Field(default_factory=list)
    what_was_incorrect: list[str] = Field(default_factory=list)
    misconceptions: list[str] = Field(default_factory=list)
    suggested_improvements: str = ""
    recommended_next_topic: str = ""


class AnswerEvaluatorService:
    """Evaluates objective answers deterministically and subjective answers via rubric."""

    @staticmethod
    def _normalize(text: str) -> str:
        return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9\s]", "", text.lower())).strip()

    @staticmethod
    def _extract_key_terms(text: str) -> set[str]:
        words = re.findall(r"[a-zA-Z][a-zA-Z0-9_-]{3,}", text.lower())
        return {w for w in words if w not in STOPWORDS}

    def _evaluate_objective(
        self,
        question: PracticeQuestion,
        user_answer: str,
    ) -> tuple[bool, float, dict[str, Any]]:
        norm_user = self._normalize(user_answer)
        norm_expected = self._normalize(question.expected_answer)
        is_correct = bool(norm_user) and (norm_user == norm_expected)

        # Handle MCQ option index/letter match (e.g. "A" when option[0] == expected_answer)
        if not is_correct and question.options_json and len(norm_user) == 1:
            idx = ord(norm_user) - ord("a")
            if 0 <= idx < len(question.options_json):
                is_correct = self._normalize(question.options_json[idx]) == norm_expected

        earned = question.marks if is_correct else 0.0
        feedback = {
            "score": earned,
            "max_marks": question.marks,
            "conceptual_correctness": 100 if is_correct else 0,
            "completeness": 100 if is_correct else 0,
            "terminology": 100 if is_correct else 0,
            "logical_reasoning": 100 if is_correct else 0,
            "what_was_correct": ["Selected the accurate option."] if is_correct else [],
            "what_was_missing": []
            if is_correct
            else [f"Expected answer: {question.expected_answer}"],
            "what_was_incorrect": []
            if is_correct
            else [f"Your selection ('{user_answer or 'blank'}') does not match the source answer."],
            "misconceptions": []
            if is_correct
            else [f"Review core concept in {question.topic_name}"],
            "suggested_improvements": (
                "Great accuracy. Keep reinforcing this concept during spaced revision."
                if is_correct
                else f"Re-read the cited material for {question.topic_name}: {question.explanation}"
            ),
            "recommended_next_topic": question.topic_name,
        }
        return is_correct, earned, feedback

    def _deterministic_subjective_eval(
        self,
        question: PracticeQuestion,
        user_answer: str,
    ) -> tuple[bool, float, dict[str, Any]]:
        if not user_answer.strip():
            return (
                False,
                0.0,
                {
                    "score": 0.0,
                    "max_marks": question.marks,
                    "conceptual_correctness": 0,
                    "completeness": 0,
                    "terminology": 0,
                    "logical_reasoning": 0,
                    "what_was_correct": [],
                    "what_was_missing": ["No answer was submitted."],
                    "what_was_incorrect": [],
                    "misconceptions": [f"Unattempted concept in {question.topic_name}"],
                    "suggested_improvements": "Write a concise explanation covering key definitions and reasoning.",
                    "recommended_next_topic": question.topic_name,
                },
            )

        expected_terms = self._extract_key_terms(question.expected_answer)
        answer_terms = self._extract_key_terms(user_answer)
        matched = sorted(expected_terms & answer_terms)
        missing = sorted(expected_terms - answer_terms)

        coverage = len(matched) / max(1, len(expected_terms))
        # Anti-fluff penalty: long answers with low unique concept density do not get boosted
        word_count = len(user_answer.split())
        concept_density = len(matched) / max(1, word_count / 8)
        if word_count > 120 and coverage < 0.25:
            coverage *= 0.75

        ratio = min(1.0, max(0.0, 0.75 * coverage + 0.25 * min(1.0, concept_density)))
        earned = round(question.marks * ratio, 2)
        is_correct = ratio >= 0.6

        pct = int(round(ratio * 100))
        feedback = {
            "score": earned,
            "max_marks": question.marks,
            "conceptual_correctness": pct,
            "completeness": int(round(coverage * 100)),
            "terminology": int(round(min(100, len(matched) * 20))),
            "logical_reasoning": min(
                100, pct + (10 if word_count >= 12 and coverage >= 0.4 else 0)
            ),
            "what_was_correct": (
                [f"Accurately used key concepts: {', '.join(matched[:6])}"] if matched else []
            ),
            "what_was_missing": (
                [f"Missing important terms/ideas: {', '.join(missing[:6])}"] if missing else []
            ),
            "what_was_incorrect": (
                ["Answer appears off-topic or mostly filler without core concepts."]
                if coverage < 0.2
                else []
            ),
            "misconceptions": (
                [f"Gaps in core terminology for {question.topic_name}"] if coverage < 0.4 else []
            ),
            "suggested_improvements": (
                f"Compare your response with the reference explanation: {question.explanation}"
            ),
            "recommended_next_topic": question.topic_name,
        }
        return is_correct, earned, feedback

    async def evaluate_question(
        self,
        question: PracticeQuestion,
        user_answer: str,
        model: str | None = None,
    ) -> tuple[bool, float, dict[str, Any]]:
        if question.question_type in ("mcq", "true_false"):
            return self._evaluate_objective(question, user_answer)

        if not user_answer.strip() or len(user_answer.strip()) < 4:
            return self._deterministic_subjective_eval(question, user_answer)

        system_prompt = (
            "You are a rigorous academic grader for Padhle-Beta.\n"
            "Evaluate the student's subjective answer strictly against the expected answer.\n"
            "ANTI-FLUFF RULE: Never award extra marks for length, repetition, or vague filler. "
            "If an answer is long but misses core concepts or contains errors, score it low.\n"
            "Assess conceptual correctness, completeness, relevant terminology, logical reasoning, "
            "missing points, and specific misconceptions."
        )
        prompt = (
            f"Topic: {question.topic_name}\n"
            f"Question ({question.question_type}, {question.marks} marks): {question.question_text}\n"
            f"Expected Answer: {question.expected_answer}\n"
            f"Reference Explanation: {question.explanation}\n\n"
            f"Student Answer: {user_answer}\n\n"
            "Return structured evaluation JSON."
        )

        provider = get_llm_provider()
        try:
            res, _ = await provider.generate_structured(
                prompt=prompt,
                schema=SubjectiveEvaluationSchema,
                system_prompt=system_prompt,
                model=model,
                temperature=0.1,
            )
            # Deterministic anti-fluff sanity cap: if zero expected keywords appear in a long rant, cap ratio
            expected_terms = self._extract_key_terms(question.expected_answer)
            answer_terms = self._extract_key_terms(user_answer)
            matched = sorted(expected_terms & answer_terms)
            missing = sorted(expected_terms - answer_terms)
            ratio = res.score_ratio
            if expected_terms and not matched and len(user_answer.split()) > 30:
                ratio = min(ratio, 0.35)

            earned = round(question.marks * ratio, 2)
            is_correct = ratio >= 0.6
            pct = int(round(ratio * 100))

            # Normalize small-model sub-scores (e.g., 0/1 flags instead of 0-100 percentages)
            def _norm_pct(val: int) -> int:
                if val <= 1 and pct >= 15:
                    return pct if val == 1 else max(0, pct - 10)
                return max(0, min(100, val))

            what_correct = list(res.what_was_correct)
            if not what_correct and matched and ratio >= 0.4:
                what_correct = [f"Accurately referenced concepts: {', '.join(matched[:5])}"]

            what_missing = list(res.what_was_missing)
            if not what_missing and missing and ratio < 0.9:
                what_missing = [f"Missing expected concepts/terms: {', '.join(missing[:5])}"]

            what_incorrect = list(res.what_was_incorrect)
            if not what_incorrect and ratio < 0.4:
                what_incorrect = [
                    "Core concepts from the expected answer are missing or inaccurate."
                ]

            misconceptions = list(res.misconceptions)
            if not misconceptions and ratio < 0.45:
                misconceptions = [f"Review core mechanics of {question.topic_name}"]

            feedback = {
                "score": earned,
                "max_marks": question.marks,
                "conceptual_correctness": _norm_pct(res.conceptual_correctness),
                "completeness": _norm_pct(res.completeness),
                "terminology": _norm_pct(res.terminology),
                "logical_reasoning": _norm_pct(res.logical_reasoning),
                "what_was_correct": what_correct,
                "what_was_missing": what_missing,
                "what_was_incorrect": what_incorrect,
                "misconceptions": misconceptions,
                "suggested_improvements": (
                    res.suggested_improvements
                    or f"Compare your answer with: {question.explanation}"
                ),
                "recommended_next_topic": res.recommended_next_topic or question.topic_name,
            }
            return is_correct, earned, feedback
        except (LLMUnavailableError, ValueError) as exc:
            logger.info("Using deterministic rubric evaluation fallback: %s", exc)
            return self._deterministic_subjective_eval(question, user_answer)
