import { AdminSection } from '@/features/admin/AdminSection';

export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  return <AdminSection section={section.join('/')} />;
}
