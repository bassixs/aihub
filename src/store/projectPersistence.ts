import type { AppMode, AdapterOutcomeMode, GlowVariant, Project, ProjectDraft } from '../types/project';
import { readErrorMessage, writeLocalStorage, type StorageErrorHandler } from './safeStorage';

const storageKey = 'aihub_v2_state';
const preferenceKeys = ['activeMode', 'reducedMotion', 'glowVariant', 'adapterOutcomeMode'] as const;

interface Preferences {
  activeMode: AppMode;
  reducedMotion: boolean;
  glowVariant: GlowVariant;
  adapterOutcomeMode: AdapterOutcomeMode;
}

interface SavedState extends Partial<Preferences> {
  projects: Project[];
  draftsByProjectId: Record<string, ProjectDraft>;
}

interface Snapshot {
  state: SavedState;
  version: 0;
  revision?: number;
  projectRevisions?: Record<string, number>;
}

interface ProjectRecord {
  project: Project;
  draft?: ProjectDraft;
}

type Revision = number | string | null;

interface Edit {
  base: Revision;
  record?: ProjectRecord;
  removed?: ProjectRecord;
  conflict?: { record: ProjectRecord; revision: Revision };
  useSaved?: boolean;
}

function readSnapshot(onError: StorageErrorHandler): Snapshot | undefined {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === null) return { state: { projects: [], draftsByProjectId: {} }, version: 0 };
    const snapshot: Snapshot = JSON.parse(raw);
    if (!Array.isArray(snapshot?.state?.projects) || snapshot.state.projects.some(
      project => typeof project?.id !== 'string' || !Array.isArray(project.messages)
    )) throw new Error('Invalid project snapshot');
    snapshot.state.draftsByProjectId ??= {};
    return snapshot;
  } catch {
    onError(readErrorMessage);
    return undefined;
  }
}

function getRevision(snapshot: Snapshot, record: ProjectRecord): Revision {
  // Legacy snapshots have no per-project revision. Compare the saved aggregate itself.
  const revisions = snapshot.projectRevisions ?? {};
  return Object.hasOwn(revisions, record.project.id) ? revisions[record.project.id] : JSON.stringify(record);
}

function getRecords(state: SavedState): Map<string, ProjectRecord> {
  return new Map(state.projects.map(project => [project.id, {
    project,
    draft: Object.hasOwn(state.draftsByProjectId, project.id) ? state.draftsByProjectId[project.id] : undefined,
  }]));
}

