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

  const statCards = [
    {
      label: 'Average Accuracy',
      val: `${data.average_accuracy_pct}%`,
      sub: `${data.total_practice_sessions} submitted session(s)`,
      bg: 'bg-[#F4C9CE] dark:bg-[#4B272D]',
    },
    {
      label: 'Learning Streak',
      val: `${data.current_streak_days} days`,
      sub: `Longest: ${data.longest_streak_days} days`,
      bg: 'bg-[#F7D7BA] dark:bg-[#4D341F]',
    },
    {
      label: 'Total Study Time',
      val: formatDuration(data.total_study_minutes),
      sub: 'Tracked across all activities',
      bg: 'bg-[#D7CEFC] dark:bg-[#332B59]',
    },
    {
      label: 'Revision Completion',
      val: `${data.revision_completion_rate_pct}%`,
      sub: 'Spaced repetition adherence',
      bg: 'bg-[#C4F1DF] dark:bg-[#194534]',
    },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
          Progress & Knowledge Gap Analytics
        </h2>
        <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
          Explainable mastery scores and trends computed from your real study, practice, and revision records.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {statCards.map((c) => (
          <div key={c.label} className={`rounded-[24px] p-5 ${c.bg}`}>
            <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-xs font-medium text-[#161514] dark:bg-[#161514]/75 dark:text-[#F5F2EE]">
              {c.label}
            </span>
            <p className="mt-3 text-2xl font-bold text-[#161514] dark:text-white">{c.val}</p>
            <p className="mt-1 text-xs text-[#4C4844] dark:text-[#D8D2CA]">{c.sub}</p>
          </div>
        ))}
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
              <h3 className="mb-3 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
                Topic-Wise Mastery
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.topic_masteries}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="topic_name" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="mastery_score" name="Mastery %" fill="#161514" radius={[10, 10, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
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
                      stroke="#7B61FF"
                      strokeWidth={2.5}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              Explainable Topic Breakdown
            </h3>
            <div className="divide-y divide-[#EFE8E1] dark:divide-[#2C2824]">
              {data.topic_masteries.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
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
                    <p className="mt-1 text-xs text-[#6E6A66] dark:text-[#A39D96]">{m.explanation}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-base font-bold text-[#161514] dark:text-[#F5F2EE]">
                      {m.mastery_score}%
                    </span>
                    <Button size="sm" variant="secondary" onClick={() => setInspectTopic(m)}>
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
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#F5EFEA] p-4 dark:bg-[#121110]">
              <div>Practice Accuracy (40%): <strong>{inspectTopic.practice_accuracy_score}</strong></div>
              <div>Answer Quality (25%): <strong>{inspectTopic.evaluation_quality_score}</strong></div>
              <div>Difficulty Weighted (15%): <strong>{inspectTopic.difficulty_weighted_score}</strong></div>
              <div>Recency Decay (10%): <strong>{inspectTopic.recency_score}</strong></div>
              <div>Revision Recall (10%): <strong>{inspectTopic.revision_score}</strong></div>
              <div className="text-[#BF3742]">Mistake Penalty: <strong>-{inspectTopic.mistake_penalty}</strong></div>
            </div>
            {inspectTopic.misconceptions_json.length > 0 && (
              <div>
                <p className="mb-1 font-semibold text-amber-800 dark:text-amber-400">
                  Detected Misconceptions:
                </p>
                <ul className="list-disc space-y-1 pl-4 text-[#4C4844] dark:text-[#D8D2CA]">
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
