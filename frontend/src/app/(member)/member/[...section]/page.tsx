import { MemberDashboardPage, MemberAnnouncementsPage, MemberResourcesPage, ProfilePage, SettingsPage } from '@/features/member/MemberPages';
import { MyPrayerPage, MyTestimoniesPage, MyEventsPage } from '@/features/community/CommunityPages';
import { SavedVideosPage } from '@/features/media/MediaPages';
import { MyGivingPage } from '@/features/giving/GivingPages';

export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const key = section.join('/');
  switch (key) {
    case 'profile': return <ProfilePage />;
    case 'settings': return <SettingsPage />;
    case 'announcements': return <MemberAnnouncementsPage />;
    case 'resources': return <MemberResourcesPage />;
    case 'saved': return <SavedVideosPage />;
    case 'prayer': return <MyPrayerPage />;
    case 'testimonies': return <MyTestimoniesPage />;
    case 'events': return <MyEventsPage />;
    case 'giving': return <MyGivingPage />;
    default: return <MemberDashboardPage />;
  }
}
