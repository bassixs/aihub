import React from 'react';
import { motion } from 'motion/react';
import { Clapperboard, FileAudio, Image as ImageIcon, X } from 'lucide-react';
import { useMediaPreviewUrl } from '../../hooks/useMediaPreviewUrl';
import { useAppStore } from '../../store/useAppStore';
import { MediaAttachment } from '../../types/project';
import { MAC_SPRING_MICRO, MAC_SPRING_PRESS, macTransition } from '../../utils/motion';

interface AttachmentChipProps {
  attachment: MediaAttachment;
  onRemove?: () => void;
}

export const AttachmentChip: React.FC<AttachmentChipProps> = ({ attachment, onRemove }) => {
  const { url: previewUrl, status } = useMediaPreviewUrl(attachment);
  const availability = status === 'temporary' ? 'Только в этой вкладке'
    : status === 'missing' ? 'Файл отсутствует'
    : status === 'unavailable' ? 'Файл недоступен' : null;
  const reducedMotion = useAppStore(s => s.reducedMotion);

  return (
    <motion.span
      layout={!reducedMotion}
      className="attachment-chip"
      data-testid={`attachment-chip-${attachment.id}`}
      data-media-status={status}
      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.88, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.86 }}
      transition={macTransition(reducedMotion, MAC_SPRING_MICRO)}
    >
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
      {availability && <small>{availability}</small>}
      {onRemove && (
        <motion.button
          type="button"
          className="attachment-remove"
          aria-label={`Удалить ${attachment.name}`}
          whileHover={reducedMotion ? undefined : { scale: 1.08 }}
          whileTap={reducedMotion ? undefined : { scale: 0.9 }}
          transition={macTransition(reducedMotion, MAC_SPRING_PRESS)}
          onClick={onRemove}
        >
          <X size={12} />
        </motion.button>
      )}
    </motion.span>
  );
};
