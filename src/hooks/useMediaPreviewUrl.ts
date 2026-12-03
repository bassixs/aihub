import { useEffect, useState } from 'react';
import { getMediaBlob } from '../services/mediaStorage';
import { MediaAttachment } from '../types/project';

/**
 * Загружает локальный Blob из IndexedDB по id вложения и управляет жизненным циклом ObjectURL.
 */
export function useMediaPreviewUrl(attachment: MediaAttachment): string | undefined {
  const [objectUrl, setObjectUrl] = useState<string | undefined>(attachment.previewDataUrl);

  useEffect(() => {
    if (attachment.kind !== 'image') {
      setObjectUrl(undefined);
      return;
    }

    let revoked = false;
    let createdUrl: string | undefined;

    void getMediaBlob(attachment.id).then(blob => {
      if (revoked || !blob) return;
      createdUrl = URL.createObjectURL(blob);
      setObjectUrl(createdUrl);
    });

    return () => {
      revoked = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [attachment.id, attachment.kind, attachment.previewDataUrl]);

  return objectUrl;
}
