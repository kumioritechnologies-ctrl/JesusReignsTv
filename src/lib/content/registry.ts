/**
 * Every piece of editable site copy lives here with its default value.
 * The public pages read through `useContent()`; the admin "Website content"
 * screen builds its forms from this same list, so adding an entry here makes
 * it editable with no further work. Saved values are stored in the
 * `site_content` table as { key, value } where value is a flat object of strings.
 *
 * RULE: defaults must never state ministry facts that have not been confirmed
 * (history, numbers, testimonies, awards). Use text starting with "[Placeholder]".
 */
export type ContentFieldType = 'text' | 'longtext' | 'url' | 'image' | 'email' | 'tel';

export interface ContentField {
  label: string;
  type: ContentFieldType;
  default: string;
  help?: string;
}

export interface ContentBlock {
  /** Shown as the form title in admin. */
  label: string;
  /** Groups blocks in the admin sidebar, e.g. "Homepage", "Founder". */
  group: string;
  fields: Record<string, ContentField>;
}

const block = <T extends Record<string, ContentField>>(label: string, group: string, fields: T) => ({ label, group, fields });

// ── Legal drafts ────────────────────────────────────────────────────────────────────────────
// Default text for the three legal pages (policies.* below). They are DRAFT TEMPLATES for a South
// African ministry and must be reviewed by a qualified legal adviser before they are adopted.
// Facts the ministry has not confirmed are marked [Placeholder]. Staff edit them in admin.
// Format: blank line = new paragraph, "## " = heading, "- " = list item.
const PRIVACY_DRAFT = `This policy explains what personal information Jesus Reigns TV collects through this website, why it is collected, who it is shared with, how long it is kept and the rights you have under the Protection of Personal Information Act, 2013 (POPIA).

## Who we are

Jesus Reigns TV ("the ministry", "we") is the responsible party for the personal information described in this policy.

- Registered name: [Placeholder] legal name and registration number of the ministry
- Address: [Placeholder] physical and postal address
- Information Officer: [Placeholder] name and email address of the Information Officer registered with the Information Regulator

## What we collect and why

We collect only what we need for each part of the ministry's work.

- Membership account: first and last name, email address, password (stored only in encrypted, hashed form by our authentication provider), country, optional phone number, your communication preferences and the date you accepted this policy. We use it to run your account and send the updates you choose.
- Prayer requests: your request, its category and, if you choose to give them, your name and email address, plus whether you want follow-up and whether the request must be kept private. Prayer requests are never published.
- Testimonies: your name, optional email address, testimony, optional title, optional image or video link, your consent to publish and how you want your name shown. A testimony is published only after review and only if you consented.
- Event registrations: name, email address, optional phone number, number of attendees and any notes you add.
- Giving and partnership: name, email address, optional phone number and country, the amount, frequency, partnership category or project, whether your name may be shown publicly, and the payment status and receipt number we receive from the payment provider. We never receive or store your full card details: card payments are handled by the payment provider.
- Non-financial partnership offers: your contact details, organisation and the support you are offering.
- Newsletter: your email address, optional name and the date you subscribed.
- Contact form: your name, email address, optional phone number, subject and message.
- Saved videos: the videos you save to your account.
- Profile photo: if you add one to your account, it is stored where anyone who has its link can view it. Do not add a photo you want to keep private.

## Your browser and third-party services

- Sign-in: when you sign in, your browser keeps a sign-in session token in its local storage so that you stay signed in. It is removed when you sign out. The site does not set advertising or analytics cookies.
- YouTube: video thumbnails are loaded from YouTube's image servers (owned by Google) whenever a page shows a list of messages, including the homepage. This means your IP address and browser details reach Google when you open those pages, even if you do not play a video. The video player itself loads only when you press play, and uses YouTube's privacy-enhanced mode.

## Special personal information

A prayer request or testimony may reveal your religious beliefs, health or other special personal information. We process it only with your consent, which you give when you submit the form, and only for prayer, pastoral care and (for testimonies, if you agree) publication. Mark a prayer request as private if you want only senior ministry leadership to see it.

## Who can see your information

Inside the ministry, access is limited by role: for example, the prayer team sees prayer requests (but not private ones), and only finance staff see giving records.

We use the following service providers ("operators"), who process information only on our instructions:

- Website hosting, database and authentication: [Placeholder] hosting provider and the region where data is stored
- Email delivery: [Placeholder] email provider
- Payment processing: [Placeholder] payment provider(s), for example PayFast
- Video: messages are hosted on YouTube (Google). See "Your browser and third-party services" above for what this means when you visit the site.

We do not sell your personal information, and we do not share it with anyone for their own marketing.

## Information sent outside South Africa

Some of our service providers may store information outside South Africa. Where that happens we will rely only on providers bound by laws or agreements that give protection comparable to POPIA, as section 72 of POPIA requires. [Placeholder] confirm where each provider stores data.

## How long we keep it

- Accounts: while your account is open. When you ask us to delete your account, we delete or anonymise your information within [Placeholder] 30 days, except records we must keep by law.
- Giving records: for [Placeholder] five years, for financial and tax record-keeping.
- Prayer requests, contact messages and partnership offers: for [Placeholder] 24 months, then deleted.
- Newsletter: until you unsubscribe.

## Security

Information is sent over encrypted connections. Access is controlled by role, and every staff action on sensitive records is logged. No system is completely secure; if a breach affects your information we will notify you and the Information Regulator as POPIA requires.

## Your rights

You may ask us to confirm what information we hold about you, to correct or delete it, or to stop using it, and you may withdraw your consent at any time. You can update most details yourself under My account, request account deletion under Account settings, and unsubscribe from any email using the link it contains. For anything else, contact the Information Officer above.

If you are not satisfied with our response, you may complain to the Information Regulator (South Africa) at www.inforegulator.org.za.

## Ministry updates by email

We send ministry updates only to people who have chosen to receive them. Every update contains an unsubscribe link, and you can change your preferences at any time.

## Children

[Placeholder] The ministry still has to decide its policy on children and young people. The site does not currently ask for or check anyone's age. Under POPIA, personal information of a child (a person under 18) may be processed only with the consent of a competent person, such as a parent or guardian.

## Changes to this policy

When we change this policy we will update the version shown on this page and, for significant changes, tell members by email.`;

