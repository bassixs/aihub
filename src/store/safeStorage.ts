import { StateStorage } from 'zustand/middleware';

export type StorageErrorHandler = (message: string) => void;

let onStorageError: StorageErrorHandler | null = null;

export function registerStorageErrorHandler(handler: StorageErrorHandler | null): void {
  onStorageError = handler;
}

export const safeLocalStorage: StateStorage = {
  getItem: (name: string): string | null => {
    try {
      const raw = window.localStorage.getItem(name);
      if (raw === null) return null;
      JSON.parse(raw);
      return raw;
    } catch {
      onStorageError?.(
        'Не удалось прочитать сохранённые проекты из localStorage (повреждённые данные или ограничение браузера).'
      );
      return null;
    }
  },

  setItem: (name: string, value: string): void => {
    try {
      window.localStorage.setItem(name, value);
    } catch (err: unknown) {
      const isQuota =
        err instanceof DOMException &&
        (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');
      onStorageError?.(
        isQuota
          ? 'Превышен лимит локального хранилища (localStorage). Удалите старые проекты для освобождения места.'
          : 'Не удалось сохранить состояние в localStorage: доступ к хранилищу ограничен.'
      );
    }
  },

  removeItem: (name: string): void => {
    try {
      window.localStorage.removeItem(name);
    } catch {
      onStorageError?.('Не удалось очистить данные в localStorage.');
    }
  },
};
