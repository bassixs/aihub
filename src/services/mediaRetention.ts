import { deleteMediaBlobs, forgetMediaFallback, listMediaIds } from './mediaStorage';
import type { Project, ProjectDraft } from '../types/project';
import { readSnapshot, storageKey } from '../store/snapshotDatabase';

const mediaLock = (id: string) => `aihub-media:${id}`;
const pins = new Map<string, { count: number; ready: Promise<void>; release: () => void }>();

export function collectMediaIds(project: Project, draft?: ProjectDraft): string[] {
  const attachments = [
    ...(draft?.attachments ?? []),
    ...project.messages.flatMap(message => [
      ...(message.attachments ?? []),
      ...(message.generation?.sourceAttachments ?? []),
    ]),
  ];
  return attachments.filter(attachment => attachment.hasBlob).map(attachment => attachment.id);
}

export function retainMedia(id: string) {
  let pin = pins.get(id);
  if (!pin) {
    let release!: () => void;
    const lifetime = new Promise<void>(resolve => { release = resolve; });
    const ready = new Promise<void>((resolve, reject) => {
      if (!navigator.locks) {
        resolve();
        return;
      }
      void navigator.locks.request(mediaLock(id), { mode: 'shared' }, () => {
        resolve();
        return lifetime;
      }).catch(reject);
    });
    // The owner still holds the ref in memory if a browser refuses the request.
    void ready.catch(() => {});
    pin = { count: 0, ready, release };
    pins.set(id, pin);
  }
  pin.count++;
  let released = false;
  return {
    ready: pin.ready,
    release: () => {
      if (released) return;
      released = true;
      if (--pin.count === 0) {
        pins.delete(id);
        pin.release();
        forgetMediaFallback(id);
      }
    },
  };
}

export function trackLiveMedia() {
  const owned = new Map<string, ReturnType<typeof retainMedia>>();
  return (ids: Iterable<string>) => {
    const next = new Set(ids);
    for (const id of next) {
      if (!owned.has(id)) owned.set(id, retainMedia(id));
    }
    for (const [id, pin] of owned) {
      if (!next.has(id)) {
        owned.delete(id);
        pin.release();
      }
    }
  };
}

// The caller holds the snapshot lock and has re-read the durable references.
export async function collectUnusedMedia(savedIds: Set<string>, candidates?: string[]) {
  if (!navigator.locks || typeof indexedDB === 'undefined') return;
  const ids = candidates ?? await listMediaIds();
  await Promise.all(ids.filter(id => !savedIds.has(id) && !pins.has(id)).map(id =>
    navigator.locks.request(mediaLock(id), { ifAvailable: true }, lock => lock ? deleteMediaBlobs([id]) : undefined)
  ));
}

export async function discardUnreferencedMedia(ids: string[]) {
  if (ids.length === 0 || !navigator.locks || typeof indexedDB === 'undefined') return;
  try {
    await navigator.locks.request(storageKey, { ifAvailable: true }, async lock => {
      if (!lock) return;
      const { state } = await readSnapshot();
      const saved = new Set(state.projects.flatMap(project => collectMediaIds(project, state.draftsByProjectId[project.id])));
      await collectUnusedMedia(saved, ids);
    });
  } catch { /* The existing maintenance pass retries on a later opportunity. */ }
}
