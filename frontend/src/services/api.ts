import type {
  AIHealthStatus,
  ChatMessage,
  ChatSession,
  ChatSessionDetail,
  DashboardSummary,
  DocumentDetail,
  DocumentItem,
  MasteryBreakdown,
  PracticeSessionDetail,
  PracticeSessionSummary,
  ProgressAnalytics,
  RevisionItem,
  RevisionLog,
  StudyPack,
  SyllabusNode,
  TokenResponse,
  User,
} from '../types/api'

import { createSSEParser } from './sse'

// ---------------------------------------------------------------------------- session state
//
// The short-lived access token lives only in memory (never localStorage, so XSS can't lift a
// long-lived credential). The long-lived refresh token is an HttpOnly cookie that JS never sees;
// POST /api/auth/refresh trades it for a new access token.

const LEGACY_TOKEN_KEY = 'padhle_beta_token'
try {
  localStorage.removeItem(LEGACY_TOKEN_KEY)
} catch {
  /* storage unavailable */
}

let accessToken: string | null = null
let accessTokenExpiresAt = 0
let refreshInFlight: Promise<TokenResponse | null> | null = null

/** Refresh this long before expiry so requests never race the deadline. */
const EXPIRY_SKEW_MS = 60_000
const CSRF_HEADERS = { 'X-Padhle-CSRF': '1' }

export function getAccessToken(): string | null {
  return accessToken
}

export function setSession(res: TokenResponse | null): void {
  if (!res) {
    accessToken = null
    accessTokenExpiresAt = 0
    return
  }
  accessToken = res.access_token
  accessTokenExpiresAt = Date.now() + (res.expires_in ?? 900) * 1000
}

export function clearSession(): void {
  setSession(null)
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

/** Window event fired when the session can't be recovered; AuthContext signs the user out. */
export const UNAUTHORIZED_EVENT = 'padhle:unauthorized'

export const DEFAULT_TIMEOUT_MS = 30_000
/** Local LLM generation (tutor, practice, syllabus) can legitimately take minutes. */
export const LLM_TIMEOUT_MS = 10 * 60_000
/** Uploads and URL imports: transfer + enqueue only (processing happens in the background). */
export const UPLOAD_TIMEOUT_MS = 2 * 60_000

/** Endpoints whose 401 means "bad credentials", not "session expired". */
const NO_REFRESH_PATHS = ['/api/auth/login', '/api/auth/register', '/api/auth/refresh', '/api/auth/logout']

interface RequestOptions extends RequestInit {
  timeoutMs?: number
}

/**
 * Exchange the refresh cookie for a new access token. Single-flight: concurrent callers share one
 * request, which matters because the server rotates (and invalidates) the refresh token each time.
 */
export function refreshSession(): Promise<TokenResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: CSRF_HEADERS,
        })
        if (!res.ok) {
          clearSession()
          return null
        }
        const data = (await res.json()) as TokenResponse
        setSession(data)
        return data
      } catch {
        return null
      } finally {
        refreshInFlight = null
      }
    })()
  }
  return refreshInFlight
}

function signalUnauthorized(): void {
  clearSession()
  window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
}

