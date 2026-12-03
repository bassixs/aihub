import type { AppMode, AdapterOutcomeMode, GlowVariant, Project, ProjectDraft } from '../types/project';
import { readErrorMessage, writeLocalStorage, type StorageErrorHandler } from './safeStorage';
import { collectMediaIds, collectUnusedMedia } from '../services/mediaRetention';
import { findMissingMedia } from '../services/mediaStorage';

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

const mediaIds = ({ project, draft }: ProjectRecord) => collectMediaIds(project, draft);

export function createProjectPersistence(
  onError: StorageErrorHandler,
  replaceLocal: (id: string, record?: ProjectRecord) => void,
  protectNavigation: boolean,
  observeDeletions: (ids: ReadonlySet<string>) => void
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
  let unloadWarning = false;
  function reportDeletions(snapshot: Snapshot) {
    observeDeletions(new Set(Object.entries(snapshot.projectRevisions ?? {})
      .filter(([, revision]) => revision < 0).map(([id]) => id)));
  }
  function beforeUnload(event: BeforeUnloadEvent) {
    event.preventDefault();
    event.returnValue = true;
  }

  function updateUnloadWarning() {
    const dirty = pending.size > 0 || Object.keys(preferences).length > 0;
    if (!protectNavigation || dirty === unloadWarning) return;
    unloadWarning = dirty;
    if (dirty) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
  }

  async function cleanupMedia() {
    if (!navigator.locks || typeof indexedDB === 'undefined') return;
    try {
      await navigator.locks.request(storageKey, { ifAvailable: true }, lock => {
        if (!lock) return;
        const disk = readSnapshot(onError);
        if (disk) return collectUnusedMedia(new Set([...getRecords(disk.state).values()].flatMap(mediaIds)));
      });
    } catch { /* Keep bytes and retry during the next maintenance pass. */ }
  }

  if (protectNavigation) {
    // Other tabs can disappear without running any cleanup code. Browser-held pins expire with them.
    window.setInterval(cleanupMedia, 15_000);
    window.addEventListener('storage', event => {
      if (event.key !== storageKey) return;
      const disk = readSnapshot(onError);
      if (disk) reportDeletions(disk);
    });
  }

  async function commit(): Promise<string[]> {
    queued = false;
    const disk = readSnapshot(onError);
    if (!disk) return [];
    reportDeletions(disk);

    const saved = getRecords(disk.state);
    const edits = new Map(pending);
    const savingPreferences = preferences;
    const revisions = new Map(Object.entries(disk.projectRevisions ?? {}));
    const nextRevision = (disk.revision ?? 0) + 1;
    const accepted: string[] = [];
    const removedMedia = new Set<string>();
    const newConflicts: string[] = [];
    const takeSaved: [string, ProjectRecord | undefined, Revision][] = [];
    let changed = Object.keys(savingPreferences).length > 0;

    // Validate only records that this transaction can write. Conflicts and explicit deletes
    // must still resolve even if an attachment in the discarded version is unavailable.
    const validate = new Map<string, string[]>();
    for (const [id, edit] of edits) {
      if (!edit.record || edit.useSaved) continue;
      const current = saved.get(id);
      const canWrite = current ? getRevision(disk, current) === edit.base :
        edit.base === null && (revisions.get(id) ?? 0) >= 0;
      if (canWrite) validate.set(id, mediaIds(edit.record));
    }
    const referenced = [...new Set([...validate.values()].flat())];
    let unavailable: Set<string>;
    try {
      unavailable = referenced.length ? await findMissingMedia(referenced) : new Set();
    } catch {
      unavailable = new Set(referenced);
    }

    for (const [id, edit] of edits) {
      if (pending.get(id) !== edit) continue;
      const current = saved.get(id);
      const revision = current ? getRevision(disk, current) : null;
      if (edit.useSaved) {
        if (edit.record) mediaIds(edit.record).forEach(id => removedMedia.add(id));
        takeSaved.push([id, current, revision]);
      } else if (!edit.record) {
        // An explicit deletion wins over concurrent edits to that project.
        if (edit.removed) mediaIds(edit.removed).forEach(id => removedMedia.add(id));
        if (current) {
          mediaIds(current).forEach(id => removedMedia.add(id));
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
      } else if (validate.get(id)?.some(id => unavailable.has(id))) {
        onError('Не удалось сохранить проект: вложение отсутствует или IndexedDB недоступна. Правка осталась в этой вкладке. Удалите недоступное вложение или прикрепите файл снова.');
      } else {
        if (current) mediaIds(current).forEach(id => removedMedia.add(id));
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
          ...savingPreferences,
          projects: ordered.map(({ project }) => project),
          draftsByProjectId: Object.fromEntries(ordered.flatMap(({ project, draft }) => draft ? [[project.id, draft]] : [])),
        },
        version: 0,
        revision: nextRevision,
        projectRevisions: Object.fromEntries(revisions),
      };
      if (writeLocalStorage(storageKey, JSON.stringify(snapshot), onError)) {
        reportDeletions(snapshot);
        for (const key of preferenceKeys) {
          if (preferences[key] === savingPreferences[key]) delete preferences[key];
        }
        for (const id of accepted) {
          if (saved.has(id)) known.set(id, nextRevision);
          else known.delete(id);
          pending.delete(id);
        }
      } else removedMedia.clear();
    } else {
      for (const id of accepted) {
        known.delete(id);
        pending.delete(id);
      }
    }

    for (const [id, record, revision] of takeSaved) {
      if (record) known.set(id, revision);
      else known.delete(id);
      pending.delete(id);
      replaceLocal(id, record);
    }
    updateUnloadWarning();
    if (removedMedia.size > 0) {
      try {
        await collectUnusedMedia(new Set(remaining.flatMap(mediaIds)), [...removedMedia]);
      } catch { /* Maintenance retries cleanup without affecting the committed snapshot. */ }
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
          pending.set(id, { ...edit, base: choice === '1' ? revision : edit.base,
            useSaved: choice === '2', conflict: undefined });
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
    void runCommit();
  }

  async function runCommit() {
    let conflicts: string[];
    try {
      conflicts = await navigator.locks.request(storageKey, commit);
    } catch {
      queued = false;
      saving = false;
      onError('Не удалось получить доступ к записи в локальное хранилище. Правки доступны в этой вкладке.');
      return;
    }
    saving = false;
    offerResolution(conflicts);
    if (queued) schedule();
  }

  function save(before: SavedState, after: SavedState) {
    let changed = false;
    for (const key of preferenceKeys) {
      if (after[key] !== before[key]) {
          preferences = { ...preferences, [key]: after[key] };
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
    if (changed) {
      updateUnloadWarning();
      schedule();
    }
  }

  return { initial: initial?.state, save, resolvePending: () => offerResolution(pending.keys()) };
}
