// Browser-Test „Aufräumen“ (Chromium, Produktions-Build): echte Fotos entstehen im Browser, werden in den Tresor geladen und
// dann aufgeräumt – samt Vergleich und Löschen, im neuen und mit DESIGN=alt im klassischen Design.
//   npm run build && node tests/e2e/cleanup.mjs
import { chromium } from 'playwright';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT ?? path.join(os.tmpdir(), 'cleanup-e2e');
mkdirSync(OUT, { recursive: true });
const ALT = process.env.DESIGN === 'alt';
const PORT = Number(process.env.PORT ?? (ALT ? 4178 : 4177));
const server = await serve(PORT);
const walk = (dir, base = '') => readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name), `${base}${d.name}/`) : [{ path: `${base}${d.name}`, b64: readFileSync(path.join(dir, d.name)).toString('base64') }]);
const seed = walk(path.join(HERE, '../fixtures/vault-SIV_GCM'));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: process.env.DARK ? 'dark' : 'light', locale: 'de-DE' });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(e.message));
const check = (ok, msg) => { console.log(ok ? '  ✓' : '  ✗ FEHLER:', msg); if (!ok) process.exitCode = 1; };
const shot = (n) => page.screenshot({ path: `${OUT}/${ALT ? 'alt' : 'neu'}-${n}.png` });
await page.addInitScript(() => { window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('vault', { create: true }); });
await page.goto(`http://localhost:${PORT}/`);
await page.evaluate(async (files) => {
  const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('vault', { create: true });
  for (const f of files) {
    const parts = f.path.split('/'); let d = v;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
    await w.write(Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))); await w.close();
  }
}, seed);

/** Landschaft malen: Himmel, Sonne, Berge – je Startwert ein anderes Motiv; `dx` verschiebt wie beim nächsten Bild einer Serie */
const paint = (o) => page.evaluate(async ({ s, w, h, dx = 0, q = 0.9, type = 'image/jpeg' }) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); let r = s * 7919 + 3; const rnd = () => (r = (r * 48271) % 2147483647) / 2147483647;
  const hue = rnd() * 360, sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, `hsl(${hue} 60% ${30 + rnd() * 30}%)`); sky.addColorStop(1, `hsl(${hue + 40} 80% 80%)`);
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  g.fillStyle = `hsl(${hue + 180} 90% 75%)`; g.beginPath(); g.arc(w * (0.15 + rnd() * 0.7 + dx), h * (0.15 + rnd() * 0.3), h * (0.05 + rnd() * 0.12), 0, 7); g.fill();
  for (let k = 0; k < 4; k++) {
    const a = rnd() * 9, b = 2 + rnd() * 6, y0 = h * (0.4 + k * 0.14);
    g.fillStyle = `hsl(${hue + 90 + k * 25} 35% ${55 - k * 12}%)`; g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += w / 160) g.lineTo(x, y0 - Math.abs(Math.sin((x / w - dx) * b + a)) * h * 0.22 - Math.sin((x / w - dx) * b * 3.1 + a) * h * 0.03);
    g.lineTo(w, h); g.fill();
  }
  const blob = await new Promise((res) => c.toBlob(res, type, q));
  const buf = new Uint8Array(await blob.arrayBuffer()); let t = ''; for (let i = 0; i < buf.length; i += 32768) t += String.fromCharCode(...buf.subarray(i, i + 32768));
  return btoa(t);
}, o);
const put = async (list) => { for (const f of list) await page.locator('input[type=file][multiple]').first().setInputFiles({ name: f.name, mimeType: f.mime ?? 'image/jpeg', buffer: Buffer.from(f.b64, 'base64') }); };
const item = (n) => page.getByText(n, { exact: true });

