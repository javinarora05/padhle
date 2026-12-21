import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Cpu, Database, RefreshCw, Save, ShieldCheck } from 'lucide-react'
import { AlertBanner, Badge, Button, Card, Input, Select, Skeleton } from '../components/ui'
import { useAuth } from '../contexts/useAuth'
import { useTheme } from '../contexts/useTheme'
import { api, ApiError } from '../services/api'

export function SettingsPage() {
  const { user, refreshUser } = useAuth()
  const { theme, setTheme } = useTheme()
  const queryClient = useQueryClient()

  const [fullNameDraft, setFullNameDraft] = useState<string | null>(null)
  const [preferredModelDraft, setPreferredModelDraft] = useState<string | null>(null)
  const [goalMinutesDraft, setGoalMinutesDraft] = useState<number | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)

  const fullName = fullNameDraft ?? user?.full_name ?? ''
  const preferredModel = preferredModelDraft ?? user?.preferred_model ?? ''
  const goalMinutes = goalMinutesDraft ?? user?.study_goal_minutes_per_day ?? 45
  const setFullName = setFullNameDraft
  const setPreferredModel = setPreferredModelDraft
  const setGoalMinutes = setGoalMinutesDraft

  const { data: aiHealth, isLoading: loadingHealth, refetch } = useQuery({
    queryKey: ['ai-health'],
    queryFn: api.settings.aiHealth,
  })

  const saveMutation = useMutation({
    mutationFn: () =>
      api.settings.updatePreferences({
        full_name: fullName.trim(),
        preferred_model: preferredModel.trim(),
        study_goal_minutes_per_day: goalMinutes,
      }),
    onSuccess: async () => {
      await refreshUser()
      void queryClient.invalidateQueries({ queryKey: ['ai-health'] })
      setFeedback({ type: 'success', msg: 'Preferences saved successfully.' })
    },
    onError: (err) =>
      setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Save failed.' }),
  })

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
          Settings & Local AI Diagnostics
        </h2>
        <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
          Configure local Ollama models, study goals, appearance, and inspect local privacy diagnostics.
        </p>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.type === 'success' ? 'success' : 'error'}
          message={feedback.msg}
        />
      )}

      <Card className="bg-[#F5EFEA]/75 p-5 dark:bg-[#1C1A17]">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#161514] dark:text-[#F5F2EE]" />
            <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
              Local AI & Infrastructure Status
            </h3>
          </div>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>
            <RefreshCw className="h-3.5 w-3.5" />
            Re-check
          </Button>
        </div>

        {loadingHealth || !aiHealth ? (
          <Skeleton className="h-28" />
        ) : (
          <div className="space-y-4">
            {!aiHealth.ollama_available && (
              <AlertBanner
                variant="warning"
                title="Ollama is not reachable"
                message={`Checked ${aiHealth.ollama_base_url}. Run 'ollama serve' and 'ollama pull qwen2.5:3b' for full local LLM generation. Deterministic retrieval, syllabus structure, mastery, and SM-2 revision continue working offline.`}
              />
            )}

            <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div className="rounded-2xl bg-white p-4 dark:bg-[#121110]">
                <p className="text-[#6E6A66]">Ollama Inference</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Badge variant={aiHealth.ollama_available ? 'success' : 'warning'}>
                    {aiHealth.ollama_available ? 'Connected' : 'Offline'}
                  </Badge>
                  <span className="font-mono font-medium">{aiHealth.active_model}</span>
                </div>
              </div>

              <div className="rounded-2xl bg-white p-4 dark:bg-[#121110]">
                <p className="text-[#6E6A66]">Local Embeddings</p>
                <p className="mt-1.5 font-mono font-medium text-[#161514] dark:text-[#F5F2EE]">
                  {aiHealth.embedding_model} ({aiHealth.embedding_device})
                </p>
                <p className="text-[11px] text-[#6E6A66]">{aiHealth.embedding_backend}</p>
              </div>

              <div className="rounded-2xl bg-white p-4 dark:bg-[#121110]">
                <p className="text-[#6E6A66]">Storage & OCR</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Badge variant="indigo">
                    <Database className="mr-1 h-3 w-3" />
                    {aiHealth.database_dialect}
                  </Badge>
                  <Badge variant="violet">{aiHealth.vector_count} vectors</Badge>
                  <Badge variant={aiHealth.ocr_available ? 'success' : 'neutral'}>
                    OCR: {aiHealth.ocr_available ? 'Ready' : 'Tesseract not installed'}
                  </Badge>
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="mb-4 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
          Student & Model Preferences
        </h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Full Name
            </label>
            <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Daily Study Goal (minutes)
            </label>
            <Input
              type="number"
              min={5}
              max={720}
              value={goalMinutes}
              onChange={(e) => setGoalMinutes(Number(e.target.value) || 45)}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Preferred Ollama Model
            </label>
            {aiHealth && aiHealth.available_models.length > 0 ? (
              <Select
                value={preferredModel}
                onChange={(e) => setPreferredModel(e.target.value)}
              >
                <option value="">Server Default ({aiHealth.active_model})</option>
                {aiHealth.available_models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                placeholder="e.g., qwen2.5:3b or qwen2.5:7b"
                value={preferredModel}
                onChange={(e) => setPreferredModel(e.target.value)}
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Interface Theme
            </label>
            <Select value={theme} onChange={(e) => setTheme(e.target.value as 'light' | 'dark')}>
              <option value="light">Light (Warm Cream)</option>
              <option value="dark">Dark (Charcoal)</option>
            </Select>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between border-t border-[#ECE5DE] pt-4 dark:border-[#2C2824]">
          <span className="flex items-center gap-1.5 text-xs text-[#6E6A66]">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Documents never leave your local machine
          </span>
          <Button disabled={saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving...' : 'Save Preferences'}
          </Button>
        </div>
      </Card>
    </div>
  )
}
