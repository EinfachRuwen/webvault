// Aufräumen: Was als doppelt gilt, was bleibt, und dass nie die letzte Kopie verschwindet.
import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkBeforeDelete, compareLooks, findExact, findLeftovers, findSimilar, Groups, internalSizes, isScreenshot, leftoverKind, type Look, makeLook,
  newMemo, rankExact, redundantDirs, refKey, relevantFiles, SIDE, type Source, spare, stillEmpty, stillThere,
} from '../src/space/cleanup';
import { type DirNode, type FileRef, recompute, removeAll, scanTree } from '../src/space/scan';
import { type Crumb, Vault, type VaultEntry } from '../src/vault/vault';
import { NodeStorage } from './helpers/nodeStorage';

/** Leerer Tresor: Beispieltresor kopieren und ausräumen (WebVault legt selbst keine Tresore an) */
async function newVault() {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'cleanup-')), 'v');
  cpSync(path.join(__dirname, 'fixtures', 'vault-SIV_GCM'), dir, { recursive: true });
  const v = await Vault.unlock(new NodeStorage(dir), 'correct horse battery staple');
  for (const e of (await v.listDir(v.rootDirId)).entries) await v.deleteEntry(e);
  return v;
}
const fill = (n: number, v: number) => new Uint8Array(n).fill(v);
const names = (l: FileRef[]) => l.map((f) => f.entry.name);

/** Baum ohne echten Tresor: { 'Ordner/datei.jpg': [Größe, Änderungszeit] } */
function tree(spec: Record<string, [number, number?]>): DirNode {
  const mk = (name: string, trail: Crumb[]): DirNode => ({ name, dirId: trail.map((t) => t.name).join('/'), trail, files: [], dirs: [], size: 0, fileCount: 0, dirCount: 0, ...(trail.length ? { entry: { name, kind: 'directory' as const, parentDirId: '', storagePath: ['d', ...trail.map((t) => t.name)], payloadPath: [], dirId: trail.map((t) => t.name).join('/') } } : {}) });
  const root = mk('Tresor', []);
  for (const [p, [size, modified]] of Object.entries(spec)) {
    const parts = p.split('/');
    const file = parts.pop()!;
    let n = root;
    for (const part of parts) {
      let d = n.dirs.find((x) => x.name === part);
      if (!d) { d = mk(part, [...n.trail, { dirId: [...n.trail.map((t) => t.name), part].join('/'), name: part }]); n.dirs.push(d); }
      n = d;
    }
    if (file) n.files.push({ name: file, kind: 'file', size, modified: modified ?? 1000, parentDirId: n.dirId, storagePath: p.split('/'), payloadPath: p.split('/') });
  }
  recompute(root);
  return root;
}
const at = (root: DirNode, p: string) => relevantFiles(root).find((f) => refKey(f) === p)!;