const TERMS_DRAFT = `These terms apply when you use the Jesus Reigns TV website and its membership, prayer, events and giving services. By using the site you agree to them.

## About the ministry

The site is operated by [Placeholder] legal name and registration number of the ministry, [Placeholder] address.

## Your account

- Membership is free. You must give accurate details and keep your password private.
- You are responsible for activity on your account. Tell us at once if you think someone else has used it.
- You may close your account at any time from Account settings.
- We may suspend an account that is used to break these terms or the law.

## Using the site

You agree not to:

- post anything unlawful, hateful, abusive, misleading or that infringes someone else's rights;
- impersonate anyone, or submit someone else's personal information without their permission;
- attempt to gain unauthorised access to the site, other accounts or our systems, or disrupt the site;
- use the site to send spam or to collect other people's information.

## Prayer requests and testimonies

Prayer requests are private and are never published. When you submit a testimony, you confirm that it is your own account and that you have the right to share any image or video link with it. If you consent to publication, you allow the ministry to publish the testimony on this site and in ministry communications, with your name shown as you chose. You may withdraw consent at any time and we will remove it from the site. We may edit a testimony's title, decline to publish it, or remove it.

## Ministry content

Messages, teachings, broadcasts, text, logos and design on this site belong to the ministry or are used with permission. You may watch and share links to them for personal, non-commercial use. Do not copy, re-upload or sell them without written permission.

Videos are embedded from YouTube, and YouTube's own terms apply when you watch them. Links to other sites are provided for convenience; we are not responsible for their content.

## Spiritual content is not professional advice

Messages, teachings and prayer are offered in faith. They are not a substitute for medical, psychological, legal or financial advice. Please seek a qualified professional for those needs.

## Giving

Giving is always voluntary. The Donation policy explains how gifts, recurring giving, cancellations and refunds work, and forms part of these terms.

## Events

Event details may change. Registration through this site does not guarantee a place where an event is full: you may be placed on a waiting list. Events run by third parties are subject to their own terms.

## Liability

We take care to keep the site accurate and available, but it is provided "as is". To the extent the law allows, the ministry is not liable for loss arising from your use of the site, or from the site being unavailable. Nothing in these terms limits any right you have under the Consumer Protection Act, 2008 or other law that cannot be excluded.

## Privacy

The Privacy policy explains how we handle your personal information.

## Changes and governing law

We may update these terms and will show the current version on this page. These terms are governed by the laws of the Republic of South Africa.

## Contact

Questions about these terms can be sent through the contact page.`;

