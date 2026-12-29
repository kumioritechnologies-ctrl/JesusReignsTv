import type { ReactNode } from 'react';
import { MemberShell } from '@/components/layout/MemberShell';
export default function Layout({ children }: { children: ReactNode }) { return <MemberShell>{children}</MemberShell>; }

