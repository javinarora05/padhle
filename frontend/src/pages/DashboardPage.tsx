import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowUpRight,
  Bell,
  BookOpen,
  Bot,
  CalendarClock,
  CheckSquare,
  FileText,
  Flame,
  FolderKanban,
  LayoutGrid,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { AlertBanner, Badge, Button, EmptyState, Skeleton } from '../components/ui'
import { useAuth } from '../contexts/useAuth'
import { api } from '../services/api'
import { cn, formatDateShort, formatDuration } from '../utils/format'

type FilterKey = 'all' | 'practice' | 'materials' | 'revisions' | 'syllabus'

const PASTEL_THEMES = [
  {
    bg: 'bg-[#F4C9CE] dark:bg-[#4B272D]',
    accent: 'bg-[#EEB7BE] dark:bg-[#5E3138]',
    text: 'text-[#161514] dark:text-[#FFF3F4]',
    sub: 'text-[#5A3A3E] dark:text-[#E9C4C8]',
  },
  {
    bg: 'bg-[#F7D7BA] dark:bg-[#4D341F]',
    accent: 'bg-[#F2C7A0] dark:bg-[#614227]',
    text: 'text-[#161514] dark:text-[#FFF6EE]',
    sub: 'text-[#61432A] dark:text-[#ECD0B7]',
  },
  {
    bg: 'bg-[#D7CEFC] dark:bg-[#332B59]',
    accent: 'bg-[#C8BCFA] dark:bg-[#423873]',
    text: 'text-[#161514] dark:text-[#F4F1FF]',
    sub: 'text-[#42386E] dark:text-[#CCC2F6]',
  },
  {
    bg: 'bg-[#C4F1DF] dark:bg-[#194534]',
    accent: 'bg-[#AEEAD2] dark:bg-[#215943]',
    text: 'text-[#161514] dark:text-[#EEFFF8]',
    sub: 'text-[#215641] dark:text-[#B9E8D5]',
  },
]

