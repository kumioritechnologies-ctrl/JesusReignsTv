import { useEffect, useRef, useState } from 'react';
import { Check, Link2, Share2 } from 'lucide-react';
import { Button, useToast } from '@/components/ui';
import { buildShareLinks } from '../videoMeta';

/** Copy text to the clipboard, falling back to a hidden textarea where the async API is unavailable. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Share a video: the device share sheet where the browser has one, otherwise
 * copy the link. Plain share links are always listed as well.
 */
export function ShareActions({ url, title, text }: { url: string; title: string; text?: string }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<number>();
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async () => {
    const ok = await copyText(url);
    if (ok) {
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 4000);
      toast.success('Link copied. Paste it anywhere to share this message.');
    } else {
      toast.error('Your browser did not allow copying. Select the address bar and copy the link from there.');
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title, text: text ?? title, url });
    } catch (err) {
      // The visitor closed the share sheet: nothing to report.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await copy();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-3">
        {canNativeShare && (
          <Button variant="outline" onClick={share}>
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share
          </Button>
        )}
        <Button variant="outline" onClick={copy}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Link2 className="h-4 w-4" aria-hidden="true" />}
          {copied ? 'Link copied' : 'Copy link'}
        </Button>
      </div>
      <p className="text-sm text-mist-600 [.surface-dark_&]:text-mist-400">
        Share on{' '}
        {buildShareLinks(url, title).map((link, i, all) => (
          <span key={link.label}>
            <a
              href={link.href}
              {...(link.href.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
              className="inline-flex min-h-11 min-w-11 items-center justify-center px-1 font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-current [.surface-dark_&]:text-ivory [.surface-dark_&]:decoration-ivory/30"
            >
              {link.label}
            </a>
            {i < all.length - 2 ? ', ' : i === all.length - 2 ? ' or ' : ''}
          </span>
        ))}
      </p>
    </div>
  );
}
