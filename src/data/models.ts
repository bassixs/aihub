import { ModelOption, ModelTier } from '../types/project';

export interface TierCapability {
  id: string;
  title: string;
  description: string;
  availableIn: ModelTier[];
  icon: 'brain' | 'image' | 'film' | 'check' | 'audio' | 'mic' | 'users' | 'scan';
}

const BASE = import.meta.env.BASE_URL;
const NOVA_CORE_MODEL_ID = 'nova-core-1';
export const DEFAULT_MODEL_ID = NOVA_CORE_MODEL_ID;

export const AI_MODELS: ModelOption[] = [
  {
    id: NOVA_CORE_MODEL_ID,
    name: 'Nova Core 1.0',
    category: 'orchestrator',
    description: 'Замысел, сценарий и оркестрация генераций',
    iconPath: `${BASE}assets/favicon.svg`,
    tierRequired: 'lite',
  },
  {
    id: 'nano-banana-pro',
    name: 'Nano Banana Pro',
    category: 'image',
    description: 'Фотореализм и точные правки по тексту',
    iconPath: `${BASE}assets/model-icons/nanobanana.svg`,
    tierRequired: 'lite',
  },
  {
    id: 'flux-2',
    name: 'FLUX.2',
    category: 'image',
    description: 'Высокая детализация и художественный стиль',
    iconPath: `${BASE}assets/model-icons/flux.svg`,
    tierRequired: 'lite',
  },
  {
    id: 'gpt-image-2',
    name: 'GPT Image 2',
    category: 'image',
    description: 'Генерация 4K-сцен и работа с текстом',
    iconPath: `${BASE}assets/model-icons/openai.svg`,
    tierRequired: 'ultra',
  },
  {
    id: 'seedance-2',
    name: 'Seedance 2.0',
    category: 'video',
    description: 'Плавные видеосцены и управление камерой',
    iconPath: `${BASE}assets/model-icons/bytedance.svg`,
    tierRequired: 'lite',
  },
  {
    id: 'kling-3',
    name: 'Kling 3.0',
    category: 'video',
    description: 'Кинематографичная динамика и motion control',
    iconPath: `${BASE}assets/model-icons/kling.svg`,
    tierRequired: 'ultra',
  },
  {
    id: 'eleven-v3',
    name: 'Eleven V3',
    category: 'audio',
    description: 'Естественная озвучка, в том числе на русском',
    iconPath: `${BASE}assets/model-icons/elevenlabs.svg`,
    tierRequired: 'lite',
  },
];

export function resolveModel(modelId: string): ModelOption | undefined {
  const canonicalId = modelId === 'aihub-core-1' ? NOVA_CORE_MODEL_ID : modelId;
  return AI_MODELS.find(model => model.id === canonicalId);
}

export const TIER_CAPABILITIES: TierCapability[] = [
  {
    id: 'core',
    title: 'Nova Core 1.0',
    description: 'Замысел, сценарий и постановка сцен (в прототипе — тестовый адаптер)',
    availableIn: ['lite', 'ultra'],
    icon: 'brain',
  },
  {
    id: 'base-models',
    title: 'Основные модели',
    description: 'Изображения и видео до 480p · до 10 с',
    availableIn: ['lite', 'ultra'],
    icon: 'image',
  },
  {
    id: 'unified-balance',
    title: 'One и Canvas Pro',
    description: 'Единый проект и общий баланс для всех сред',
    availableIn: ['lite', 'ultra'],
    icon: 'check',
  },
  {
    id: 'voice-tts',
    title: 'Озвучка',
    description: 'Eleven V3 · готовые голоса, включая русский',
    availableIn: ['lite', 'ultra'],
    icon: 'audio',
  },
  {
    id: 'voice-clone',
    title: 'Собственный голос',
    description: 'Создание по описанию и клонирование доступны в Ultra',
    availableIn: ['ultra'],
    icon: 'mic',
  },
  {
    id: 'character-lib',
    title: 'Библиотека персонажей',
    description: 'До 5 карточек в Lite и без ограничений в Ultra',
    availableIn: ['lite', 'ultra'],
    icon: 'users',
  },
  {
    id: 'human-id',
    title: 'Консистентность лица',
    description: 'Доступна в Ultra после подключения серверных моделей',
    availableIn: ['ultra'],
    icon: 'scan',
  },
];
