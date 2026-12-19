import { Link } from 'react-router-dom';
import { ButtonLink, PageHeader, Section, Seo } from '@/components/ui';
import { MediaSlot } from '@/components/media';
import { useContent } from '@/lib/content';
import { RichText } from './components/RichText';
import { splitList } from './lib/richText';

const DESCRIPTION =
  'About Jesus Reigns TV: a Gospel-centred ministry and media vision proclaiming Jesus Christ through media outreach, evangelism, prayer, community and partnership.';

export default function AboutPage() {
  const intro = useContent('about.ministry');
  const d = useContent('about.details');
  const hero = useContent('home.hero');
  const founder = useContent('founder.biography');
  const roles = splitList(founder.roles);

  const work: { title: string; body: string; to: string; link: string }[] = [
    { title: 'Media outreach', body: d.media_outreach, to: '/watch', link: 'Watch messages' },
    { title: 'Evangelism', body: d.evangelism, to: '/events', link: 'See upcoming events' },
    { title: 'Prayer', body: d.prayer, to: '/prayer', link: 'Send a prayer request' },
    { title: 'Community', body: d.community, to: '/membership', link: 'About membership' },
    { title: 'Partnership', body: d.partnership, to: '/partner', link: 'Partner with the vision' },
  ];

  return (
    <>
      <Seo title="About the ministry" description={DESCRIPTION} />
      <PageHeader title={intro.title} lede={hero.supporting} />

      <Section surface="light" aria-label="Introduction">
        <div className="grid gap-12 md:grid-cols-2 md:items-center md:gap-16">
          <RichText text={intro.body} className="text-lg leading-8" />
          <MediaSlot src={intro.image_url} alt="" slotLabel="About page photograph" />
        </div>
      </Section>

      <Section surface="dark" tight aria-label="Jesus Christ at the centre">
        <p className="mx-auto max-w-4xl text-balance text-center font-display text-3xl leading-tight">{d.centre_statement}</p>
      </Section>

      <Section surface="white" aria-labelledby="vision-mandate">
        <h2 id="vision-mandate" className="sr-only">
          Vision and mandate
        </h2>
        <div className="grid gap-12 md:grid-cols-2 md:gap-16">
          <div className="border-t-2 border-gold pt-6">
            <h3 className="text-3xl">Our vision</h3>
            <RichText text={d.vision} className="mt-5" headingLevel={3} />
          </div>
          <div className="border-t-2 border-gold pt-6">
            <h3 className="text-3xl">Our mandate</h3>
            <RichText text={d.mandate} className="mt-5" headingLevel={3} />
          </div>
        </div>
      </Section>

      <Section surface="light" aria-labelledby="what-we-do">
        <h2 id="what-we-do" className="text-3xl">
          What the ministry does
        </h2>
        <ul className="mt-10 border-t hairline">
          {work.map((w) => (
            <li key={w.title} className="grid gap-3 border-b hairline py-8 md:grid-cols-[minmax(0,3fr)_minmax(0,6fr)_minmax(0,3fr)] md:items-baseline md:gap-10">
              <h3 className="text-2xl">{w.title}</h3>
              <RichText text={w.body} headingLevel={3} />
              <Link to={w.to} className="inline-flex min-h-11 items-center justify-self-start text-sm font-semibold text-gold-700 underline underline-offset-4 hover:text-ink md:justify-self-end">
                {w.link}
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <Section surface="dark" aria-labelledby="about-founder">
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 id="about-founder" className="text-3xl">
              The visionary
            </h2>
            <p className="mt-4 font-display text-2xl">Founded by {founder.name}</p>
            {roles.length > 0 && <p className="mt-2 text-mist-400">{roles.join(' · ')}</p>}
          </div>
          <ButtonLink to="/founder" variant="outline">
            Read the founder’s story
          </ButtonLink>
        </div>
      </Section>
    </>
  );
}
