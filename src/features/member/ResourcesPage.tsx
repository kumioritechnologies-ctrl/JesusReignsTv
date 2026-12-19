import { useState } from 'react';
import { ExternalLink, FileText, Headphones, Link2, PlayCircle } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, Seo, Skeleton, useToast } from '@/components/ui';
import { buttonClasses } from '@/components/ui/Button';
import { AUDIENCE, RESOURCE_TYPE } from './lib/format';
import { openResourceFile, useResources, type MemberResource } from './queries';

const icons = { document: FileText, video: PlayCircle, audio: Headphones, link: Link2 } as const;

type Resource = Pick<MemberResource, 'id' | 'title' | 'description' | 'resource_type' | 'url' | 'storage_path' | 'audience'>;

function OpenFileButton({ resource }: { resource: Resource }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function open() {
    if (!resource.storage_path || busy) return;
    // Open the tab synchronously so pop-up blockers allow it, then point it at the signed link.
    const tab = window.open('', '_blank');
    setBusy(true);
    try {
      const url = await openResourceFile(resource.storage_path);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch {
      tab?.close();
      toast.error('This file could not be opened. Please try again, or let the ministry know if it keeps happening.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={open} loading={busy}>
      Open {RESOURCE_TYPE[resource.resource_type].toLowerCase()}
      <span className="sr-only"> “{resource.title}” (opens in a new tab)</span>
    </Button>
  );
}

function ResourceItem({ r }: { r: Resource }) {
  const Icon = icons[r.resource_type];
  return (
    <li className="flex flex-col gap-4 border-t border-ink/15 py-6 sm:flex-row sm:items-start sm:gap-6">
      <Icon className="mt-1 h-6 w-6 shrink-0 text-gold-700" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-display text-xl">{r.title}</h2>
          <Badge>{RESOURCE_TYPE[r.resource_type]}</Badge>
          {r.audience === 'partners' && <Badge tone="gold">{AUDIENCE.partners}</Badge>}
        </div>
        {r.description && <p className="mt-2 max-w-prose whitespace-pre-line text-sm leading-6 text-mist-600">{r.description}</p>}
      </div>
      <div className="shrink-0">
        {r.storage_path ? (
          <OpenFileButton resource={r} />
        ) : r.url ? (
          <a href={r.url} target="_blank" rel="noopener noreferrer" className={buttonClasses('outline', 'sm')}>
            Open {RESOURCE_TYPE[r.resource_type].toLowerCase()}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only"> “{r.title}” (opens in a new tab)</span>
          </a>
        ) : null}
      </div>
    </li>
  );
}

export default function ResourcesPage() {
  const q = useResources();
  return (
    <>
      <Seo title="Member resources" noindex />
      <h1 className="text-4xl">Resources</h1>
      <p className="mt-4 max-w-2xl text-lg text-mist-600">Teaching material, documents and recordings shared with members.</p>

      <div className="mt-10" aria-live="polite" aria-busy={q.isLoading || undefined}>
        {q.isLoading ? (
          <div className="flex flex-col gap-8 border-t border-ink/15 pt-8">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-6">
                <Skeleton className="h-6 w-6" />
                <div className="flex flex-1 flex-col gap-3">
                  <Skeleton className="h-6 w-1/2" />
                  <Skeleton className="h-4 w-4/5" />
                </div>
              </div>
            ))}
          </div>
        ) : q.isError ? (
          <ErrorState title="Resources did not load" onRetry={() => q.refetch()} />
        ) : !q.data || q.data.length === 0 ? (
          <EmptyState title="No resources yet">
            When the ministry shares study material, documents or recordings with members, you will find them here.
          </EmptyState>
        ) : (
          <ul className="border-b border-ink/15">
            {q.data.map((r) => (
              <ResourceItem key={r.id} r={r} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
