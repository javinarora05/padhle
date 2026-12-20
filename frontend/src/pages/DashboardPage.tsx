import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  BookCheck,
  CalendarClock,
  Clock,
  FileText,
  Flame,
  Sparkles,
  Target,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertBanner, Badge, Button, Card, EmptyState, Skeleton } from '../components/ui'
import { useAuth } from '../contexts/AuthContext'
import { api } from '../services/api'
import { formatDateShort, formatDuration } from '../utils/format'

export function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: api.dashboard.get,
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <AlertBanner
        variant="error"
        title="Could not load dashboard"
        message={error instanceof Error ? error.message : 'Unexpected server error.'}
      />
    )
  }

  const kpis = [
    {
      label: 'Total Study Time',
      value: formatDuration(data.total_study_minutes),
      sub: `Goal: ${user?.study_goal_minutes_per_day ?? 45}m / day`,
      icon: Clock,
      color: 'text-indigo-600 dark:text-indigo-400',
    },
    {
      label: 'Overall Progress',
      value: `${data.overall_progress_pct}%`,
      sub: `${data.topics_completed}/${data.total_topics} syllabus topics`,
      icon: Target,
      color: 'text-violet-600 dark:text-violet-400',
    },
    {
      label: 'Needs Attention',
      value: String(data.topics_requiring_attention),
      sub: 'Weak or overdue topics',
      icon: AlertTriangle,
      color: data.topics_requiring_attention > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600',
    },
    {
      label: 'Learning Streak',
      value: `${data.current_streak_days}d`,
      sub: data.current_streak_days > 0 ? 'Keep momentum going' : 'Complete a session today',
      icon: Flame,
      color: 'text-orange-500',
    },
    {
      label: 'Revisions Due',
      value: String(data.overdue_revisions_count + data.upcoming_revisions_count),
      sub: `${data.overdue_revisions_count} overdue`,
      icon: CalendarClock,
      color: 'text-emerald-600 dark:text-emerald-400',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome back, {user?.full_name.split(' ')[0]}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Actionable insights derived directly from your uploaded materials and practice history.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => navigate('/materials')}>
            <FileText className="h-4 w-4" />
            Add Material
          </Button>
          <Button onClick={() => navigate('/tutor')}>
            <Sparkles className="h-4 w-4" />
            Ask AI Tutor
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon
          return (
            <Card key={kpi.label} className="p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </span>
                <Icon className={`h-4 w-4 ${kpi.color}`} />
              </div>
              <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                {kpi.value}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{kpi.sub}</p>
            </Card>
          )
        })}
      </div>

      {/* Actionable Insights */}
      {data.insights.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {data.insights.map((ins) => (
            <AlertBanner
              key={ins.id}
              variant={ins.severity === 'action' ? 'info' : ins.severity}
              title={ins.title}
              message={ins.description}
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => navigate(ins.action_route)}
                  className="shrink-0"
                >
                  {ins.action_label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              }
            />
          ))}
        </div>
      )}

      {/* Weekly Activity + Recommended Practice */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Weekly Learning Activity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Real logged study minutes & practice questions over the last 7 days
              </p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.weekly_activity}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.2} />
                <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Bar dataKey="study_minutes" name="Study (min)" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                <Bar dataKey="practice_questions" name="Questions" fill="#7c3aed" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recommended Practice
            </h3>
            <Badge variant="violet">Adaptive</Badge>
          </div>
          {data.recommended_practice.length === 0 ? (
            <EmptyState
              icon={<BookCheck className="h-5 w-5" />}
              title="No practice suggestions yet"
              description="Generate a syllabus or complete a quiz to receive targeted recommendations."
              action={
                <Button size="sm" onClick={() => navigate('/practice')}>
                  Start Practice
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {data.recommended_practice.map((rec) => (
                <div
                  key={rec.topic_name}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 p-3 dark:border-slate-800"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {rec.topic_name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{rec.reason}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      navigate(`/practice?topic=${encodeURIComponent(rec.topic_name)}`)
                    }
                  >
                    Practice
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Recent Documents & Upcoming Revisions */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recently Uploaded Documents
            </h3>
            <Button size="sm" variant="ghost" onClick={() => navigate('/materials')}>
              View all
            </Button>
          </div>
          {data.recent_documents.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No study materials yet"
              description="Upload PDFs, images, text files, pasted notes, or web URLs."
              action={
                <Button size="sm" onClick={() => navigate('/materials')}>
                  Upload Material
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recent_documents.map((doc) => (
                <div key={doc.id} className="flex items-center justify-between py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {doc.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {doc.source_type.toUpperCase()} • {doc.word_count} words • {doc.chunk_count} chunks
                    </p>
                  </div>
                  <Badge variant={doc.status === 'completed' ? 'success' : doc.status === 'failed' ? 'danger' : 'warning'}>
                    {doc.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Upcoming Revision Queue
            </h3>
            <Button size="sm" variant="ghost" onClick={() => navigate('/revision')}>
              Open Scheduler
            </Button>
          </div>
          {data.upcoming_revisions.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="h-5 w-5" />}
              title="No revisions scheduled"
              description="Practice topics or schedule a topic manually to trigger SM-2 spaced repetition."
              action={
                <Button size="sm" onClick={() => navigate('/revision')}>
                  Go to Revision
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.upcoming_revisions.map((rev) => (
                <div key={rev.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {rev.topic_name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Next review: {formatDateShort(rev.next_review_at)} • Interval {rev.interval_days}d
                    </p>
                  </div>
                  <Badge
                    variant={
                      rev.bucket === 'overdue'
                        ? 'danger'
                        : rev.bucket === 'today'
                          ? 'warning'
                          : 'indigo'
                    }
                  >
                    {rev.bucket}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
