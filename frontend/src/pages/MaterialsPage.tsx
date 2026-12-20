import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Eye,
  FileText,
  Globe,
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
  })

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
      setFeedback({ type: 'success', msg: `Uploaded & indexed "${doc.title}" (${doc.chunk_count} chunks).` })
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
      setFeedback({ type: 'success', msg: `Indexed notes "${doc.title}" (${doc.chunk_count} chunks).` })
      refresh()
    },
    onError: (err) => setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Failed saving notes.' }),
  })

  const urlMutation = useMutation({
    mutationFn: () => api.documents.importUrl({ title: title || undefined, url: urlValue }),
    onSuccess: (doc) => {
      setTitle('')
      setUrlValue('')
      setFeedback({ type: 'success', msg: `Imported URL "${doc.title}" (${doc.chunk_count} chunks).` })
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
  })

  const reprocessMutation = useMutation({
    mutationFn: (id: string) => api.documents.reprocess(id),
    onSuccess: () => refresh(),
  })

  const openInspector = async (id: string) => {
    const detail = await api.documents.get(id)
    setInspectDoc(detail)
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Study Materials
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Import PDFs (digital or scanned with OCR), images, text files, pasted notes, or web articles.
        </p>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.type === 'success' ? 'success' : 'error'}
          message={feedback.msg}
        />
      )}

      {/* Upload / Import Card */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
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
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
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
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 p-6 text-center hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-950/50">
                <Upload className="mb-2 h-6 w-6 text-indigo-600 dark:text-indigo-400" />
                <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {selectedFile ? selectedFile.name : 'Choose a PDF, PNG/JPG/WEBP, TXT, or Markdown file'}
                </span>
                <span className="mt-1 text-xs text-slate-500">Max 25 MB • Local storage only</span>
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

      {/* Documents List */}
      <Card className="p-5">
        <h3 className="mb-4 text-sm font-semibold text-slate-900 dark:text-white">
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
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {docs.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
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
                      {doc.status}
                    </Badge>
                    {Boolean(doc.metadata_json?.ocr_used) && <Badge variant="violet">OCR</Badge>}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {doc.page_count} page(s) • {doc.word_count} words • {doc.chunk_count} chunks •{' '}
                    {formatFileSize(doc.file_size_bytes)} • Added {formatDateShort(doc.created_at)}
                  </p>
                  {doc.error_message && (
                    <p className="text-xs text-red-600 dark:text-red-400">{doc.error_message}</p>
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
                    onClick={() => reprocessMutation.mutate(doc.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Delete document"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40"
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
            <p className="text-slate-500 dark:text-slate-400">
              Showing {inspectDoc.chunks.length} indexed chunks stored in PostgreSQL & ChromaDB.
            </p>
            {inspectDoc.chunks.map((c) => (
              <div
                key={c.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="mb-1 flex items-center justify-between font-medium text-indigo-600 dark:text-indigo-400">
                  <span>
                    Chunk #{c.chunk_index + 1} • Page {c.page_number ?? 1}
                    {c.section_title ? ` • ${c.section_title}` : ''}
                  </span>
                  <span>~{c.token_estimate} words</span>
                </div>
                <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300">{c.content}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  )
}