/** One fetch attempt with the current token and a timeout covering the response headers. */
async function send(path: string, init: RequestOptions): Promise<Response> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: externalSignal, ...rest } = init
  const headers = new Headers(rest.headers)
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`)
  }
  if (rest.body !== undefined && !(rest.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onExternalAbort = () => controller.abort()
  if (externalSignal?.aborted) controller.abort()
  externalSignal?.addEventListener('abort', onExternalAbort)

  try {
    return await fetch(path, {
      credentials: 'same-origin',
      ...rest,
      headers,
      signal: controller.signal,
    })
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        `The request took longer than ${Math.round(timeoutMs / 1000)}s and was cancelled. Please try again.`,
        408
      )
    }
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('Network error: could not reach the Padhle-Beta server.', 0)
  } finally {
    clearTimeout(timer)
    externalSignal?.removeEventListener('abort', onExternalAbort)
  }
}

/**
 * Authenticated fetch: refreshes proactively near expiry, and on a 401 refreshes once and retries
 * the original request. If the session can't be recovered the app is told to sign out.
 */
async function authedFetch(path: string, init: RequestOptions = {}): Promise<Response> {
  const refreshable = !NO_REFRESH_PATHS.some((p) => path.startsWith(p))
  if (refreshable && accessToken && Date.now() > accessTokenExpiresAt - EXPIRY_SKEW_MS) {
    await refreshSession()
  }

  let res = await send(path, init)
  if (res.status !== 401 || !refreshable) return res

  const refreshed = await refreshSession()
  if (refreshed) {
    res = await send(path, init)
    if (res.status !== 401) return res
  }
  signalUnauthorized()
  return res
}

async function errorFromResponse(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '')
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  let detail = `Request failed (${res.status})`
  if (typeof parsed === 'object' && parsed !== null && 'detail' in parsed) {
    const raw = (parsed as { detail: unknown }).detail
    // FastAPI validation errors return an array of {msg, loc}
    detail = Array.isArray(raw)
      ? raw.map((d) => (d && typeof d === 'object' && 'msg' in d ? String(d.msg) : String(d))).join('; ')
      : String(raw)
  }
  return new ApiError(detail, res.status)
}

async function request<T>(path: string, init: RequestOptions = {}): Promise<T> {
  const res = await authedFetch(path, init)
  if (!res.ok) throw await errorFromResponse(res)
  if (res.status === 204) {
    return undefined as T
  }
  const text = await res.text()
  try {
    return (text ? JSON.parse(text) : null) as T
  } catch {
    return text as T
  }
}

// ---------------------------------------------------------------------------- tutor streaming

export interface AskPayload {
  question: string
  difficulty_level: string
  step_by_step: boolean
  include_examples: boolean
  document_ids?: string[]
  model?: string
}

export interface AskStreamHandlers {
  onUserMessage?: (msg: ChatMessage) => void
  onDelta?: (text: string) => void
  onAssistantMessage?: (msg: ChatMessage) => void
}

/**
 * POST a question and consume the Server-Sent Events answer stream. Resolves with the final
 * assistant message; rejects with ApiError (server error event, HTTP error, timeout) or an
 * AbortError DOMException when the caller's signal aborts.
 */
async function askStream(
  sessionId: string,
  payload: AskPayload,
  handlers: AskStreamHandlers = {},
  signal?: AbortSignal
): Promise<ChatMessage> {
  // This controller spans the whole stream (send()'s own timer only covers the headers).
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, LLM_TIMEOUT_MS)
  const onExternalAbort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  signal?.addEventListener('abort', onExternalAbort)

  try {
    const res = await authedFetch(`/api/tutor/sessions/${sessionId}/ask/stream`, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { Accept: 'text/event-stream' },
      timeoutMs: LLM_TIMEOUT_MS,
      signal: controller.signal,
    })
    if (!res.ok) throw await errorFromResponse(res)
    if (!res.body) throw new ApiError('Streaming is not supported by this browser.', 0)

    let final: ChatMessage | null = null
    let streamError: ApiError | null = null
    const parser = createSSEParser(({ event, data }) => {
      if (final || streamError) return
      let parsed: unknown
      try {
        parsed = JSON.parse(data)
      } catch {
        return
      }
      if (event === 'user_message') handlers.onUserMessage?.(parsed as ChatMessage)
      else if (event === 'delta') handlers.onDelta?.((parsed as { text?: string }).text ?? '')
      else if (event === 'assistant_message') {
        final = parsed as ChatMessage
        handlers.onAssistantMessage?.(final)
      } else if (event === 'error') {
        streamError = new ApiError(
          (parsed as { detail?: string }).detail || 'The tutor could not finish this answer.',
          500
        )
      }
    })

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
        if (final || streamError) break
      }
      parser.push(decoder.decode())
      parser.flush()
    } finally {
      reader.cancel().catch(() => {})
    }

    if (streamError) throw streamError
    if (!final) throw new ApiError('The answer stream ended unexpectedly. Please try again.', 0)
    return final
  } catch (err) {
    if (timedOut) {
      throw new ApiError('The tutor took longer than 10 minutes and the answer was cancelled.', 408)
    }
    throw err
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }
}

export const api = {
  auth: {
    register: async (payload: { email: string; full_name: string; password: string }) => {
      const res = await request<TokenResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setSession(res)
      return res
    },
    login: async (payload: { email: string; password: string }) => {
      const res = await request<TokenResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setSession(res)
      return res
    },
    /** Restore or extend the session from the HttpOnly refresh cookie; null when signed out. */
    refresh: refreshSession,
    logout: async () => {
      try {
        await send('/api/auth/logout', { method: 'POST', headers: CSRF_HEADERS })
      } catch {
        /* best effort: the local session is cleared regardless */
      } finally {
        clearSession()
      }
    },
    me: () => request<User>('/api/auth/me'),
  },

  dashboard: {
    get: () => request<DashboardSummary>('/api/dashboard'),
  },

  documents: {
    list: () => request<DocumentItem[]>('/api/documents'),
    get: (id: string) => request<DocumentDetail>(`/api/documents/${id}`),
    uploadFile: (file: File, title?: string) => {
      const fd = new FormData()
      fd.append('file', file)
      if (title) fd.append('title', title)
      return request<DocumentItem>('/api/documents/upload', {
        method: 'POST',
        body: fd,
        timeoutMs: UPLOAD_TIMEOUT_MS,
      })
    },
    createNotes: (payload: { title: string; content: string; source_type: 'notes' | 'text' }) =>
      request<DocumentItem>('/api/documents/notes', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: UPLOAD_TIMEOUT_MS,
      }),
    importUrl: (payload: { title?: string; url: string }) =>
      request<DocumentItem>('/api/documents/url', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: UPLOAD_TIMEOUT_MS,
      }),
    reprocess: (id: string) =>
      request<DocumentItem>(`/api/documents/${id}/reprocess`, {
        method: 'POST',
        timeoutMs: UPLOAD_TIMEOUT_MS,
      }),
    remove: (id: string) => request<void>(`/api/documents/${id}`, { method: 'DELETE' }),
  },

  syllabus: {
    get: () => request<SyllabusNode[]>('/api/syllabus'),
    generate: (payload: { document_ids?: string[]; replace_existing?: boolean; model?: string }) =>
      request<{ generated_count: number; mode: string; model_used: string | null; tree: SyllabusNode[] }>(
        '/api/syllabus/generate',
        { method: 'POST', body: JSON.stringify(payload), timeoutMs: LLM_TIMEOUT_MS }
      ),
    createNode: (payload: {
      parent_id?: string | null
      title: string
      description?: string
      node_type: string
      estimated_minutes?: number
    }) =>
      request<SyllabusNode>('/api/syllabus/nodes', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    updateNode: (
      id: string,
      payload: Partial<{
        title: string
        description: string | null
        node_type: string
        is_completed: boolean
        estimated_minutes: number
        parent_id: string | null
      }>
    ) =>
      request<SyllabusNode>(`/api/syllabus/nodes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    deleteNode: (id: string) => request<void>(`/api/syllabus/nodes/${id}`, { method: 'DELETE' }),
  },

  tutor: {
    listSessions: () => request<ChatSession[]>('/api/tutor/sessions'),
    createSession: (payload: {
      title?: string
      syllabus_node_id?: string | null
      difficulty_level?: string
    }) =>
      request<ChatSession>('/api/tutor/sessions', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getSession: (id: string) => request<ChatSessionDetail>(`/api/tutor/sessions/${id}`),
    ask: (sessionId: string, payload: AskPayload) =>
      request<{ user_message: ChatMessage; assistant_message: ChatMessage }>(
        `/api/tutor/sessions/${sessionId}/ask`,
        { method: 'POST', body: JSON.stringify(payload), timeoutMs: LLM_TIMEOUT_MS }
      ),
    askStream,
    deleteSession: (id: string) => request<void>(`/api/tutor/sessions/${id}`, { method: 'DELETE' }),
  },

  practice: {
    listSessions: () => request<PracticeSessionSummary[]>('/api/practice/sessions'),
    generate: (payload: {
      topic_id?: string | null
      topic_name: string
      difficulty: string
      question_type: string
      num_questions: number
      document_ids?: string[]
    }) =>
      request<PracticeSessionDetail>('/api/practice/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: LLM_TIMEOUT_MS,
      }),
    getSession: (id: string) => request<PracticeSessionDetail>(`/api/practice/sessions/${id}`),
    submit: (
      id: string,
      payload: {
        answers: Array<{ question_id: string; answer: string }>
        duration_minutes: number
      }
    ) =>
      request<PracticeSessionDetail>(`/api/practice/sessions/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: LLM_TIMEOUT_MS,
      }),
  },

  progress: {
    mastery: () => request<MasteryBreakdown[]>('/api/progress/mastery'),
    analytics: () => request<ProgressAnalytics>('/api/progress/analytics'),
    logStudySession: (payload: {
      activity_type: string
      topic_name?: string
      duration_minutes: number
      notes?: string
    }) =>
      request('/api/progress/study-sessions', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  revision: {
    list: () => request<RevisionItem[]>('/api/revision'),
    logs: () => request<RevisionLog[]>('/api/revision/logs'),
    schedule: (payload: { topic_id?: string | null; topic_name: string; notes?: string }) =>
      request<RevisionItem>('/api/revision/schedule', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    review: (
      id: string,
      payload: { recall_quality: number; duration_minutes: number; notes?: string }
    ) =>
      request<RevisionItem>(`/api/revision/${id}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },

  resources: {
    studyPack: () => request<StudyPack>('/api/resources/study-pack'),
    exportMarkdown: async () => {
      const res = await authedFetch('/api/resources/export-markdown')
      if (!res.ok) throw new ApiError('Failed to export study pack', res.status)
      return res.text()
    },
  },

  settings: {
    aiHealth: () => request<AIHealthStatus>('/api/settings/ai-health'),
    updatePreferences: (payload: {
      full_name?: string
      preferred_model?: string
      study_goal_minutes_per_day?: number
    }) =>
      request<User>('/api/settings/preferences', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
}
