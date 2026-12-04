import type { AppMode, AdapterOutcomeMode, GlowVariant, Project, ProjectDraft } from '../types/project';
import { mediaStore, requestResult, runTransaction, snapshotStore } from '../services/localDatabase';

export const storageKey = 'aihub_v2_state';

interface Preferences {
  activeMode: AppMode;
  reducedMotion: boolean;
  glowVariant: GlowVariant;
  adapterOutcomeMode: AdapterOutcomeMode;
}

export interface SavedState extends Partial<Preferences> {
  projects: Project[];
  draftsByProjectId: Record<string, ProjectDraft>;
}

export interface Snapshot {
  state: SavedState;
  version: 0;
  revision?: number;
  projectRevisions?: Record<string, number>;
}

export function parseSnapshot(value: unknown): Snapshot {
  const snapshot = value as Snapshot | undefined;
  if (snapshot?.version !== 0 || !Array.isArray(snapshot.state?.projects) ||
      snapshot.state.projects.some(project => typeof project?.id !== 'string' || !Array.isArray(project.messages))) {
    throw new Error('Invalid project snapshot');
  }
  return { ...snapshot, state: { ...snapshot.state, draftsByProjectId: snapshot.state.draftsByProjectId ?? {} } };
}

export class SnapshotReadError extends Error {}

export async function initializeSnapshot(): Promise<Snapshot> {
  // A record, even when empty, is the migration marker. No record survives an aborted import.
  return runTransaction([snapshotStore], 'readwrite', async tx => {
    const store = tx.objectStore(snapshotStore);
    const current = await requestResult(store.get(storageKey));
    if (current !== undefined) return parseSnapshot(current);

    let imported: Snapshot;
    try {
      const raw = window.localStorage.getItem(storageKey);
      imported = raw === null ? { version: 0, state: { projects: [], draftsByProjectId: {} } } :
        parseSnapshot(JSON.parse(raw));
    } catch {
      throw new SnapshotReadError(
        'Не удалось прочитать прежние проекты из localStorage. Исходные данные сохранены. Повторите загрузку после восстановления доступа или данных.'
      );
    }
    await requestResult(store.add(imported, storageKey));
    return imported;
  });
}

export async function readSnapshot(): Promise<Snapshot> {
  return runTransaction([snapshotStore], 'readonly', async tx =>
    parseSnapshot(await requestResult(tx.objectStore(snapshotStore).get(storageKey)))
  );
}

export async function updateSnapshot<T>(
  update: (snapshot: Snapshot, blobs: IDBObjectStore) => Promise<{ snapshot?: Snapshot; result: T }>
): Promise<T> {
  return runTransaction([snapshotStore, mediaStore], 'readwrite', async tx => {
    const store = tx.objectStore(snapshotStore);
    const current = parseSnapshot(await requestResult(store.get(storageKey)));
    const { snapshot, result } = await update(current, tx.objectStore(mediaStore));
    if (snapshot) await requestResult(store.put(snapshot, storageKey));
    return result;
  });
}
