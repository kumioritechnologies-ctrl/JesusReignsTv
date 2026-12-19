import { Fragment, useMemo } from 'react';
import { cn } from '@/lib/utils';
import { parseDescription } from '../description';

/** Renders a plain-text description as paragraphs with safe links. Never interprets HTML. */
export function VideoDescription({ text, className }: { text: string | null | undefined; className?: string }) {
  const paragraphs = useMemo(() => parseDescription(text), [text]);
  if (paragraphs.length === 0) return null;
  return (
    <div className={cn('prose-jr break-words', className)}>
      {paragraphs.map((segments, p) => (
        <p key={p}>
          {segments.map((segment, i) => {
            if (segment.type === 'break') return <br key={i} />;
            if (segment.type === 'link') {
              return (
                <a key={i} href={segment.href} target="_blank" rel="noopener noreferrer nofollow ugc">
                  {segment.text}
                </a>
              );
            }
            return <Fragment key={i}>{segment.text}</Fragment>;
          })}
        </p>
      ))}
    </div>
  );
}
