import { QuickActionId } from '../types/project';

export const PROMPT_PLACEHOLDERS: string[] = [
  'Помоги придумать сценарий',
  'Одна фраза об идее — герой и первый черновик',
  'Опиши сцену, свет и настроение кадра',
  'Загрузи фото или видео для быстрой доработки',
];

export interface QuickActionItem {
  id: QuickActionId;
  label: string;
  seedPrompt: string;
  defaultModelId: string;
}

export const QUICK_ACTIONS: QuickActionItem[] = [
  {
    id: 'video',
    label: 'Создать видео',
    seedPrompt: 'Короткий кинематографичный ролик в холодном утреннем свете',
    defaultModelId: 'seedance-2',
  },
  {
    id: 'cartoon',
    label: 'Создать мультфильм',
    seedPrompt: 'Анимационная сцена: маленький робот находит светящийся кристалл',
    defaultModelId: 'aihub-core-1',
  },
  {
    id: 'image',
    label: 'Создать изображение',
    seedPrompt: 'Гора Фудзи на рассвете в мягком холодном тумане',
    defaultModelId: 'nano-banana-pro',
  },
  {
    id: 'edit',
    label: 'Изменить готовое',
    seedPrompt: 'Улучшить свет, чистоту кадра и цветовую глубину',
    defaultModelId: 'flux-2',
  },
];
