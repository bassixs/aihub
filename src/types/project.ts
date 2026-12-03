export type LuminousState =
  | 'idle'
  | 'hover'
  | 'focus'
  | 'processing'
  | 'success'
  | 'error'
  | 'cancelled';

export type GlowVariant = 'soft' | 'plumar' | 'vivid';

export type GenerationState = 'processing' | 'success' | 'error' | 'cancelled';

export type AppMode = 'one' | 'canvas' | 'cut';

export type TopBarSection = 'modes' | 'balance' | 'settings' | 'profile';

export type ModelTier = 'lite' | 'ultra';

export type QuickActionId = 'video' | 'cartoon' | 'image' | 'edit';

export type AdapterOutcomeMode = 'success' | 'error';

export interface MediaAttachment {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'video' | 'audio' | 'other';
  hasBlob?: boolean;
  previewDataUrl?: string;
}

export interface GeneratedAsset {
  id: string;
  prompt: string;
  modelId: string;
  modelName: string;
  state: GenerationState;
  progress?: number;
  stageLabel: string;
  sourceAttachments?: MediaAttachment[];
  imageUrl?: string;
  errorMessage?: string;
  isDemoAdapter: true;
  createdAt: number;
}

export interface ProjectMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  attachments?: MediaAttachment[];
  generation?: GeneratedAsset;
  createdAt: number;
}

export interface ProjectDraft {
  text: string;
  attachments: MediaAttachment[];
}

export interface Project {
  id: string;
  title: string;
  initialPrompt: string;
  actionTag?: QuickActionId;
  modelId: string;
  tier: ModelTier;
  coverUrl?: string;
  messages: ProjectMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ModelOption {
  id: string;
  name: string;
  category: 'orchestrator' | 'image' | 'video' | 'audio';
  description: string;
  iconPath?: string;
  tierRequired: ModelTier;
}
