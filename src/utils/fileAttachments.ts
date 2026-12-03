import { MediaAttachment } from '../types/project';

const MAX_DATA_URL_BYTES = 180 * 1024;

function readAsDataUrl(file: File): Promise<string | undefined> {
  return new Promise(resolve => {
    if (!file.type.startsWith('image/') || file.size > MAX_DATA_URL_BYTES) {
      resolve(undefined);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : undefined);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export async function filesToAttachments(files: FileList | File[]): Promise<MediaAttachment[]> {
  const arr = Array.from(files).slice(0, 6);
  const results: MediaAttachment[] = [];

  for (const file of arr) {
    const kind: MediaAttachment['kind'] = file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'other';

    const previewDataUrl = await readAsDataUrl(file);

    results.push({
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      size: file.size,
      mimeType: file.type || 'application/octet-stream',
      kind,
      previewDataUrl,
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
