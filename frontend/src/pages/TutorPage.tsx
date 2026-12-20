import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BookOpen,
  Bot,
  MessageSquarePlus,
  Send,
  ShieldCheck,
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
import type { Citation } from '../types/api'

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
    mutationFn: async () => {
      let sid = activeSessionId
      if (!sid) {
        const created = await api.tutor.createSession({
          title: question.slice(0, 50) || 'Study Session',
          difficulty_level: difficulty,
        })
        sid = created.id
        setActiveSessionId(sid)
      }
      return api.tutor.ask(sid, {
        question: question.trim(),
        difficulty_level: difficulty,
        step_by_step: stepByStep,
        include_examples: includeExamples,
        document_ids: selectedDocId ? [selectedDocId] : undefined,
      })
    },
    onSuccess: () => {
      setQuestion('')
      setErrorMsg(null)
      void queryClient.invalidateQueries({ queryKey: ['tutor-session', activeSessionId] })
      void queryClient.invalidateQueries({ queryKey: ['tutor-sessions'] })
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to ask tutor.'),
  })

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault()
    if (!question.trim() || askMutation.isPending) return
    askMutation.mutate()
  }

  return (
    <div className="grid gap-6 lg:grid-cols-4">
      {/* Sessions Sidebar */}
      <Card className="flex flex-col p-4 lg:col-span-1">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Study Sessions</h2>
          <Button size="sm" variant="outline" onClick={() => createSessionMutation.mutate()}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            New
          </Button>
        </div>

        <div className="space-y-1.5 overflow-y-auto">
          {loadingSessions ? (
            <Skeleton className="h-24" />
          ) : !sessions || sessions.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              Ask a question to start your first grounded tutoring session.
            </p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs cursor-pointer ${
                  activeSessionId === s.id
                    ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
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
                  className="text-slate-400 hover:text-red-500"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Main Chat Area */}
      <div className="flex flex-col space-y-4 lg:col-span-3">
        {/* Controls */}
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">Difficulty</label>
                <Select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
                  className="h-8 py-1 text-xs"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </Select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-500">Scope Document</label>
                <Select
                  value={selectedDocId}
                  onChange={(e) => setSelectedDocId(e.target.value)}
                  className="h-8 py-1 text-xs"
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

              <label className="mt-4 flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={stepByStep}
                  onChange={(e) => setStepByStep(e.target.checked)}
                />
                Step-by-step
              </label>
              <label className="mt-4 flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300">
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

        {/* Messages */}
        <Card className="flex min-h-[420px] flex-1 flex-col justify-between p-5">
          <div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
            {loadingDetail ? (
              <Skeleton className="h-40" />
            ) : !sessionDetail || sessionDetail.messages.length === 0 ? (
              <EmptyState
                icon={<Bot className="h-5 w-5" />}
                title="Local AI Tutor Ready"
                description="Ask questions about your uploaded notes, PDFs, or URLs. Answers cite verified chunks and admit when material is missing."
              />
            ) : (
              sessionDetail.messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 text-sm ${
                      msg.role === 'user'
                        ? 'bg-indigo-600 text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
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
                          <span className="text-[11px] text-slate-400">via {msg.model_used}</span>
                        )}
                      </div>
                    )}
                    <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>

                    {msg.citations_json && msg.citations_json.length > 0 && (
                      <div className="mt-3 border-t border-slate-200/80 pt-2.5 dark:border-slate-800">
                        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Verified Source Citations
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.citations_json.map((c, idx) => (
                            <button
                              key={`${c.chunk_id}-${idx}`}
                              type="button"
                              onClick={() => setSelectedCitation(c)}
                              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50 dark:border-indigo-900 dark:bg-slate-900 dark:text-indigo-300 cursor-pointer"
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
          </div>

          {selectedCitation && (
            <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs dark:border-indigo-900 dark:bg-indigo-950/30">
              <div className="mb-1 flex items-center justify-between font-semibold text-indigo-800 dark:text-indigo-300">
                <span>
                  Citation Excerpt: {selectedCitation.document_title} (Page{' '}
                  {selectedCitation.page_number ?? 1})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCitation(null)}
                  className="text-indigo-600 underline cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="text-slate-700 dark:text-slate-300">{selectedCitation.excerpt}</p>
            </div>
          )}

          <form onSubmit={handleSend} className="mt-4 flex gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Input
              placeholder="Ask your tutor a question grounded in your study materials..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <Button type="submit" disabled={!question.trim() || askMutation.isPending}>
              <Send className="h-4 w-4" />
              {askMutation.isPending ? 'Thinking...' : 'Ask'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  )
}
