// Browser-Test (Chromium) für das neue Design und den Umschalter zum klassischen Design – gegen den Produktions-Build
// mit den CSP-Headern aus vercel.json.   npm run build && node tests/e2e/design.mjs
// Mit SHOTS=<ordner> entstehen zusätzlich Screenshots (Handy 390×844 und Desktop 1440×900, hell und dunkel, neu und alt).
import { chromium } from 'playwright';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { serve } from './serve.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, '../fixtures/vault-SIV_GCM');
const PHOTO = path.join(HERE, '../fixtures/media/foto.jpg');
const PW = 'correct horse battery staple';
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const server = await serve(4175);

function walk(dir, base = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? walk(path.join(dir, d.name), `${base}${d.name}/`) : [{ path: `${base}${d.name}`, b64: readFileSync(path.join(dir, d.name)).toString('base64') }]);
}
const seed = walk(FIX);
const check = (cond, msg) => { console.log(cond ? '  ✓' : '  ✗ FEHLER:', msg); if (!cond) process.exitCode = 1; };
const browser = await chromium.launch();
const problems = [];

async function open(opts) {
  const ctx = await browser.newContext({ acceptDownloads: true, ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`[console.${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message}`));
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('vault', { create: true });
  });
  await page.goto('http://localhost:4175/');
  await page.evaluate(async (files) => {
    const v = await (await navigator.storage.getDirectory()).getDirectoryHandle('vault', { create: true });
    for (const f of files) {
      const parts = f.path.split('/');
      let d = v;
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1), { create: true })).createWritable();
      await w.write(Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)));
      await w.close();
    }
  }, seed);
  return { ctx, page };
}
const design = (page) => page.evaluate(() => document.documentElement.dataset.design);
async function unlockNew(page) {
  await page.getByRole('button', { name: /Tresor-Ordner auswählen/ }).click();
  await page.getByLabel('Tresor-Passwort').fill(PW);
  await page.getByRole('button', { name: 'Entsperren' }).click();
  await page.locator('.fm').waitFor();
  await page.locator('.fm-item[aria-label="hello.txt"]').waitFor();
}

