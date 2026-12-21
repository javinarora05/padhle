import { Suspense, useEffect, useState } from 'react'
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
  Home,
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
import { PageLoader } from '../PageLoader'
import { useAuth } from '../../contexts/useAuth'
import { useTheme } from '../../contexts/useTheme'
import { api } from '../../services/api'
import { cn } from '../../utils/format'

const NAV_ITEMS = [
  { label: 'Dashboard', to: '/dashboard', icon: Home },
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
  const signOut = () => {
    void logout().finally(() => queryClient.clear())
  }
  const { theme, toggleTheme } = useTheme()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [mobileOpen, setMobileOpen] = useState(false)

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
      // silent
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
  const initials = (user?.full_name || 'PB')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <div className="flex min-h-screen bg-[#FCFBF9] p-2 sm:p-4 dark:bg-[#121110]">
      {/* Slim Warm-Sand Icon Rail (Desktop) */}
      <aside className="hidden w-[76px] shrink-0 lg:block">
        <div className="sticky top-4 flex h-[calc(100vh-2rem)] flex-col items-center justify-between rounded-[28px] bg-[#F5EFEA] py-5 dark:bg-[#1C1A17]">
          {/* Brand + AI Health Dot */}
          <div className="flex flex-col items-center gap-3">
            <NavLink
              to="/dashboard"
              title="Padhle-Beta"
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#161514] text-white shadow-xs dark:bg-[#F5F2EE] dark:text-[#161514]"
            >
              <GraduationCap className="h-5 w-5" />
            </NavLink>

            <NavLink
              to="/settings"
              title={
                aiHealth?.ollama_available
                  ? `Local AI Connected (${aiHealth.active_model})`
                  : 'Local AI Offline Fallback'
              }
              className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#161514] shadow-xs transition-transform hover:scale-105 dark:bg-[#272420] dark:text-[#F5F2EE]"
            >
              <Cpu className="h-4 w-4" />
              <span
                className={cn(
                  'absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#F5EFEA] dark:ring-[#1C1A17]',
                  aiHealth?.ollama_available ? 'bg-emerald-500' : 'bg-amber-500'
                )}
              />
            </NavLink>
          </div>

          {/* Center 9 Navigation Icons */}
          <nav aria-label="Primary navigation" className="flex flex-col items-center gap-1.5">
            {NAV_ITEMS.slice(0, 8).map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-label={item.label}
                  title={item.label}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex h-11 w-11 items-center justify-center rounded-full transition-all',
                      isActive
                        ? 'bg-[#161514] text-white shadow-sm dark:bg-[#F5F2EE] dark:text-[#161514]'
                        : 'bg-white/80 text-[#6E6A66] hover:bg-white hover:text-[#161514] dark:bg-[#25221E] dark:text-[#A39D96] dark:hover:bg-[#302C27] dark:hover:text-[#F5F2EE]'
                    )
                  }
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span className="sr-only">{item.label}</span>
                  <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-full bg-[#161514] px-3 py-1 text-xs font-medium text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100 dark:bg-[#F5F2EE] dark:text-[#161514]">
                    {item.label}
                  </span>
                </NavLink>
              )
            })}
          </nav>

          {/* Bottom Settings, Avatar & Sign Out */}
          <div className="flex flex-col items-center gap-2.5">
            <NavLink
              to="/settings"
              aria-label="Settings"
              title="Settings"
              className={({ isActive }) =>
                cn(
                  'group relative flex h-11 w-11 items-center justify-center rounded-full transition-all',
                  isActive
                    ? 'bg-[#161514] text-white shadow-sm dark:bg-[#F5F2EE] dark:text-[#161514]'
                    : 'bg-white/80 text-[#6E6A66] hover:bg-white hover:text-[#161514] dark:bg-[#25221E] dark:text-[#A39D96] dark:hover:bg-[#302C27]'
                )
              }
            >
              <Settings className="h-[18px] w-[18px]" />
              <span className="sr-only">Settings</span>
            </NavLink>

            <button
              onClick={signOut}
              title={`Sign out (${user?.full_name || 'Student'})`}
              aria-label="Sign out"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D7CEFC] text-xs font-bold text-[#221A4A] transition-transform hover:scale-105 cursor-pointer"
            >
              {initials}
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#161514]/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 flex w-72 flex-col justify-between bg-[#F5EFEA] p-5 dark:bg-[#1C1A17]">
            <div>
              <div className="mb-6 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#161514] text-white dark:bg-[#F5F2EE] dark:text-[#161514]">
                    <GraduationCap className="h-5 w-5" />
                  </div>
                  <span className="text-sm font-bold">Padhle-Beta</span>
                </div>
                <button
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="rounded-full bg-white p-1.5 text-[#6E6A66] dark:bg-[#272420]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="space-y-1.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition-colors',
                          isActive
                            ? 'bg-[#161514] text-white dark:bg-[#F5F2EE] dark:text-[#161514]'
                            : 'text-[#5C5752] hover:bg-white dark:text-[#A39D96] dark:hover:bg-[#272420]'
                        )
                      }
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </NavLink>
                  )
                })}
              </nav>
            </div>

            <button
              onClick={signOut}
              className="flex items-center justify-center gap-2 rounded-full bg-white px-4 py-2.5 text-sm font-medium text-[#D94854] dark:bg-[#272420]"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </aside>
        </div>
      )}

      {/* Main Content Canvas */}
      <div className="flex min-w-0 flex-1 flex-col lg:pl-5">
        <header className="mb-4 flex h-12 items-center justify-between px-1 sm:px-2">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-full bg-[#F5EFEA] p-2 text-[#161514] dark:bg-[#1C1A17] dark:text-[#F5F2EE] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="rounded-full bg-[#F5EFEA] px-3.5 py-1 text-xs font-semibold text-[#4C4844] dark:bg-[#1C1A17] dark:text-[#D8D2CA]">
              {currentNav?.label || 'Padhle-Beta'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Focus Study Timer Pill */}
            <div className="hidden items-center gap-2 rounded-full bg-[#F5EFEA] px-3.5 py-1.5 text-xs dark:bg-[#1C1A17] sm:flex">
              <span className="font-mono font-semibold text-[#161514] dark:text-[#F5F2EE]">
                {mm}:{ss}
              </span>
              <button
                onClick={() => setTimerRunning((r) => !r)}
                title={timerRunning ? 'Pause study timer' : 'Start study timer'}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-[#161514] text-white dark:bg-[#F5F2EE] dark:text-[#161514] cursor-pointer"
              >
                {timerRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              </button>
              {secondsElapsed > 0 && (
                <button
                  onClick={() => void stopAndLogTimer()}
                  title="Stop & log study time"
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C4F1DF] text-[#124B34] cursor-pointer"
                >
                  <Square className="h-3 w-3" />
                </button>
              )}
              {timerSavedMsg && (
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {timerSavedMsg}
                </span>
              )}
            </div>

            <button
              onClick={toggleTheme}
              aria-label="Toggle theme"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F5EFEA] text-[#161514] hover:bg-[#EAE1DA] dark:bg-[#1C1A17] dark:text-[#F5F2EE] dark:hover:bg-[#272420] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-1 pb-6 sm:px-2">
          <Suspense fallback={<PageLoader />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  )
}
