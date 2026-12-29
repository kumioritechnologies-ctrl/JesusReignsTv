'use client';

import Link from 'next/link';
import { useRef, useState, type PointerEvent } from 'react';
import { formatDate, youtubeThumbnail } from '@/lib/format';

interface HeroVideo {
  slug: string;
  title: string;
  youtubeVideoId?: string;
  thumbnailUrl?: string;
  publishedAt?: string;
}

export function AnimatedHeroVisual({ video }: { video?: HeroVideo }) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'touch') return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = sceneRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: py * -7, y: px * 9 });
  };

  const onLeave = () => setTilt({ x: 0, y: 0 });
  const thumb = youtubeThumbnail(video?.youtubeVideoId, video?.thumbnailUrl);
  const href = video ? `/watch/${video.slug}` : '/watch';

  return (
    <div
      ref={sceneRef}
      className="tilt-scene relative flex min-h-[340px] flex-col justify-center overflow-hidden bg-ink-800 p-6 sm:p-9"
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full border border-gold-500/25 anim-orbit-2d" />
      <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-14 h-72 w-72 rounded-full border border-white/10 anim-orbit-2d-reverse" />

      <div
        className="tilt-card relative"
        style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)` }}
      >
        <div aria-hidden className="absolute -left-3 -top-3 h-full w-full border border-gold-500/50" style={{ transform: 'translateZ(-28px)' }} />
        <div aria-hidden className="absolute -bottom-4 -right-4 h-40 w-40 border border-white/10 bg-ink-700/60" style={{ transform: 'translateZ(-46px) rotate(8deg)' }} />

        <Link href={href} className="group relative block overflow-hidden border border-white/10 bg-ink shadow-lift" style={{ transform: 'translateZ(18px)' }}>
          {thumb ? (
            <img
              src={thumb}
              alt={video?.title ?? 'Latest message from Jesus Reigns TV'}
              className="aspect-video h-full w-full object-cover opacity-90 transition duration-700 group-hover:scale-[1.03] group-hover:opacity-100"
            />
          ) : (
            <div className="flex aspect-video items-center justify-center p-10 text-center font-display text-2xl text-mist-300">Watch the latest messages from the ministry.</div>
          )}
          <span aria-hidden className="play-pulse absolute right-5 top-5 inline-flex h-12 w-12 items-center justify-center rounded-full bg-ivory text-ink shadow-lift transition group-hover:bg-gold-400">
            <span className="ml-0.5 block h-0 w-0 border-y-[6px] border-l-[9px] border-y-transparent border-l-ink" />
          </span>
        </Link>

        {video ? (
          <Link href={href} className="lower-third relative" style={{ transform: 'translateZ(34px)' }}>
            <span className="min-w-0">
              <span className="block text-[11px] font-semibold text-gold-400">Latest broadcast</span>
              <span className="mt-1 block truncate text-sm font-medium text-ivory">{video.title}</span>
            </span>
            <span className="shrink-0 text-xs text-mist-300">{formatDate(video.publishedAt)}</span>
          </Link>
        ) : null}
      </div>
    </div>
  );
}