// ---------------------------------------------------------------- Funktion
{
  const { ctx, page } = await open({ viewport: { width: 1280, height: 800 } });
  console.log('Neues Design ist Standard');
  check((await design(page)) === 'neu', 'Startseite im neuen Design');
  check(await page.locator('.start .app-icon').isVisible(), 'neue Startseite mit App-Symbol');
  const styles = await page.evaluate(() => document.adoptedStyleSheets.map((s) => !s.disabled));
  check(styles.length === 2 && styles.filter(Boolean).length === 1, 'genau ein Stylesheet aktiv (konstruierte Stylesheets, CSP-konform)');
  check(await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)'), 'Stile werden angewendet');

  console.log('Entsperren und Dateien im neuen Design');
  await unlockNew(page);
  check(await page.locator('.fm-sidebar').isVisible(), 'Seitenleiste am Computer');
  check((await page.locator('.fm-sidebar').textContent()).includes('Speicherplatz'), 'Speicherplatz in der Seitenleiste');
  const side = await page.locator('.fm-sidebar').textContent();
  check(!/Fernzugriff|Entdecken|Favoriten|Tags|Zuletzt/.test(side), 'keine Funktionen aus „Ausgeblendet“ (Fernzugriff, Feed, Favoriten, Tags)');
  await page.locator('.fm-item[aria-label="hello.txt"]').dblclick();
  await page.locator('.ql-current pre').waitFor();
  check((await page.locator('.ql-current pre').textContent()).length > 0, 'Quick Look zeigt den entschlüsselten Text');
  check(await page.locator('[aria-label="Teilen"]').count() === 0, 'kein Teilen-Knopf (neue Funktion von Ausgeblendet)');
  await page.keyboard.press('Escape');
  await page.locator('.ql-current').waitFor({ state: 'detached' });

  console.log('Dateimanager im neuen Design');
  await page.keyboard.press('Control+Shift+KeyN');
  await page.getByLabel('Name des Ordners').fill('Neu im Design');
  await page.getByRole('button', { name: 'Anlegen' }).click();
  await page.locator('.fm-item[aria-label="Neu im Design"]').waitFor();
  check(true, 'Neuer Ordner (Strg/⌘⇧N) wird angelegt');
  await page.locator('.fm-item[aria-label="Neu im Design"]').click();
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: 'Löschen', exact: true }).click();
  await page.locator('.fm-item[aria-label="Neu im Design"]').waitFor({ state: 'detached' });
  check(true, 'Löschen mit Bestätigung');
  await page.getByLabel('Suche').fill('deep');
  await page.getByRole('radio', { name: 'ganzer Tresor' }).click();
  await page.locator('.fm-item', { hasText: 'deep' }).first().waitFor();
  check(true, 'Suche im ganzen Tresor findet Ordner in docs/nested');
  await page.getByLabel('Suche').fill('');
  await page.locator('.fm-item[aria-label="hello.txt"]').waitFor();

  console.log('Umschalten per Tastenkürzel, Knopf und Einstellungen');
  await page.locator('.fm-item[aria-label="docs"]').dblclick();
  await page.locator('.fm-item[aria-label="nested"]').waitFor();
  await page.keyboard.press('Alt+Shift+KeyD');
  await page.waitForSelector('html[data-design="alt"]');
  await page.locator('.files tbody .name-text', { hasText: 'nested' }).waitFor();
  check(true, '⌥⇧D wechselt sofort zum klassischen Design – Tresor bleibt entsperrt, im selben Ordner');
  check(await page.evaluate(() => performance.getEntriesByType('navigation').length === 1 && !document.querySelector('.fm')), 'ohne Neuladen, neue Ansicht ist weg');
  await page.locator('.crumb', { hasText: 'Tresor' }).first().click();
  await page.locator('.files tbody .name-text', { hasText: 'hello.txt' }).waitFor();
  await page.getByRole('button', { name: 'Neues Design' }).click();
  await page.locator('.fm-item[aria-label="hello.txt"]').waitFor();
  check((await design(page)) === 'neu', 'Knopf „Neues Design“ im klassischen Design schaltet zurück');
  await page.locator('.fm-side-item', { hasText: 'Einstellungen' }).click();
  const sw = page.getByRole('switch', { name: 'Neues Design' });
  check(await sw.isChecked(), 'Einstellungen zeigen den Schalter „Neues Design“ (an)');
  await sw.click({ force: true });
  await page.waitForSelector('html[data-design="alt"]');
  check(await page.locator('.files').isVisible(), 'Schalter in den Einstellungen wechselt zum klassischen Design');
  await page.keyboard.press('Alt+Shift+KeyD');
  await page.locator('.fm').waitFor();
  await page.getByRole('button', { name: 'Sperren' }).first().click();
  await page.locator('.start').waitFor();
  check(true, 'Sperren im neuen Design führt zur Startseite');
  await page.getByRole('button', { name: 'Klassisches Design' }).click();
  check((await design(page)) === 'alt' && await page.locator('.dropzone').isVisible(), 'Startseite: „Klassisches Design“ zeigt die alte Startseite');
  await page.reload();
  check((await design(page)) === 'neu', 'nach dem Neuladen wieder das neue Design (die Wahl wird nicht gespeichert)');
  check(await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0 && document.cookie === ''), 'nichts in localStorage, sessionStorage oder Cookies');
  await ctx.close();
}

// ---------------------------------------------------------------- Screenshots
if (SHOTS) {
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
  const desk = { viewport: { width: 1440, height: 900 } };
  for (const [name, opts] of [['handy', phone], ['desktop', desk]]) {
    for (const scheme of ['light', 'dark']) {
      const { ctx, page } = await open({ ...opts, colorScheme: scheme });
      const shot = (n) => page.screenshot({ path: `${SHOTS}/${name}-${scheme}-${n}.jpg`, type: 'jpeg', quality: 88 });
      await page.waitForTimeout(300);
      await shot('neu-start');
      await unlockNew(page);
      await page.locator('input[type=file][multiple]:not([webkitdirectory])').first().setInputFiles(PHOTO);
      await page.locator('.fm-item[aria-label="foto.jpg"]').waitFor();
      await page.waitForTimeout(900);
      await shot('neu-dateien');
      await page.keyboard.press('Alt+Shift+KeyD');
      await page.locator('.files').waitFor();
      await page.waitForTimeout(200);
      await shot('alt-dateien');
      await page.keyboard.press('Alt+Shift+KeyD');
      if (name === 'handy') await page.locator('.fm-item[aria-label="foto.jpg"]').tap();
      else { await page.locator('.fm-item[aria-label="foto.jpg"]').click(); await page.keyboard.press(' '); }
      await page.locator('.ql-current img').waitFor();
      await page.waitForTimeout(700);
      await shot('neu-quicklook');
      await ctx.close();
    }
  }
  console.log(`Screenshots: ${SHOTS}`);
}

console.log(problems.length ? `\nKonsole/CSP-Meldungen:\n${problems.join('\n')}` : '\nKeine Konsolenfehler / CSP-Verstöße');
if (problems.length) process.exitCode = 1;
await browser.close();
server.close();
