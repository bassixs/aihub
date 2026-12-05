import { expect, it } from 'vitest';
import { retainMedia } from '../services/mediaRetention';
import { readMediaBlob, saveMediaBlob } from '../services/mediaStorage';

it('reclaims the temporary storage budget only after the final live reference is released', async () => {
  const blob = new Blob([new Uint8Array(16 * 1024 * 1024)]);
  const original = retainMedia('temporary-shared');
  const secondOwner = retainMedia('temporary-shared');
  const draft = retainMedia('temporary-draft');
  const next = retainMedia('temporary-next');

  try {
    expect(await saveMediaBlob('temporary-shared', blob, false)).toBe('temporary');
    expect(await saveMediaBlob('temporary-draft', blob, false)).toBe('temporary');
    expect(await saveMediaBlob('temporary-next', blob, false)).toBe('failed');

    original.release();
    expect(await readMediaBlob('temporary-shared')).toEqual({ status: 'temporary', blob });
    expect(await saveMediaBlob('temporary-next', blob, false)).toBe('failed');

    secondOwner.release();
    expect((await readMediaBlob('temporary-shared')).status).not.toBe('temporary');
    expect(await saveMediaBlob('temporary-next', blob, false)).toBe('temporary');
  } finally {
    original.release();
    secondOwner.release();
    draft.release();
    next.release();
  }
});