export function createProjectPersistence(
  onError: StorageErrorHandler,
  replaceLocal: (id: string, record?: ProjectRecord) => void,
  removeUnreferencedMedia: (deleted: ProjectRecord[], retained: ProjectRecord[]) => void
) {
  const initial = readSnapshot(onError);
  const known = new Map(
    initial && [...getRecords(initial.state)].map(([id, record]) => [id, getRevision(initial, record)])
  );
  const pending = new Map<string, Edit>();
  let preferences: Partial<Preferences> = {};
  let saving = false;
  let queued = false;
  let choosing = false;

  function commit(): string[] {
    queued = false;
    const disk = readSnapshot(onError);
    if (!disk) return [];

    const saved = getRecords(disk.state);
    const revisions = new Map(Object.entries(disk.projectRevisions ?? {}));
    const nextRevision = (disk.revision ?? 0) + 1;
    const accepted: string[] = [];
    const deleted: ProjectRecord[] = [];
    const newConflicts: string[] = [];
    const takeSaved: [string, ProjectRecord | undefined, Revision][] = [];
    let changed = Object.keys(preferences).length > 0;

    for (const [id, edit] of pending) {
      const current = saved.get(id);
      const revision = current ? getRevision(disk, current) : null;
      if (edit.useSaved) {
        takeSaved.push([id, current, revision]);
      } else if (!edit.record) {
        // An explicit deletion wins over concurrent edits to that project.
        if (edit.removed) deleted.push(edit.removed);
        if (current) {
          deleted.push(current);
          saved.delete(id);
          revisions.set(id, -nextRevision);
          changed = true;
        }
        accepted.push(id);
      } else if (!current && (edit.base !== null || (revisions.get(id) ?? 0) < 0)) {
        // An edit to a once-saved project can never become a creation.
        onError('Проект удалён в другой вкладке. Правка отклонена, проект не восстановлен.');
        takeSaved.push([id, undefined, null]);
      } else if (current && revision !== edit.base) {
        if (edit.conflict?.revision !== revision) newConflicts.push(id);
        edit.conflict = { record: current, revision };
      } else {
        saved.set(id, edit.record);
        revisions.set(id, nextRevision);
        changed = true;
        accepted.push(id);
      }
    }

    const remaining = [...saved.values()];
    if (changed) {
      const existingIds = new Set(disk.state.projects.map(project => project.id));
      const ordered = [
        ...remaining.filter(({ project }) => !existingIds.has(project.id)).reverse(),
        ...remaining.filter(({ project }) => existingIds.has(project.id)),
      ];
      const snapshot: Snapshot = {
        state: {
          ...disk.state,
          ...preferences,
          projects: ordered.map(({ project }) => project),
          draftsByProjectId: Object.fromEntries(ordered.flatMap(({ project, draft }) => draft ? [[project.id, draft]] : [])),
        },
        version: 0,
        revision: nextRevision,
        projectRevisions: Object.fromEntries(revisions),
      };
      if (writeLocalStorage(storageKey, JSON.stringify(snapshot), onError)) {
        preferences = {};
        for (const id of accepted) {
          if (saved.has(id)) known.set(id, nextRevision);
          else known.delete(id);
          pending.delete(id);
        }
        if (deleted.length > 0) removeUnreferencedMedia(deleted, remaining);
      }
    } else {
      for (const id of accepted) {
        known.delete(id);
        pending.delete(id);
      }
      if (deleted.length > 0) removeUnreferencedMedia(deleted, remaining);
    }

    for (const [id, record, revision] of takeSaved) {
      if (record) known.set(id, revision);
      else known.delete(id);
      pending.delete(id);
      replaceLocal(id, record);
    }
    return newConflicts;
  }

  function offerResolution(ids: Iterable<string>) {
    if (choosing) return;
    choosing = true;
    try {
      for (const id of ids) {
        const edit = pending.get(id);
        if (!edit?.conflict || !edit.record) continue;
        const { record, revision } = edit.conflict;
        const choice = window.prompt(
          'Конфликт сохранения проекта. Изменения в этой вкладке сохранены в памяти.\n\n' +
          `Здесь: «${edit.record.project.title}»\nВ хранилище: «${record.project.title}»\n\n` +
          'Введите 1, чтобы сохранить версию этой вкладки, или 2, чтобы загрузить сохранённую версию. ' +
          'Выбор применяется ко всему проекту, включая историю и черновик. Отмена откладывает решение.'
        )?.trim();
        if (choice === '1' || choice === '2') {
          if (choice === '1') edit.base = revision;
          edit.useSaved = choice === '2';
          edit.conflict = undefined;
          schedule();
        } else {
          onError('Есть конфликт сохранения. Правка в памяти этой вкладки. Вернитесь в неё, чтобы выбрать версию.');
        }
      }
    } finally {
      choosing = false;
    }
  }

  function schedule() {
    queued = true;
    if (saving) return;
    if (!navigator.locks) {
      onError('Не удалось сохранить проекты: браузер не поддерживает блокировку локального хранилища. Правки доступны в этой вкладке.');
      return;
    }
    saving = true;
    void navigator.locks.request(storageKey, commit).then(
      ids => {
        saving = false;
        offerResolution(ids);
        if (queued) schedule();
      },
      () => {
        queued = false;
        saving = false;
        onError('Не удалось получить доступ к записи в локальное хранилище. Правки доступны в этой вкладке.');
      }
    );
  }

  function save(before: SavedState, after: SavedState) {
    let changed = false;
    for (const key of preferenceKeys) {
      if (after[key] !== before[key]) {
        Object.assign(preferences, { [key]: after[key] });
        changed = true;
      }
    }
    if (before.projects !== after.projects || before.draftsByProjectId !== after.draftsByProjectId) {
      const previous = getRecords(before);
      const next = getRecords(after);
      for (const id of new Set([...previous.keys(), ...next.keys()])) {
        const old = previous.get(id);
        const record = next.get(id);
        if (old?.project === record?.project && old?.draft === record?.draft) continue;
        const prior = pending.get(id);
        const base = prior?.base ?? known.get(id) ?? null;
        pending.set(id, { base, record, removed: record ? undefined : old, conflict: record ? prior?.conflict : undefined });
        changed = true;
      }
    }
    if (changed) schedule();
  }

  return { initial: initial?.state, save, resolvePending: () => offerResolution(pending.keys()) };
}
