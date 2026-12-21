import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '../App'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { AuthProvider } from '../contexts/AuthContext'
import { ThemeProvider } from '../contexts/ThemeContext'
import { api, ApiError, clearSession, getAccessToken, setSession } from '../services/api'
import { createSSEParser, type SSEEvent } from '../services/sse'

const ME = {
  id: 'u1',
  email: 'student@example.com',
  full_name: 'Aarav Sharma',
  preferred_model: null,
  study_goal_minutes_per_day: 45,
  created_at: '2026-12-20T00:00:00Z',
}

const urlOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url

const tokenResponse = (token: string, expiresIn = 900) =>
  new Response(
    JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: expiresIn, user: ME }),
    { status: 200 }
  )

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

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
    clearSession()
    vi.restoreAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('signs the user out and redirects to login when the session cannot be refreshed', async () => {
    let refreshCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = urlOf(input)
      if (url.endsWith('/api/auth/refresh')) {
        // First call restores the session on load; afterwards the session has been revoked.
        refreshCalls += 1
        return refreshCalls === 1 ? tokenResponse('initial-token') : json({ detail: 'Session expired.' }, 401)
      }
      return json({ detail: 'Invalid or expired authentication token.' }, 401)
    })

    renderAt('/dashboard')

    expect(await screen.findByText(/Sign in to Padhle-Beta/i)).toBeInTheDocument()
    expect(getAccessToken()).toBeNull()
    expect(refreshCalls).toBeGreaterThanOrEqual(2)
  })

  it('refreshes once on 401 and transparently retries the original request', async () => {
    setSession({ access_token: 'stale', token_type: 'bearer', expires_in: 900, user: ME })
    const authHeaders: string[] = []
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = urlOf(input)
      if (url.endsWith('/api/auth/refresh')) {
        expect(new Headers(init?.headers).get('X-Padhle-CSRF')).toBe('1')
        return tokenResponse('fresh')
      }
      const auth = new Headers(init?.headers).get('Authorization') ?? ''
      authHeaders.push(auth)
      return auth === 'Bearer fresh' ? json(ME) : json({ detail: 'expired' }, 401)
    })

    await expect(api.auth.me()).resolves.toMatchObject({ id: 'u1' })
    expect(authHeaders).toEqual(['Bearer stale', 'Bearer fresh'])
    expect(fetchMock.mock.calls.filter(([i]) => urlOf(i).endsWith('/refresh'))).toHaveLength(1)
    expect(getAccessToken()).toBe('fresh')
  })

  it('shares a single refresh between concurrent 401s (refresh tokens rotate)', async () => {
    setSession({ access_token: 'stale', token_type: 'bearer', expires_in: 900, user: ME })
    let refreshes = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = urlOf(input)
      if (url.endsWith('/api/auth/refresh')) {
        refreshes += 1
        await new Promise((r) => setTimeout(r, 10))
        return tokenResponse('fresh')
      }
      const ok = new Headers(init?.headers).get('Authorization') === 'Bearer fresh'
      return ok ? json(url.endsWith('/api/auth/me') ? ME : []) : json({ detail: 'expired' }, 401)
    })

    await Promise.all([api.auth.me(), api.documents.list(), api.tutor.listSessions(), api.revision.list()])
    expect(refreshes).toBe(1)
  })

  it('proactively refreshes a token that is about to expire', async () => {
    setSession({ access_token: 'nearly-expired', token_type: 'bearer', expires_in: 30, user: ME })
    const seen: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = urlOf(input)
      if (url.endsWith('/api/auth/refresh')) return tokenResponse('renewed')
      seen.push(new Headers(init?.headers).get('Authorization') ?? '')
      return json(ME)
    })
    await api.auth.me()
    expect(seen).toEqual(['Bearer renewed'])
  })

  it('dispatches the unauthorized event when refresh fails', async () => {
    setSession({ access_token: 'stale', token_type: 'bearer', expires_in: 900, user: ME })
    const listener = vi.fn()
    window.addEventListener('padhle:unauthorized', listener)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ detail: 'nope' }, 401))

    await expect(api.dashboard.get()).rejects.toMatchObject({ status: 401 })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(getAccessToken()).toBeNull()
    window.removeEventListener('padhle:unauthorized', listener)
  })

  it('logout calls the server with the CSRF header and clears the in-memory token', async () => {
    setSession({ access_token: 'tok', token_type: 'bearer', expires_in: 900, user: ME })
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }))
    await api.auth.logout()
    const [input, init] = fetchMock.mock.calls[0]
    expect(urlOf(input)).toMatch(/\/api\/auth\/logout$/)
    expect(new Headers(init?.headers).get('X-Padhle-CSRF')).toBe('1')
    expect(getAccessToken()).toBeNull()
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

