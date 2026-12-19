// Regression tests for two audit findings that live in build/hosting configuration:
//   sec-app-prod-sourcemaps        the production build must not publish source maps
//   sec-app-no-security-headers    the static host must send CSP / frame-ancestors / HSTS / nosniff / Referrer-Policy
import viteConfigSource from '../../vite.config.ts?raw';
import headersFile from '../../public/_headers?raw';

function headersFor(path: string): Map<string, string> {
  const out = new Map<string, string>();
  let inBlock = false;
  for (const line of headersFile.split('\n')) {
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      inBlock = line.trim() === path;
      continue;
    }
    if (inBlock) {
      const i = line.indexOf(':');
      out.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
    }
  }
  return out;
}

describe('vite build config', () => {
  it('does not emit public source maps', () => {
    const m = /sourcemap:\s*([^,}\s]+)/.exec(viteConfigSource);
    expect(m, 'build.sourcemap must be set explicitly').not.toBeNull();
    expect(['false', "'hidden'"]).toContain(m![1]);
  });
});

describe('public/_headers', () => {
  const h = headersFor('/*');
  const csp = new Map(
    (h.get('content-security-policy') ?? '')
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...values] = d.split(/\s+/);
        return [name!, values] as const;
      }),
  );

  it('forbids framing (clickjacking of /admin)', () => {
    expect(csp.get('frame-ancestors')).toEqual(["'none'"]);
    expect(h.get('x-frame-options')).toBe('DENY');
  });

  it('only runs scripts from the site itself and the CAPTCHA provider', () => {
    // Cloudflare Turnstile (src/lib/captcha) is the one third-party script, loaded only when a site key is configured.
    expect(csp.get('script-src')).toEqual(["'self'", 'https://challenges.cloudflare.com']);
    expect(csp.get('script-src')).not.toContain("'unsafe-inline'");
    expect(csp.get('frame-src')).toContain('https://challenges.cloudflare.com');
    expect(csp.get('default-src')).toEqual(["'self'"]);
    expect(csp.get('object-src')).toEqual(["'none'"]);
    expect(csp.get('base-uri')).toEqual(["'self'"]);
  });

  it('lets checkout POST to PayFast and embeds play from YouTube', () => {
    expect(csp.get('form-action')).toEqual(expect.arrayContaining(["'self'", 'https://www.payfast.co.za', 'https://sandbox.payfast.co.za']));
    expect(csp.get('frame-src')).toEqual(expect.arrayContaining(['https://www.youtube-nocookie.com']));
    expect(csp.get('connect-src')?.some((s) => s.endsWith('.supabase.co') && s.startsWith('https://'))).toBe(true);
  });

  it('sets HSTS, nosniff and a referrer policy', () => {
    expect(h.get('strict-transport-security')).toMatch(/max-age=31536000/);
    expect(h.get('x-content-type-options')).toBe('nosniff');
    expect(h.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });
});
