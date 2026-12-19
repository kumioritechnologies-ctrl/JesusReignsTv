export interface NavItem {
  to: string;
  label: string;
}

/** Primary navigation, in the order the brief sets. "Home" is the logo on desktop. */
export const PRIMARY_NAV: NavItem[] = [
  { to: '/watch', label: 'Watch' },
  { to: '/about', label: 'About' },
  { to: '/founder', label: 'Founder' },
  { to: '/events', label: 'Events' },
  { to: '/membership', label: 'Membership' },
  { to: '/partner', label: 'Partner' },
  { to: '/prayer', label: 'Prayer & Testimonies' },
  { to: '/contact', label: 'Contact' },
];

export const FOOTER_NAV: NavItem[] = [
  { to: '/about', label: 'About' },
  { to: '/watch', label: 'Watch' },
  { to: '/membership', label: 'Membership' },
  { to: '/partner', label: 'Partner' },
  { to: '/prayer', label: 'Prayer' },
  { to: '/contact', label: 'Contact' },
];

export const LEGAL_NAV: NavItem[] = [
  { to: '/privacy', label: 'Privacy policy' },
  { to: '/terms', label: 'Terms and conditions' },
  { to: '/donation-policy', label: 'Donation policy' },
];

/** Member dashboard sections. Paths are fixed in src/app/routes.tsx. */
export const MEMBER_NAV: NavItem[] = [
  { to: '/member', label: 'Overview' },
  { to: '/member/saved', label: 'Saved videos' },
  { to: '/member/prayer', label: 'Prayer requests' },
  { to: '/member/testimonies', label: 'Testimonies' },
  { to: '/member/events', label: 'Events' },
  { to: '/member/giving', label: 'Partnership and giving' },
  { to: '/member/announcements', label: 'Announcements' },
  { to: '/member/resources', label: 'Resources' },
  { to: '/member/profile', label: 'Profile' },
  { to: '/member/settings', label: 'Account settings' },
];
