import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AppShell } from './components/layout/AppShell'
import { ProtectedRoute } from './components/layout/ProtectedRoute'
import { AuthProvider } from './contexts/AuthContext'
import { ThemeProvider } from './contexts/ThemeContext'
import { PageLoader } from './components/PageLoader'

// Route-level code splitting: each page (and heavy deps like recharts) loads on demand.
const page = <K extends string>(loader: () => Promise<Record<K, React.ComponentType>>, name: K) =>
  lazy(() => loader().then((m) => ({ default: m[name] })))

const DashboardPage = page(() => import('./pages/DashboardPage'), 'DashboardPage')
const LoginPage = page(() => import('./pages/LoginPage'), 'LoginPage')
const MaterialsPage = page(() => import('./pages/MaterialsPage'), 'MaterialsPage')
const PracticePage = page(() => import('./pages/PracticePage'), 'PracticePage')
const ProgressPage = page(() => import('./pages/ProgressPage'), 'ProgressPage')
const RegisterPage = page(() => import('./pages/RegisterPage'), 'RegisterPage')
const ResourcesPage = page(() => import('./pages/ResourcesPage'), 'ResourcesPage')
const RevisionPage = page(() => import('./pages/RevisionPage'), 'RevisionPage')
const SettingsPage = page(() => import('./pages/SettingsPage'), 'SettingsPage')
const SyllabusPage = page(() => import('./pages/SyllabusPage'), 'SyllabusPage')
const TutorPage = page(() => import('./pages/TutorPage'), 'TutorPage')

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
})

export function AppRoutes() {
  const location = useLocation()
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />

          <Route element={<ProtectedRoute />}>
            <Route element={<AppShell />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/syllabus" element={<SyllabusPage />} />
              <Route path="/tutor" element={<TutorPage />} />
              <Route path="/practice" element={<PracticePage />} />
              <Route path="/progress" element={<ProgressPage />} />
              <Route path="/revision" element={<RevisionPage />} />
              <Route path="/materials" element={<MaterialsPage />} />
              <Route path="/resources" element={<ResourcesPage />} />
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
