#!/usr/bin/env node
/**
 * Renders the brand's raster assets into public/ from the HTML templates beside this file:
 *   og-default.png (1200x630), apple-touch-icon.png (180), icon-192.png, icon-512.png,
 *   icon-maskable-512.png, favicon-32.png and favicon.ico (a 32px PNG inside an ICO container).
 *
 *   node src/features/site/brand/render-brand-assets.mjs
 *
 * Needs the Playwright Chromium that the project's dev dependencies install. Run it again
 * whenever the brand marks or the default tagline change.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../..');
const pub = resolve(root, 'public');
// Fonts are inlined as data URLs: a page set with setContent() may not load file:// resources.
const font = async (pkg, file) =>
  `data:font/woff2;base64,${(await readFile(resolve(root, 'node_modules/@fontsource-variable', pkg, 'files', file))).toString('base64')}`;

const browser = await chromium.launch();
try {
  // Open Graph image
  const og = (await readFile(resolve(here, 'og-template.html'), 'utf8'))
    .replace('{{NEWSREADER}}', await font('newsreader', 'newsreader-latin-wght-normal.woff2'))
    .replace('{{HANKEN}}', await font('hanken-grotesk', 'hanken-grotesk-latin-wght-normal.woff2'));
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(og, { waitUntil: 'load' });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const ok = document.fonts.check('112px Newsreader') && document.fonts.check('22px Hanken');
    if (!ok) throw new Error('Brand fonts did not load');
  });
  await page.screenshot({ path: resolve(pub, 'og-default.png'), type: 'png' });
  await page.close();

  // App icons
  const iconHtml = await readFile(resolve(here, 'icon-template.html'), 'utf8');
  const icons = [
    { file: 'apple-touch-icon.png', size: 180, pad: 0, radius: '0', bg: '#10131c' }, // iOS rounds the corners itself
    { file: 'icon-192.png', size: 192, pad: 0, radius: '12%', bg: 'transparent' },
    { file: 'icon-512.png', size: 512, pad: 0, radius: '12%', bg: 'transparent' },
    { file: 'icon-maskable-512.png', size: 512, pad: 0, radius: '0', bg: '#10131c' },
    { file: 'favicon-32.png', size: 32, pad: 0, radius: '4px', bg: 'transparent' },
  ];
  const pngs = {};
  for (const i of icons) {
    const html = iconHtml
      .replaceAll('{{SIZE}}', String(i.size))
      .replaceAll('{{PAD}}', String(i.pad))
      .replaceAll('{{RADIUS}}', i.radius)
      .replaceAll('{{BG}}', i.bg);
    const p = await browser.newPage({ viewport: { width: i.size, height: i.size }, deviceScaleFactor: 1 });
    await p.setContent(html, { waitUntil: 'load' });
    pngs[i.file] = await p.screenshot({ type: 'png', omitBackground: i.bg === 'transparent' });
    await writeFile(resolve(pub, i.file), pngs[i.file]);
    await p.close();
  }

  // favicon.ico: ICONDIR + one ICONDIRENTRY pointing at the embedded 32px PNG (valid since Windows Vista).
  const png = pngs['favicon-32.png'];
  const header = Buffer.alloc(22);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count
  header.writeUInt8(32, 6); // width
  header.writeUInt8(32, 7); // height
  header.writeUInt8(0, 8); // palette
  header.writeUInt8(0, 9); // reserved
  header.writeUInt16LE(1, 10); // colour planes
  header.writeUInt16LE(32, 12); // bits per pixel
  header.writeUInt32LE(png.length, 14); // size of image data
  header.writeUInt32LE(22, 18); // offset of image data
  await writeFile(resolve(pub, 'favicon.ico'), Buffer.concat([header, png]));

  console.log('Wrote og-default.png, apple-touch-icon.png, icon-192.png, icon-512.png, icon-maskable-512.png, favicon-32.png, favicon.ico to public/');
} finally {
  await browser.close();
}