describe('Doppelte Dateien', () => {
  it('Papierkorb, Vorschaubilder und Merkdatei zählen nie als Kopie', async () => {
    const v = await newVault();
    const data = fill(5000, 3);
    await v.uploadFile(v.rootDirId, 'einzig.bin', new Blob([data]));
    const meta = await v.createDirectory(v.rootDirId, '.webvault');
    const bin = await v.createDirectory(meta.dirId!, 'papierkorb');
    await v.uploadFile(bin.dirId!, 'einzig.bin', new Blob([data]));
    const root = await scanTree(v, []);
    expect(names(relevantFiles(root))).toEqual(['einzig.bin']);
    expect((await findExact(v, relevantFiles(root))).groups).toEqual([]);
    expect(internalSizes(root)).toEqual({ trash: 5000, rest: 0 });
  });

  it('trennt am Anfang, in der Mitte und am Ende verschiedene Dateien', async () => {
    const v = await newVault();
    const base = new Uint8Array(200_000).map((_, i) => (i * 31) % 251);
    const variant = (i: number) => { const c = base.slice(); c[i] ^= 1; return c; };
    for (const [n, d] of [['a', base], ['b', base], ['anfang', variant(10)], ['mitte', variant(100_000)], ['ende', variant(199_999)]] as const) await v.uploadFile(v.rootDirId, n, new Blob([d]));
    const files = relevantFiles(await scanTree(v, []));
    const r = await findExact(v, files);
    expect(r.groups.map((g) => names(g).sort())).toEqual([['a', 'b']]);
    // ohne wahlfreien Zugriff (WebVault) dasselbe Ergebnis
    const plain: Source = { decryptFile: (e, s) => v.decryptFile(e, s) };
    expect((await findExact(plain, files)).groups.map((g) => names(g).sort())).toEqual([['a', 'b']]);
  });

  it('liest nur ganz, was in der Stichprobe gleich ist, und merkt sich das Ergebnis', async () => {
    const v = await newVault();
    const big = (seed: number) => { const d = fill(300_000, 1); d[0] = seed; return new Blob([d]); };
    for (let i = 0; i < 5; i++) await v.uploadFile(v.rootDirId, `v${i}`, big(i));
    await v.uploadFile(v.rootDirId, 'kopie', big(0));
    let full = 0;
    const src: Source = { decryptFile: (e, s) => { full++; return v.decryptFile(e, s); } };
    const files = relevantFiles(await scanTree(v, []));
    const memo = newMemo();
    expect((await findExact(src, files, { memo })).groups).toHaveLength(1);
    expect(full).toBe(6 + 2); // sechs Stichproben (nur der Anfang), zwei ganz
    await findExact(src, files, { memo });
    expect(full).toBe(6 + 2);
  });

  it('eine unlesbare Datei hält nichts auf und gilt nicht als doppelt', async () => {
    const v = await newVault();
    for (const n of ['a', 'b', 'kaputt']) await v.uploadFile(v.rootDirId, n, new Blob([fill(70_000, 9)]));
    const src: Source = { decryptFile: (e, s) => { if (e.name === 'kaputt') throw new Error('nein'); return v.decryptFile(e, s); } };
    const r = await findExact(src, relevantFiles(await scanTree(v, [])));
    expect(r.groups.map((g) => names(g).sort())).toEqual([['a', 'b']]);
    expect(names(r.failed)).toEqual(['kaputt']);
  });

  it('Anhalten liefert, was schon bewiesen ist', async () => {
    const v = await newVault();
    for (const n of ['gross1', 'gross2']) await v.uploadFile(v.rootDirId, n, new Blob([fill(400_000, 1)]));
    for (const n of ['klein1', 'klein2']) await v.uploadFile(v.rootDirId, n, new Blob([fill(300_000, 2)]));
    for (const n of ['rest1', 'rest2']) await v.uploadFile(v.rootDirId, n, new Blob([fill(200_000, 3)]));
    const ac = new AbortController();
    const r = await findExact(v, relevantFiles(await scanTree(v, [])), { signal: ac.signal, onProgress: (p) => { if (p.groups.length) ac.abort(); } });
    expect(r.partial).toBe(true);
    expect(r.groups.length).toBeGreaterThan(0);
    for (const g of r.groups) expect(new Set(g.map((f) => f.entry.name.slice(0, 4))).size).toBe(1);
  });
});

describe('Welche Datei bleibt', () => {
  const root = tree({
    'Fotos/IMG_1.jpg': [10, 500], 'Downloads/IMG_1.jpg': [10, 100], 'Fotos/IMG_1 (1).jpg': [10, 50], 'Fotos/IMG_1 Kopie.jpg': [10, 40], 'Fotos/IMG_1 2.jpg': [10, 30],
    'A/Sommer 2.jpg': [20, 5], 'B/Herbst.jpg': [20, 9],
  });
  const g = ['Fotos/IMG_1 (1).jpg', 'Downloads/IMG_1.jpg', 'Fotos/IMG_1 2.jpg', 'Fotos/IMG_1 Kopie.jpg', 'Fotos/IMG_1.jpg'].map((p) => at(root, p));
  it('ursprünglicher Name am ordentlichen Ort geht vor Alter', () => {
    const r = rankExact(g);
    expect(refKey(r.files[0])).toBe('Fotos/IMG_1.jpg');
    expect(refKey(r.files[1])).toBe('Downloads/IMG_1.jpg');
    expect(r.why).toBe('Trägt den ursprünglichen Namen');
  });
  it('Favoriten bleiben, feste Regeln gelten wörtlich', () => {
    expect(rankExact(g, 'smart', (e) => e.name === 'IMG_1 Kopie.jpg').files[0].entry.name).toBe('IMG_1 Kopie.jpg');
    expect(rankExact(g, 'oldest').files[0].entry.name).toBe('IMG_1 2.jpg');
    expect(refKey(rankExact(g, 'newest').files[0])).toBe('Fotos/IMG_1.jpg');
  });
  it('„Sommer 2“ ohne „Sommer“ ist keine Kopie', () => {
    expect(rankExact([at(root, 'B/Herbst.jpg'), at(root, 'A/Sommer 2.jpg')]).files[0].entry.name).toBe('Sommer 2.jpg');
  });
});

