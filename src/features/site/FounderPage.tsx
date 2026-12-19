import { ButtonLink, Container, Section, Seo } from '@/components/ui';
import { MediaSlot } from '@/components/media';
import { useContent } from '@/lib/content';
import { SITE_URL } from '@/lib/utils';
import { RichText } from './components/RichText';
import { splitList } from './lib/richText';
import { founderJsonLd, siteOrigin } from './lib/structuredData';

export default function FounderPage() {
  const f = useContent('founder.biography');
  const roles = splitList(f.roles);
  const origin = siteOrigin(SITE_URL);

  const chapters: { id: string; title: string; body: string }[] = [
    { id: 'story', title: 'His story', body: f.story },
    { id: 'calling', title: 'His calling', body: f.calling },
    { id: 'journey', title: 'Ministry journey', body: f.ministry_journey },
    { id: 'vision', title: 'Vision', body: f.vision },
    { id: 'mandate', title: 'Mandate', body: f.mandate },
  ];

  return (
    <>
      <Seo
        title={`${f.name}, founder and visionary`}
        description={`${f.name}, founder and visionary of Jesus Reigns TV${roles.length ? `: ${roles.join(', ').toLowerCase()}` : ''}. His story, calling, ministry journey, vision and mandate.`}
        type="article"
        image={f.portrait_url || undefined}
        jsonLd={founderJsonLd(origin, f.name, roles, f.portrait_url)}
      />

      <header className="surface-dark pb-16 pt-32 md:pb-24 md:pt-40">
        <Container className="grid gap-12 md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] md:items-end md:gap-16">
          <div>
            <p className="text-sm font-semibold text-gold-300">Founder and visionary</p>
            <h1 className="mt-3 text-4xl md:text-[clamp(3rem,2rem+3.5vw,5.5rem)] md:leading-[1.02]">{f.name}</h1>
            {roles.length > 0 && (
              <ul className="mt-6 flex flex-wrap gap-x-3 gap-y-1.5 text-lg text-ivory/85" aria-label="Roles">
                {roles.map((r, i) => (
                  <li key={r} className="flex items-center gap-3">
                    {r}
                    {i < roles.length - 1 && <span aria-hidden="true" className="h-1 w-1 rounded-full bg-gold" />}
                  </li>
                ))}
              </ul>
            )}
            <RichText text={f.intro} className="mt-8 max-w-xl text-lg leading-8 text-mist-400" />
          </div>
          <MediaSlot
            src={f.portrait_url}
            alt={`Portrait of ${f.name}`}
            slotLabel="Founder portrait"
            ratio="poster"
            priority
            className="w-full max-w-xs md:max-w-none"
          />
        </Container>
      </header>

      <Section surface="light" aria-label={`About ${f.name}`}>
        <div className="grid gap-14 md:grid-cols-[minmax(0,3fr)_minmax(0,9fr)] md:gap-16">
          <nav aria-label="On this page" className="hidden md:block">
            <ul className="sticky top-28 border-l hairline pl-5 text-sm">
              {chapters.map((c) => (
                <li key={c.id}>
                  <a href={`#${c.id}`} className="block py-2.5 leading-6 text-mist-600 hover:text-ink">
                    {c.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="space-y-16">
            {chapters.map((c) => (
              <section key={c.id} id={c.id} aria-labelledby={`${c.id}-h`} className="scroll-mt-28">
                <h2 id={`${c.id}-h`} className="text-3xl">
                  {c.title}
                </h2>
                <RichText text={c.body} headingLevel={3} className="mt-5 text-lg leading-8" />
              </section>
            ))}
          </div>
        </div>
      </Section>

      <Section surface="dark" tight aria-labelledby="founder-next">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <h2 id="founder-next" className="max-w-xl text-2xl">
            Hear the messages and join the work of the ministry.
          </h2>
          <div className="flex flex-col gap-3 sm:flex-row">
            <ButtonLink to="/watch" variant="gold">
              Watch messages
            </ButtonLink>
            <ButtonLink to="/about" variant="outline">
              About the ministry
            </ButtonLink>
          </div>
        </div>
      </Section>
    </>
  );
}
