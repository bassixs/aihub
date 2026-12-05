import { saveMediaBlob } from '../services/mediaStorage';
import { discardUnreferencedMedia, retainMedia } from '../services/mediaRetention';
import type { MediaAttachment } from '../types/project';

const mib = 1024 * 1024;
const maxFiles = 8;
const maxFileBytes = 16 * mib;
const maxTotalBytes = 32 * mib;
const allowedTypes = new Map<string, MediaAttachment['kind']>([
  ...['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif'].map(type => [type, 'image'] as const),
  ...['video/mp4', 'video/webm', 'video/quicktime'].map(type => [type, 'video'] as const),
  ...['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm', 'audio/aac', 'audio/flac']
    .map(type => [type, 'audio'] as const),
]);

const uploads = new Set<string>();

function checkLimits(file: { size: number }, current: MediaAttachment[]): string | undefined {
  if (current.length >= maxFiles) return 'Можно прикрепить не более 8 файлов.';
  if (current.reduce((sum, item) => sum + item.size, file.size) > maxTotalBytes) {
    return 'Общий объём вложений не должен превышать 32 МиБ.';
  }
}

export async function filesToAttachments(
  files: FileList | File[],
  target: string,
  current: () => MediaAttachment[] | undefined,
  apply: (attachments: MediaAttachment[]) => void
): Promise<string> {
  if (uploads.has(target)) return 'Дождитесь загрузки текущих вложений и попробуйте снова.';
  uploads.add(target);
  const notices = new Set<string>();
  const uploaded: MediaAttachment[] = [];
  const pins: ReturnType<typeof retainMedia>[] = [];
  let attached: MediaAttachment[] = [];
  try {
    for (const file of Array.from(files)) {
      const currentAttachments = current();
      if (!currentAttachments) break;

      const mimeType = file.type.toLowerCase();
      const kind = allowedTypes.get(mimeType);
      if (!kind || file.size === 0 || file.size > maxFileBytes) {
        notices.add(!kind ? 'Этот тип файла не поддерживается.' : file.size === 0
          ? 'Пустой файл нельзя прикрепить.' : 'Размер файла не должен превышать 16 МиБ.');
        continue;
      }

      const limit = checkLimits(file, [...currentAttachments, ...uploaded]);
      if (limit) {
        notices.add(limit);
        continue;
      }

      const id = 'att_' + crypto.randomUUID();
      const pin = retainMedia(id);
      pins.push(pin);
      const canPersist = Boolean(navigator.locks) && await pin.ready.then(() => true, () => false);
      const status = await saveMediaBlob(id, file, canPersist);
      if (status === 'failed') {
        notices.add('Не удалось сохранить файл. Временная память заполнена.');
        continue;
      }
      if (status === 'temporary') {
        notices.add('Не удалось записать вложение в IndexedDB. Оно доступно только в этой вкладке. Удалите его и прикрепите файл снова.');
      }
      uploaded.push({ id, name: file.name, size: file.size, mimeType, kind, hasBlob: true });
    }
    const latest = current();
    if (latest) {
      const next: MediaAttachment[] = [];
      for (const item of uploaded) {
        const limit = checkLimits(item, [...latest, ...next]);
        if (limit) notices.add(limit);
        else next.push(item);
      }
      if (next.length > 0) apply(next);
      attached = next;
    }
  } finally {
    uploads.delete(target);
    pins.forEach(pin => pin.release());
    const accepted = new Set(attached.map(item => item.id));
    void discardUnreferencedMedia(uploaded.filter(item => !accepted.has(item.id)).map(item => item.id));
  }
  return [...notices].join(' ');
}

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}