describe('Überflüssige Ordner', () => {
  it('nennt von zwei gleichen Ordnern nur die Kopie – nie beide', () => {
    const root = tree({ 'Urlaub/a': [5], 'Urlaub/b': [6], 'Backup/Urlaub/a': [5], 'Backup/Urlaub/b': [6], 'Backup/nur hier': [7] });
    const r = redundantDirs(root, [[at(root, 'Urlaub/a'), at(root, 'Backup/Urlaub/a')], [at(root, 'Urlaub/b'), at(root, 'Backup/Urlaub/b')]]);
    expect(r.map((t) => t.dir.dirId)).toEqual(['Backup/Urlaub']);
    expect(r[0].twin.map((c) => c.name)).toEqual(['Urlaub']);
    expect(r[0].bytes).toBe(11);
  });
  it('doppelte Dateien nur innerhalb desselben Ordners machen ihn nicht überflüssig', () => {
    const root = tree({ 'X/a': [5], 'X/a (1)': [5] });
    expect(redundantDirs(root, [[at(root, 'X/a'), at(root, 'X/a (1)')]])).toEqual([]);
  });
  it('drei gleiche Ordner: zwei werden genannt, einer bleibt', () => {
    const root = tree({ 'A/1': [5], 'A/2': [6], 'B/1': [5], 'B/2': [6], 'C/1': [5], 'C/2': [6] });
    const r = redundantDirs(root, [['A/1', 'B/1', 'C/1'].map((p) => at(root, p)), ['A/2', 'B/2', 'C/2'].map((p) => at(root, p))]);
    expect(r).toHaveLength(2);
  });
});

describe('Überbleibsel', () => {
  it('erkennt Systemdateien, halbe Downloads, leere Dateien – und sonst nichts', () => {
    const e = (name: string, size: number) => ({ name, size, kind: 'file' }) as VaultEntry;
    expect(['.DS_Store', 'Thumbs.db', '._IMG_1.jpg', '~$Brief.docx'].map((n) => leftoverKind(e(n, 100)))).toEqual(['system', 'system', 'system', 'system']);
    expect(leftoverKind(e('film.mkv.crdownload', 9))).toBe('partial');
    expect(leftoverKind(e('leer.txt', 0))).toBe('empty');
    expect([e('.nomedia', 0), e('partitur.pdf', 5), e('Thumbs.db.txt', 5), e('.env', 5)].map(leftoverKind)).toEqual([null, null, null, null]);
  });
  it('findet entpackte Archive, leere Ordner und Bildschirmfotos, aber nichts aus der eigenen Ablage', () => {
    const root = tree({
      'urlaub.zip': [100], 'urlaub/a.jpg': [90], 'winzig.zip': [100], 'winzig/x': [1], 'ohne.zip': [5],
      'Leer/Innen/': [0], '.webvault/papierkorb/leer/': [0], 'Bildschirmfoto 2026-01-01 um 10.00.00.png': [3, 2], 'Screenshot_1.png': [3, 1], 'Screenshots Sammlung.pdf': [3], '.webvault/Screenshot 2.png': [3],
    });
    const l = findLeftovers(root);
    expect(l.archives.map((a) => a.archive.entry.name)).toEqual(['urlaub.zip']);
    expect(l.dirs.map((d) => d.name)).toEqual(['Leer']);
    expect(names(l.shots)).toEqual(['Screenshot_1.png', 'Bildschirmfoto 2026-01-01 um 10.00.00.png']);
    expect(isScreenshot({ name: 'Screenshotter.png' } as VaultEntry)).toBe(false);
  });
});

