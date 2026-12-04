import { collectMediaIds, collectUnusedMedia } from '../services/mediaRetention';
import { findMissingMedia } from '../services/mediaStorage';
import { initializeSnapshot, readSnapshot, updateSnapshot, SnapshotReadError, storageKey,
  type SavedState, type Snapshot } from './snapshotDatabase';
import type { Project, ProjectDraft } from '../types/project';

const mediaWarning = 'Не удалось сохранить проект: вложение отсутствует или IndexedDB недоступна. Правка осталась в этой вкладке. Удалите недоступное вложение или прикрепите файл снова.';

const preferenceKeys = ['activeMode', 'reducedMotion', 'glowVariant', 'adapterOutcomeMode'] as const;
type Preferences = Pick<SavedState, typeof preferenceKeys[number]>;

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
  onError: (message: string) => void,
  replaceLocal: (id: string, record?: ProjectRecord) => void,
  protectNavigation: boolean,
  observeDeletions: (ids: ReadonlySet<string>) => void
) {
  const known = new Map<string, Revision>();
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

  let loaded = false;
  const channel = protectNavigation && typeof BroadcastChannel !== 'undefined' ?
    new BroadcastChannel('aihub-project-snapshot') : undefined;

  async function refreshDeletions() {
    try { reportDeletions(await readSnapshot()); }
    catch { /* Deletion notifications are advisory. Save and cleanup read the database. */ }
  }

  async function cleanupMedia(candidates?: string[]) {
    if (!loaded || !navigator.locks) return;
    try {
      // The snapshot Web Lock coordinates live pins and cleanup. Snapshot integrity
      // itself is enforced by the IndexedDB transaction, including Blob validation.
      const disk = await readSnapshot();
      reportDeletions(disk);
      await collectUnusedMedia(new Set([...getRecords(disk.state).values()].flatMap(mediaIds)), candidates);
    } catch { /* Retry cleanup in the next maintenance pass. */ }
  }

  if (protectNavigation) {
    window.setInterval(() => {
      if (!loaded || !navigator.locks) return;
      void navigator.locks.request(storageKey, { ifAvailable: true }, lock => lock ? cleanupMedia() : undefined)
        .catch(() => {});
    }, 15_000);
    channel?.addEventListener('message', () => { if (loaded) void refreshDeletions(); });
  }

  async function load(apply: (state: SavedState) => void): Promise<boolean> {
    async function hydrate() {
      const snapshot = await initializeSnapshot();
      for (const [id, record] of getRecords(snapshot.state)) known.set(id, getRevision(snapshot, record));
      reportDeletions(snapshot);
      apply(snapshot.state);
      loaded = true;
    }
    try {
      if (navigator.locks) await navigator.locks.request(storageKey, hydrate);
      else await hydrate();
      return true;
    } catch (error) {
      onError(error instanceof SnapshotReadError ? error.message :
        'Не удалось прочитать сохранённые проекты из IndexedDB. Повторите загрузку после восстановления доступа.');
      return false;
    }
  }

  async function commit(): Promise<string[]> {
    queued = false;
    const edits = new Map(pending);
    const savingPreferences = preferences;
    const outcome = await updateSnapshot(async (disk, blobs) => {
      const saved = getRecords(disk.state);
      const revisions = new Map(Object.entries(disk.projectRevisions ?? {}));
      const revision = (disk.revision ?? 0) + 1;
      const accepted = new Map<string, Revision>();
      const conflicts = new Map<string, NonNullable<Edit['conflict']>>();
      const removedMedia = new Set<string>();
      const takeSaved = new Map<string, { record?: ProjectRecord; revision: Revision }>();
      const warnings = new Set<string>();
      const validate = new Map<string, string[]>();

      for (const [id, edit] of edits) {
        const current = saved.get(id);
        const currentRevision = current ? getRevision(disk, current) : null;
        if (edit.useSaved) {
          if (edit.record) mediaIds(edit.record).forEach(id => removedMedia.add(id));
          takeSaved.set(id, { record: current, revision: currentRevision });
        } else if (!edit.record) {
          if (edit.removed) mediaIds(edit.removed).forEach(id => removedMedia.add(id));
          if (current) {
            mediaIds(current).forEach(id => removedMedia.add(id));
            saved.delete(id);
            revisions.set(id, -revision);
          }
          accepted.set(id, null);
        } else if (!current && (edit.base !== null || (revisions.get(id) ?? 0) < 0)) {
          warnings.add('Проект удалён в другой вкладке. Правка отклонена, проект не восстановлен.');
          takeSaved.set(id, { revision: null });
        } else if (current && currentRevision !== edit.base) {
          conflicts.set(id, { record: current, revision: currentRevision });
        } else {
          validate.set(id, mediaIds(edit.record));
        }
      }

      const referenced = [...new Set([...validate.values()].flat())];
      const unavailable = await findMissingMedia(blobs, referenced).catch(error => {
        throw new SnapshotReadError(error instanceof Error ? error.message : 'Blob read failed');
      });
      for (const [id, ids] of validate) {
        if (ids.some(id => unavailable.has(id))) {
          warnings.add(mediaWarning);
          continue;
        }
        const current = saved.get(id);
        if (current) mediaIds(current).forEach(id => removedMedia.add(id));
        saved.set(id, edits.get(id)!.record!);
        revisions.set(id, revision);
        accepted.set(id, revision);
      }

      const changed = Object.keys(savingPreferences).length > 0 ||
        [...accepted].some(([id, value]) => value !== null || revisions.get(id) === -revision);
      const remaining = [...saved.values()];
      const existing = new Set(disk.state.projects.map(project => project.id));
      const ordered = [
        ...remaining.filter(({ project }) => !existing.has(project.id)).reverse(),
        ...remaining.filter(({ project }) => existing.has(project.id)),
      ];
      const snapshot: Snapshot | undefined = changed ? {
        state: {
          ...disk.state,
          ...savingPreferences,
          projects: ordered.map(({ project }) => project),
          draftsByProjectId: Object.fromEntries(ordered.flatMap(({ project, draft }) => draft ? [[project.id, draft]] : [])),
        },
        version: 0,
        revision,
        projectRevisions: Object.fromEntries(revisions),
      } : undefined;
      return { snapshot, result: { snapshot: snapshot ?? disk, changed, accepted, conflicts, takeSaved, warnings, removedMedia } };
    });

    // Consumers see no acceptance before IDBTransaction.complete.
    reportDeletions(outcome.snapshot);
    const pendingPreferences = { ...preferences };
    for (const key of preferenceKeys) {
      if (pendingPreferences[key] === savingPreferences[key]) delete pendingPreferences[key];
    }
    preferences = pendingPreferences;
    for (const [id, revision] of outcome.accepted) {
      if (revision !== null) known.set(id, revision);
      else known.delete(id);
      const latest = pending.get(id);
      if (latest === edits.get(id)) pending.delete(id);
      else if (latest && latest.base === edits.get(id)?.base) pending.set(id, { ...latest, base: revision });
    }
    for (const [id, { record, revision }] of outcome.takeSaved) {
      if (pending.get(id) !== edits.get(id)) continue;
      if (record) known.set(id, revision);
      else known.delete(id);
      pending.delete(id);
      replaceLocal(id, record);
    }
    const conflicts: string[] = [];
    for (const [id, conflict] of outcome.conflicts) {
      const edit = pending.get(id);
      if (!edit || edit !== edits.get(id)) continue;
      if (edit.conflict?.revision !== conflict.revision) conflicts.push(id);
      pending.set(id, { ...edit, conflict });
    }
    updateUnloadWarning();
    if (outcome.changed) channel?.postMessage(null);
    for (const warning of outcome.warnings) onError(warning);
    if (outcome.removedMedia.size > 0) await cleanupMedia([...outcome.removedMedia]);
    return conflicts;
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
    if (saving || !loaded) return;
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
      conflicts = await navigator.locks.request(storageKey, async () => {
        try { return await commit(); }
        catch (error) {
          if (error instanceof SnapshotReadError) onError(mediaWarning);
          else if (error instanceof DOMException && error.name === 'QuotaExceededError') {
            onError('Превышен лимит локального хранилища IndexedDB. Правки доступны в этой вкладке.');
          } else {
            onError('Не удалось сохранить состояние в IndexedDB: доступ к хранилищу ограничен или транзакция прервана. Правки доступны в этой вкладке.');
          }
          return [];
        }
      });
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

  return { load, save, resolvePending: () => offerResolution(pending.keys()) };
}
