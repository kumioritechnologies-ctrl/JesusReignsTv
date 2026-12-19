import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { parseRichText } from '../lib/richText';

/**
 * Renders staff-edited long copy (see lib/richText.ts) as safe React text.
 * `headingLevel` keeps the document outline in order wherever it is used.
 */
export function RichText({
  text,
  className,
  headingLevel = 2,
}: {
  text: string;
  className?: string;
  headingLevel?: 2 | 3;
}) {
  const blocks = useMemo(() => parseRichText(text), [text]);
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className={cn('prose-jr', className)}>
      {blocks.map((b, i) => {
        if (b.kind === 'heading') return <H key={i}>{b.text}</H>;
        if (b.kind === 'list')
          return (
            <ul key={i}>
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          );
        return <p key={i}>{b.text}</p>;
      })}
    </div>
  );
}