/** Künstliche „Aufnahme“: weiche Farbflächen aus Wellen, in beliebiger Größe abgetastet */
/** Heller Himmel und dunkles Meer bei weichem Seitenlicht, davor ein kleiner Kreis */
function beach(x: number, y: number): Look {
  const px = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let i = 0; i < SIDE * SIDE; i++) {
    const c = i % SIDE, r = Math.floor(i / SIDE), light = 25 * Math.sin(c / 14 + r / 40) + 15 * Math.cos(c / 9 - r / 25);
    px.fill(Math.hypot(c - x, r - y) < 5 ? 150 : (r < 38 ? 195 : 60) + light, i * 4, i * 4 + 3);
  }
  return makeLook(px, 4000, 3000);
}
function scene(seed: number, opt: { shift?: number; gain?: number; noise?: number; w?: number; h?: number; duration?: number } = {}): Look {
  const px = new Uint8Array(SIDE * SIDE * 4);
  let r = seed * 7919 + 1;
  const rnd = () => { r = (r * 1103515245 + 12345) % 2147483648; return r / 2147483648; };
  const waves = Array.from({ length: 7 }, () => [rnd() * 9 - 4.5, rnd() * 9 - 4.5, rnd() * 6.28, rnd()]);
  const tint = [rnd() * 60, rnd() * 60, rnd() * 60];
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    let v = 0;
    for (const [a, b, p, k] of waves) v += k * Math.sin(((x / SIDE) + (opt.shift ?? 0)) * a * 3 + (y / SIDE) * b * 3 + p);
    for (let c = 0; c < 3; c++) px[(y * SIDE + x) * 4 + c] = Math.max(0, Math.min(255, (110 + v * 28) * (opt.gain ?? 1) + tint[c] + (rnd() - 0.5) * (opt.noise ?? 0)));
  }
  return makeLook(px, opt.w ?? 4000, opt.h ?? 3000, opt.duration);
}
const item = (name: string, look: Look, size = 1000) => ({ ref: { entry: { name, kind: 'file', size, modified: 1, parentDirId: '', storagePath: [name], payloadPath: [name] } as VaultEntry, trail: [] }, look });

describe('Ähnliche Bilder', () => {
  it('andere Größe und Kompression: dasselbe Bild; andere Motive: nichts', () => {
    expect(compareLooks(scene(1), scene(1, { noise: 8, w: 1600, h: 1200 }))).toBe('version');
    expect(compareLooks(scene(1), scene(1, { shift: 0.02 }))).not.toBeNull();
    expect(compareLooks(scene(1), scene(1, { shift: 0.05 }))).toBe('similar');
    let wrong = 0;
    for (let a = 1; a <= 120; a++) for (let b = a + 1; b <= 120; b++) if (compareLooks(scene2(a), scene2(b))) wrong++;
    expect(wrong).toBe(0);
  });
  it('anderer Zuschnitt, einfarbige Flächen und Videos anderer Länge gehören nicht zusammen', () => {
    expect(compareLooks(scene(1), scene(1, { w: 3000, h: 4000 }))).toBeNull();
    // Zwei Strandbilder: derselbe Horizont, aber ein anderes Motiv davor
    expect(compareLooks(beach(14, 14), beach(44, 30))).toBeNull();
    expect(compareLooks(beach(14, 14), beach(16, 16))).toBe('similar');
    const flat = makeLook(new Uint8Array(SIDE * SIDE * 4).fill(200), 100, 100);
    expect(compareLooks(flat, flat)).toBeNull();
    expect(compareLooks(scene(1, { duration: 10 }), scene(1, { duration: 25 }))).toBeNull();
    expect(compareLooks(scene(1, { duration: 10 }), scene(1, { duration: 10.2 }))).toBe('version');
    expect(compareLooks(scene(1, { duration: 10 }), scene(1))).toBeNull();
  });
  it('die beste Fassung führt, jede Datei steht in höchstens einer Gruppe', async () => {
    const g = await findSimilar([item('klein.jpg', scene(1, { w: 800, h: 600 }), 90), item('gross.jpg', scene(1, { noise: 4 }), 900), item('gross Kopie.jpg', scene(1, { noise: 6 }), 990), item('anders.jpg', scene(2))]);
    expect(g).toHaveLength(1);
    expect(g[0].files.map((f) => f.ref.entry.name)).toEqual(['gross.jpg', 'gross Kopie.jpg', 'klein.jpg']);
    expect(g[0].kind).toBe('version');
  });
});
const looksById = new Map<number, Look>();
const scene2 = (n: number) => { let l = looksById.get(n); if (!l) { l = scene(n); looksById.set(n, l); } return l; };

