import { AdapterOutcomeMode } from '../types/project';

export interface MockGenerationProgress {
  progress: number;
  stageLabel: string;
}

export interface MockGenerationResult {
  imageUrl: string;
  assistantSummary: string;
  modelName: string;
}

export interface RunMockGenerationParams {
  prompt: string;
  modelName: string;
  outcomeMode?: AdapterOutcomeMode;
  signal: AbortSignal;
  stepDelayMs?: number;
  onProgress: (info: MockGenerationProgress) => void;
}

const BASE = import.meta.env.BASE_URL;

const DEMO_GALLERY_IMAGES = [
  `${BASE}assets/gallery/fuji-pagoda.webp`,
  `${BASE}assets/gallery/sakura-lake.webp`,
  `${BASE}assets/gallery/y2k-mustang.webp`,
  `${BASE}assets/gallery/y2k-girl.webp`,
];

function pickGalleryImage(prompt: string): string {
  const lower = prompt.toLowerCase();
  if (lower.includes('фудзи') || lower.includes('гор')) return DEMO_GALLERY_IMAGES[0];
  if (lower.includes('озер') || lower.includes('сакур') || lower.includes('закат')) return DEMO_GALLERY_IMAGES[1];
  if (lower.includes('авто') || lower.includes('кар') || lower.includes('машин')) return DEMO_GALLERY_IMAGES[2];
  let hash = 0;
  for (let i = 0; i < prompt.length; i++) {
    hash = (hash * 31 + prompt.charCodeAt(i)) >>> 0;
  }
  return DEMO_GALLERY_IMAGES[hash % DEMO_GALLERY_IMAGES.length];
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Generation cancelled', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('Generation cancelled', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Явно обозначенный тестовый адаптер генерации (без обращения к реальным AI API).
 * Позволяет достоверно продемонстрировать состояния processing, success, error и cancelled.
 */
export async function runMockGeneration({
  prompt,
  modelName,
  outcomeMode = 'success',
  signal,
  stepDelayMs = 420,
  onProgress,
}: RunMockGenerationParams): Promise<MockGenerationResult> {
  const stages: MockGenerationProgress[] = [
    { progress: 18, stageLabel: 'Тестовый адаптер: разбор замысла…' },
    { progress: 46, stageLabel: 'Тестовый адаптер: построение композиции…' },
    { progress: 78, stageLabel: 'Тестовый адаптер: световая проработка…' },
    { progress: 96, stageLabel: 'Тестовый адаптер: финализация превью…' },
  ];

  for (const stage of stages) {
    if (signal.aborted) {
      throw new DOMException('Generation cancelled', 'AbortError');
    }
    onProgress(stage);
    await waitWithAbort(stepDelayMs, signal);
    if (outcomeMode === 'error' && stage.progress >= 46) {
      throw new Error('Тестовый адаптер смоделировал ошибку генерации (без обращения к AI API)');
    }
  }

  return {
    imageUrl: pickGalleryImage(prompt),
    modelName,
    assistantSummary:
      `Черновик сформирован через локальный тестовый адаптер (${modelName}). ` +
      'Подключение реальных нейросетей и серверного рендеринга запланировано на следующих этапах.',
  };
}