const run = async () => {
  if (ALT) { await page.keyboard.press('Alt+Shift+KeyD'); await page.waitForSelector('html[data-design="alt"]'); }
  await page.getByRole('button', { name: /Tresor-Ordner auswählen/ }).click();
  await page.getByLabel('Tresor-Passwort').fill('correct horse battery staple');
  await page.getByRole('button', { name: 'Entsperren' }).click();
  await item('hello.txt').first().waitFor();
  const a = await paint({ s: 1, w: 1600, h: 1200 }), b = await paint({ s: 2, w: 1600, h: 1200 }), aSmall = await paint({ s: 1, w: 640, h: 480, q: 0.6 });
  const c1 = await paint({ s: 3, w: 1200, h: 900 }), c2 = await paint({ s: 3, w: 1200, h: 900, dx: 0.012 });
  const list = [{ name: 'Bergsee.jpg', b64: a }, { name: 'Bergsee (1).jpg', b64: a }, { name: 'Bergsee Kopie.jpg', b64: a }, { name: 'Bergsee-klein.jpg', b64: aSmall }, { name: 'Abend.jpg', b64: b }, { name: 'Abend 2.jpg', b64: b }, { name: 'Serie_1.jpg', b64: c1 }, { name: 'Serie_2.jpg', b64: c2 }];
  for (let i = 10; i < 22; i++) list.push({ name: `Motiv_${i}.jpg`, b64: await paint({ s: i, w: 800, h: 600 }) });
  list.push({ name: 'Bildschirmfoto 2026-03-01 um 09.12.44.png', mime: 'image/png', b64: await paint({ s: 40, w: 600, h: 800, type: 'image/png' }) }, { name: '.DS_Store', mime: 'application/octet-stream', b64: Buffer.alloc(6148, 1).toString('base64') });
  for (const f of list) { await put([f]); if (!f.name.startsWith('.')) await item(f.name).first().waitFor(); }
  await page.waitForTimeout(800);

  console.log('Doppelte Dateien');
  await (ALT ? page.getByRole('button', { name: 'Speicher' }) : page.locator('.fm-sidebar').getByText('Speicherplatz')).first().click();
  await page.locator('.sp-clean').click();
  await page.getByRole('tab', { name: 'Doppelt' }).waitFor();
  const group = (n) => page.locator('.cu-group', { has: page.getByText(n, { exact: true }) });
  await group('Bergsee (1).jpg').waitFor();
  await page.locator('.cu-foot').waitFor();
  await page.waitForTimeout(700);
  await shot('1-doppelt');
  const kept = async (g) => g.locator('.cu-tile.keep > strong').allTextContents();
  check((await kept(group('Bergsee (1).jpg'))).join() === 'Bergsee.jpg', 'Original bleibt, „(1)“ und „Kopie“ gehen');
  check((await kept(group('Abend 2.jpg'))).join() === 'Abend.jpg', '„Abend 2“ wird neben „Abend“ als Kopie erkannt');
  check(await page.locator('.cu-group', { hasText: 'Bergsee-klein' }).count() === 0, 'die kleine Fassung gilt nicht als doppelt');
  const tile = (n) => page.locator('.cu-tile', { has: page.locator('> strong', { hasText: new RegExp(`^${n.replace(/[.()]/g, '\\$&')}$`) }) });
  await tile('Bergsee.jpg').locator('.cu-pic').click();
  check((await kept(group('Bergsee (1).jpg'))).join() === 'Bergsee.jpg' && await page.locator('.cu-note.on').isVisible(), 'die letzte Datei einer Gruppe lässt sich nicht auswählen');
  await tile('Bergsee (1).jpg').getByRole('button', { name: 'Nur diese behalten' }).click();
  check((await kept(group('Bergsee (1).jpg'))).join() === 'Bergsee (1).jpg', '„Nur diese behalten“ tauscht');
  await page.locator('.cu-tools select').selectOption('smart');
  await page.locator('.cu-tools select').selectOption('oldest');
  await page.locator('.cu-tools select').selectOption('smart');
  check((await kept(group('Bergsee (1).jpg'))).join() === 'Bergsee.jpg', 'Regel stellt die Empfehlung wieder her');

  console.log('Ähnliche Bilder');
  await page.getByRole('tab', { name: 'Ähnlich' }).click();
  await page.getByRole('button', { name: 'Suchen' }).click();
  await group('Bergsee-klein.jpg').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(900);
  await shot('2-aehnlich');
  const heads = await page.locator('.cu-group').evaluateAll((l) => l.map((g) => [g.querySelector('h3').textContent, ...[...g.querySelectorAll('.cu-tile > strong')].map((s) => s.textContent)].join('|')));
  console.log('   ', heads.join('  //  '));
  check(heads.includes('Dasselbe Bild, andere Fassung|Bergsee.jpg|Bergsee-klein.jpg'), 'kleine Fassung desselben Bilds gefunden, größere führt');
  check(heads.includes('Ähnliche Aufnahmen|Serie_1.jpg|Serie_2.jpg'), 'zwei Bilder einer Serie gehören zusammen, gelten aber nicht als dasselbe Bild');
  check(heads.length === 2, `keine Fehlalarme unter 12 anderen Motiven (${heads.length} Gruppen)`);
  check(await page.locator('.cu-group .cu-tile.go').count() === 0, 'bei Ähnlichem ist nichts vorausgewählt');
  await group('Bergsee-klein.jpg').getByRole('button', { name: 'Vergleichen' }).click();
  await page.waitForFunction(() => { const i = [...document.querySelectorAll('.cu-cmp-stage img')]; return i.length === 2 && i.every((x) => x.complete) && i[0].naturalWidth === 1600; });
  await page.locator('.cu-cmp-stage input').focus();
  for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
  await shot('3-vergleich');
  check(/inset\(0(px)? 0(px)? 0(px)? 60%\)/.test(await page.locator('.cu-cmp-stage img').nth(1).evaluate((e) => e.style.clipPath)), 'Regler verschiebt die Grenze per Tastatur');
  await page.locator('.cu-fact').first().getByRole('button', { name: 'Nur diese behalten' }).click();
  check((await kept(group('Bergsee-klein.jpg'))).join() === 'Bergsee.jpg', 'aus dem Vergleich heraus entschieden');

  console.log('Überbleibsel');
  await page.getByRole('tab', { name: 'Überbleibsel' }).click();
  check(await page.getByRole('checkbox', { name: '.DS_Store' }).count() === 1, '.DS_Store gefunden');
  await page.getByRole('checkbox', { name: '.DS_Store' }).click();
  await shot('4-ueberbleibsel');
  await page.getByRole('tab', { name: 'Bildschirmfotos' }).click();
  check(await page.locator('.cu-tile').count() === 1, 'Bildschirmfoto gefunden');

  console.log('Löschen');
  await page.locator('.cu-foot').getByRole('button', { name: 'Löschen' }).click();
  await page.waitForTimeout(400);
  await shot('5-frage');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check(await page.locator('.cleanup').isVisible() && await page.locator('dialog[open]').count() === 0, 'Esc in der Rückfrage bricht nur die Rückfrage ab');
  await page.keyboard.press('Escape');
  await page.locator('.cleanup').waitFor({ state: 'detached' });
  check(await page.locator('.space').isVisible(), 'Esc schließt nur „Aufräumen“, nicht die Speicheransicht');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.sp-clean').click();
  await group('Bergsee (1).jpg').waitFor();
  await page.waitForTimeout(900);
  await shot('7-handy');
  check(await page.evaluate(() => document.querySelector('.cleanup').scrollWidth <= innerWidth), 'am Handy läuft nichts seitlich hinaus');
  await page.locator('.cu-foot').getByRole('button', { name: 'Löschen' }).click();
  await page.locator('dialog[open]').getByRole('button', { name: /löschen/i }).last().click();
  await page.locator('.cu-done').waitFor({ timeout: 60_000 });
  check((await page.locator('.cu-done strong').textContent()).startsWith('3 Einträge aufgeräumt'), '3 Duplikate gelöscht, keins übersprungen');
  check(await page.locator('.cu-group').count() === 0 && await page.locator('.cu-trash').count() === 0, 'keine Duplikate mehr, kein Papierkorb-Hinweis');
  await page.goBack();
  await page.locator('.cleanup').waitFor({ state: 'detached' });
  check(await page.locator('.space').isVisible(), 'Zurück-Geste schließt nur „Aufräumen“');
  await page.getByRole('button', { name: 'Speicherplatz schließen' }).click();
  await item('Bergsee.jpg').first().waitFor();
  await page.waitForTimeout(500);
  await shot('8-dateien');
  check(await item('Bergsee (1).jpg').count() === 0 && await item('Abend.jpg').count() > 0, 'Dateiansicht zeigt den neuen Stand');
  check(problems.length === 0, `keine Fehler in der Konsole ${problems.join(' | ')}`);
};
try { await run(); } catch (e) { await shot('fehler'); console.error(e.message, problems); process.exitCode = 1; } finally { await browser.close(); server.close(); }