describe('Sicherheit', () => {
  const root = tree({ 'a': [5], 'b': [5], 'c': [5], 'd': [9] });
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((p) => at(root, p));
  it('die letzte Datei einer Gruppe lässt sich nicht auswählen – auch nicht über zwei Gruppen hinweg', () => {
    const g = new Groups([[a, b], [b, c]]);
    expect([...g.add(['a', 'b', 'c'], new Set())]).toEqual(['a', 'c']);
    expect(g.canSelect('b', new Set(['a']))).toBe(false);
    expect(g.canSelect('d', new Set())).toBe(true);
    expect([...g.keepOnly('a', [a, b], new Set(['a']))]).toEqual(['b']);
  });
  it('beliebige Klickfolgen lassen in jeder Gruppe etwas übrig', () => {
    const groups = [[a, b, c], [c, d], [a, d]];
    const g = new Groups(groups);
    let sel: ReadonlySet<string> = new Set();
    let r = 1;
    for (let i = 0; i < 3000; i++) {
      r = (r * 48271) % 2147483647;
      const k = 'abcd'[r % 4];
      if (r % 3 === 0) { const grp = groups.find((x) => x.some((f) => refKey(f) === k))!; sel = g.keepOnly(k, grp, sel); }
      else if (sel.has(k)) { const n = new Set(sel); n.delete(k); sel = n; } else sel = g.add([k], sel);
      for (const x of groups) expect(x.some((f) => !sel.has(refKey(f)))).toBe(true);
    }
  });
  it('ist die bleibende Datei verschwunden oder hat sich eine geändert, wird nicht gelöscht', async () => {
    const v = await newVault();
    for (const n of ['bleibt', 'weg', 'x', 'y']) await v.uploadFile(v.rootDirId, n, new Blob([fill(1000, n < 'c' || n === 'weg' ? 1 : 2)]));
    const files = relevantFiles(await scanTree(v, []));
    const f = (n: string) => files.find((r) => r.entry.name === n)!;
    const groups = [[f('bleibt'), f('weg')], [f('x'), f('y')]];
    expect(names((await checkBeforeDelete(v, [f('weg'), f('y')], groups)).ok)).toEqual(['weg', 'y']);
    await v.deleteEntry(f('bleibt').entry);
    const r = await checkBeforeDelete(v, [f('weg'), f('y')], groups);
    expect(names(r.ok)).toEqual(['y']);
    expect(names(r.blocked)).toEqual(['weg']);
    await v.deleteEntry(f('y').entry);
    await v.uploadFile(v.rootDirId, 'y', new Blob([fill(1200, 5)]));
    expect(names((await checkBeforeDelete(v, [f('y')], groups)).ok)).toEqual([]);
  });
  it('Cloud: ganze Sekunden bei der Einzelabfrage gelten nicht als Änderung, spätere Zeiten schon', async () => {
    const f: FileRef = { entry: { ...a.entry, modified: 1_700_000_000_789 }, trail: [] };
    const cloud = (modified: number, size = 5) => ({ withMetadata: async (e: VaultEntry) => ({ ...e, size, modified }) });
    expect(await stillThere(cloud(1_700_000_000_000), f)).toBe(true);
    expect(await stillThere(cloud(1_700_000_004_000), f)).toBe(false);
    expect(await stillThere(cloud(1_700_000_000_000, 6), f)).toBe(false);
  });
  it('ein inzwischen gefüllter Ordner ist nicht mehr leer', async () => {
    const v = await newVault();
    const o = await v.createDirectory(v.rootDirId, 'Leer');
    const i = await v.createDirectory(o.dirId!, 'Innen');
    expect(await stillEmpty(v, o.dirId!)).toBe(true);
    await v.uploadFile(i.dirId!, 'neu', new Blob(['x']));
    expect(await stillEmpty(v, o.dirId!)).toBe(false);
  });
  it('Summen stimmen nach dem Entfernen vieler Einträge', () => {
    const t = tree({ 'A/1': [5], 'A/2': [6], 'B/1': [7] });
    removeAll(t, [at(t, 'A/1').entry, at(t, 'B/1').entry]);
    expect([t.size, t.fileCount]).toEqual([6, 1]);
    expect(spare([a, b, c])).toBe(10);
  });
});
