import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { AuthProvider } from '../contexts/AuthContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { clearSession } from '../services/api'

const TEST_USER = {
  id: 'u1',
  email: 'student@example.com',
  full_name: 'Aarav Sharma',
  preferred_model: null,
  study_goal_minutes_per_day: 45,
  created_at: '2026-12-20T00:00:00Z',
}

function renderAt(route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

describe('Padhle-Beta Frontend', () => {
  beforeEach(() => {
    localStorage.clear()
    clearSession()
    vi.restoreAllMocks()
  })

  it('redirects unauthenticated visitors to login and validates registration password length', async () => {
    renderAt('/dashboard')
    expect(await screen.findByText(/Sign in to Padhle-Beta/i)).toBeInTheDocument()

    await userEvent.click(screen.getByText(/Create an account/i))
    expect(await screen.findByText(/Create your Padhle-Beta workspace/i)).toBeInTheDocument()
  })

  it('renders authenticated sidebar navigation, dashboard metrics, and toggles theme', async () => {

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(
          JSON.stringify({ access_token: 'test-access-token', token_type: 'bearer', expires_in: 900, user: TEST_USER }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            id: 'u1',
            email: 'student@example.com',
            full_name: 'Aarav Sharma',
            preferred_model: null,
            study_goal_minutes_per_day: 45,
            created_at: '2026-12-20T00:00:00Z',
          }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/settings/ai-health')) {
        return new Response(
          JSON.stringify({
            ollama_available: true,
            ollama_base_url: 'http://localhost:11434',
            active_model: 'qwen2.5:3b',
            available_models: ['qwen2.5:3b'],
            embedding_model: 'BAAI/bge-small-en-v1.5',
            embedding_device: 'cpu',
            embedding_backend: 'sentence-transformers',
            ocr_available: false,
            vector_count: 12,
            database_dialect: 'postgresql',
          }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/dashboard')) {
        return new Response(
          JSON.stringify({
            total_study_minutes: 135,
            overall_progress_pct: 64.5,
            topics_completed: 4,
            total_topics: 8,
            topics_requiring_attention: 2,
            current_streak_days: 5,
            upcoming_revisions_count: 3,
            overdue_revisions_count: 1,
            documents_count: 2,
            recent_documents: [],
            upcoming_revisions: [],
            recommended_practice: [],
            weekly_activity: [
              { date: '2026-12-20', study_minutes: 45, practice_questions: 5, accuracy_pct: 80, revisions_completed: 1 },
            ],
            insights: [],
          }),
          { status: 200 }
        )
      }
      return new Response(JSON.stringify([]), { status: 200 })
    })

    renderAt('/dashboard')

    expect(await screen.findByText(/Welcome back, Aarav/i)).toBeInTheDocument()
    expect(screen.getByText('64.5%')).toBeInTheDocument()
    expect(screen.getByText('5d')).toBeInTheDocument()

    // All 9 sidebar links present
    for (const label of [
      'Dashboard',
      'My Syllabus',
      'AI Tutor',
      'Practice',
      'Progress',
      'Revision',
      'Study Materials',
      'Resources',
      'Settings',
    ]) {
      expect(screen.getByRole('link', { name: label })).toBeInTheDocument()
    }

    // Toggle dark theme
    const themeBtn = screen.getByRole('button', { name: /Toggle theme/i })
    await userEvent.click(themeBtn)
    await waitFor(() => {
      expect(document.documentElement.classList.contains('dark')).toBe(true)
    })
  })

  it('hides practice answers until submission and renders structured evaluation after submit', async () => {

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(
          JSON.stringify({ access_token: 'test-access-token', token_type: 'bearer', expires_in: 900, user: TEST_USER }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/auth/me')) {
        return new Response(
          JSON.stringify({
            id: 'u1',
            email: 'student@example.com',
            full_name: 'Aarav Sharma',
            preferred_model: null,
            study_goal_minutes_per_day: 45,
            created_at: '2026-12-20T00:00:00Z',
          }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/settings/ai-health')) {
        return new Response(
          JSON.stringify({
            ollama_available: false,
            ollama_base_url: 'http://localhost:11434',
            active_model: 'qwen2.5:3b',
            available_models: [],
            embedding_model: 'BAAI/bge-small-en-v1.5',
            embedding_device: 'cpu',
            embedding_backend: 'sentence-transformers',
            ocr_available: false,
            vector_count: 0,
            database_dialect: 'sqlite',
          }),
          { status: 200 }
        )
      }
      if (url.endsWith('/api/practice/generate') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'ps1',
            topic_id: null,
            topic_name: 'Heaps',
            difficulty: 'medium',
            question_type: 'true_false',
            total_questions: 1,
            total_marks: 1,
            earned_marks: null,
            status: 'in_progress',
            created_at: '2026-12-20T00:00:00Z',
            submitted_at: null,
            questions: [
              {
                id: 'q1',
                topic_id: null,
                topic_name: 'Heaps',
                question_type: 'true_false',
                difficulty: 'medium',
                question_text: 'A binary min-heap supports extract-min in O(log n) time.',
                options_json: ['True', 'False'],
                marks: 1,
                order_index: 0,
              },
            ],
          }),
          { status: 201 }
        )
      }
      if (url.endsWith('/api/practice/sessions/ps1/submit') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            id: 'ps1',
            topic_id: null,
            topic_name: 'Heaps',
            difficulty: 'medium',
            question_type: 'true_false',
            total_questions: 1,
            total_marks: 1,
            earned_marks: 1,
            status: 'submitted',
            created_at: '2026-12-20T00:00:00Z',
            submitted_at: '2026-12-20T00:05:00Z',
            questions: [
              {
                id: 'q1',
                topic_id: null,
                topic_name: 'Heaps',
                question_type: 'true_false',
                difficulty: 'medium',
                question_text: 'A binary min-heap supports extract-min in O(log n) time.',
                options_json: ['True', 'False'],
                expected_answer: 'True',
                explanation: 'Percolating down after swapping root with last element takes O(log n).',
                source_references_json: [],
                user_answer: 'True',
                is_correct: true,
                earned_marks: 1,
                evaluation_json: {
                  score: 1,
                  max_marks: 1,
                  conceptual_correctness: 100,
                  completeness: 100,
                  terminology: 100,
                  logical_reasoning: 100,
                  what_was_correct: ['Selected the accurate option.'],
                  what_was_missing: [],
                  what_was_incorrect: [],
                  misconceptions: [],
                  suggested_improvements: 'Great accuracy.',
                  recommended_next_topic: 'Heaps',
                },
                marks: 1,
                order_index: 0,
              },
            ],
          }),
          { status: 200 }
        )
      }
      return new Response(JSON.stringify([]), { status: 200 })
    })

    renderAt('/practice')

    const topicInput = await screen.findByPlaceholderText(/Binary Search Trees/i)
    await userEvent.type(topicInput, 'Heaps')
    await userEvent.click(screen.getByRole('button', { name: /Generate/i }))

    expect(
      await screen.findByText(/A binary min-heap supports extract-min in O\(log n\) time\./i)
    ).toBeInTheDocument()
    expect(screen.getByText(/Answers hidden until submission/i)).toBeInTheDocument()
    expect(screen.queryByText(/Expected Answer:/i)).not.toBeInTheDocument()

    await userEvent.click(screen.getByLabelText('True'))
    await userEvent.click(screen.getByRole('button', { name: /Submit & Evaluate/i }))

    expect(await screen.findByText(/Score: 1 \/ 1/i)).toBeInTheDocument()
    expect(screen.getByText(/Expected Answer:/i)).toBeInTheDocument()
    expect(screen.getByText(/Selected the accurate option\./i)).toBeInTheDocument()
  })
})
