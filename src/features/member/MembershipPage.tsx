import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { ButtonLink, PageHeader, Section, SectionHeading, Seo } from '@/components/ui';
import { MediaSlot } from '@/components/media';

const BENEFITS: { title: string; body: string }[] = [
  { title: 'Your own member dashboard', body: 'One place for everything below, available on your phone or computer.' },
  { title: 'Save favourite messages', body: 'Keep the messages that speak to you and return to them whenever you need.' },
  { title: 'Prayer requests', body: 'Send requests to the prayer team and see them in one private list. Requests are never shown publicly.' },
  { title: 'Share your testimony', body: 'Tell us what God has done. Nothing is published without your consent and our review.' },
  { title: 'Events', body: 'See upcoming ministry events and keep track of the ones you have registered for.' },
  { title: 'Member announcements and resources', body: 'News for members and selected teaching material shared by the ministry.' },
  { title: 'Ministry updates, your way', body: 'Choose which emails you receive, and change your mind at any time.' },
];

const STEPS = [
  { title: 'Create your account', body: 'Your name, email address, a password and your country. It takes about a minute.' },
  { title: 'Confirm your email', body: 'Open the link we send you. This keeps your account secure.' },
  { title: 'Welcome in', body: 'Your dashboard is ready. Save messages, send prayer requests and see what is coming up.' },
];

const faqLink = 'font-semibold text-gold-700 underline underline-offset-4 hover:text-ink';

export default function MembershipPage() {
  const { user, loading } = useAuth();
  const cta = !loading && user ? (
    <ButtonLink to="/member" variant="gold" size="lg">
      Go to your dashboard
    </ButtonLink>
  ) : (
    <ButtonLink to="/join" variant="gold" size="lg">
      Join for free
    </ButtonLink>
  );

  return (
    <>
      <Seo
        title="Membership"
        description="Join Jesus Reigns TV as a free member: save messages, send prayer requests, share testimonies, follow events and receive ministry updates. Membership never depends on giving."
      />
      <PageHeader
        title="Membership is free"
        lede="Join the Jesus Reigns TV community to grow in faith alongside us. Membership costs nothing, and it never will."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          {cta}
          {!user && (
            <Link to="/login" className="text-sm font-semibold text-ivory/80 underline-offset-4 hover:text-ivory hover:underline">
              Already a member? Sign in
            </Link>
          )}
        </div>
      </PageHeader>

      <Section surface="light">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-20">
          <div>
            <SectionHeading
              title="What members receive"
              lede="Everything here is part of free membership. You do not need to give to receive any of it."
              className="mb-8 md:mb-10"
            />
            <MediaSlot slotLabel="Membership — community photograph" alt="Members of the Jesus Reigns TV community" ratio="poster" className="hidden max-w-sm lg:flex" />
          </div>
          <ul className="border-b border-ink/15">
            {BENEFITS.map((b) => (
              <li key={b.title} className="grid gap-1 border-t border-ink/15 py-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6">
                <h3 className="font-display text-xl">{b.title}</h3>
                <p className="text-mist-600">{b.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section surface="dark">
        <SectionHeading
          title="Membership and partnership are different"
          lede="Prayer, the Gospel and membership never depend on money. Partnership is a separate, voluntary choice."
        />
        <div className="grid gap-12 md:grid-cols-2 md:gap-16">
          <div className="border-t border-ivory/20 pt-6">
            <h3 className="text-2xl">Free membership</h3>
            <p className="mt-3 text-mist-400">
              For everyone who wants to belong. Create an account and you have the full member area: saved messages, prayer,
              testimonies, events, announcements and resources.
            </p>
            <p className="mt-4 text-sm text-ivory">Cost: nothing, ever.</p>
          </div>
          <div className="border-t border-ivory/20 pt-6">
            <h3 className="text-2xl">Voluntary partnership</h3>
            <p className="mt-3 text-mist-400">
              For members and friends who feel led to support the work — once, monthly or yearly, or by offering time, skills or
              equipment. Partners can see their giving history and receipts in the same dashboard.
            </p>
            <p className="mt-4 text-sm">
              <Link to="/partner" className="font-semibold text-gold underline-offset-4 hover:underline">
                About partnering with the vision
              </Link>
            </p>
          </div>
        </div>
      </Section>

      <Section surface="white">
        <SectionHeading title="How to join" />
        <ol className="grid gap-10 md:grid-cols-3 md:gap-12">
          {STEPS.map((s, i) => (
            <li key={s.title} className="border-t border-ink/15 pt-6">
              <p className="font-display text-xl">
                <span className="text-gold-700">{i + 1}.</span> {s.title}
              </p>
              <p className="mt-3 text-mist-600">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-12">{!loading && user ? <ButtonLink to="/member">Go to your dashboard</ButtonLink> : <ButtonLink to="/join">Create my free account</ButtonLink>}</div>
      </Section>

      <Section surface="light" tight>
        <div className="grid gap-10 md:grid-cols-2 md:gap-16">
          <div>
            <h2 className="text-2xl">Your information</h2>
            <p className="mt-3 text-mist-600">
              We use your details only to run your membership and to send the emails you choose. Read our{' '}
              <Link to="/privacy" className={faqLink}>
                privacy policy
              </Link>{' '}
              for the details.
            </p>
          </div>
          <div>
            <h2 className="text-2xl">You are always in control</h2>
            <p className="mt-3 text-mist-600">
              Update your profile, change which emails you receive, or ask us to delete your account at any time from your
              account settings.
            </p>
          </div>
        </div>
      </Section>
    </>
  );
}
