import { cn } from '@/lib/utils';

interface Props {
  /** Uploaded image URL. When empty, an intentional empty frame is shown instead. */
  src?: string | null;
  alt: string;
  /** Tells an administrator what belongs here, e.g. "Founder portrait". Shown only while empty. */
  slotLabel: string;
  ratio?: 'frame' | 'poster' | 'square';
  className?: string;
  priority?: boolean;
}

const ratios = { frame: 'aspect-frame', poster: 'aspect-poster', square: 'aspect-square' };

/**
 * An image position that ministry staff fill from the admin panel. Until they do,
 * it shows a labelled empty frame — never stock photography passed off as the ministry's own.
 */
export function MediaSlot({ src, alt, slotLabel, ratio = 'frame', className, priority }: Props) {
  if (src) {
    return (
      <div className={cn('overflow-hidden rounded-frame bg-ink-800', ratios[ratio], className)}>
        <img src={src} alt={alt} loading={priority ? 'eager' : 'lazy'} decoding="async" className="h-full w-full object-cover" />
      </div>
    );
  }
  return (
    <div className={cn('media-slot p-5', ratios[ratio], className)} role="img" aria-label={`${slotLabel} (image to be added)`}>
      <p className="text-xs leading-5">
        <span className="block font-semibold text-ivory/80">{slotLabel}</span>
        Image to be added by the ministry
      </p>
    </div>
  );
}
