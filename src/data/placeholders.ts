import { QuickActionId } from '../types/project';

export const PROMPT_PLACEHOLDERS: string[] = [
  'Помоги придумать сценарий короткого ролика про утреннюю кофейню',
  'Одна фраза об идее — создадим героя, кадр и первый черновик',
  'Собери визуальную концепцию футуристичного электрокара на закате',
  'Озвучь тизер и подготовь ключевую сцену для презентации продукта',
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
    seedPrompt: 'Кинематографичный ролик: неон ночного Токио после дождя, плавный пролёт камеры',
    defaultModelId: 'seedance-2',
  },
  {
    id: 'cartoon',
    label: 'Создать мультфильм',
    seedPrompt: 'Анимационная сцена: маленький робот находит светящийся кристалл в оранжерее',
    defaultModelId: 'aihub-core-1',
  },
  {
    id: 'image',
    label: 'Создать изображение',
    seedPrompt: 'Минималистичный постер: гора Фудзи на рассвете в мягком холодном тумане',
    defaultModelId: 'nano-banana-pro',
  },
  {
    id: 'edit',
    label: 'Изменить готовое',
    seedPrompt: 'Изменить готовое изображение: добавить мягкий студийный свет и чистый фон',
    defaultModelId: 'flux-2',
  },
];
