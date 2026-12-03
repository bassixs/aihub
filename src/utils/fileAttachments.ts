import { saveMediaBlob } from '../services/mediaStorage';
import { MediaAttachment } from '../types/project';

/**
 * Сохраняет содержимое прикреплённых файлов в IndexedDB (Blob),
 * а в состояние и localStorage передаёт только компактные метаданные.
 */
export async function filesToAttachments(files: FileList | File[]): Promise<MediaAttachment[]> {
  const arr = Array.from(files).slice(0, 8);
  const results: MediaAttachment[] = [];

  for (const file of arr) {
    const kind: MediaAttachment['kind'] = file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'other';

    const id = `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    await saveMediaBlob(id, file);

    results.push({
      id,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      kind,
      hasBlob: true,
    });
  }

  return results;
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