describe('SSE parser', () => {
  it('handles events split across chunks and multiple events per chunk', () => {
    const events: SSEEvent[] = []
    const parser = createSSEParser((e) => events.push(e))
    parser.push('event: user_message\ndata: {"id":"m1"}\n\nevent: del')
    parser.push('ta\r\ndata: {"text":"Hel')
    parser.push('lo"}\r')
    parser.push('\n\r\n: keep-alive comment\n\nevent: delta\ndata: {"text":" world"}\n\n')
    parser.push('event: assistant_message\ndata: {"a":1,\ndata: "b":2}\n')
    parser.flush()

    expect(events).toEqual([
      { event: 'user_message', data: '{"id":"m1"}' },
      { event: 'delta', data: '{"text":"Hello"}' },
      { event: 'delta', data: '{"text":" world"}' },
      { event: 'assistant_message', data: '{"a":1,\n"b":2}' },
    ])
  })
})

describe('tutor answer streaming', () => {
  beforeEach(() => {
    clearSession()
    vi.restoreAllMocks()
  })

  const streamOf = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder()
        for (const c of chunks) controller.enqueue(enc.encode(c))
        controller.close()
      },
    })

  const payload = { question: 'q', difficulty_level: 'intermediate', step_by_step: true, include_examples: true }

  it('delivers user message, deltas and the final message', async () => {
    const final = { id: 'a1', role: 'assistant', content: 'Hello world', citations_json: [] }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        streamOf([
          'event: user_message\ndata: {"id":"u1","role":"user","content":"q"}\n\n',
          'event: delta\ndata: {"text":"Hello"}\n\nevent: de',
          'lta\ndata: {"text":" world"}\n\n',
          `event: assistant_message\ndata: ${JSON.stringify(final)}\n\n`,
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
      )
    )
    const deltas: string[] = []
    const onUser = vi.fn()
    const result = await api.tutor.askStream('s1', payload, {
      onUserMessage: onUser,
      onDelta: (t) => deltas.push(t),
    })
    expect(onUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1' }))
    expect(deltas.join('')).toBe('Hello world')
    expect(result).toMatchObject({ id: 'a1', content: 'Hello world' })
  })

  it('surfaces a server error event as ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(streamOf(['event: error\ndata: {"detail":"Model crashed"}\n\n']), { status: 200 })
    )
    await expect(api.tutor.askStream('s1', payload)).rejects.toMatchObject({
      message: 'Model crashed',
    })
  })

  it('reports a stream that ends without a final message', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(streamOf(['event: delta\ndata: {"text":"partial"}\n\n']), { status: 200 })
    )
    await expect(api.tutor.askStream('s1', payload)).rejects.toBeInstanceOf(ApiError)
  })

  it('maps HTTP errors before the stream starts to ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ detail: 'Tutor session not found.' }, 404))
    await expect(api.tutor.askStream('missing', payload)).rejects.toMatchObject({
      status: 404,
      message: 'Tutor session not found.',
    })
  })

  it('can be cancelled by the caller', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError'))
          )
        })
    )
    const controller = new AbortController()
    const pending = api.tutor.askStream('s1', payload, {}, controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
