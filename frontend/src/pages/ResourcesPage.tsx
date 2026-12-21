import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, Download, RotateCw } from 'lucide-react'
import { AlertBanner, Badge, Button, Card, EmptyState, Skeleton } from '../components/ui'
import { api } from '../services/api'

const CARD_PASTELS = [
  'bg-[#F4C9CE]/70 dark:bg-[#4B272D]',
  'bg-[#F7D7BA]/75 dark:bg-[#4D341F]',
  'bg-[#D7CEFC]/75 dark:bg-[#332B59]',
  'bg-[#C4F1DF]/75 dark:bg-[#194534]',
]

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
          <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
            Study Resources & Active Recall Pack
          </h2>
          <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
            Flashcards distilled from your uploaded chunks, weak-topic cheat sheet, and Markdown export.
          </p>
        </div>
        <Button onClick={() => void handleExport()} disabled={exporting}>
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting...' : 'Export Study Pack (.md)'}
        </Button>
      </div>

      <Card className="p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
            Active Recall Flashcards ({data.flashcards.length})
          </h3>
          <span className="text-xs text-[#6E6A66]">Click any card to flip</span>
        </div>

        {data.flashcards.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-5 w-5" />}
            title="No flashcards generated yet"
            description="Upload and process study materials to auto-generate source-linked recall cards."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.flashcards.map((card, idx) => {
              const isBack = Boolean(flipped[card.id])
              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => setFlipped((f) => ({ ...f, [card.id]: !isBack }))}
                  className={`flex min-h-44 flex-col justify-between rounded-[24px] p-5 text-left transition-transform hover:-translate-y-0.5 cursor-pointer ${CARD_PASTELS[idx % CARD_PASTELS.length]}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-[#161514] dark:bg-[#161514]/80 dark:text-[#F5F2EE]">
                      {isBack ? 'Answer' : 'Prompt'}
                    </span>
                    <RotateCw className="h-3.5 w-3.5 text-[#4C4844] dark:text-[#D8D2CA]" />
                  </div>
                  <p className="my-3 text-sm font-medium text-[#161514] dark:text-[#F5F2EE]">
                    {isBack ? card.back : card.front}
                  </p>
                  <p className="text-[11px] text-[#4C4844] dark:text-[#D8D2CA]">
                    {card.document_title} • p.{card.page_number}
                  </p>
                </button>
              )
            })}
          </div>
        )}
      </Card>

      {data.weak_topics_guide.length > 0 && (
        <Card className="bg-[#F5EFEA]/70 p-5 dark:bg-[#1C1A17]">
          <h3 className="mb-3 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
            Targeted Weak-Topic Focus Sheet
          </h3>
          <div className="space-y-3">
            {data.weak_topics_guide.map((wt) => (
              <div
                key={wt.topic_name}
                className="rounded-2xl bg-white p-4 text-xs dark:bg-[#121110]"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
                    {wt.topic_name}
                  </span>
                  <Badge variant="warning">{wt.mastery_score}% mastery</Badge>
                </div>
                <p className="mt-1 text-[#4C4844] dark:text-[#D8D2CA]">{wt.explanation}</p>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  )
}
