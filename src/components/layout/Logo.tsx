import { Link } from 'react-router-dom';
import { useContent } from '@/lib/content';
import { cn } from '@/lib/utils';

/** The ministry's logo mark (a plain cross mark if none is set) beside the wordmark. */
export function Logo({ className }: { className?: string }) {
  const { logo } = useContent('site.brand');
  return (
    <Link to="/" aria-label="Jesus Reigns TV — home" className={cn('inline-flex items-center gap-2.5', className)}>
      {logo ? (
        <img src={logo} alt="" width={40} height={40} className="h-10 w-10 rounded-full object-cover" />
      ) : (
        <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-frame border border-gold/70">
          <svg viewBox="0 0 16 16" className="h-4 w-4 text-gold" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square">
            <path d="M8 2v12M4.5 5.5h7" />
          </svg>
        </span>
      )}
      <span className="font-display text-xl leading-none tracking-display">
        Jesus Reigns <span className="font-sans text-sm font-semibold text-gold">TV</span>
      </span>
    </Link>
  );
}