export function DashboardPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [filter, setFilter] = useState<FilterKey>('all')
  const [hoveredDay, setHoveredDay] = useState<number | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['dashboard'],
    queryFn: api.dashboard.get,
  })

  if (isLoading) {
    return (
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Skeleton className="h-24" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        </div>
        <Skeleton className="h-[580px]" />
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

  const firstName = user?.full_name.split(' ')[0] || 'Student'
  const initials = (user?.full_name || 'PB')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const filterPills: Array<{ key: FilterKey; label: string; icon: typeof LayoutGrid }> = [
    { key: 'all', label: 'All', icon: LayoutGrid },
    { key: 'syllabus', label: 'Syllabus', icon: FolderKanban },
    { key: 'practice', label: 'Practice', icon: CheckSquare },
    { key: 'materials', label: 'Materials', icon: FileText },
    { key: 'revisions', label: 'Revisions', icon: CalendarClock },
  ]

  const topRec = data.recommended_practice[0]
  const bentoCards = [
    {
      id: 'syllabus',
      category: 'Syllabus',
      icon: Target,
      badge: `${data.overall_progress_pct}%`,
      title:
        data.total_topics > 0
          ? `${data.topics_completed} of ${data.total_topics} Topics Mastered`
          : 'Build Your Smart Study Syllabus',
      meta:
        data.total_topics > 0
          ? `${data.topics_requiring_attention} requiring attention`
          : 'Auto-extract chapters from notes',
      route: '/syllabus',
    },
    {
      id: 'practice',
      category: 'Practice',
      icon: CheckSquare,
      badge: topRec ? `${topRec.mastery_score}%` : 'Adaptive',
      title: topRec ? `Focus Practice: ${topRec.topic_name}` : 'Adaptive Practice & Rubric Grading',
      meta: topRec ? topRec.reason : 'MCQs, coding & anti-fluff evaluation',
      route: topRec ? `/practice?topic=${encodeURIComponent(topRec.topic_name)}` : '/practice',
    },
    {
      id: 'materials',
      category: 'AI Tutor',
      icon: Bot,
      badge: `${data.documents_count} docs`,
      title: 'Grounded Local AI Study Tutor',
      meta: 'Verified source citations & step-by-step mode',
      route: '/tutor',
    },
    {
      id: 'revisions',
      category: 'Revision',
      icon: CalendarClock,
      badge:
        data.overdue_revisions_count > 0
          ? `${data.overdue_revisions_count} overdue`
          : `${data.upcoming_revisions_count} queued`,
      title: 'Spaced Repetition Recall Queue',
      meta: 'Deterministic SM-2 review intervals',
      route: '/revision',
    },
  ]

  const visibleBento =
    filter === 'all' ? bentoCards : bentoCards.filter((c) => c.id === filter)

  const maxMinutes = Math.max(30, ...data.weekly_activity.map((d) => d.study_minutes))
  const rightFocusCards =
    data.upcoming_revisions.length > 0
      ? data.upcoming_revisions.slice(0, 3).map((r, i) => ({
          id: r.id,
          category: 'Revision',
          badge: r.bucket === 'overdue' ? 'Overdue' : `${r.interval_days}d`,
          title: r.topic_name,
          subtitle: `Next: ${formatDateShort(r.next_review_at)} • Rep ${r.repetition_count}`,
          route: '/revision',
          theme: PASTEL_THEMES[i % PASTEL_THEMES.length],
        }))
      : data.recommended_practice.slice(0, 3).map((p, i) => ({
          id: p.topic_name,
          category: 'Focus Topic',
          badge: `${p.mastery_score}%`,
          title: p.topic_name,
          subtitle: p.reason,
          route: `/practice?topic=${encodeURIComponent(p.topic_name)}`,
          theme: PASTEL_THEMES[i % PASTEL_THEMES.length],
        }))

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
      {/* Center Editorial Content */}
      <div className="min-w-0 space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-[#6E6A66] dark:text-[#A39D96]">
              Welcome back, {firstName}
            </p>
            <h2 className="mt-1 text-3xl font-semibold tracking-tight text-[#161514] sm:text-4xl dark:text-[#F5F2EE]">
              Invest in your
              <br />
              education
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => navigate('/materials')}>
              <FileText className="h-4 w-4" />
              Add Material
            </Button>
            <Button onClick={() => navigate('/tutor')}>
              <Sparkles className="h-4 w-4" />
              Ask AI Tutor
            </Button>
          </div>
        </div>

        {/* Category Filter Pills (matching the black 'All' pill + warm sand pills) */}
        <div className="flex flex-wrap items-center gap-2.5">
          {filterPills.map((pill) => {
            const Icon = pill.icon
            const active = filter === pill.key
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFilter(pill.key)}
                className={cn(
                  'inline-flex items-center gap-2 rounded-full py-1.5 pl-1.5 pr-4 text-xs font-medium transition-all cursor-pointer',
                  active
                    ? 'bg-[#161514] text-white shadow-xs dark:bg-[#F5F2EE] dark:text-[#161514]'
                    : 'bg-[#F5EFEA] text-[#4C4844] hover:bg-[#EAE1DA] dark:bg-[#1C1A17] dark:text-[#D8D2CA] dark:hover:bg-[#272420]'
                )}
              >
                <span
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full',
                    active
                      ? 'bg-white text-[#161514] dark:bg-[#161514] dark:text-[#F5F2EE]'
                      : 'bg-white text-[#161514] dark:bg-[#272420] dark:text-[#F5F2EE]'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                {pill.label}
              </button>
            )
          })}
        </div>

        {/* Most Popular / Priority Bento 2x2 Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              Your learning modules
            </h3>
            <span className="text-xs text-[#6E6A66] dark:text-[#A39D96]">
              {data.topics_requiring_attention} attention • {data.documents_count} materials
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {visibleBento.map((card, idx) => {
              const Icon = card.icon
              const palette = PASTEL_THEMES[idx % PASTEL_THEMES.length]
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => navigate(card.route)}
                  className={cn(
                    'group relative overflow-hidden rounded-[26px] p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer',
                    palette.bg
                  )}
                >
                  {/* Subtle curved pastel decorative shape matching reference card */}
                  <div
                    className={cn(
                      'pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full opacity-75',
                      palette.accent
                    )}
                  />

                  <div className="relative z-10 flex h-full min-h-[146px] flex-col justify-between">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-medium text-[#161514] dark:bg-[#161514]/80 dark:text-[#F5F2EE]">
                        <Icon className="h-3.5 w-3.5" />
                        {card.category}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-[#161514] dark:bg-[#161514]/85 dark:text-[#F5F2EE]">
                        {card.badge}
                      </span>
                    </div>

                    <div className="my-3">
                      <h4 className={cn('text-lg font-semibold leading-snug', palette.text)}>
                        {card.title}
                      </h4>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className={cn('text-xs font-medium', palette.sub)}>{card.meta}</span>
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/85 text-[#161514] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 dark:bg-[#161514]/75 dark:text-[#F5F2EE]">
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* Actionable Insights */}
        {data.insights.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              Actionable insights
            </h3>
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
                    </Button>
                  }
                />
              ))}
            </div>
          </section>
        )}

        {/* Recent Study Materials */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              Recently uploaded documents
            </h3>
            <Button size="sm" variant="ghost" onClick={() => navigate('/materials')}>
              View all
            </Button>
          </div>
          {data.recent_documents.length === 0 ? (
            <EmptyState
              icon={<FileText className="h-5 w-5" />}
              title="No study materials yet"
              description="Upload PDFs, images, text files, pasted notes, or web URLs to start learning."
              action={
                <Button size="sm" onClick={() => navigate('/materials')}>
                  Upload Material
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {data.recent_documents.slice(0, 4).map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[#ECE5DE] bg-white p-3.5 dark:border-[#2C2824] dark:bg-[#1C1A17]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
                      {doc.title}
                    </p>
                    <p className="text-xs text-[#6E6A66] dark:text-[#A39D96]">
                      {doc.source_type.toUpperCase()} • {doc.word_count} words • {doc.chunk_count} chunks
                    </p>
                  </div>
                  <Badge
                    variant={
                      doc.status === 'completed'
                        ? 'success'
                        : doc.status === 'failed'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {doc.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right Warm-Sand Profile, Activity & Focus Panel */}
      <aside className="flex flex-col gap-5 rounded-[30px] bg-[#F5EFEA] p-5 dark:bg-[#1C1A17]">
        {/* Top Utility Icons */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/revision')}
            aria-label="Revision notifications"
            className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#161514] dark:bg-[#272420] dark:text-[#F5F2EE] cursor-pointer"
          >
            <Bell className="h-4 w-4" />
            {data.overdue_revisions_count > 0 && (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#D94854]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Open settings"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#161514] dark:bg-[#272420] dark:text-[#F5F2EE] cursor-pointer"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>

        {/* Centered Profile Identity */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#D7CEFC] text-lg font-bold text-[#221A4A] ring-4 ring-white dark:ring-[#272420]">
            {initials}
          </div>
          <h3 className="mt-2.5 text-base font-semibold text-[#161514] dark:text-[#F5F2EE]">
            {user?.full_name}
          </h3>
          <div className="mt-2 flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-[#4C4844] shadow-xs dark:bg-[#272420] dark:text-[#D8D2CA]">
            <span>{data.documents_count} Materials</span>
            <span className="text-[#C7BEB5]">•</span>
            <span>
              {data.topics_completed}/{data.total_topics} Topics
            </span>
          </div>
        </div>

        {/* White Activity Card with Stacked Pastel Capsule Chart */}
        <div className="rounded-[26px] bg-white p-4 shadow-xs dark:bg-[#24211D]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-[#6E6A66] dark:text-[#A39D96]">Activity</p>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
                  {formatDuration(data.total_study_minutes)}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#FDE8B4] px-2.5 py-0.5 text-[11px] font-semibold text-[#5C410A]">
                  <Flame className="h-3 w-3 text-orange-500" />
                  {data.current_streak_days}d
                </span>
              </div>
            </div>
            <span className="rounded-full bg-[#F5EFEA] px-2.5 py-1 text-[11px] font-medium text-[#4C4844] dark:bg-[#1C1A17] dark:text-[#D8D2CA]">
              7 days
            </span>
          </div>

          {/* Stacked Pastel Capsule Bars */}
          <div className="mt-5 grid grid-cols-7 items-end gap-2">
            {data.weekly_activity.map((day, idx) => {
              const isToday = idx === data.weekly_activity.length - 1
              const pct = Math.max(22, Math.round((day.study_minutes / maxMinutes) * 100))
              const dayLabel = new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, {
                weekday: 'short',
              })
              return (
                <div
                  key={day.date}
                  onMouseEnter={() => setHoveredDay(idx)}
                  onMouseLeave={() => setHoveredDay(null)}
                  className="relative flex flex-col items-center gap-1.5"
                >
                  {hoveredDay === idx && (
                    <div className="absolute -top-9 z-20 whitespace-nowrap rounded-full bg-[#161514] px-2 py-0.5 text-[10px] font-medium text-white shadow-sm">
                      {day.study_minutes}m • {day.practice_questions}q
                    </div>
                  )}
                  <div className="flex h-24 w-full items-end justify-center">
                    <div
                      style={{ height: `${pct}%` }}
                      className={cn(
                        'flex w-full max-w-[30px] flex-col justify-between gap-0.5 overflow-hidden rounded-xl p-0.5 transition-all',
                        isToday
                          ? 'ring-2 ring-[#161514] dark:ring-[#F5F2EE]'
                          : 'opacity-85 hover:opacity-100'
                      )}
                    >
                      <div className="h-1/4 w-full rounded-md bg-[#F7D7BA]" />
                      <div className="h-1/4 w-full rounded-md bg-[#F4C9CE]" />
                      <div className="h-1/4 w-full rounded-md bg-[#D7CEFC]" />
                      <div className="h-1/4 w-full rounded-md bg-[#C4F1DF]" />
                    </div>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-1.5 py-0.5 text-[10px] font-semibold',
                      isToday
                        ? 'bg-[#161514] text-white dark:bg-[#F5F2EE] dark:text-[#161514]'
                        : 'text-[#6E6A66] dark:text-[#A39D96]'
                    )}
                  >
                    {dayLabel.slice(0, 3)}
                  </span>
                </div>
              )
            })}
          </div>
        </div>

        {/* My Topics / Revision Queue Cards */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              My focus & revisions
            </h3>
            <button
              type="button"
              onClick={() => navigate('/revision')}
              className="text-xs font-medium text-[#6E6A66] hover:text-[#161514] dark:text-[#A39D96] cursor-pointer"
            >
              Open queue
            </button>
          </div>

          {rightFocusCards.length === 0 ? (
            <div className="rounded-[22px] bg-white/80 p-4 text-center text-xs text-[#6E6A66] dark:bg-[#24211D] dark:text-[#A39D96]">
              <BookOpen className="mx-auto mb-1.5 h-4 w-4" />
              Complete a practice quiz or schedule a topic to see focus cards here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {rightFocusCards.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.route)}
                  className={cn(
                    'relative w-full overflow-hidden rounded-[22px] p-4 text-left transition-transform hover:-translate-y-0.5 cursor-pointer',
                    item.theme.bg
                  )}
                >
                  <div
                    className={cn(
                      'pointer-events-none absolute -right-6 -bottom-6 h-28 w-28 rounded-full opacity-75',
                      item.theme.accent
                    )}
                  />
                  <div className="relative z-10 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-medium text-[#161514] dark:bg-[#161514]/80 dark:text-[#F5F2EE]">
                        {item.category}
                      </span>
                      <span className="rounded-full bg-white/95 px-2.5 py-0.5 text-[11px] font-semibold text-[#161514] dark:bg-[#161514]/85 dark:text-[#F5F2EE]">
                        {item.badge}
                      </span>
                    </div>
                    <p className={cn('text-sm font-semibold leading-snug', item.theme.text)}>
                      {item.title}
                    </p>
                    <p className={cn('text-[11px]', item.theme.sub)}>{item.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}
