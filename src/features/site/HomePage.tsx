import { useEffect, useRef } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { Seo } from '@/components/ui';
import { PublicAnnouncements } from '@/features/announcements/PublicAnnouncements';
import { useContent } from '@/lib/content';
import { SITE_URL } from '@/lib/utils';
import { HomeHero } from './components/HomeHero';
import {
  EventsSection,
  JoinSection,
  LatestMessageSection,
  NewsletterSection,
  PartnerSection,
  PrayerSection,
  TestimoniesSection,
  VisionSection,
  VisionarySection,
  WatchAndGrowSection,
} from './components/HomeSections';
import { organizationJsonLd, siteOrigin, websiteJsonLd } from './lib/structuredData';
import { useLatestMessage } from './queries';
import './site.css';

const HOME_DESCRIPTION =
  'Jesus Reigns TV: the Gospel to the nations. Watch ministry messages, send a prayer request, join the ministry for free and partner with the vision.';

export default function HomePage() {
  const latest = useLatestMessage();
  const contact = useContent('site.contact');
  const social = useContent('site.social');
  const brand = useContent('site.brand');
  const visionary = useContent('home.visionary');
  const origin = siteOrigin(SITE_URL);
  const { hash } = useLocation();

  // Links such as /#newsletter arrive before this lazily loaded page exists, so the
  // layout's scroll manager cannot find the anchor. Scroll to it once rendered, and once
  // more when the sections above have loaded their data and settled at their final height.
  const fetching = useIsFetching();
  const settledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!el) return;
    if (settledFor.current === hash) return;
    el.scrollIntoView({ behavior: 'instant', block: 'start' });
    if (fetching === 0) settledFor.current = hash;
  }, [hash, fetching]);

  return (
    <>
      <Seo
        description={HOME_DESCRIPTION}
        jsonLd={[
          organizationJsonLd({
            origin,
            description: HOME_DESCRIPTION,
            logoUrl: brand.logo,
            email: contact.email,
            phone: contact.phone,
            sameAs: [social.youtube, social.facebook, social.instagram, social.tiktok, social.x],
            founderName: visionary.name,
          }),
          websiteJsonLd(origin, HOME_DESCRIPTION),
        ]}
      />
      <HomeHero latest={latest.data} latestLoading={latest.isPending} />
      <PublicAnnouncements />
      <LatestMessageSection
        latest={latest.data}
        isLoading={latest.isPending}
        isError={latest.isError}
        onRetry={() => latest.refetch()}
      />
      <VisionSection />
      <VisionarySection />
      <WatchAndGrowSection />
      <JoinSection />
      <PartnerSection />
      <TestimoniesSection />
      <EventsSection />
      <PrayerSection />
      <NewsletterSection />
    </>
  );
}
