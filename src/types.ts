export type VoiceName = 'Zephyr' | 'Puck' | 'Charon' | 'Kore' | 'Fenrir';
export type ThinkingLevel = 'low' | 'medium' | 'high';

export interface WebCitation {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  thinkingLevel: ThinkingLevel;
  latencyMs: number;
  citations?: WebCitation[];
  createdAtMs: number;
}

export interface ChatSession {
  id: string;
  title: string;
  lastMessagePreview: string;
  interactionCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export type MemoryCategory = 'preference' | 'fact' | 'workflow' | 'context';

export interface MemoryItem {
  id: string;
  fact: string;
  category: MemoryCategory;
  source: 'assistant' | 'user';
  pinned: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'completed';

export interface TaskItem {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NoteItem {
  id: string;
  title: string;
  content: string;
  topic: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface UserPreferences {
  preferredVoice: VoiceName;
  thinkingLevel: ThinkingLevel;
}

export interface GeneratedThumbnail {
  title: string;
  subtitle: string;
  topic: string;
  svg: string;
}

export interface ClientAction {
  type:
    | 'save_memory'
    | 'create_task'
    | 'complete_task'
    | 'save_note'
    | 'play_music'
    | 'thumbnail_generated'
    | 'web_results'
    | 'standby_jarvis'
    | 'request_vision';
  payload: Record<string, unknown>;
}
