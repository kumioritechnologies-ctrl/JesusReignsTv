'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Select } from '@/components/ui';
import { errorMessage, formatDate, youtubeEmbedUrl, youtubeThumbnail } from '@/lib/format';
import { useAuth } from '@/state/auth/useAuth';
import { useCategories, useFavourites, useRelatedVideos, useToggleFavourite, useVideo, useVideos } from '@/state/queries/media';

function Thumb({ video, className = '' }: { video: { youtubeVideoId?: string; thumbnailUrl?: string; title: string }; className?: string }) {
  const src = youtubeThumbnail(video.youtubeVideoId, video.thumbnailUrl);
  return (
    <div className={`thumb ${className}`}>
      {src ? <img src={src} alt={video.title} /> : <div className="flex h-full items-center justify-center text-sm text-mist-300">Coming soon</div>}
    </div>
  );
}

export function WatchPage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [submittedQ, setSubmittedQ] = useState('');
  const categories = useCategories();
  const videos = useVideos({ q: submittedQ || undefined, categorySlug: category || undefined, resultLimit: 24 });
  const auth = useAuth();
  const toggle = useToggleFavourite();
  const items = videos.data?.items ?? [];

  return (
    <div>
      <PageHeader
        title="Watch"
        intro="Prophetic teaching, ministry broadcasts and special messages from Jesus Reigns TV."
      />
      <form className="mb-10 flex flex-wrap items-end gap-3 border-b border-ink/10 pb-6" onSubmit={(e) => { e.preventDefault(); setSubmittedQ(q); }}>
        <div className="min-w-[240px] flex-1">
          <Input placeholder="Search messages, topics or speakers" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search videos" />
        </div>
        <Select className="max-w-[240px]" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
          <option value="">All categories</option>
          {categories.data?.map((c) => <option key={c.id} value={c.slug}>{c.name}</option>)}
        </Select>
        <Button type="submit">Search</Button>
      </form>

      {videos.isLoading ? <LoadingState /> : videos.isError ? <ErrorState error={videos.error} onRetry={() => videos.refetch()} /> : items.length === 0 ? <EmptyState title="No messages found">Try another search or category.</EmptyState> : (
        <>
          <div className="mb-5 flex items-center justify-between text-sm text-mist-600">
            <p>{videos.data?.totalCount} message{videos.data?.totalCount === 1 ? '' : 's'}{submittedQ ? ` matching “${submittedQ}”` : ''}</p>
          </div>
          <div className="grid gap-x-7 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((v) => (
              <article key={v.id} className="group card-3d">
                <Link href={`/watch/${v.slug}`} className="block">
                  <Thumb video={v} />
                </Link>
                <div className="mt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-gold-700">{v.categoryName ?? 'Message'}</p>
                    {v.isFeatured ? <Badge tone="gold">Featured</Badge> : null}
                  </div>
                  <Link href={`/watch/${v.slug}`} className="mt-1.5 block font-display text-[22px] font-medium leading-snug text-ink group-hover:underline">{v.title}</Link>
                  <p className="mt-1.5 text-sm text-mist-600">{v.speaker ?? 'Yamkela Joseph'} · {formatDate(v.publishedAt)}</p>
                  {auth.isAuthenticated ? (
                    <button
                      type="button"
                      disabled={toggle.isPending}
                      className="mt-3 min-h-9 border-b border-ink/20 pb-0.5 text-xs font-semibold text-ink transition-colors hover:border-ink disabled:opacity-50"
                      onClick={async () => { try { await toggle.mutateAsync(v.id); await videos.refetch(); } catch (err) { window.alert(errorMessage(err)); } }}
                    >
                      {v.isFavourite ? 'Saved' : 'Save video'}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function VideoPage({ slug }: { slug: string }) {
  const video = useVideo(slug);
  const related = useRelatedVideos(video.data?.id);
  const auth = useAuth();
  const toggle = useToggleFavourite();
  const embed = youtubeEmbedUrl(video.data?.youtubeVideoId);

  if (video.isLoading) return <LoadingState />;
  if (video.isError) return <ErrorState error={video.error} onRetry={() => video.refetch()} />;
  if (!video.data) return <EmptyState title="Video not found" />;
  const v = video.data;

  return (
    <div className="space-y-12">
      <div>
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-gold-700">
          <Link href="/watch" className="hover:underline">Watch</Link>
          <span aria-hidden>/</span>
          <span>{v.categoryName ?? 'Message'}</span>
        </div>
        <h1 className="mt-3 max-w-4xl font-display text-4xl font-medium leading-[1.05] text-ink md:text-5xl">{v.title}</h1>
        <p className="mt-3 text-sm text-mist-600">{[v.speaker ?? 'Yamkela Joseph', formatDate(v.publishedAt)].filter(Boolean).join(' · ')}</p>
        <div className="mt-6 overflow-hidden border border-ink/10 bg-ink shadow-lift">
          {embed ? (
            <iframe src={embed} title={v.title} className="aspect-video w-full" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          ) : (
            <div className="flex aspect-video items-center justify-center text-mist-300">This video is not available yet.</div>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-sm">
            {v.speaker ? <span className="font-medium text-ink">{v.speaker}</span> : null}
            {v.publishedAt ? <span className="text-mist-600">{formatDate(v.publishedAt)}</span> : null}
            {v.isFeatured ? <Badge tone="gold">Featured</Badge> : null}
          </div>
          {auth.isAuthenticated ? (
            <Button variant="outline" loading={toggle.isPending} onClick={async () => { try { await toggle.mutateAsync(v.id); await video.refetch(); } catch { /* handled */ } }}>{v.isFavourite ? 'Saved' : 'Save video'}</Button>
          ) : <Link href="/login" className="link-underline text-sm">Sign in to save this message</Link>}
        </div>
      </div>

      {(v.summary || v.description) ? (
        <section className="max-w-3xl border-t border-ink/10 pt-8">
          {v.summary ? <p className="font-display text-2xl font-medium leading-snug text-ink">{v.summary}</p> : null}
          {v.description ? <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-mist-700">{v.description}</p> : null}
        </section>
      ) : null}

      {related.data && related.data.length > 0 ? (
        <section>
          <div className="mb-6 flex items-end justify-between border-b border-ink/10 pb-4">
            <h2 className="font-display text-3xl font-medium text-ink">More from the ministry</h2>
            <Link href="/watch" className="link-underline text-sm">All messages</Link>
          </div>
          <div className="grid gap-x-7 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {related.data.map((r) => (
              <Link key={r.id} href={`/watch/${r.slug}`} className="group card-3d block">
                <Thumb video={r} />
                <p className="mt-3 text-xs font-semibold text-gold-700">{r.categoryName ?? 'Message'}</p>
                <p className="mt-1 font-display text-xl font-medium leading-snug text-ink group-hover:underline">{r.title}</p>
                <p className="mt-1 text-xs text-mist-600">{formatDate(r.publishedAt)}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export function SavedVideosPage() {
  const auth = useAuth();
  const favourites = useFavourites();
  const toggle = useToggleFavourite();
  if (!auth.isAuthenticated) return <Card><p>Please sign in to see your saved videos.</p><Button className="mt-3" onClick={() => auth.login('/member/saved')}>Sign in</Button></Card>;
  return (
    <div>
      <PageHeader title="Saved videos" intro="Messages you have saved for later." />
      {favourites.isLoading ? <LoadingState /> : favourites.isError ? <ErrorState error={favourites.error} /> : !favourites.data?.length ? <EmptyState title="No saved videos yet">Save a video from the Watch page to find it here.</EmptyState> : (
        <div className="grid gap-x-7 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {favourites.data.map((v) => (
            <div key={v.id} className="group">
              <Link href={`/watch/${v.slug}`} className="block"><Thumb video={v} /></Link>
              <Link href={`/watch/${v.slug}`} className="mt-3 block font-display text-xl font-medium leading-snug text-ink group-hover:underline">{v.title}</Link>
              <p className="mt-1 text-xs text-mist-600">{formatDate(v.publishedAt)}</p>
              <button type="button" className="mt-3 border-b border-ink/20 pb-0.5 text-xs font-semibold text-ink hover:border-ink" onClick={async () => { try { await toggle.mutateAsync(v.id); await favourites.refetch(); } catch (err) { window.alert(errorMessage(err)); } }}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
