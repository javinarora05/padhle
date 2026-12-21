import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { AuthProvider } from '../contexts/AuthContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { api, ApiError, getStoredToken } from '../services/api'

const ME = {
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

describe('frontend hardening', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('signs the user out and redirects to login when any API call returns 401', async () => {
    localStorage.setItem('padhle_beta_token', 'expired-token')
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.endsWith('/api/auth/me')) {
        return new Response(JSON.stringify(ME), { status: 200 })
      }
      // Token expires mid-session: every data endpoint now rejects it.
      return new Response(JSON.stringify({ detail: 'Invalid or expired authentication token.' }), {
        status: 401,
      })
    })

    renderAt('/dashboard')

    expect(await screen.findByText(/Sign in to Padhle-Beta/i)).toBeInTheDocument()
    expect(getStoredToken()).toBeNull()
  })

  it('does not treat a failed login (401) as a session expiry event', async () => {
    const listener = vi.fn()
    window.addEventListener('padhle:unauthorized', listener)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Invalid email or password.' }), { status: 401 })
    )
    await expect(api.auth.login({ email: 'a@b.co', password: 'wrongpass' })).rejects.toMatchObject({
      status: 401,
      message: 'Invalid email or password.',
    })
    expect(listener).not.toHaveBeenCalled()
    window.removeEventListener('padhle:unauthorized', listener)
  })

  it('aborts slow requests and raises ApiError 408', async () => {
    vi.useFakeTimers()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          )
        })
    )

    const pending = api.dashboard.get()
    const assertion = expect(pending).rejects.toSatisfy(
      (err: unknown) => err instanceof ApiError && err.status === 408
    )
    await vi.advanceTimersByTimeAsync(30_001)
    await assertion
  })

  it('renders a recoverable fallback when a page throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldThrow = true
    function Flaky() {
      if (shouldThrow) throw new Error('boom')
      return <p>Recovered content</p>
    }

    render(
      <ErrorBoundary>
        <Flaky />
      </ErrorBoundary>
    )

    expect(screen.getByRole('alert')).toHaveTextContent(/Something went wrong/i)
    shouldThrow = false
    await userEvent.click(screen.getByRole('button', { name: /Try again/i }))
    expect(screen.getByText('Recovered content')).toBeInTheDocument()
  })
})
