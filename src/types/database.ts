export type DocumentCategory =
  | 'Notes'
  | 'Syllabus'
  | 'Question Papers'
  | 'Timetables'
  | 'Notices'
  | 'Handbook'
  | 'General';

export type DocumentVisibility = 'private' | 'shared';
export type DocumentShareStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected';
export type DocumentFileType = 'pdf' | 'docx' | 'txt' | 'md';
export type DocumentStatus = 'uploading' | 'processing' | 'ready' | 'failed';

export interface DocumentRecord {
  id: string;
  title: string;
  category: DocumentCategory;
  owner_id: string;
  visibility: DocumentVisibility;
  share_status: DocumentShareStatus;
  file_path: string;
  file_type: DocumentFileType;
  file_size: number;
  file_hash: string;
  status: DocumentStatus;
  error_message: string | null;
  rejection_reason: string | null;
  is_temporary: boolean;
  session_token: string | null;
  expires_at: string | null;
  uploaded_by: string;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface FolderRecord {
  id: string;
  user_id: string;
  name: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventRecord {
  id: string;
  title: string;
  description: string;
  event_date: string;
  venue: string;
  status: 'draft' | 'published' | 'unpublished';
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudyPlanRecord {
  id: string;
  user_id: string;
  subject: string;
  topics: string[];
  exam_date: string;
  prep_level: 'beginner' | 'intermediate' | 'advanced';
  daily_hours: number;
  plan_data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface FeedbackRecord {
  id: string;
  user_id: string;
  message_id: string;
  rating: 'up' | 'down';
  category: string | null;
  comment: string | null;
  created_at: string;
}

export interface AdminOverviewStats {
  total_documents: number;
  pending_review_documents: number;
  approved_ready_documents: number;
  total_events: number;
  published_events: number;
  total_requests: number;
  total_input_tokens: number;
  total_output_tokens: number;
}
