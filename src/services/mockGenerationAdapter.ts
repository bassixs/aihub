import { AdapterOutcomeMode, MediaAttachment } from '../types/project';

export interface MockGenerationProgress {
  stageLabel: string;
}

export interface MockGenerationResult {
  imageUrl: string;
  assistantSummary: string;
  modelName: string;
}

export interface RunMockGenerationParams {
  prompt: string;
  modelId: string;
  modelName: string;
  attachments?: MediaAttachment[];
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
 * Не придумывает искусственные проценты прогресса; передаёт честные этапы выполнения.
 */
export async function runMockGeneration({
  prompt,
  modelName,
  attachments = [],
  outcomeMode = 'success',
  signal,
  stepDelayMs = 460,
  onProgress,
}: RunMockGenerationParams): Promise<MockGenerationResult> {
  const stages: MockGenerationProgress[] = [
    { stageLabel: 'Тестовый адаптер: анализ замысла…' },
    { stageLabel: 'Тестовый адаптер: построение композиции…' },
    { stageLabel: 'Тестовый адаптер: световая проработка…' },
    { stageLabel: 'Тестовый адаптер: подготовка превью…' },
  ];

  for (let i = 0; i < stages.length; i++) {
    if (signal.aborted) {
      throw new DOMException('Generation cancelled', 'AbortError');
    }
    onProgress(stages[i]);
    await waitWithAbort(stepDelayMs, signal);
    if (outcomeMode === 'error' && i >= 1) {
      throw new Error('Тестовый адаптер смоделировал ошибку генерации (без обращения к AI API)');
    }
  }

  const attachmentNote =
    attachments.length > 0 ? ` Учтено вложений: ${attachments.length}.` : '';

  return {
    imageUrl: pickGalleryImage(prompt),
    modelName,
    assistantSummary:
      `Черновик сформирован через локальный тестовый адаптер (${modelName}).${attachmentNote} ` +
      'Реальные нейросети и серверный рендеринг будут подключены на следующих этапах.',
  };
}
