import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, HelpCircle } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertBanner, Badge, Button, Card, EmptyState, Modal, Skeleton } from '../components/ui'
import { api } from '../services/api'
import type { MasteryBreakdown } from '../types/api'
import { formatDuration } from '../utils/format'

export function ProgressPage() {
  const [inspectTopic, setInspectTopic] = useState<MasteryBreakdown | null>(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['analytics'],
    queryFn: api.progress.analytics,
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-28" />
        <Skeleton className="h-72" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <AlertBanner
        variant="error"
        title="Unable to load progress analytics"
        message={error instanceof Error ? error.message : 'Unexpected error'}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Progress & Knowledge Gap Analytics
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Explainable mastery scores and trends computed from your real study, practice, and revision records.
        </p>
      </div>

      {/* Top Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Average Accuracy</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {data.average_accuracy_pct}%
          </p>
          <p className="text-xs text-slate-500">{data.total_practice_sessions} submitted session(s)</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Learning Streak</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {data.current_streak_days} days
          </p>
          <p className="text-xs text-slate-500">Longest: {data.longest_streak_days} days</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Study Time</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {formatDuration(data.total_study_minutes)}
          </p>
          <p className="text-xs text-slate-500">Tracked across all activities</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Revision Completion</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            {data.revision_completion_rate_pct}%
          </p>
          <p className="text-xs text-slate-500">Spaced repetition adherence</p>
        </Card>
      </div>

      {data.topic_masteries.length === 0 ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" />}
          title="No mastery metrics recorded yet"
          description="Submit a practice test or complete a spaced-repetition review to unlock topic mastery analytics."
        />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                Topic-Wise Mastery
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topic_masteries}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="topic_name" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="mastery_score" name="Mastery %" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                Accuracy Trend Across Sessions
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.accuracy_trend}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="topic" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={12} />
                    <Tooltip />
                    <Line
                      type="monotone"
                      dataKey="accuracy_pct"
                      name="Accuracy %"
                      stroke="#7c3aed"
                      strokeWidth={2.5}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Explainable Topic Mastery Table */}
          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
              Explainable Topic Breakdown
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.topic_masteries.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {m.topic_name}
                      </span>
                      <Badge
                        variant={
                          m.status === 'strong'
                            ? 'success'
                            : m.status === 'moderate'
                              ? 'indigo'
                              : m.status === 'misunderstood'
                                ? 'danger'
                                : 'warning'
                        }
                      >
                        {m.status.replace('_', ' ')}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{m.explanation}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold text-slate-900 dark:text-white">
                      {m.mastery_score}%
                    </span>
                    <Button size="sm" variant="outline" onClick={() => setInspectTopic(m)}>
                      <HelpCircle className="h-3.5 w-3.5" />
                      Formula
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}

      <Modal
        open={Boolean(inspectTopic)}
        onClose={() => setInspectTopic(null)}
        title={inspectTopic ? `Mastery Formula — ${inspectTopic.topic_name}` : ''}
      >
        {inspectTopic && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950">
              <div>Practice Accuracy (40%): <strong>{inspectTopic.practice_accuracy_score}</strong></div>
              <div>Answer Quality (25%): <strong>{inspectTopic.evaluation_quality_score}</strong></div>
              <div>Difficulty Weighted (15%): <strong>{inspectTopic.difficulty_weighted_score}</strong></div>
              <div>Recency Decay (10%): <strong>{inspectTopic.recency_score}</strong></div>
              <div>Revision Recall (10%): <strong>{inspectTopic.revision_score}</strong></div>
              <div className="text-red-600">Mistake Penalty: <strong>-{inspectTopic.mistake_penalty}</strong></div>
            </div>
            {inspectTopic.misconceptions_json.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-amber-700 dark:text-amber-400">
                  Detected Misconceptions:
                </p>
                <ul className="list-disc space-y-1 pl-4 text-slate-600 dark:text-slate-300">
                  {inspectTopic.misconceptions_json.map((mc, i) => (
                    <li key={i}>{mc}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}
