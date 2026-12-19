import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Section, Seo } from '@/components/ui';
import { useContent } from '@/lib/content';
import { ContactForm } from './components/ContactForm';

const telHref = (n: string) => `tel:${n.replace(/[^\d+]/g, '')}`;
const whatsappHref = (n: string) => `https://wa.me/${n.replace(/\D/g, '')}`;

export default function ContactPage() {
  const page = useContent('contact.page');
  const c = useContent('site.contact');
  const hasDetails = !!(c.email || c.phone || c.whatsapp || c.address || c.office_hours);

  return (
    <>
      <Seo
        title="Contact the ministry"
        description="Contact Jesus Reigns TV with questions about the ministry, events, partnership or your account. Send a message and the ministry team will reply."
      />
      <PageHeader title="Contact the ministry" lede={page.intro} />

      <Section surface="light">
        <div className="grid gap-14 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:gap-20">
          <aside aria-labelledby="details-heading">
            <h2 id="details-heading" className="text-2xl">
              Ministry details
            </h2>
            {hasDetails ? (
              <dl className="mt-6 border-t hairline">
                {c.email && (
                  <Detail term="Email">
                    <a href={`mailto:${c.email}`} className="inline-block py-2.5 text-gold-700 underline underline-offset-4">
                      {c.email}
                    </a>
                  </Detail>
                )}
                {c.phone && (
                  <Detail term="Phone">
                    <a href={telHref(c.phone)} className="inline-block py-2.5 text-gold-700 underline underline-offset-4">
                      {c.phone}
                    </a>
                  </Detail>
                )}
                {c.whatsapp && (
                  <Detail term="WhatsApp">
                    <a href={whatsappHref(c.whatsapp)} target="_blank" rel="noopener noreferrer" className="inline-block py-2.5 text-gold-700 underline underline-offset-4">
                      {c.whatsapp}
                    </a>
                  </Detail>
                )}
                {c.address && (
                  <Detail term="Address">
                    <address className="whitespace-pre-line not-italic">{c.address}</address>
                  </Detail>
                )}
                {c.office_hours && <Detail term="Office hours">{c.office_hours}</Detail>}
              </dl>
            ) : (
              <p className="mt-4 text-mist-600">
                The ministry’s email address and phone number will be published here shortly. In the meantime, the form reaches the
                ministry team directly.
              </p>
            )}

            <div className="mt-10 space-y-4 text-mist-600">
              <p>
                Need prayer?{' '}
                <Link to="/prayer" className="text-gold-700 underline underline-offset-4">
                  Send a prayer request
                </Link>{' '}
                instead: it goes straight to the prayer team.
              </p>
              <p>
                Want to support the ministry?{' '}
                <Link to="/partner" className="text-gold-700 underline underline-offset-4">
                  Partner with the vision
                </Link>
                .
              </p>
            </div>
          </aside>

          <div>
            <h2 className="sr-only">Send a message</h2>
            <ContactForm />
          </div>
        </div>
      </Section>
    </>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-4 border-b hairline py-4">
      <dt className="text-sm font-semibold">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}
