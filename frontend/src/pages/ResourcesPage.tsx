import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Download, RotateCw } from 'lucide-react'
import { AlertBanner, Badge, Button, Card, EmptyState, Skeleton } from '../components/ui'
import { api } from '../services/api'

export function ResourcesPage() {
  const [flipped, setFlipped] = useState<Record<string, boolean>>({})
  const [exporting, setExporting] = useState(false)

  const { data, isLoading, error } = useQuery({
    queryKey: ['study-pack'],
    queryFn: api.resources.studyPack,
  })

  const handleExport = async () => {
    setExporting(true)
    try {
      const md = await api.resources.exportMarkdown()
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'padhle-beta-study-pack.md'
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setExporting(false)
    }
  }

  if (isLoading) return <Skeleton className="h-64" />
  if (error || !data) {
    return (
      <AlertBanner
        variant="error"
        title="Could not load study resources"
        message={error instanceof Error ? error.message : 'Unexpected error'}
      />
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Study Resources & Active Recall Pack
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Flashcards distilled from your uploaded chunks, weak-topic cheat sheet, and Markdown export.
          </p>
        </div>
        <Button onClick={() => void handleExport()} disabled={exporting}>
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting...' : 'Export Study Pack (.md)'}
        </Button>
      </div>

      {/* Flashcards */}
      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Active Recall Flashcards ({data.flashcards.length})
          </h3>
          <span className="text-xs text-slate-500">Click any card to flip</span>
        </div>

        {data.flashcards.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No flashcards generated yet"
            description="Upload and process study materials to auto-generate source-linked recall cards."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.flashcards.map((card) => {
              const isBack = Boolean(flipped[card.id])
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setFlipped((f) => ({ ...f, [card.id]: !isBack }))}
                  className="flex min-h-40 flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition-colors hover:border-indigo-400 dark:border-slate-800 dark:bg-slate-950/70 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={isBack ? 'success' : 'indigo'}>
                      {isBack ? 'Answer' : 'Prompt'}
                    </Badge>
                    <RotateCw className="h-3.5 w-3.5 text-slate-400" />
                  </div>
                  <p className="my-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                    {isBack ? card.back : card.front}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {card.document_title} • p.{card.page_number}
                  </p>
                </button>
              )
            })}
          </div>
        )}
      </Card>

      {/* Weak Topics Cheat Sheet */}
      {data.weak_topics_guide.length > 0 && (
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Targeted Weak-Topic Focus Sheet
          </h3>
          <div className="space-y-3">
            {data.weak_topics_guide.map((wt) => (
              <div
                key={wt.topic_name}
                className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-3.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/20"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    {wt.topic_name}
                  </span>
                  <Badge variant="warning">{wt.mastery_score}% mastery</Badge>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{wt.explanation}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
