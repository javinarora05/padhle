export interface User {
  id: string
  email: string
  full_name: string
  preferred_model: string | null
  study_goal_minutes_per_day: number
  created_at: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
  /** Access-token lifetime in seconds. */
  expires_in?: number
  user: User
}

export interface DocumentItem {
  id: string
  title: string
  source_type: 'pdf' | 'image' | 'text' | 'url' | 'notes' | string
  original_filename: string | null
  source_url: string | null
  mime_type: string | null
  file_size_bytes: number
  page_count: number
  word_count: number
  chunk_count: number
  status: 'pending' | 'processing' | 'completed' | 'failed'
  error_message: string | null
  metadata_json: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface DocumentChunk {
  id: string
  chunk_index: number
  page_number: number | null
  section_title: string | null
  content: string
  token_estimate: number
}

export interface DocumentDetail extends DocumentItem {
  raw_text_preview: string
  chunks: DocumentChunk[]
}

export interface SyllabusNode {
  id: string
  parent_id: string | null
  title: string
  description: string | null
  node_type: 'subject' | 'chapter' | 'topic' | 'subtopic'
  order_index: number
  is_ai_suggested: boolean
  is_completed: boolean
  source_document_id: string | null
  source_chunk_ids: string[]
  estimated_minutes: number
  mastery_score: number | null
  mastery_status: string | null
  created_at: string
  updated_at: string
  children: SyllabusNode[]
}

export interface Citation {
  chunk_id: string
  document_id: string
  document_title: string
  page_number: number | null
  section_title: string | null
  excerpt: string
  similarity: number
}

export interface ChatMessage {
  id: string
  session_id: string
  role: 'user' | 'assistant'
  content: string
  grounding_status: string | null
  citations_json: Citation[]
  model_used: string | null
  created_at: string
}

export interface ChatSession {
  id: string
  title: string
  syllabus_node_id: string | null
  difficulty_level: 'beginner' | 'intermediate' | 'advanced'
  created_at: string
  updated_at: string
}

export interface ChatSessionDetail extends ChatSession {
  messages: ChatMessage[]
}

export interface PracticeQuestionPublic {
  id: string
  topic_id: string | null
  topic_name: string
  question_type: string
  difficulty: string
  question_text: string
  options_json: string[] | null
  marks: number
  order_index: number
}

export interface EvaluationDetails {
  score: number
  max_marks: number
  conceptual_correctness: number
  completeness: number
  terminology: number
  logical_reasoning: number
  what_was_correct: string[]
  what_was_missing: string[]
  what_was_incorrect: string[]
  misconceptions: string[]
  suggested_improvements: string
  recommended_next_topic: string
}

export interface PracticeQuestionEvaluated extends PracticeQuestionPublic {
  expected_answer: string
  explanation: string
  source_references_json: Array<{
    chunk_id: string
    document_id: string
    document_title: string
    page_number: number
    excerpt: string
  }>
  user_answer: string | null
  is_correct: boolean | null
  earned_marks: number | null
  evaluation_json: EvaluationDetails | null
}

export interface PracticeSessionSummary {
  id: string
  topic_id: string | null
  topic_name: string
  difficulty: string
  question_type: string
  total_questions: number
  total_marks: number
  earned_marks: number | null
  status: 'in_progress' | 'submitted'
  created_at: string
  submitted_at: string | null
}

export interface PracticeSessionDetail {
  id: string
  topic_id: string | null
  topic_name: string
  difficulty: string
  question_type: string
  total_questions: number
  total_marks: number
  earned_marks: number | null
  status: 'in_progress' | 'submitted'
  created_at: string
  submitted_at: string | null
  questions: Array<PracticeQuestionPublic | PracticeQuestionEvaluated>
}

export interface MasteryBreakdown {
  id: string
  topic_id: string | null
  topic_name: string
  mastery_score: number
  status: 'strong' | 'moderate' | 'weak' | 'misunderstood' | 'needs_revision'
  attempts_count: number
  correct_count: number
  consecutive_mistakes: number
  practice_accuracy_score: number
  evaluation_quality_score: number
  difficulty_weighted_score: number
  recency_score: number
  revision_score: number
  mistake_penalty: number
  misconceptions_json: string[]
  last_practiced_at: string | null
  explanation: string
}

export interface RevisionItem {
  id: string
  topic_id: string | null
  topic_name: string
  repetition_count: number
  interval_days: number
  ease_factor: number
  last_recall_quality: number | null
  last_reviewed_at: string | null
  next_review_at: string
  status: string
  bucket: 'overdue' | 'today' | 'upcoming' | 'completed'
  notes: string | null
}

export interface RevisionLog {
  id: string
  revision_item_id: string
  topic_name: string
  recall_quality: number
  previous_interval_days: number
  new_interval_days: number
  duration_minutes: number
  reviewed_at: string
}

export interface DailyActivityPoint {
  date: string
  study_minutes: number
  practice_questions: number
  accuracy_pct: number
  revisions_completed: number
}

export interface ActionableInsight {
  id: string
  severity: 'info' | 'warning' | 'success' | 'action'
  title: string
  description: string
  action_label: string
  action_route: string
}

export interface DashboardSummary {
  total_study_minutes: number
  overall_progress_pct: number
  topics_completed: number
  total_topics: number
  topics_requiring_attention: number
  current_streak_days: number
  upcoming_revisions_count: number
  overdue_revisions_count: number
  documents_count: number
  recent_documents: Array<{
    id: string
    title: string
    source_type: string
    status: string
    word_count: number
    chunk_count: number
    created_at: string
  }>
  upcoming_revisions: RevisionItem[]
  recommended_practice: Array<{
    topic_id: string | null
    topic_name: string
    mastery_score: number
    status: string
    recommended_difficulty: string
    reason: string
  }>
  weekly_activity: DailyActivityPoint[]
  insights: ActionableInsight[]
}

export interface ProgressAnalytics {
  topic_masteries: MasteryBreakdown[]
  weekly_performance: DailyActivityPoint[]
  accuracy_trend: Array<{
    session_id: string
    topic: string
    date: string
    accuracy_pct: number
    difficulty: string
  }>
  weak_topic_trends: Array<{
    topic: string
    mastery_score: number
    status: string
    consecutive_mistakes: number
    misconceptions: string[]
  }>
  current_streak_days: number
  longest_streak_days: number
  total_study_minutes: number
  revision_completion_rate_pct: number
  total_practice_sessions: number
  average_accuracy_pct: number
}

export interface AIHealthStatus {
  ollama_available: boolean
  ollama_base_url: string
  active_model: string
  available_models: string[]
  embedding_model: string
  embedding_device: string
  embedding_backend: string
  ocr_available: boolean
  vector_count: number
  database_dialect: string
}

export interface StudyPack {
  documents_count: number
  syllabus_topics_count: number
  flashcards: Array<{
    id: string
    topic: string
    document_title: string
    page_number: number
    front: string
    back: string
  }>
  weak_topics_guide: Array<{
    topic_name: string
    mastery_score: number
    status: string
    misconceptions: string[]
    explanation: string
  }>
  revisions_due: number
}
