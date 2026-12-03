import React from 'react';
import { Clapperboard, FileAudio, Image as ImageIcon, X } from 'lucide-react';
import { useMediaPreviewUrl } from '../../hooks/useMediaPreviewUrl';
import { MediaAttachment } from '../../types/project';

interface AttachmentChipProps {
  attachment: MediaAttachment;
  onRemove?: () => void;
}

export const AttachmentChip: React.FC<AttachmentChipProps> = ({ attachment, onRemove }) => {
  const previewUrl = useMediaPreviewUrl(attachment);

  return (
    <span className="attachment-chip" data-testid={`attachment-chip-${attachment.id}`}>
      {previewUrl ? (
        <img src={previewUrl} alt={attachment.name} className="attachment-thumb" />
      ) : (
        <span className="attachment-thumb" aria-hidden="true">
          {attachment.kind === 'video' ? (
            <Clapperboard size={14} />
          ) : attachment.kind === 'audio' ? (
            <FileAudio size={14} />
          ) : (
            <ImageIcon size={14} />
          )}
        </span>
      )}
      <span className="attachment-name" title={attachment.name}>
        {attachment.name}
      </span>
      {onRemove && (
        <button
          type="button"
          className="attachment-remove"
          aria-label={`Удалить ${attachment.name}`}
          onClick={onRemove}
        >
          <X size={12} />
        </button>
      )}
    </span>
  );
};
