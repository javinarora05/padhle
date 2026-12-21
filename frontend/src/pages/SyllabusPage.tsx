import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Edit3,
  FolderKanban,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from '../components/ui'
import { api, ApiError } from '../services/api'
import type { SyllabusNode } from '../types/api'

export function SyllabusPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [replaceExisting, setReplaceExisting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; msg: string } | null>(null)

  const [modalOpen, setModalOpen] = useState(false)
  const [editingNode, setEditingNode] = useState<SyllabusNode | null>(null)
  const [parentId, setParentId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [nodeType, setNodeType] = useState<'subject' | 'chapter' | 'topic' | 'subtopic'>('topic')
  const [estimatedMinutes, setEstimatedMinutes] = useState(30)

  const { data: tree, isLoading } = useQuery({
    queryKey: ['syllabus'],
    queryFn: api.syllabus.get,
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['syllabus'] })
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const generateMutation = useMutation({
    mutationFn: () => api.syllabus.generate({ replace_existing: replaceExisting }),
    onSuccess: (res) => {
      setFeedback({
        type: 'success',
        msg: `Generated ${res.generated_count} syllabus nodes (${res.mode} extraction).`,
      })
      refresh()
    },
    onError: (err) =>
      setFeedback({ type: 'error', msg: err instanceof ApiError ? err.message : 'Generation failed.' }),
  })

  const saveNodeMutation = useMutation({
    mutationFn: () => {
      if (editingNode) {
        return api.syllabus.updateNode(editingNode.id, {
          title,
          description: description || null,
          node_type: nodeType,
          estimated_minutes: estimatedMinutes,
        })
      }
      return api.syllabus.createNode({
        parent_id: parentId,
        title,
        description: description || undefined,
        node_type: nodeType,
        estimated_minutes: estimatedMinutes,
      })
    },
    onSuccess: () => {
      setModalOpen(false)
      setEditingNode(null)
      refresh()
    },
  })

  const toggleMutation = useMutation({
    mutationFn: (node: SyllabusNode) =>
      api.syllabus.updateNode(node.id, { is_completed: !node.is_completed }),
    onSuccess: () => refresh(),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.syllabus.deleteNode(id),
    onSuccess: () => refresh(),
  })

  const openCreateModal = (pId: string | null, defaultType: 'subject' | 'chapter' | 'topic' | 'subtopic') => {
    setEditingNode(null)
    setParentId(pId)
    setTitle('')
    setDescription('')
    setNodeType(defaultType)
    setEstimatedMinutes(30)
    setModalOpen(true)
  }

  const openEditModal = (node: SyllabusNode) => {
    setEditingNode(node)
    setParentId(node.parent_id)
    setTitle(node.title)
    setDescription(node.description || '')
    setNodeType(node.node_type)
    setEstimatedMinutes(node.estimated_minutes)
    setModalOpen(true)
  }

  const renderNode = (node: SyllabusNode, depth = 0) => {
    const isExpanded = expanded[node.id] ?? true
    const hasChildren = node.children && node.children.length > 0
    const nextChildType =
      node.node_type === 'subject'
        ? 'chapter'
        : node.node_type === 'chapter'
          ? 'topic'
          : 'subtopic'

    return (
      <div key={node.id} className="space-y-1.5">
        <div
          className="group flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#ECE5DE] bg-white px-3.5 py-2.5 hover:border-[#161514]/40 dark:border-[#2C2824] dark:bg-[#1C1A17]"
          style={{ marginLeft: `${depth * 20}px` }}
        >
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setExpanded((e) => ({ ...e, [node.id]: !isExpanded }))}
              className="rounded-full p-1 text-[#6E6A66] hover:bg-[#F5EFEA] dark:hover:bg-[#272420] cursor-pointer"
            >
              {hasChildren ? (
                isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />
              ) : (
                <span className="inline-block w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => toggleMutation.mutate(node)}
              title={node.is_completed ? 'Mark incomplete' : 'Mark completed'}
              className="cursor-pointer"
            >
              {node.is_completed ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <Circle className="h-4 w-4 text-[#C7BEB5] dark:text-[#57514B]" />
              )}
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-sm font-medium ${
                    node.is_completed
                      ? 'text-[#9A948D] line-through'
                      : 'text-[#161514] dark:text-[#F5F2EE]'
                  }`}
                >
                  {node.title}
                </span>
                <Badge variant="neutral">{node.node_type}</Badge>
                {node.is_ai_suggested && (
                  <Badge variant="warning">AI Suggestion (Verify Source)</Badge>
                )}
                {node.source_chunk_ids.length > 0 && (
                  <Badge variant="indigo">{node.source_chunk_ids.length} source ref(s)</Badge>
                )}
                {node.mastery_score !== null && (
                  <Badge
                    variant={
                      node.mastery_score >= 80
                        ? 'success'
                        : node.mastery_score < 55
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    Mastery {node.mastery_score}%
                  </Badge>
                )}
              </div>
              {node.description && (
                <p className="mt-0.5 line-clamp-1 text-xs text-[#6E6A66] dark:text-[#A39D96]">
                  {node.description}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigate(`/practice?topic=${encodeURIComponent(node.title)}`)}
            >
              Practice
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Ask AI Tutor"
              onClick={() => navigate(`/tutor?topic=${encodeURIComponent(node.title)}`)}
            >
              <Bot className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Add child topic"
              onClick={() => openCreateModal(node.id, nextChildType)}
            >
              <Plus className="h-3.5 w-3.5" />
            </Button>
            <Button size="sm" variant="ghost" title="Edit" onClick={() => openEditModal(node)}>
              <Edit3 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Delete"
              className="text-[#D94854]"
              onClick={() => deleteMutation.mutate(node.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="space-y-1.5">{node.children.map((ch) => renderNode(ch, depth + 1))}</div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-[#161514] dark:text-[#F5F2EE]">
            My Syllabus
          </h2>
          <p className="text-sm text-[#6E6A66] dark:text-[#A39D96]">
            Auto-extracted topic hierarchy linked to your uploaded documents, fully editable.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-1.5 rounded-full bg-[#F5EFEA] px-3 py-1.5 text-xs text-[#4C4844] dark:bg-[#1C1A17] dark:text-[#D8D2CA]">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              className="rounded border-slate-300"
            />
            Replace existing
          </label>
          <Button variant="secondary" onClick={() => openCreateModal(null, 'subject')}>
            <Plus className="h-4 w-4" />
            Add Subject
          </Button>
          <Button onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
            <Sparkles className="h-4 w-4" />
            {generateMutation.isPending ? 'Generating...' : 'Generate from Materials'}
          </Button>
        </div>
      </div>

      {feedback && (
        <AlertBanner
          variant={feedback.type === 'success' ? 'success' : 'error'}
          message={feedback.msg}
        />
      )}

      <Card className="bg-[#F5EFEA]/65 p-5 dark:bg-[#1C1A17]/70">
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : !tree || tree.length === 0 ? (
          <EmptyState
            icon={<FolderKanban className="h-5 w-5" />}
            title="No syllabus nodes yet"
            description="Upload study materials first, then click 'Generate from Materials' or add subjects manually."
            action={
              <Button onClick={() => generateMutation.mutate()} disabled={generateMutation.isPending}>
                <Sparkles className="h-4 w-4" />
                Generate Syllabus
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">{tree.map((node) => renderNode(node, 0))}</div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingNode ? 'Edit Syllabus Topic' : 'Add Syllabus Topic'}
      >
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Title
            </label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Dynamic Programming" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
                Type
              </label>
              <Select
                value={nodeType}
                onChange={(e) => setNodeType(e.target.value as typeof nodeType)}
              >
                <option value="subject">Subject</option>
                <option value="chapter">Chapter</option>
                <option value="topic">Topic</option>
                <option value="subtopic">Subtopic</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
                Est. Minutes
              </label>
              <Input
                type="number"
                min={5}
                max={600}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(Number(e.target.value) || 30)}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#4C4844] dark:text-[#D8D2CA]">
              Notes / Description
            </label>
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional summary of key concepts..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!title.trim() || saveNodeMutation.isPending}
              onClick={() => saveNodeMutation.mutate()}
            >
              {saveNodeMutation.isPending ? 'Saving...' : 'Save'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
