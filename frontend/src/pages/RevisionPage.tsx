import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CheckCircle2, Plus } from 'lucide-react'
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
} from '../components/ui'
import { api, ApiError } from '../services/api'
import type { RevisionItem } from '../types/api'
import { formatDateShort } from '../utils/format'

const RECALL_OPTIONS = [
  { score: 1, label: 'Forgot', desc: 'Reset to 1 day' },
  { score: 3, label: 'Hard', desc: 'Recalled with effort' },
  { score: 4, label: 'Good', desc: 'Solid recall' },
  { score: 5, label: 'Easy', desc: 'Instant recall' },
]

export function RevisionPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'all' | 'overdue' | 'today' | 'upcoming' | 'completed'>('all')
  const [newTopic, setNewTopic] = useState('')
  const [reviewTarget, setReviewTarget] = useState<RevisionItem | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const { data: items, isLoading } = useQuery({
    queryKey: ['revisions'],
    queryFn: api.revision.list,
  })

  const { data: logs } = useQuery({
    queryKey: ['revision-logs'],
    queryFn: api.revision.logs,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['revisions'] })
    void queryClient.invalidateQueries({ queryKey: ['revision-logs'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    void queryClient.invalidateQueries({ queryKey: ['analytics'] })
  }

  const scheduleMutation = useMutation({
    mutationFn: () => api.revision.schedule({ topic_name: newTopic.trim() }),
    onSuccess: () => {
      setNewTopic('')
      setErrorMsg(null)
      refresh()
    },
    onError: (err) => setErrorMsg(err instanceof ApiError ? err.message : 'Failed to schedule.'),
  })

  const reviewMutation = useMutation({
    mutationFn: ({ id, quality }: { id: string; quality: number }) =>
      api.revision.review(id, { recall_quality: quality, duration_minutes: 10 }),
    onSuccess: () => {
      setReviewTarget(null)
      refresh()
    },
  })

  const filtered = (items || []).filter((i) => (tab === 'all' ? true : i.bucket === tab))

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Intelligent Revision Scheduler
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Deterministic SM-2 spaced repetition intervals calibrated by recall quality and mastery.
          </p>
        </div>

        <div className="flex gap-2">
          <Input
            placeholder="Schedule topic (e.g., Red-Black Trees)"
            value={newTopic}
            onChange={(e) => setNewTopic(e.target.value)}
            className="w-64"
          />
          <Button
            disabled={!newTopic.trim() || scheduleMutation.isPending}
            onClick={() => scheduleMutation.mutate()}
          >
            <Plus className="h-4 w-4" />
            Schedule
          </Button>
        </div>
      </div>

      {errorMsg && <AlertBanner variant="error" message={errorMsg} />}

      {/* Bucket Tabs */}
      <div className="flex flex-wrap gap-2">
        {(['all', 'overdue', 'today', 'upcoming', 'completed'] as const).map((b) => {
          const count =
            b === 'all' ? items?.length ?? 0 : (items || []).filter((i) => i.bucket === b).length
          return (
            <Button
              key={b}
              size="sm"
              variant={tab === b ? 'primary' : 'outline'}
              onClick={() => setTab(b)}
            >
              {b.charAt(0).toUpperCase() + b.slice(1)} ({count})
            </Button>
          )
        })}
      </div>

      <Card className="p-5">
        {isLoading ? (
          <Skeleton className="h-32" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<CalendarClock className="h-5 w-5" />}
            title="No revisions in this queue"
            description="Schedule a topic above or finish a practice session to automatically queue spaced repetition."
          />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {item.topic_name}
                    </span>
                    <Badge
                      variant={
                        item.bucket === 'overdue'
                          ? 'danger'
                          : item.bucket === 'today'
                            ? 'warning'
                            : item.bucket === 'completed'
                              ? 'success'
                              : 'indigo'
                      }
                    >
                      {item.bucket}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Next review: {formatDateShort(item.next_review_at)} • Interval: {item.interval_days}d •
                    Ease factor: {item.ease_factor} • Reps: {item.repetition_count}
                  </p>
                </div>

                <Button size="sm" onClick={() => setReviewTarget(item)}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Log Recall Review
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Recent Revision Logs */}
      {logs && logs.length > 0 && (
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Completed Revision History
          </h3>
          <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
            {logs.slice(0, 10).map((l) => (
              <div key={l.id} className="flex items-center justify-between py-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {l.topic_name}
                </span>
                <span className="text-slate-500">
                  Recall {l.recall_quality}/5 • Interval {l.previous_interval_days}d → {l.new_interval_days}d •{' '}
                  {formatDateShort(l.reviewed_at)}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={reviewTarget ? `Active Recall — ${reviewTarget.topic_name}` : ''}
      >
        {reviewTarget && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Try explaining the core definitions, mechanisms, and edge cases of{' '}
              <strong>{reviewTarget.topic_name}</strong> from memory, then rate your recall:
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {RECALL_OPTIONS.map((opt) => (
                <button
                  key={opt.score}
                  type="button"
                  disabled={reviewMutation.isPending}
                  onClick={() =>
                    reviewMutation.mutate({ id: reviewTarget.id, quality: opt.score })
                  }
                  className="rounded-xl border border-slate-200 p-3 text-left hover:border-indigo-500 hover:bg-indigo-50/50 dark:border-slate-700 dark:hover:bg-indigo-950/30 cursor-pointer"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {opt.score} — {opt.label}
                  </p>
                  <p className="text-xs text-slate-500">{opt.desc}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
