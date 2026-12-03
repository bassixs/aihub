export type StorageErrorHandler = (message: string) => void;

export const readErrorMessage =
  'Не удалось прочитать сохранённые проекты из localStorage (повреждённые данные или ограничение браузера).';

export function writeLocalStorage(name: string, value: string, onError: StorageErrorHandler): boolean {
  try {
    window.localStorage.setItem(name, value);
    return true;
  } catch (error) {
    const isQuota =
      error instanceof DOMException &&
      (error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    onError(
      isQuota
        ? 'Превышен лимит локального хранилища (localStorage). Удалите старые проекты для освобождения места.'
        : 'Не удалось сохранить состояние в localStorage: доступ к хранилищу ограничен.'
    );
    return false;
  }
}