const DONATION_DRAFT = `Thank you for considering a gift to Jesus Reigns TV. This policy explains how giving works on this website.

## Giving is voluntary

Every gift is voluntary. Watching messages, prayer, membership and taking part in the ministry never depend on giving. A gift is a donation: you do not receive goods or services in return.

## How gifts are processed

- Card and online payments are processed by [Placeholder] payment provider(s). We never receive or store your full card details.
- A gift is recorded as received only once the payment provider confirms it, not when you return to our site.
- You will receive a confirmation email with a receipt number once the payment is confirmed.
- [Placeholder] Whether the ministry is an approved public benefit organisation able to issue section 18A tax certificates, and how to request one.

## Partnership categories and projects

You may direct a gift to a partnership category or a ministry project. We use designated gifts for that purpose. If a project is fully funded, changes or cannot go ahead, [Placeholder] the ministry will use the gift for its general ministry work, unless you ask for a refund within the period below.

## Recurring giving

- Monthly and annual gifts are charged automatically on the same date each period until you cancel.
- You can cancel at any time from My account, under Partnership and giving, or by contacting the ministry. There is no cancellation fee.
- A cancellation stops future charges once the payment provider confirms it. If you cancel within [Placeholder] two working days of a billing date, that charge may still go through; ask us and we will refund it.
- If a recurring payment fails, we will let you know by email. We will not retry it more than the payment provider allows.

## Refunds

We will refund a gift that was made in error: for example a wrong amount, a duplicate payment, or a payment you did not authorise.

- Request a refund within [Placeholder] 30 days of the gift, from My account (Partnership and giving) or through the contact page, with your receipt number.
- The ministry's finance team reviews every request and will reply within [Placeholder] 10 working days.
- Approved refunds are paid back to the original payment method. How long the money takes to reach you depends on your bank and the payment provider.
- If a payment was taken without your permission, also contact your bank.

## Public acknowledgement

When you give you can choose whether your name may be shown publicly or whether you give anonymously. We respect that choice in everything we publish.

## Your information

The Privacy policy explains how we handle the personal information you give us when you give.

## Contact

Questions about a gift, a receipt or recurring giving can be sent through the contact page. [Placeholder] add a finance contact email address.`;

