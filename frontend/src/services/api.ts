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

const TOKEN_KEY = 'padhle_beta_token'

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token)
  } else {
    localStorage.removeItem(TOKEN_KEY)
  }
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken()
  const headers = new Headers(init.headers)
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(path, { ...init, headers })
  if (res.status === 204) {
    return undefined as T
  }
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }

  if (!res.ok) {
    const detail =
      typeof parsed === 'object' && parsed !== null && 'detail' in parsed
        ? String((parsed as { detail: unknown }).detail)
        : `Request failed (${res.status})`
    throw new ApiError(detail, res.status)
  }
  return parsed as T
}

export const api = {
  auth: {
    register: (payload: { email: string; full_name: string; password: string }) =>
      request<TokenResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (payload: { email: string; password: string }) =>
      request<TokenResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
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
      return request<DocumentItem>('/api/documents/upload', { method: 'POST', body: fd })
    },
    createNotes: (payload: { title: string; content: string; source_type: 'notes' | 'text' }) =>
      request<DocumentItem>('/api/documents/notes', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    importUrl: (payload: { title?: string; url: string }) =>
      request<DocumentItem>('/api/documents/url', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    reprocess: (id: string) =>
      request<DocumentItem>(`/api/documents/${id}/reprocess`, { method: 'POST' }),
    remove: (id: string) => request<void>(`/api/documents/${id}`, { method: 'DELETE' }),
  },

  syllabus: {
    get: () => request<SyllabusNode[]>('/api/syllabus'),
    generate: (payload: { document_ids?: string[]; replace_existing?: boolean; model?: string }) =>
      request<{ generated_count: number; mode: string; model_used: string | null; tree: SyllabusNode[] }>(
        '/api/syllabus/generate',
        { method: 'POST', body: JSON.stringify(payload) }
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
    ask: (
      sessionId: string,
      payload: {
        question: string
        difficulty_level: string
        step_by_step: boolean
        include_examples: boolean
        document_ids?: string[]
        model?: string
      }
    ) =>
      request<{ user_message: ChatMessage; assistant_message: ChatMessage }>(
        `/api/tutor/sessions/${sessionId}/ask`,
        { method: 'POST', body: JSON.stringify(payload) }
      ),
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
      const token = getStoredToken()
      const res = await fetch('/api/resources/export-markdown', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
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
