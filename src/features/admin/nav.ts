import type { AdminArea } from '@/lib/auth';

export interface AdminNavItem {
  to: string;
  label: string;
  area: AdminArea;
}

/** Admin sidebar. Each item is shown only to roles allowed in its area. */
export const ADMIN_NAV: { heading: string; items: AdminNavItem[] }[] = [
  { heading: 'Overview', items: [{ to: '/admin', label: 'Dashboard', area: 'overview' }] },
  {
    heading: 'Website',
    items: [
      { to: '/admin/content', label: 'Website content', area: 'content' },
      { to: '/admin/media', label: 'Media library', area: 'media' },
      { to: '/admin/events', label: 'Events', area: 'events' },
      { to: '/admin/announcements', label: 'Announcements', area: 'announcements' },
      { to: '/admin/resources', label: 'Member resources', area: 'announcements' },
    ],
  },
  {
    heading: 'People',
    items: [
      { to: '/admin/members', label: 'Members', area: 'members' },
      { to: '/admin/prayer', label: 'Prayer requests', area: 'prayer' },
      { to: '/admin/testimonies', label: 'Testimonies', area: 'testimonies' },
      { to: '/admin/newsletter', label: 'Newsletter subscribers', area: 'newsletter' },
      { to: '/admin/updates', label: 'Ministry updates', area: 'newsletter' },
      { to: '/admin/contact', label: 'Contact messages', area: 'contact' },
    ],
  },
  {
    heading: 'Partnership and giving',
    items: [
      { to: '/admin/partners', label: 'Partners', area: 'partnership' },
      { to: '/admin/donations', label: 'Donations', area: 'finance' },
      { to: '/admin/recurring', label: 'Recurring giving', area: 'finance' },
      { to: '/admin/refunds', label: 'Refunds', area: 'finance' },
      { to: '/admin/payment-events', label: 'Payment notifications', area: 'finance' },
      { to: '/admin/giving-settings', label: 'Giving settings', area: 'givingSettings' },
    ],
  },
  { heading: 'Access', items: [{ to: '/admin/roles', label: 'Staff roles', area: 'roles' }] },
];
