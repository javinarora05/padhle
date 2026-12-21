import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ClipboardCheck, Sparkles, XCircle } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui'
import { api, ApiError } from '../services/api'
import type { PracticeQuestionEvaluated, PracticeSessionDetail } from '../types/api'
import { formatDateShort } from '../utils/format'

export function PracticePage() {
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()

  const [topicName, setTopicName] = useState(searchParams.get('topic') || '')
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium')
  const [questionType, setQuestionType] = useState('mixed')
  const [numQuestions, setNumQuestions] = useState(5)
  const [activeSession, setActiveSession] = useState<PracticeSessionDetail | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: pastSessions, isLoading: loadingHistory } = useQuery({
    queryKey: ['practice-sessions'],
    queryFn: api.practice.listSessions,
  })

  const { data: syllabus } = useQuery({
    queryKey: ['syllabus'],
    queryFn: api.syllabus.get,
  })

  const flatTopics: Array<{ id: string; title: string }> = []
  const flatten = (nodes: typeof syllabus) => {
    if (!nodes) return
    for (const n of nodes) {
      flatTopics.push({ id: n.id, title: n.title })
      flatten(n.children)
    }
  }
  flatten(syllabus)

  const generateMutation = useMutation({
    mutationFn: () => {
      const matched = flatTopics.find(
        (t) => t.title.toLowerCase() === topicName.trim().toLowerCase()
      )
      return api.practice.generate({
        topic_id: matched?.id || null,
        topic_name: topicName.trim(),
        difficulty,
        question_type: questionType,
        num_questions: numQuestions,
      })
    },
    onSuccess: (session) => {
      setActiveSession(session)
      setAnswers({})
      setErrorMsg(null)
      void queryClient.invalidateQueries({ queryKey: ['practice-sessions'] })
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Generation failed.'),
  })

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!activeSession) throw new Error('No active session')
      return api.practice.submit(activeSession.id, {
        answers: activeSession.questions.map((q) => ({
          question_id: q.id,
          answer: answers[q.id] || '',
        })),
        duration_minutes: Math.max(3, activeSession.total_questions * 2),
      })
    },
    onSuccess: (evaluated) => {
      setActiveSession(evaluated)
      setErrorMsg(null)
      void queryClient.invalidateQueries({ queryKey: ['practice-sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['mastery'] })
      void queryClient.invalidateQueries({ queryKey: ['analytics'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['revisions'] })
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Submission failed.'),
  })

  const openPastSession = async (id: string) => {
    const detail = await api.practice.getSession(id)
    setActiveSession(detail)
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
          Practice & AI Evaluation
        </h2>
        <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
          Generate custom questions from your study materials. Answers stay hidden until submission.
        </p>
      </div>

      {errorMsg && <AlertBanner variant="error" message={errorMsg} />}

      <Card className="bg-[#F5EFEA]/75 p-5 dark:bg-[#1C1A17]">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Topic (select syllabus topic or type custom)
            </label>
            <Input
              list="syllabus-topic-list"
              placeholder="e.g., Binary Search Trees"
              value={topicName}
              onChange={(e) => setTopicName(e.target.value)}
            />
            <datalist id="syllabus-topic-list">
              {flatTopics.map((t) => (
                <option key={t.id} value={t.title} />
              ))}
            </datalist>
          </div>

          <div>
            <label htmlFor="practice-difficulty" className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Difficulty
            </label>
            <Select
              id="practice-difficulty"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </Select>
          </div>

          <div>
            <label htmlFor="practice-qtype" className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Question Type
            </label>
            <Select id="practice-qtype" value={questionType} onChange={(e) => setQuestionType(e.target.value)}>
              <option value="mixed">Mixed</option>
              <option value="mcq">Multiple Choice</option>
              <option value="true_false">True / False</option>
              <option value="short_answer">Short Answer</option>
              <option value="long_answer">Long Answer</option>
              <option value="conceptual">Conceptual</option>
              <option value="application">Application-Based</option>
              <option value="coding">Coding</option>
            </Select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Questions (1–15)
            </label>
            <div className="flex gap-2">
              <Input
                type="number"
                min={1}
                max={15}
                value={numQuestions}
                onChange={(e) => setNumQuestions(Math.max(1, Math.min(15, Number(e.target.value) || 5)))}
              />
              <Button
                disabled={!topicName.trim() || generateMutation.isPending}
                onClick={() => generateMutation.mutate()}
                className="shrink-0"
              >
                <Sparkles className="h-4 w-4" />
                {generateMutation.isPending ? 'Building...' : 'Generate'}
              </Button>
            </div>
          </div>
        </div>
      </Card>

      {activeSession && (
        <Card className="p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#ECE5DE] pb-4 dark:border-[#2C2824]">
            <div>
              <h3 className="text-base font-bold text-[#161514] dark:text-[#F5F2EE]">
                {activeSession.topic_name}
              </h3>
              <p className="text-xs text-[#6E6A66] dark:text-[#A39D96]">
                {activeSession.difficulty.toUpperCase()} • {activeSession.total_questions} question(s) •{' '}
                {activeSession.total_marks} total marks
              </p>
            </div>
            {activeSession.status === 'submitted' ? (
              <Badge variant="indigo" className="px-3 py-1 text-sm">
                Score: {activeSession.earned_marks ?? 0} / {activeSession.total_marks}
              </Badge>
            ) : (
              <Badge variant="warning">Answers hidden until submission</Badge>
            )}
          </div>

          <div className="space-y-5">
            {activeSession.questions.map((q, idx) => {
              const evalQ = activeSession.status === 'submitted' ? (q as PracticeQuestionEvaluated) : null
              const currentAns = answers[q.id] ?? evalQ?.user_answer ?? ''

              return (
                <div
                  key={q.id}
                  className="rounded-3xl border border-[#ECE5DE] bg-[#FCFBF9] p-4 dark:border-[#2C2824] dark:bg-[#121110]"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-[#161514] px-2.5 py-0.5 text-xs font-bold text-white dark:bg-[#F5F2EE] dark:text-[#161514]">
                        Q{idx + 1}
                      </span>
                      <Badge variant="neutral">{q.question_type.replace('_', ' ')}</Badge>
                      <Badge variant="violet">{q.marks} marks</Badge>
                    </div>
                    {evalQ && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                        {evalQ.is_correct ? (
                          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" />
                            {evalQ.earned_marks}/{evalQ.marks}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400">
                            <XCircle className="h-4 w-4" />
                            {evalQ.earned_marks}/{evalQ.marks}
                          </span>
                        )}
                      </span>
                    )}
                  </div>

                  <p className="mb-3 text-sm font-medium text-[#161514] dark:text-[#F5F2EE]">
                    {q.question_text}
                  </p>

                  {q.options_json && q.options_json.length > 0 ? (
                    <div className="space-y-2">
                      {q.options_json.map((opt) => (
                        <label
                          key={opt}
                          className={`flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm cursor-pointer ${
                            currentAns === opt
                              ? 'border-[#161514] bg-[#D7CEFC]/45 dark:border-[#D7CEFC] dark:bg-[#332B59]'
                              : 'border-[#ECE5DE] bg-white hover:bg-[#F5EFEA]/60 dark:border-[#2C2824] dark:bg-[#1C1A17]'
                          }`}
                        >
                          <input
                            type="radio"
                            name={`q-${q.id}`}
                            disabled={activeSession.status === 'submitted'}
                            checked={currentAns === opt}
                            onChange={() => setAnswers((a) => ({ ...a, [q.id]: opt }))}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <Textarea
                      rows={4}
                      disabled={activeSession.status === 'submitted'}
                      placeholder="Write a concise, well-reasoned answer..."
                      value={currentAns}
                      onChange={(e) => setAnswers((a) => ({ ...a, [q.id]: e.target.value }))}
                    />
                  )}

                  {evalQ && (
                    <div className="mt-4 space-y-2 rounded-2xl bg-[#F5EFEA] p-4 text-xs dark:bg-[#1C1A17]">
                      <p>
                        <strong>Expected Answer: </strong>
                        {evalQ.expected_answer}
                      </p>
                      <p className="text-[#4C4844] dark:text-[#D8D2CA]">
                        <strong>Explanation: </strong>
                        {evalQ.explanation}
                      </p>
                      {evalQ.evaluation_json && (
                        <div className="grid gap-2 border-t border-[#E5DDD5] pt-2 dark:border-[#2C2824] sm:grid-cols-2">
                          <div>
                            <p className="font-semibold text-emerald-800 dark:text-emerald-400">
                              What was correct
                            </p>
                            <ul className="list-disc pl-4">
                              {(evalQ.evaluation_json.what_was_correct.length
                                ? evalQ.evaluation_json.what_was_correct
                                : ['—']
                              ).map((w, i) => (
                                <li key={i}>{w}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <p className="font-semibold text-amber-800 dark:text-amber-400">
                              Missing / Improvements
                            </p>
                            <ul className="list-disc pl-4">
                              {(evalQ.evaluation_json.what_was_missing.length
                                ? evalQ.evaluation_json.what_was_missing
                                : [evalQ.evaluation_json.suggested_improvements]
                              ).map((w, i) => (
                                <li key={i}>{w}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {activeSession.status === 'in_progress' && (
            <div className="mt-5 flex justify-end">
              <Button
                size="lg"
                disabled={submitMutation.isPending}
                onClick={() => submitMutation.mutate()}
              >
                <ClipboardCheck className="h-4 w-4" />
                {submitMutation.isPending ? 'Evaluating Answers...' : 'Submit & Evaluate'}
              </Button>
            </div>
          )}
        </Card>
      )}

      <Card className="p-5">
        <h3 className="mb-3 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
          Recent Practice Sessions
        </h3>
        {loadingHistory ? (
          <Skeleton className="h-20" />
        ) : !pastSessions || pastSessions.length === 0 ? (
          <EmptyState
            icon={<ClipboardCheck className="h-5 w-5" />}
            title="No practice sessions yet"
            description="Select a topic above and generate your first adaptive practice test."
          />
        ) : (
          <div className="divide-y divide-[#EFE8E1] dark:divide-[#2C2824]">
            {pastSessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium text-[#161514] dark:text-[#F5F2EE]">{s.topic_name}</p>
                  <p className="text-xs text-[#6E6A66]">
                    {s.difficulty} • {s.total_questions} questions • {formatDateShort(s.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Badge variant={s.status === 'submitted' ? 'success' : 'warning'}>
                    {s.status === 'submitted'
                      ? `${s.earned_marks ?? 0}/${s.total_marks}`
                      : 'In Progress'}
                  </Badge>
                  <Button size="sm" variant="secondary" onClick={() => void openPastSession(s.id)}>
                    Open
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
