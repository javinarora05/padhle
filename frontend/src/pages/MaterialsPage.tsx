import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Eye,
  FileText,
  Globe,
  Loader2,
  RefreshCw,
  StickyNote,
  Trash2,
  Upload,
} from 'lucide-react'
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Skeleton,
  Textarea,
} from '../components/ui'
import { api, ApiError } from '../services/api'
import type { DocumentDetail } from '../types/api'
import { formatDateShort, formatFileSize } from '../utils/format'

const POLL_INTERVAL_MS = 2500

function isInFlight(status: string): boolean {
  return status === 'pending' || status === 'processing'
}

export function MaterialsPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<'file' | 'notes' | 'url'>('file')
  const [title, setTitle] = useState('')
  const [notesContent, setNotesContent] = useState('')
  const [urlValue, setUrlValue] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)
  const [inspectDoc, setInspectDoc] = useState<DocumentDetail | null>(null)

  const { data: docs, isLoading } = useQuery({
    queryKey: ['documents'],
    queryFn: api.documents.list,
    // Ingestion runs in the background: poll while anything is still queued or processing.
    refetchInterval: (query) =>
      query.state.data?.some((d) => isInFlight(d.status)) ? POLL_INTERVAL_MS : false,
  })

  const inFlightCount = docs?.filter((d) => isInFlight(d.status)).length ?? 0
  const prevInFlight = useRef(inFlightCount)
  useEffect(() => {
    // When background processing finishes, refresh views that depend on indexed material.
    if (prevInFlight.current > 0 && inFlightCount === 0) {
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      void queryClient.invalidateQueries({ queryKey: ['ai-health'] })
    }
    prevInFlight.current = inFlightCount
  }, [inFlightCount, queryClient])

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['documents'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    void queryClient.invalidateQueries({ queryKey: ['ai-health'] })
  }

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!selectedFile) throw new Error('Choose a file first.')
      return api.documents.uploadFile(selectedFile, title || undefined)
    },
    onSuccess: (doc) => {
      setSelectedFile(null)
      setTitle('')
      setFeedback({ type: 'success', msg: `Uploaded "${doc.title}" — queued for processing. It will be searchable once indexing completes.` })
      refresh()
    },
    onError: (err) => setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Upload failed.' }),
  })

  const notesMutation = useMutation({
    mutationFn: () =>
      api.documents.createNotes({
        title: title.trim() || 'Study Notes',
        content: notesContent,
        source_type: 'notes',
      }),
    onSuccess: (doc) => {
      setTitle('')
      setNotesContent('')
      setFeedback({ type: 'success', msg: `Saved notes "${doc.title}" — queued for processing.` })
      refresh()
    },
    onError: (err) => setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Failed saving notes.' }),
  })

  const urlMutation = useMutation({
    mutationFn: () => api.documents.importUrl({ title: title || undefined, url: urlValue }),
    onSuccess: (doc) => {
      setTitle('')
      setUrlValue('')
      setFeedback({ type: 'success', msg: `Imported "${doc.title}" — queued for processing.` })
      refresh()
    },
    onError: (err) => setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'URL import failed.' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.documents.remove(id),
    onSuccess: () => {
      setFeedback({ type: 'success', msg: 'Document and its vector embeddings deleted.' })
      refresh()
    },
    onError: (err) =>
      setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Delete failed.' }),
  })

  const reprocessMutation = useMutation({
    mutationFn: (id: string) => api.documents.reprocess(id),
    onSuccess: (doc) => {
      setFeedback({ type: 'success', msg: `"${doc.title}" queued for reprocessing.` })
      refresh()
    },
    onError: (err) =>
      setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Reprocess failed.' }),
  })

  const openInspector = async (id: string) => {
    const detail = await api.documents.get(id)
    setInspectDoc(detail)
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
          Study Materials
        </h2>
        <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
          Import PDFs (digital or scanned with OCR), images, text files, pasted notes, or web articles.
        </p>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.type === 'success' ? 'success' : 'error'}
          message={feedback.msg}
        />
      )}

      <Card className="bg-[#F5EFEA]/70 p-5 dark:bg-[#1C1A17]">
        <div className="mb-4 flex flex-wrap gap-2 border-b border-[#E5DDD5] pb-3 dark:border-[#2C2824]">
          <Button variant={tab === 'file' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('file')}>
            <Upload className="h-4 w-4" />
            File Upload (PDF / Image / TXT)
          </Button>
          <Button variant={tab === 'notes' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('notes')}>
            <StickyNote className="h-4 w-4" />
            Paste Notes
          </Button>
          <Button variant={tab === 'url' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('url')}>
            <Globe className="h-4 w-4" />
            Import URL
          </Button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Document title (optional for files/URLs)
            </label>
            <Input
              placeholder="e.g., Operating Systems — Deadlocks & Memory"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          {tab === 'file' && (
            <div className="space-y-3">
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed border-[#D8CFC6] bg-white/80 p-6 text-center hover:border-[#161514] dark:border-[#332F2A] dark:bg-[#121110]/60">
                <Upload className="mb-2 h-6 w-6 text-[#161514] dark:text-[#F5F2EE]" />
                <span className="text-sm font-medium text-[#161514] dark:text-[#F5F2EE]">
                  {selectedFile ? selectedFile.name : 'Choose a PDF, PNG/JPG/WEBP, TXT, or Markdown file'}
                </span>
                <span className="mt-1 text-xs text-[#6E6A66]">Max 25 MB • Local storage only</span>
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>
              <Button
                disabled={!selectedFile || uploadMutation.isPending}
                onClick={() => uploadMutation.mutate()}
              >
                {uploadMutation.isPending ? 'Extracting & Indexing...' : 'Upload & Process'}
              </Button>
            </div>
          )}

          {tab === 'notes' && (
            <div className="space-y-3">
              <Textarea
                rows={6}
                placeholder="Paste lecture notes, definitions, or chapter summaries here (minimum 10 characters)..."
                value={notesContent}
                onChange={(e) => setNotesContent(e.target.value)}
              />
              <Button
                disabled={notesContent.trim().length < 10 || notesMutation.isPending}
                onClick={() => notesMutation.mutate()}
              >
                {notesMutation.isPending ? 'Indexing Notes...' : 'Save & Index Notes'}
              </Button>
            </div>
          )}

          {tab === 'url' && (
            <div className="space-y-3">
              <Input
                type="url"
                placeholder="https://en.wikipedia.org/wiki/Binary_search_tree"
                value={urlValue}
                onChange={(e) => setUrlValue(e.target.value)}
              />
              <Button
                disabled={!urlValue.trim() || urlMutation.isPending}
                onClick={() => urlMutation.mutate()}
              >
                {urlMutation.isPending ? 'Fetching & Indexing...' : 'Import & Index URL'}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="mb-4 text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
          Your Uploaded Library ({docs?.length ?? 0})
        </h3>
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : !docs || docs.length === 0 ? (
          <EmptyState
            icon={<FileText className="h-5 w-5" />}
            title="Your library is empty"
            description="Upload your first PDF, note, or article above to power RAG tutoring and syllabus generation."
          />
        ) : (
          <div className="divide-y divide-[#EFE8E1] dark:divide-[#2C2824]">
            {docs.map((doc) => (
              <div
                key={doc.id}
                data-testid="document-row"
                data-status={doc.status}
                className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-[#161514] dark:text-[#F5F2EE]">
                      {doc.title}
                    </span>
                    <Badge variant="indigo">{doc.source_type.toUpperCase()}</Badge>
                    <Badge
                      variant={
                        doc.status === 'completed'
                          ? 'success'
                          : doc.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {isInFlight(doc.status) && (
                        <Loader2 className="mr-1 inline h-3 w-3 animate-spin" aria-hidden="true" />
                      )}
                      {doc.status === 'pending' ? 'queued' : doc.status}
                    </Badge>
                    {Boolean(doc.metadata_json?.ocr_used) && <Badge variant="violet">OCR</Badge>}
                  </div>
                  <p className="text-xs text-[#6E6A66] dark:text-[#A39D96]">
                    {doc.page_count} page(s) • {doc.word_count} words • {doc.chunk_count} chunks •{' '}
                    {formatFileSize(doc.file_size_bytes)} • Added {formatDateShort(doc.created_at)}
                  </p>
                  {doc.error_message && (
                    <p className="text-xs text-[#BF3742] dark:text-[#F4C9CE]">{doc.error_message}</p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void openInspector(doc.id)}>
                    <Eye className="h-3.5 w-3.5" />
                    Inspect
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Reprocess"
                    aria-label={`Reprocess ${doc.title}`}
                    disabled={isInFlight(doc.status)}
                    onClick={() => reprocessMutation.mutate(doc.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Delete document"
                    aria-label={`Delete ${doc.title}`}
                    className="text-[#D94854] hover:bg-[#F4C9CE]/40"
                    onClick={() => deleteMutation.mutate(doc.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(inspectDoc)}
        onClose={() => setInspectDoc(null)}
        title={inspectDoc?.title || 'Document Chunks'}
      >
        {inspectDoc && (
          <div className="max-h-[65vh] space-y-3 overflow-y-auto pr-1 text-xs">
            <p className="text-[#6E6A66] dark:text-[#A39D96]">
              Showing {inspectDoc.chunks.length} indexed chunks stored in PostgreSQL & ChromaDB.
            </p>
            {inspectDoc.chunks.map((c) => (
              <div
                key={c.id}
                className="rounded-2xl border border-[#ECE5DE] bg-[#F5EFEA]/60 p-3 dark:border-[#2C2824] dark:bg-[#121110]"
              >
                <div className="mb-1 flex items-center justify-between font-semibold text-[#161514] dark:text-[#F5F2EE]">
                  <span>
                    Chunk #{c.chunk_index + 1} • Page {c.page_number ?? 1}
                    {c.section_title ? ` • ${c.section_title}` : ''}
                  </span>
                  <span>~{c.token_estimate} words</span>
                </div>
                <p className="whitespace-pre-wrap text-[#4C4844] dark:text-[#D8D2CA]">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  )
}