export const CONTENT = {
  'home.hero': block('Hero', 'Homepage', {
    headline: { label: 'Headline', type: 'text', default: 'The Gospel to the nations.' },
    supporting: { label: 'Supporting text', type: 'text', default: 'Proclaiming Jesus Christ. Advancing the Kingdom. Reaching the world.' },
    image: { label: 'Background image', type: 'image', default: '', help: 'Wide photograph, at least 2400px across.' },
    video_url: { label: 'Background video (MP4 URL)', type: 'url', default: '', help: 'Optional. Short, silent, under 8 MB.' },
  }),
  'site.contact': block('Contact details', 'Ministry information', {
    email: { label: 'Email address', type: 'email', default: '' },
    phone: { label: 'Phone number', type: 'tel', default: '' },
    whatsapp: { label: 'WhatsApp number', type: 'tel', default: '' },
    address: { label: 'Postal or physical address', type: 'longtext', default: '' },
    office_hours: { label: 'Office hours', type: 'text', default: '' },
  }),
  'site.social': block('Social media links', 'Ministry information', {
    // Empty until the ministry confirms its channel (audit finding ux-a11y-perf-06): never ship an unsourced handle.
    youtube: { label: 'YouTube channel', type: 'url', default: 'https://www.youtube.com/@JesusReignsTv' },
    facebook: { label: 'Facebook', type: 'url', default: '' },
    instagram: { label: 'Instagram', type: 'url', default: '' },
    tiktok: { label: 'TikTok', type: 'url', default: '' },
    x: { label: 'X (Twitter)', type: 'url', default: '' },
  }),
  'site.brand': block('Logo', 'Ministry information', {
    logo: { label: 'Logo for dark backgrounds', type: 'image', default: '/brand/jrtv-logo.png', help: 'SVG or transparent PNG.' },
  }),
  // Defaults are empty on purpose: an empty field falls back to the values in src/lib/seoDefaults.ts
  // (DEFAULT_DESCRIPTION, /og-default.png), which the build also writes into index.html.
  'site.seo': block('Search and sharing', 'Ministry information', {
    description: {
      label: 'Default description',
      type: 'longtext',
      default: '',
      help: 'Shown in search results and link previews for pages that have no description of their own. One or two sentences, up to 160 characters. Leave empty to use the built-in description.',
    },
    image: {
      label: 'Default share image',
      type: 'image',
      default: '',
      help: 'Shown when a page is shared on WhatsApp, Facebook or X. Landscape, 1200 by 630 pixels. Leave empty to use the built-in image.',
    },
  }),

  // ── Public site (features/site). Keys and field names follow docs/SCHEMA.md §7 where a key
  //    is listed there, so the seeded rows flow straight through. ──────────────────────────
  'home.vision': block('The vision', 'Homepage', {
    title: { label: 'Section title', type: 'text', default: 'The vision' },
    body: {
      label: 'Vision text',
      type: 'longtext',
      default: "To take the Gospel of Jesus Christ to the nations, declaring that Jesus Christ reigns as King.",
    },
    image_url: { label: 'Image', type: 'image', default: '', help: 'Optional. A landscape ministry photograph (16:9).' },
  }),
  'home.visionary': block('Meet the visionary', 'Homepage', {
    title: { label: 'Section title', type: 'text', default: 'Meet the visionary' },
    name: { label: 'Name', type: 'text', default: 'Yamkela Joseph' },
    roles: {
      label: 'Roles',
      type: 'text',
      default: 'Father, Husband, Visionary Pioneer, Apostle, Prophet',
      help: 'Separate roles with commas.',
    },
    short_bio: {
      label: 'Short biography',
      type: 'longtext',
      default: "Yamkela Joseph is a South African preacher and prophet who leads Jesus Reigns TV, a ministry taking the Gospel of Jesus Christ to the nations.",
    },
    portrait_url: { label: 'Portrait', type: 'image', default: '', help: 'Portrait orientation (4:5), at least 1200px tall.' },
  }),
  'home.membership': block('Join the ministry', 'Homepage', {
    title: { label: 'Section title', type: 'text', default: 'Join the ministry' },
    body: {
      label: 'Introduction',
      type: 'longtext',
      default: '[Placeholder] Describe the membership community and invite visitors to create a free account.',
    },
  }),
  'home.partnership': block('Partner with the vision', 'Homepage', {
    title: { label: 'Section title', type: 'text', default: 'Partner with the vision' },
    body: {
      label: 'Introduction',
      type: 'longtext',
      default: '[Placeholder] Explain how partnership extends the Gospel and supports the ministry’s outreach.',
    },
  }),
  'home.sections': block('Other section introductions', 'Homepage', {
    latest_title: { label: 'Latest message: title', type: 'text', default: 'Latest message' },
    watch_title: { label: 'Watch and grow: title', type: 'text', default: 'Watch and grow' },
    watch_body: {
      label: 'Watch and grow: introduction',
      type: 'longtext',
      default: 'Messages, teachings and broadcasts, free to watch. No account needed.',
    },
    testimonies_title: { label: 'Testimonies: title', type: 'text', default: 'Testimonies' },
    testimonies_body: {
      label: 'Testimonies: introduction',
      type: 'longtext',
      default: 'What God is doing in people’s lives, shared with their permission.',
    },
    events_title: { label: 'Events: title', type: 'text', default: 'Upcoming events' },
    events_body: { label: 'Events: introduction', type: 'longtext', default: 'Gather with the ministry in person or online.' },
    prayer_title: { label: 'Prayer: title', type: 'text', default: 'How can we pray for you?' },
    prayer_body: {
      label: 'Prayer: introduction',
      type: 'longtext',
      default:
        'Send a prayer request to the ministry’s prayer team. You do not need an account, and prayer requests are never shown publicly.',
    },
    newsletter_title: { label: 'Newsletter: title', type: 'text', default: 'Stay connected' },
    newsletter_body: {
      label: 'Newsletter: introduction',
      type: 'longtext',
      default: 'Receive new messages, event announcements and ministry updates by email. Unsubscribe at any time.',
    },
  }),

  'about.ministry': block('Introduction', 'About', {
    title: { label: 'Page title', type: 'text', default: 'About the ministry' },
    body: {
      label: 'Introduction',
      type: 'longtext',
      default: "Jesus Reigns TV is a Christian network and ministry set up to take the Gospel of Jesus Christ to the nations, with one message at its centre: Jesus Christ reigns as King.\n\nLeading a generation on fire for Christ.",
    },
    image_url: { label: 'Image', type: 'image', default: '', help: 'Optional. Landscape (16:9).' },
  }),
  'about.details': block('Vision, mandate and work', 'About', {
    centre_statement: {
      label: 'Statement about Jesus Christ',
      type: 'text',
      default: 'Jesus Christ is the centre of everything this ministry does.',
    },
    vision: { label: 'Our vision', type: 'longtext', default: '[Placeholder] The ministry’s vision statement, awaiting confirmation.' },
    mandate: { label: 'Our mandate', type: 'longtext', default: '[Placeholder] The ministry’s mandate, awaiting confirmation.' },
    media_outreach: {
      label: 'What we do: media outreach',
      type: 'longtext',
      default: 'Messages, teachings and ministry broadcasts, free to watch on this site and on YouTube.',
    },
    evangelism: {
      label: 'What we do: evangelism',
      type: 'longtext',
      default: '[Placeholder] How the ministry shares the Gospel, awaiting confirmation.',
    },
    prayer: {
      label: 'What we do: prayer',
      type: 'longtext',
      default: 'Anyone can send a prayer request to the ministry’s prayer team, privately if they prefer.',
    },
    community: {
      label: 'What we do: community',
      type: 'longtext',
      default: 'Free membership connects believers with ministry updates, events, resources and one another.',
    },
    partnership: {
      label: 'What we do: partnership',
      type: 'longtext',
      default: 'Partners carry the vision further through prayer, giving, skills and service. Giving is always voluntary.',
    },
  }),

  'founder.biography': block('Founder biography', 'Founder', {
    name: { label: 'Name', type: 'text', default: 'Yamkela Joseph' },
    roles: {
      label: 'Roles',
      type: 'text',
      default: 'Father, Husband, Visionary Pioneer, Apostle, Prophet',
      help: 'Separate roles with commas.',
    },
    intro: {
      label: 'Opening line',
      type: 'longtext',
      default: "Yamkela Joseph is a South African preacher and prophet who leads Jesus Reigns TV, a ministry taking the Gospel of Jesus Christ to the nations.",
    },
    story: { label: 'His story', type: 'longtext', default: "Yamkela Joseph is a South African preacher and prophet, and the leader of Jesus Reigns TV (JRTV). The ministry’s call is “Leading a generation on fire for Christ”.\n\nHe has said that he does not charge for one-on-one prayer, because a gift that was received freely should be given freely.\n\nHe is also an author, and has written on generational cycles and curses." },
    calling: { label: 'His calling', type: 'longtext', default: '[Placeholder] Calling awaiting confirmation.' },
    ministry_journey: { label: 'Ministry journey', type: 'longtext', default: "Jesus Reigns TV has published messages on YouTube since July 2012. The channel carries prophetic messages for South Africa and other nations, teaching series, testimonies from viewers and regular live prayer broadcasts.\n\nAlongside Jesus Reigns TV, he ministers through Yamkela Joseph Ministries, which hosts the JRTV Podcast." },
    vision: { label: 'Vision', type: 'longtext', default: '[Placeholder] Vision awaiting confirmation.' },
    mandate: { label: 'Mandate', type: 'longtext', default: '[Placeholder] Mandate awaiting confirmation.' },
    portrait_url: { label: 'Portrait', type: 'image', default: '', help: 'Portrait orientation (4:5), at least 1600px tall.' },
  }),

  'contact.page': block('Contact page', 'Ministry information', {
    intro: {
      label: 'Introduction',
      type: 'longtext',
      default: 'Questions about the ministry, events, partnership or your account? Send a message and the ministry team will reply by email.',
    },
  }),

  // Legal pages. `text` is the page body: blank lines separate paragraphs, a line starting with
  // "## " is a heading and lines starting with "- " form a list.
  'policies.privacy': block('Privacy policy', 'Legal', {
    title: { label: 'Title', type: 'text', default: 'Privacy policy' },
    version: {
      label: 'Version',
      type: 'text',
      default: 'draft-2026-12',
      help: 'Change this whenever the policy changes. New members’ consent is recorded against it.',
    },
    adopted_on: {
      label: 'Date adopted',
      type: 'text',
      default: '',
      help: 'Leave empty while this is a draft: the page then shows a draft notice. Enter the date (e.g. 1 March 2027) once the ministry has adopted it after legal review.',
    },
    text: { label: 'Policy text', type: 'longtext', default: PRIVACY_DRAFT },
  }),
  'policies.terms': block('Terms and conditions', 'Legal', {
    title: { label: 'Title', type: 'text', default: 'Terms and conditions' },
    version: { label: 'Version', type: 'text', default: 'draft-2026-12' },
    adopted_on: {
      label: 'Date adopted',
      type: 'text',
      default: '',
      help: 'Leave empty while this is a draft: the page then shows a draft notice. Enter the date (e.g. 1 March 2027) once the ministry has adopted it after legal review.',
    },
    text: { label: 'Terms text', type: 'longtext', default: TERMS_DRAFT },
  }),
  'policies.donation': block('Donation policy', 'Legal', {
    title: { label: 'Title', type: 'text', default: 'Donation policy' },
    version: { label: 'Version', type: 'text', default: 'draft-2026-12' },
    adopted_on: {
      label: 'Date adopted',
      type: 'text',
      default: '',
      help: 'Leave empty while this is a draft: the page then shows a draft notice. Enter the date (e.g. 1 March 2027) once the ministry has adopted it after legal review.',
    },
    text: { label: 'Policy text', type: 'longtext', default: DONATION_DRAFT },
  }),
} satisfies Record<string, ContentBlock>;

export type ContentKey = keyof typeof CONTENT;
export type ContentValues<K extends ContentKey> = { [F in keyof (typeof CONTENT)[K]['fields']]: string };

export function contentDefaults<K extends ContentKey>(key: K): ContentValues<K> {
  const fields = CONTENT[key].fields as Record<string, ContentField>;
  return Object.fromEntries(Object.entries(fields).map(([name, f]) => [name, f.default])) as ContentValues<K>;
}
