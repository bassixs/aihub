import { useEffect, useState } from 'react';
import { readMediaBlob } from '../services/mediaStorage';
import type { MediaAttachment } from '../types/project';

type Preview = {
  status: 'metadata' | 'loading' | 'stored' | 'temporary' | 'missing' | 'unavailable';
  url?: string;
};

export function useMediaPreviewUrl(attachment: MediaAttachment): Preview {
  const { id, kind, hasBlob, previewDataUrl } = attachment;
  const [preview, setPreview] = useState<Preview>({ status: 'loading' });

  useEffect(() => {
    if (!hasBlob) return;

    let disposed = false;
    let url: string | undefined;
    void readMediaBlob(id).then(result => {
      if (disposed) return;
      if ('blob' in result && kind === 'image') url = URL.createObjectURL(result.blob);
      setPreview({ status: result.status, url });
    });

    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [hasBlob, id, kind]);

  const inlinePreview = kind === 'image' ? previewDataUrl : undefined;
  return hasBlob ? { ...preview, url: preview.url ?? inlinePreview } : { status: 'metadata', url: inlinePreview };
}
