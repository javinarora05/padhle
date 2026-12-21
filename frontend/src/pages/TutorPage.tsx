import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen,
  Bot,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react'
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
} from '../components/ui'
import { api, ApiError } from '../services/api'
import type { ChatMessage, Citation } from '../types/api'

/** The exchange currently streaming in, rendered before it's persisted in the session query. */
interface PendingExchange {
  question: string
  userMessage: ChatMessage | null
  text: string
}

export function TutorPage() {
  const [searchParams] = useSearchParams()
  const initialTopic = searchParams.get('topic') || ''
  const queryClient = useQueryClient()

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [question, setQuestion] = useState(
    initialTopic ? `Explain ${initialTopic} from my study materials.` : ''
  )
  const [difficulty, setDifficulty] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate')
  const [stepByStep, setStepByStep] = useState(true)
  const [includeExamples, setIncludeExamples] = useState(true)
  const [selectedDocId, setSelectedDocId] = useState<string>('')
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingExchange | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Stop any in-flight stream when leaving the page.
  useEffect(() => () => abortRef.current?.abort(), [])

  const { data: sessions, isLoading: loadingSessions } = useQuery({
    queryKey: ['tutor-sessions'],
    queryFn: api.tutor.listSessions,
  })

  const activeSessionId = selectedSessionId ?? sessions?.[0]?.id ?? null
  const setActiveSessionId = setSelectedSessionId

  const { data: docs } = useQuery({
    queryKey: ['documents'],
    queryFn: api.documents.list,
  })

  const { data: sessionDetail, isLoading: loadingDetail } = useQuery({
    queryKey: ['tutor-session', activeSessionId],
    queryFn: () => api.tutor.getSession(activeSessionId!),
    enabled: Boolean(activeSessionId),
  })

  const createSessionMutation = useMutation({
    mutationFn: () =>
      api.tutor.createSession({
        title: initialTopic ? `Study: ${initialTopic}` : 'New Study Session',
        difficulty_level: difficulty,
      }),
    onSuccess: (s) => {
      setActiveSessionId(s.id)
      void queryClient.invalidateQueries({ queryKey: ['tutor-sessions'] })
    },
  })

  const deleteSessionMutation = useMutation({
    mutationFn: (id: string) => api.tutor.deleteSession(id),
    onSuccess: (_data, deletedId) => {
      if (activeSessionId === deletedId) setActiveSessionId(null)
      void queryClient.invalidateQueries({ queryKey: ['tutor-sessions'] })
    },
  })

  const askMutation = useMutation({
    mutationFn: async (asked: string) => {
      const controller = new AbortController()
      abortRef.current = controller
      setErrorMsg(null)
      setPending({ question: asked, userMessage: null, text: '' })

      let sid = activeSessionId
      if (!sid) {
        const created = await api.tutor.createSession({
          title: asked.slice(0, 50) || 'Study Session',
          difficulty_level: difficulty,
        })
        sid = created.id
        setActiveSessionId(sid)
      }
      try {
        await api.tutor.askStream(
          sid,
          {
            question: asked,
            difficulty_level: difficulty,
            step_by_step: stepByStep,
            include_examples: includeExamples,
            document_ids: selectedDocId ? [selectedDocId] : undefined,
          },
          {
            onUserMessage: (m) => setPending((p) => (p ? { ...p, userMessage: m } : p)),
            onDelta: (t) => setPending((p) => (p ? { ...p, text: p.text + t } : p)),
          },
          controller.signal
        )
      } finally {
        // Swap the streamed bubble for the persisted messages without a flicker.
        await queryClient.invalidateQueries({ queryKey: ['tutor-session', sid] })
        setPending(null)
        if (abortRef.current === controller) abortRef.current = null
      }
    },
    onSuccess: () => {
      setQuestion('')
      void queryClient.invalidateQueries({ queryKey: ['tutor-sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (err) => {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Answer stopped. You can ask again or rephrase your question.')
        return
      }
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to ask tutor.')
    },
  })

  const isStreaming = askMutation.isPending

  // Keep the newest text in view while it streams in.
  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [pending?.text, pending?.userMessage, sessionDetail?.messages.length])

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    const asked = question.trim()
    if (!asked || isStreaming) return
    askMutation.mutate(asked)
  }

  return (
    <div className="grid gap-6 lg:grid-cols-4">
      <Card className="flex flex-col bg-[#F5EFEA] p-4 dark:bg-[#1C1A17] lg:col-span-1">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">Study Sessions</h2>
          <Button size="sm" variant="outline" onClick={() => createSessionMutation.mutate()}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New
          </Button>
        </div>

        <div className="space-y-1.5 overflow-y-auto">
          {loadingSessions ? (
            <Skeleton className="h-24" />
          ) : !sessions || sessions.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#6E6A66]">
              Ask a question to start your first grounded tutoring session.
            </p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-xs cursor-pointer ${
                  activeSessionId === s.id
                    ? 'bg-[#161514] font-semibold text-white dark:bg-[#F5F2EE] dark:text-[#161514]'
                    : 'bg-white/75 text-[#4C4844] hover:bg-white dark:bg-[#24211D] dark:text-[#D8D2CA]'
                }`}
                onClick={() => setActiveSessionId(s.id)}
              >
                <span className="truncate">{s.title}</span>
                <button
                  type="button"
                  aria-label="Delete session"
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteSessionMutation.mutate(s.id)
                  }}
                  className="opacity-70 hover:text-[#D94854]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </Card>

      <div className="flex flex-col space-y-4 lg:col-span-3">
        <Card className="bg-[#F5EFEA]/70 p-4 dark:bg-[#1C1A17]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6A66]">Difficulty</label>
                <Select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                  className="h-9 py-1 text-xs"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#6E6A66]">Scope Document</label>
                <Select
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="h-9 py-1 text-xs"
                >
                  <option value="">All My Materials</option>
                  {(docs || [])
                    .filter((d) => d.status === 'completed')
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.title}
                      </option>
                    ))}
                </Select>
              </div>

              <label className="mt-4 flex items-center gap-1.5 text-xs text-[#4C4844] dark:text-[#D8D2CA]">
                <input
                  type="checkbox"
                  checked={stepByStep}
                  onChange={(e) => setStepByStep(e.target.checked)}
                />
                Step-by-step
              </label>
              <label className="mt-4 flex items-center gap-1.5 text-xs text-[#4C4844] dark:text-[#D8D2CA]">
                <input
                  type="checkbox"
                  checked={includeExamples}
                  onChange={(e) => setIncludeExamples(e.target.checked)}
                />
                Examples
              </label>
            </div>

            <Badge variant="success">
              <ShieldCheck className="mr-1 h-3 w-3" />
              RAG Grounded & Prompt-Injection Hardened
            </Badge>
          </div>
        </Card>

        {errorMsg && <AlertBanner variant="error" message={errorMsg} />}

        <Card className="flex min-h-[420px] flex-1 flex-col justify-between p-5">
          <div ref={scrollRef} className="max-h-[55vh] space-y-4 overflow-y-auto pr-1" aria-live="polite">
            {loadingDetail && !pending ? (
              <Skeleton className="h-40" />
            ) : (!sessionDetail || sessionDetail.messages.length === 0) && !pending ? (
              <EmptyState
                icon={<Bot className="h-5 w-5" />}
                title="Local AI Tutor Ready"
                description="Ask questions about your uploaded notes, PDFs, or URLs. Answers cite verified chunks and admit when material is missing."
              />
            ) : (
              (sessionDetail?.messages ?? []).map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-3xl rounded-3xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-[#161514] text-white dark:bg-[#F5F2EE] dark:text-[#161514]'
                        : 'border border-[#ECE5DE] bg-[#F5EFEA]/70 text-[#161514] dark:border-[#2C2824] dark:bg-[#121110] dark:text-[#F5F2EE]'
                    }`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            msg.grounding_status === 'source_grounded'
                              ? 'success'
                              : msg.grounding_status === 'insufficient_material'
                                ? 'warning'
                                : 'violet'
                          }
                        >
                          {(msg.grounding_status || 'grounded').replace(/_/g, ' ')}
                        </Badge>
                        {msg.model_used && (
                          <span className="text-[11px] text-[#6E6A66]">via {msg.model_used}</span>
                        )}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                    {msg.citations_json && msg.citations_json.length > 0 && (
                      <div className="mt-3 border-t border-[#E5DDD5] pt-2.5 dark:border-[#2C2824]">
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A66]">
                          Verified Source Citations
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.citations_json.map((c, idx) => (
                            <button
                              key={`${c.chunk_id}-${idx}`}
                              type="button"
                              onClick={() => setSelectedCitation(c)}
                              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[11px] font-medium text-[#161514] shadow-xs hover:bg-[#D7CEFC]/50 dark:bg-[#24211D] dark:text-[#F5F2EE] cursor-pointer"
                            >
                              <BookOpen className="h-3 w-3" />
                              {c.document_title} (p.{c.page_number ?? 1}) •{' '}
                              {Math.round(c.similarity * 100)}%
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
            {pending && (
              <>
                {!sessionDetail?.messages.some((m) => m.id === pending.userMessage?.id) && (
                  <div className="flex flex-col items-end">
                    <div className="max-w-3xl rounded-3xl bg-[#161514] px-4 py-3 text-sm text-white dark:bg-[#F5F2EE] dark:text-[#161514]">
                      <div className="whitespace-pre-wrap leading-relaxed">
                        {pending.userMessage?.content ?? pending.question}
                      </div>
                    </div>
                  </div>
                )}
                <div className="flex flex-col items-start" data-testid="tutor-streaming">
                  <div className="max-w-3xl rounded-3xl border border-[#ECE5DE] bg-[#F5EFEA]/70 px-4 py-3 text-sm text-[#161514] dark:border-[#2C2824] dark:bg-[#121110] dark:text-[#F5F2EE]">
                    {pending.text ? (
                      <div className="whitespace-pre-wrap leading-relaxed">
                        {pending.text}
                        <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-[#6E6A66] align-text-bottom" />
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 py-1" aria-label="Tutor is thinking">
                        <span className="h-2 w-2 animate-bounce rounded-full bg-[#6E6A66] [animation-delay:-0.3s]" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-[#6E6A66] [animation-delay:-0.15s]" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-[#6E6A66]" />
                        <span className="ml-2 text-xs text-[#6E6A66]">Searching your materials...</span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {selectedCitation && (
            <div className="mt-4 rounded-2xl border border-[#D7CEFC] bg-[#D7CEFC]/30 p-3.5 text-xs dark:border-[#3E356B] dark:bg-[#241F3D]">
              <div className="mb-1 flex items-center justify-between font-semibold text-[#221A4A] dark:text-[#E7E2FF]">
                <span>
                  Citation Excerpt: {selectedCitation.document_title} (Page{' '}
                  {selectedCitation.page_number ?? 1})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCitation(null)}
                  className="underline cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-[#4C4844] dark:text-[#D8D2CA]">{selectedCitation.excerpt}</p>
            </div>
          )}

          <form onSubmit={handleSend} className="mt-4 flex gap-2 border-t border-[#ECE5DE] pt-4 dark:border-[#2C2824]">
            <Input
              placeholder="Ask your tutor a question grounded in your study materials..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              disabled={isStreaming}
              aria-label="Your question"
            />
            {isStreaming ? (
              <Button type="button" variant="outline" onClick={() => abortRef.current?.abort()}>
                <Square className="h-4 w-4" />
                Stop
              </Button>
            ) : (
              <Button type="submit" disabled={!question.trim()}>
                <Send className="h-4 w-4" />
                Ask
              </Button>
            )}
          </form>
        </Card>
      </div>
    </div>
  )
}
