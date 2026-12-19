import { founderJsonLd, organizationJsonLd, websiteJsonLd } from './structuredData';

describe('structured data', () => {
  it('builds an Organization without empty fields', () => {
    const org = organizationJsonLd({ origin: 'https://jrtv.example', description: 'd', sameAs: ['', null, 'http://insecure', 'https://youtube.com/@x'] });
    expect(org).toMatchObject({ '@type': 'Organization', name: 'Jesus Reigns TV', url: 'https://jrtv.example/', logo: 'https://jrtv.example/icon-512.png' });
    expect(org.sameAs).toEqual(['https://youtube.com/@x']);
    expect(org).not.toHaveProperty('contactPoint');
    expect(org).not.toHaveProperty('founder');
  });

  it('adds contact and founder when known', () => {
    const org = organizationJsonLd({ origin: 'https://a.example', description: 'd', email: 'hi@a.example', founderName: 'Yamkela Joseph' });
    expect(org.contactPoint).toEqual({ '@type': 'ContactPoint', contactType: 'customer support', email: 'hi@a.example' });
    expect(org.founder).toEqual({ '@type': 'Person', name: 'Yamkela Joseph' });
  });

  it('links the WebSite to the Organization', () => {
    expect(websiteJsonLd('https://a.example', 'd')).toMatchObject({ '@type': 'WebSite', publisher: { '@id': 'https://a.example/#organization' } });
  });

  it('builds a Person for the founder', () => {
    expect(founderJsonLd('https://a.example', 'Yamkela Joseph', ['Apostle', 'Prophet'], '')).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: 'Yamkela Joseph',
      url: 'https://a.example/founder',
      jobTitle: 'Apostle, Prophet',
      worksFor: { '@type': 'Organization', name: 'Jesus Reigns TV', url: 'https://a.example/' },
    });
  });
});
