import { PageHeader, Section, Seo } from '@/components/ui';
import { TestimonyForm } from './components/TestimonyForm';

export default function ShareTestimonyPage() {
  return (
    <>
      <Seo
        title="Share your testimony"
        description="Tell Jesus Reigns TV what God has done in your life. Every testimony is reviewed, and nothing is published without your permission."
      />
      <PageHeader
        title="Share your testimony"
        lede="Tell us what God has done. Our team reads every testimony and reviews it before anything is published."
      />
      <Section surface="light">
        <div className="grid gap-14 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-20">
          <div className="max-w-2xl">
            <TestimonyForm />
          </div>
          <aside aria-labelledby="review-heading">
            <div className="border-t-2 border-gold pt-6 lg:sticky lg:top-28">
              <h2 id="review-heading" className="text-xl">
                What happens next
              </h2>
              <ol className="mt-5 flex list-decimal flex-col gap-4 pl-5 text-sm leading-6 text-mist-600">
                <li>We receive your testimony and send a confirmation if you gave an email address.</li>
                <li>Our team reads and reviews it. We may add a short title, but we never change your words.</li>
                <li>
                  If you allowed it and it is approved, it is published on the testimonies page with your name shown the way you chose.
                </li>
              </ol>
              <p className="mt-6 text-sm text-mist-600">If you share it while signed in, you can follow its review and withdraw it from your account at any time.</p>
            </div>
          </aside>
        </div>
      </Section>
    </>
  );
}
