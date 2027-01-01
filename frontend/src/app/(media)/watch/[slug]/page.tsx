import { VideoPage } from '@/features/media/MediaPages';

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <VideoPage slug={slug} />;
}
