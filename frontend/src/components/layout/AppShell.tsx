import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BarChart3,
  BookOpen,
  Bot,
  CalendarClock,
  CheckSquare,
  Cpu,
  FileText,
  FolderKanban,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Pause,
  Play,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useTheme } from '../../contexts/ThemeContext'
import { api } from '../../services/api'
import { cn } from '../../utils/format'

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard },
  { label: 'My Syllabus', to: '/syllabus', icon: FolderKanban },
  { label: 'AI Tutor', to: '/tutor', icon: Bot },
  { label: 'Practice', to: '/practice', icon: CheckSquare },
  { label: 'Progress', to: '/progress', icon: BarChart3 },
  { label: 'Revision', to: '/revision', icon: CalendarClock },
  { label: 'Study Materials', to: '/materials', icon: FileText },
  { label: 'Resources', to: '/resources', icon: BookOpen },
  { label: 'Settings', to: '/settings', icon: Settings },
]

export function AppShell() {
  const { user, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [mobileOpen, setMobileOpen] = useState(false)

  // Live focus study timer persisted into real study_sessions
  const [timerRunning, setTimerRunning] = useState(false)
  const [secondsElapsed, setSecondsElapsed] = useState(0)
  const [timerSavedMsg, setTimerSavedMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!timerRunning) return
    const id = window.setInterval(() => setSecondsElapsed((s) => s + 1), 1000)
    return () => window.clearInterval(id)
  }, [timerRunning])

  const stopAndLogTimer = async () => {
    setTimerRunning(false)
    const mins = Math.max(1, Math.round(secondsElapsed / 60))
    setSecondsElapsed(0)
    try {
      await api.progress.logStudySession({
        activity_type: 'study',
        topic_name: 'Focused Study Session',
        duration_minutes: mins,
        notes: 'Logged via workspace focus timer',
      })
      setTimerSavedMsg(`Logged ${mins}m`)
      window.setTimeout(() => setTimerSavedMsg(null), 3000)
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['analytics'] })
    } catch {
      // silent fallback
    }
  }

  const { data: aiHealth } = useQuery({
    queryKey: ['ai-health'],
    queryFn: api.settings.aiHealth,
    refetchInterval: 30000,
  })

  const currentNav = NAV_ITEMS.find((n) => location.pathname.startsWith(n.to))
  const mm = String(Math.floor(secondsElapsed / 60)).padStart(2, '0')
  const ss = String(secondsElapsed % 60).padStart(2, '0')

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center gap-2.5 px-4 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              Padhle-Beta
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Local AI Tutor
            </p>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="space-y-0.5 px-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
        <div className="mb-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Cpu className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
              Local AI
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                aiHealth?.ollama_available
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  aiHealth?.ollama_available ? 'bg-emerald-500' : 'bg-amber-500'
                )}
              />
              {aiHealth?.ollama_available ? 'Connected' : 'Offline Fallback'}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            Model: {aiHealth?.active_model || 'qwen2.5:3b'}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
              {user?.full_name}
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {user?.email}
            </p>
          </div>
          <button
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-[#090d16]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900/95 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <button
              onClick={() => setMobileOpen(false)}
              aria-label="Close menu"
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/80 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 sm:text-base">
              {currentNav?.label || 'Padhle-Beta'}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {/* Focus Timer */}
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800/80 sm:flex">
              <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                {mm}:{ss}
              </span>
              <button
                onClick={() => setTimerRunning((r) => !r)}
                title={timerRunning ? 'Pause study timer' : 'Start study timer'}
                className="rounded p-1 text-indigo-600 hover:bg-indigo-100 dark:text-indigo-400 dark:hover:bg-indigo-950 cursor-pointer"
              >
                {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              {secondsElapsed > 0 && (
                <button
                  onClick={() => void stopAndLogTimer()}
                  title="Stop & log study time"
                  className="rounded p-1 text-emerald-600 hover:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-950 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5" />
                </button>
              )}
              {timerSavedMsg && (
                <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  {timerSavedMsg}
                </span>
              )}
            </div>

            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
