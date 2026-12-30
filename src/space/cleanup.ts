// Aufräumen: Was belegt Platz, ohne gebraucht zu werden? Reine Logik ohne Oberfläche und ohne DOM.
//
// - Doppelte Dateien: gleiche Größe → Stichprobe (Anfang und Ende) → voller Inhalt per SHA-256. Erst nach der letzten Stufe
//   gilt etwas als doppelt; die Stichprobe sortiert nur aus, damit nicht jede gleich große Datei ganz gelesen werden muss.
// - Ähnliche Fotos und Videos: Vergleich über kleine Graustufenbilder der Vorschau (siehe look.ts). Nur ein Vorschlag zum
//   Durchsehen – vorausgewählt wird hier nie etwas.
// - Überflüssige Ordner: Jede Datei darin liegt noch einmal außerhalb.
// - Überbleibsel: Systemdateien, abgebrochene Downloads, leere Dateien und Ordner, schon entpackte Archive.
//
// Eiserne Regel: Aus keiner Gruppe lässt sich die letzte Datei auswählen (`Groups.canSelect`), und vor dem Löschen wird
// nachgesehen, ob das, was bleiben soll, wirklich noch da ist (`stillThere`).

import { sha256 } from '@noble/hashes/sha2';
import type { Crumb, VaultEntry } from '../vault/vault';
import { extensionOf, fileInfo } from '../ui/fileTypes';
import { allFiles, type DirNode, eachLimit, emptyDirs, type FileRef, isInternal, keyOf } from './scan';

/** Was der Vergleich vom Tresor braucht. `openRandom` spart beim Cloud-Speicher das Laden ganzer Dateien. */
export interface Source {
  decryptFile(entry: VaultEntry, signal?: AbortSignal): AsyncGenerator<Uint8Array>;
  openRandom?(entry: VaultEntry, opts?: { sparse?: number }): Promise<{ read(a: number, b: number): Promise<Uint8Array>; close(): void }>;
}

const sizeOf = (f: FileRef) => f.entry.size ?? 0;
export const refKey = (f: FileRef) => keyOf(f.entry);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Dateien, die überhaupt in Frage kommen: ohne die eigene Ablage (`.webvault`) – sonst gälte die Kopie im Papierkorb als „bleibt ja“. */
export function relevantFiles(root: DirNode): FileRef[] {
  return allFiles(root).filter((f) => !isInternal(f.trail));
}

// ---------------------------------------------------------------- Doppelte Dateien

/** Gleiche Größe (> 0), größte mögliche Ersparnis zuerst. Systemdateien sind ein eigenes Thema. */
export function sameSize(files: FileRef[]): FileRef[][] {
  const m = new Map<number, FileRef[]>();
  for (const f of files) {
    const s = sizeOf(f);
    if (s <= 0 || leftoverKind(f.entry)) continue;
    const g = m.get(s);
    if (g) g.push(f); else m.set(s, [f]);
  }
  return [...m.values()].filter((g) => g.length > 1).sort((a, b) => spare(b) - spare(a));
}

/** Platz, den alle Kopien außer einer belegen */
export const spare = (g: FileRef[]) => (g[0] ? sizeOf(g[0]) : 0) * (g.length - 1);

/** Stichprobe: ein Chunk (32 KiB) am Anfang, einer am Ende */
const PROBE = 32 * 1024;

export interface HashMemo { probe: Map<string, string>; full: Map<string, string> }
export const newMemo = (): HashMemo => ({ probe: new Map(), full: new Map() });
const memoKey = (f: FileRef) => `${refKey(f)}|${f.entry.size}|${f.entry.modified}`;

async function probeOf(src: Source, f: FileRef, memo: HashMemo, signal?: AbortSignal): Promise<string> {
  const mk = memoKey(f);
  const known = memo.probe.get(mk);
  if (known) return known;
  const size = sizeOf(f);
  const h = sha256.create();
  let complete = false;
  if (src.openRandom) {
    const r = await src.openRandom(f.entry, { sparse: 1 });
    try {
      h.update(await r.read(0, Math.min(PROBE, size)));
      signal?.throwIfAborted();
      if (size > PROBE) h.update(await r.read(Math.max(PROBE, size - PROBE), size));
      complete = size <= 2 * PROBE;
    } finally { r.close(); }
  } else {
    let n = 0;
    for await (const c of src.decryptFile(f.entry, signal)) {
      const take = c.subarray(0, PROBE - n);
      h.update(take);
      n += take.length;
      if (n >= PROBE) break;
    }
    complete = size <= PROBE;
  }
  const v = hex(h.digest());
  memo.probe.set(mk, v);
  // Ganz gelesen: Die Stichprobe ist schon die Prüfsumme des vollen Inhalts
  if (complete) memo.full.set(mk, v);
  return v;
}

async function fullOf(src: Source, f: FileRef, memo: HashMemo, onBytes: (n: number) => void, signal?: AbortSignal): Promise<string> {
  const mk = memoKey(f);
  const known = memo.full.get(mk);
  if (known) { onBytes(sizeOf(f)); return known; }
  const h = sha256.create();
  let n = 0;
  for await (const c of src.decryptFile(f.entry, signal)) {
    h.update(c);
    n += c.length;
    onBytes(c.length);
  }
  if (n !== sizeOf(f)) throw new Error('Die Datei hat sich während des Vergleichs geändert.');
  const v = hex(h.digest());
  memo.full.set(mk, v);
  return v;
}

export interface ExactProgress {
  phase: 'probe' | 'full';
  /** Stichprobe: Dateien, voller Vergleich: Bytes */
  done: number;
  total: number;
  groups: FileRef[][];
}
export interface ExactResult {
  groups: FileRef[][];
  /** nicht lesbar – gelten nie als doppelt */
  failed: FileRef[];
  /** abgebrochen: `groups` ist richtig, aber unvollständig */
  partial: boolean;
}

/**
 * Echte Duplikate finden. Fehler bei einzelnen Dateien halten den Lauf nicht auf. Ein Abbruch liefert, was bis dahin
 * bewiesen ist. Die ergiebigsten Gruppen kommen zuerst.
 */
export async function findExact(
  src: Source,
  files: FileRef[],
  opts: { signal?: AbortSignal; memo?: HashMemo; onProgress?: (p: ExactProgress) => void } = {},
): Promise<ExactResult> {
  const { signal } = opts;
  const memo = opts.memo ?? newMemo();
  const failed: FileRef[] = [];
  const groups: FileRef[][] = [];
  const sorted = () => [...groups].sort((a, b) => spare(b) - spare(a));
  const buckets = sameSize(files);
  const total = buckets.reduce((n, g) => n + g.length, 0);
  let done = 0;
  try {
    const survivors: FileRef[][] = [];
    await eachLimit(buckets, 4, async (g) => {
      const m = new Map<string, FileRef[]>();
      await eachLimit(g, 4, async (f) => {
        signal?.throwIfAborted();
        try {
          const p = await probeOf(src, f, memo, signal);
          const l = m.get(p);
          if (l) l.push(f); else m.set(p, [f]);
        } catch (e) {
          if (signal?.aborted) throw e;
          failed.push(f);
        }
        opts.onProgress?.({ phase: 'probe', done: ++done, total, groups: [] });
      });
      for (const l of m.values()) if (l.length > 1) survivors.push(l);
    });

    survivors.sort((a, b) => spare(b) - spare(a));
    const bytes = survivors.reduce((n, g) => n + sizeOf(g[0]) * g.length, 0);
    let read = 0;
    let shown = 0;
    const tick = (n: number, found = false) => {
      read += n;
      const now = Date.now();
      if (!found && now - shown < 80) return;
      shown = now;
      opts.onProgress?.({ phase: 'full', done: Math.min(read, bytes), total: bytes, groups: sorted() });
    };
    await eachLimit(survivors, 2, async (g) => {
      const m = new Map<string, FileRef[]>();
      await eachLimit(g, 2, async (f) => {
        signal?.throwIfAborted();
        try {
          const h = await fullOf(src, f, memo, (n) => tick(n), signal);
          const l = m.get(h);
          if (l) l.push(f); else m.set(h, [f]);
        } catch (e) {
          if (signal?.aborted) throw e;
          failed.push(f);
        }
      });
      for (const l of m.values()) if (l.length > 1) groups.push(l);
      tick(0, true);
    });
  } catch (e) {
    if (!signal?.aborted) throw e;
    return { groups: sorted(), failed, partial: true };
  }
  return { groups: sorted(), failed, partial: false };
}

// ---------------------------------------------------------------- Welche Datei bleibt?

export type KeepRule = 'smart' | 'oldest' | 'newest';

const COPY_WORD = /(^|[\s_\-–(])(kopie|copy|duplikat|duplicate)([\s_\-–)]*\(?\d{0,3}\)?)?$|^(kopie von|copy of)\s/i;
const COPY_NUMBER = /\s?\(\d{1,3}\)$/;
/** „IMG_1234 2“: nur verdächtig, wenn es auch „IMG_1234“ gibt */
const COPY_SPACE = /^(.+) \d{1,2}$/;
const SIDE_DIR = /(^|[\s_\-.])(downloads?|temp|tmp|te?mpor[äa]r|backups?|sicherung(en)?|sicherungskopien?|kopien?|copy|copies|duplikate?|alt|old|papierkorb|trash|unsortiert|neuer ordner|export(e|s)?)($|[\s_\-.\d(])/i;

export const stemOf = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(0, i) : name; };

function looksCopied(f: FileRef, stems: Set<string>): boolean {
  const s = stemOf(f.entry.name).normalize('NFC').trim();
  if (COPY_WORD.test(s) || COPY_NUMBER.test(s)) return true;
  const m = COPY_SPACE.exec(s);
  return !!m && stems.has(m[1].toLowerCase());
}
export const sidePath = (trail: Crumb[]) => trail.some((c) => SIDE_DIR.test(c.name));

const natural = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const byPlace = (a: FileRef, b: FileRef) => a.trail.length - b.trail.length || natural.compare(a.entry.name, b.entry.name) || (refKey(a) < refKey(b) ? -1 : 1);
const age = (f: FileRef) => f.entry.modified ?? Number.MAX_SAFE_INTEGER;

/** Sortiert eine Gruppe gleicher Dateien: Was vorne steht, bleibt. Dazu eine Begründung in Worten. */
export function rankExact(group: FileRef[], rule: KeepRule = 'smart', prized?: (e: VaultEntry) => boolean): { files: FileRef[]; why: string } {
  const files = [...group];
  if (rule === 'oldest') return { files: files.sort((a, b) => age(a) - age(b) || byPlace(a, b)), why: 'Älteste Fassung' };
  if (rule === 'newest') return { files: files.sort((a, b) => (b.entry.modified ?? 0) - (a.entry.modified ?? 0) || byPlace(a, b)), why: 'Neueste Fassung' };
  const stems = new Set(group.map((f) => stemOf(f.entry.name).normalize('NFC').trim().toLowerCase()));
  const facts = new Map(files.map((f) => [f, { prized: !!prized?.(f.entry), copied: looksCopied(f, stems), side: sidePath(f.trail) }]));
  const cost = (f: FileRef) => { const x = facts.get(f)!; return (x.prized ? 0 : 4) + (x.copied ? 2 : 0) + (x.side ? 1 : 0); };
  files.sort((a, b) => cost(a) - cost(b) || age(a) - age(b) || byPlace(a, b));
  const best = facts.get(files[0])!;
  const rest = files.slice(1).map((f) => facts.get(f)!);
  const why = best.prized && rest.some((x) => !x.prized) ? 'Favorit oder in einem Album'
    : !best.copied && rest.some((x) => x.copied) ? 'Trägt den ursprünglichen Namen'
      : !best.side && rest.some((x) => x.side) ? 'Liegt am ordentlicheren Ort'
        : age(files[0]) < Math.min(...files.slice(1).map(age)) ? 'Älteste Fassung' : 'Kürzester Weg';
  return { files, why };
}

// ---------------------------------------------------------------- Überflüssige Ordner

export interface TwinDir {
  dir: DirNode;
  files: FileRef[];
  bytes: number;
  /** Ordner, in dem die meisten der Gegenstücke liegen */
  twin: Crumb[];
}

/**
 * Ordner, deren sämtliche Dateien noch einmal außerhalb liegen. Der Reihe nach ausgewählt und dabei als „weg“ gerechnet:
 * Von zwei gleichen Ordnern wird also nur einer genannt, und zu jeder Datei bleibt mindestens ein Gegenstück übrig.
 */
export function redundantDirs(root: DirNode, exact: FileRef[][]): TwinDir[] {
  const groupOf = new Map<string, FileRef[]>();
  for (const g of exact) for (const f of g) groupOf.set(refKey(f), g);
  interface Cand { dir: DirNode; files: FileRef[]; side: boolean; copied: boolean; newest: number }
  const cands: Cand[] = [];
  const walk = (n: DirNode, siblings: Set<string>) => {
    if (isInternal(n.trail)) return;
    if (n !== root) {
      const files = allFiles(n).filter((f) => !leftoverKind(f.entry));
      if (files.length >= 2 && files.every((f) => groupOf.has(refKey(f)))) {
        const m = COPY_SPACE.exec(n.name);
        cands.push({
          dir: n, files, side: sidePath(n.trail),
          copied: COPY_WORD.test(n.name) || COPY_NUMBER.test(n.name) || (!!m && siblings.has(m[1].toLowerCase())),
          newest: Math.max(...files.map((f) => f.entry.modified ?? 0)),
        });
      }
    }
    const names = new Set(n.dirs.map((d) => d.name.toLowerCase()));
    for (const d of n.dirs) walk(d, names);
  };
  walk(root, new Set());
  cands.sort((a, b) => Number(b.copied) - Number(a.copied) || Number(b.side) - Number(a.side)
    || a.dir.trail.length - b.dir.trail.length || b.newest - a.newest || natural.compare(b.dir.name, a.dir.name));
  const gone = new Set<string>();
  const out: TwinDir[] = [];
  for (const c of cands) {
    const inside = new Set(c.files.map(refKey));
    if (c.files.some((f) => gone.has(refKey(f)))) continue; // liegt in einem schon genannten Ordner (oder enthält ihn)
    const places = new Map<string, { trail: Crumb[]; n: number }>();
    const covered = c.files.every((f) => {
      const other = groupOf.get(refKey(f))!.find((o) => !inside.has(refKey(o)) && !gone.has(refKey(o)));
      if (!other) return false;
      const id = other.entry.parentDirId;
      const p = places.get(id) ?? { trail: other.trail, n: 0 };
      p.n++;
      places.set(id, p);
      return true;
    });
    if (!covered) continue;
    inside.forEach((k) => gone.add(k));
    const twin = [...places.values()].sort((a, b) => b.n - a.n)[0].trail;
    out.push({ dir: c.dir, files: c.files, bytes: c.files.reduce((s, f) => s + sizeOf(f), 0), twin });
  }
  return out.sort((a, b) => b.bytes - a.bytes);
}

// ---------------------------------------------------------------- Ähnliche Bilder

/** Kleines Graustufenbild plus grobe Farben – alles, was der Vergleich braucht (siehe look.ts) */
export interface Look {
  /** SIDE × SIDE Helligkeiten */
  gray: Uint8Array;
  /** 32 × 32 Helligkeiten */
  half: Uint8Array;
  /** Dasselbe ohne die groben Flächen: „heller Himmel, dunkler Boden“ allein macht zwei Bilder nicht ähnlich, und eine
   *  durchgehende Linie wie der Horizont auch nicht */
  fine: Int8Array;
  /** 4 × 4 Felder RGB */
  color: Uint8Array;
  /** Maße des Originals */
  width: number;
  height: number;
  /** Videos: Dauer in Sekunden */
  duration?: number;
  /** 64 Bit Wahrnehmungs-Prüfsumme */
  hi: number;
  lo: number;
  /** Streuung der Helligkeit; nahezu einfarbige Bilder sind nicht vergleichbar */
  contrast: number;
}
export const SIDE = 64;
const HALF = 32;

const DCT = 32;
let cosines: Float64Array | null = null;
/** Die 8 × 8 tiefsten Frequenzen einer 32er-DCT, jede über oder unter dem Median: übersteht Skalieren und Kompression. */
function phash(gray: Uint8Array): [number, number] {
  if (!cosines) {
    cosines = new Float64Array(8 * DCT);
    for (let u = 0; u < 8; u++) for (let x = 0; x < DCT; x++) cosines[u * DCT + x] = Math.cos(((2 * x + 1) * u * Math.PI) / (2 * DCT));
  }
  const small = new Float64Array(DCT * DCT);
  for (let y = 0; y < DCT; y++) for (let x = 0; x < DCT; x++) {
    const i = 2 * y * SIDE + 2 * x;
    small[y * DCT + x] = (gray[i] + gray[i + 1] + gray[i + SIDE] + gray[i + SIDE + 1]) / 4;
  }
  const rows = new Float64Array(DCT * 8);
  for (let y = 0; y < DCT; y++) for (let u = 0; u < 8; u++) {
    let s = 0;
    for (let x = 0; x < DCT; x++) s += small[y * DCT + x] * cosines[u * DCT + x];
    rows[y * 8 + u] = s;
  }
  const f = new Float64Array(64);
  for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) {
    let s = 0;
    for (let y = 0; y < DCT; y++) s += rows[y * 8 + u] * cosines[v * DCT + y];
    f[v * 8 + u] = s;
  }
  const mid = [...f.subarray(1)].sort((a, b) => a - b)[31];
  let hi = 0, lo = 0;
  for (let i = 1; i < 64; i++) if (f[i] > mid) { if (i < 32) lo |= 1 << i; else hi |= 1 << (i - 32); }
  return [hi >>> 0, lo >>> 0];
}

/** Aus SIDE × SIDE RGBA-Pixeln */
export function makeLook(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number, duration?: number): Look {
  const n = SIDE * SIDE;
  const gray = new Uint8Array(n);
  const sums = new Float64Array(48);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    total += gray[i];
    const cell = (Math.floor(Math.floor(i / SIDE) / (SIDE / 4)) * 4 + Math.floor((i % SIDE) / (SIDE / 4))) * 3;
    sums[cell] += r; sums[cell + 1] += g; sums[cell + 2] += b;
  }
  const mean = total / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (gray[i] - mean) ** 2;
  const [hi, lo] = phash(gray);
  const half = new Uint8Array(HALF * HALF);
  for (let k = 0; k < half.length; k++) {
    const i = Math.floor(k / HALF) * 2 * SIDE + (k % HALF) * 2;
    half[k] = (gray[i] + gray[i + 1] + gray[i + SIDE] + gray[i + SIDE + 1]) >> 2;
  }
  const near = new Float64Array(HALF * HALF), row = new Float64Array(HALF), col = new Float64Array(HALF);
  for (let r = 0; r < HALF; r++) for (let c = 0; c < HALF; c++) {
    let t = 0, m = 0;
    for (let y = Math.max(0, r - 2); y <= Math.min(HALF - 1, r + 2); y++) for (let x = Math.max(0, c - 2); x <= Math.min(HALF - 1, c + 2); x++) { t += half[y * HALF + x]; m++; }
    const v = half[r * HALF + c] - t / m;
    near[r * HALF + c] = v;
    row[r] += v / HALF;
    col[c] += v / HALF;
  }
  const fine = Int8Array.from(near, (v, i) => Math.max(-127, Math.min(127, Math.round(v - row[Math.floor(i / HALF)] - col[i % HALF]))));
  return { gray, half, fine, color: Uint8Array.from(sums, (s) => Math.round(s / (n / 16))), width, height, ...(duration ? { duration } : {}), hi, lo, contrast: Math.sqrt(v / n) };
}

const bits = (x: number) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
export const distance = (a: Look, b: Look) => bits((a.hi ^ b.hi) >>> 0) + bits((a.lo ^ b.lo) >>> 0);

/** Übereinstimmung der Helligkeitsverläufe (−1 … 1), unabhängig von Belichtung und Kontrast */
export function correlation(a: Uint8Array, b: Uint8Array): number {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const n = a.length;
  for (let i = 0; i < n; i++) { const x = a[i], y = b[i]; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; }
  const va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va <= 0 || vb <= 0 ? 0 : (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}

/** Wie `correlation` auf 32 × 32, das zweite Bild um dx/dy Felder verrutscht */
function shifted(x: Uint8Array | Int8Array, y: Uint8Array | Int8Array, dx: number, dy: number): number {
  let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const r1 = Math.min(HALF, HALF + dy), c1 = Math.min(HALF, HALF + dx);
  for (let r = Math.max(0, dy); r < r1; r++) for (let c = Math.max(0, dx); c < c1; c++) {
    const p = x[r * HALF + c], q = y[(r - dy) * HALF + c - dx];
    sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
  }
  const n = (HALF - Math.abs(dx)) * (HALF - Math.abs(dy)), va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va <= 0 || vb <= 0 ? 0 : (sab - (sa * sb) / n) / Math.sqrt(va * vb);
}
/**
 * Fast gleiche Aufnahme, auch wenn die Hand dazwischen gewackelt hat: Um bis zu 3 von 32 Feldern verschoben müssen erst die
 * Flächen passen (grob gesucht), dann rundherum auch die Einzelheiten. Schwellen an echten Fotos gemessen.
 */
function sameScene(a: Look, b: Look): boolean {
  let best = -1, bx = 0, by = 0;
  const around = (cx: number, cy: number, fn: (x: number, y: number) => boolean | void) => {
    for (let y = Math.max(-3, cy - 1); y <= Math.min(3, cy + 1); y++) for (let x = Math.max(-3, cx - 1); x <= Math.min(3, cx + 1); x++) if (fn(x, y)) return true;
    return false;
  };
  const look = (x: number, y: number) => { const v = shifted(a.half, b.half, x, y); if (v > best) { best = v; bx = x; by = y; } };
  for (let y = -3; y <= 3; y += 2) for (let x = -3; x <= 3; x += 2) look(x, y);
  if (best < 0.7) return false;
  around(bx, by, look);
  return best >= 0.85 && around(bx, by, (x, y) => shifted(a.fine, b.fine, x, y) >= 0.65);
}

export type Closeness = 'version' | 'similar';
const MAX_BITS = 24;
const MIN_CONTRAST = 6;

/**
 * `version`: dasselbe Bild, nur anders gespeichert (Größe, Format, Kompression). `similar`: fast gleiche Aufnahme, etwa aus
 * einer Serie. Videos zählen nur, wenn auch die Dauer stimmt – ein gleiches Standbild allein sagt nichts.
 */
export function compareLooks(a: Look, b: Look): Closeness | null {
  if (a.contrast < MIN_CONTRAST || b.contrast < MIN_CONTRAST) return null;
  if (!!a.duration !== !!b.duration) return null;
  if (a.duration && b.duration && Math.abs(a.duration - b.duration) > Math.max(0.5, 0.01 * a.duration)) return null;
  const ra = a.width / a.height, rb = b.width / b.height;
  if (Math.abs(ra / rb - 1) > 0.03) return null;
  const apart = distance(a, b);
  if (apart > MAX_BITS) return null;
  let color = 0;
  for (let i = 0; i < 48; i++) color += Math.abs(a.color[i] - b.color[i]);
  color /= 48;
  if (color > 20) return null;
  if (apart <= 14 && color <= 5 && correlation(a.gray, b.gray) >= 0.996) return 'version';
  if (a.duration || Math.min(a.contrast, b.contrast) < 0.7 * Math.max(a.contrast, b.contrast)) return null;
  return sameScene(a, b) ? 'similar' : null;
}

export interface LookedAt { ref: FileRef; look: Look }
export interface SimilarGroup { files: LookedAt[]; /** je Datei: Verhältnis zur ersten */ close: Closeness[]; kind: Closeness }

const LOSSLESS = new Set(['heic', 'heif', 'dng', 'png', 'tif', 'tiff', 'mov']);
const pixels = (l: Look) => l.width * l.height;
/** Bestes zuerst: Auflösung, dann Favorit, Name ohne „Kopie“, Dateigröße, Original-Format, Alter */
export function betterLook(prized?: (e: VaultEntry) => boolean) {
  const none = new Set<string>();
  return (a: LookedAt, b: LookedAt) => {
    const pa = pixels(a.look), pb = pixels(b.look);
    if (Math.abs(pa - pb) > 0.02 * Math.max(pa, pb)) return pb - pa;
    return Number(!!prized?.(b.ref.entry)) - Number(!!prized?.(a.ref.entry))
      || Number(looksCopied(a.ref, none)) - Number(looksCopied(b.ref, none))
      || Number(LOSSLESS.has(extensionOf(b.ref.entry.name))) - Number(LOSSLESS.has(extensionOf(a.ref.entry.name)))
      || sizeOf(b.ref) - sizeOf(a.ref) || age(a.ref) - age(b.ref) || byPlace(a.ref, b.ref);
  };
}

/**
 * Gruppen bilden: Das beste Bild führt, dazu kommt nur, was ihm selbst ähnelt. So entstehen keine Ketten, an deren Ende zwei
 * Bilder in einer Gruppe stehen, die nichts miteinander zu tun haben. `pause` gibt zwischendurch den Browser frei.
 */
export async function findSimilar(items: LookedAt[], opts: { prized?: (e: VaultEntry) => boolean; signal?: AbortSignal; pause?: () => Promise<void> } = {}): Promise<SimilarGroup[]> {
  // Sortieren nach Pixelzahl mit Toleranz wäre nicht transitiv: Reihenfolge erst grob festlegen, innerhalb der Gruppe genau
  const order = [...items].sort((a, b) => pixels(b.look) - pixels(a.look) || sizeOf(b.ref) - sizeOf(a.ref) || byPlace(a.ref, b.ref));
  const better = betterLook(opts.prized);
  const taken = new Uint8Array(order.length);
  const out: SimilarGroup[] = [];
  let work = 0;
  for (let i = 0; i < order.length; i++) {
    if (taken[i]) continue;
    const a = order[i];
    const members: number[] = [];
    for (let j = i + 1; j < order.length; j++) {
      if (!taken[j] && compareLooks(a.look, order[j].look)) members.push(j);
    }
    work += order.length - i;
    if (work > 100_000) { work = 0; await opts.pause?.(); opts.signal?.throwIfAborted(); }
    if (!members.length) continue;
    // Wer am Ende führt, kann bei gleicher Auflösung ein anderer sein – dann zählt das Verhältnis zu ihm
    let lead = a;
    for (const j of members) if (Math.abs(pixels(order[j].look) - pixels(lead.look)) <= 0.02 * pixels(lead.look) && better(order[j], lead) < 0) lead = order[j];
    const files: LookedAt[] = [lead];
    const close: Closeness[] = ['version'];
    for (const j of [i, ...members]) {
      const it = order[j];
      if (it === lead) { taken[j] = 1; continue; }
      const c = compareLooks(lead.look, it.look);
      if (!c) continue;
      taken[j] = 1;
      files.push(it);
      close.push(c);
    }
    if (!taken[i]) { taken[i] = 1; }
    if (files.length > 1) out.push({ files, close, kind: close.includes('similar') ? 'similar' : 'version' });
  }
  const gain = (g: SimilarGroup) => g.files.slice(1).reduce((s, f) => s + sizeOf(f.ref), 0);
  return out.sort((a, b) => Number(a.kind === 'similar') - Number(b.kind === 'similar') || gain(b) - gain(a));
}

// ---------------------------------------------------------------- Überbleibsel

export type LeftoverKind = 'system' | 'partial' | 'empty';
const SYSTEM = new Set(['.ds_store', 'thumbs.db', 'ehthumbs.db', 'desktop.ini', '.spotlight-v100', '.apdisk', '.volumeicon.icns', '.directory']);
const PARTIAL = new Set(['part', 'partial', 'crdownload', 'download', 'opdownload']);

/** Dateien, die niemand vermisst: Beigaben des Betriebssystems, abgebrochene Downloads, leere Dateien */
export function leftoverKind(e: VaultEntry): LeftoverKind | null {
  const n = e.name.toLowerCase();
  if (SYSTEM.has(n) || (n.startsWith('._') && (e.size ?? Infinity) <= 1024 * 1024) || (n.startsWith('~$') && (e.size ?? Infinity) <= 4096)) return 'system';
  if (PARTIAL.has(extensionOf(n))) return 'partial';
  // Versteckte leere Dateien (.nomedia, .gitkeep) haben eine Aufgabe
  if (e.size === 0 && !n.startsWith('.')) return 'empty';
  return null;
}

export interface Unpacked { archive: FileRef; dir: DirNode }
/** „urlaub.zip“ neben dem Ordner „urlaub“, der wenigstens halb so groß ist */
export function unpackedArchives(root: DirNode): Unpacked[] {
  const out: Unpacked[] = [];
  const walk = (n: DirNode) => {
    if (isInternal(n.trail)) return;
    const dirs = new Map(n.dirs.map((d) => [d.name.normalize('NFC').toLowerCase(), d]));
    for (const f of n.files) {
      const m = /^(.+?)\.(zip|rar|7z|tar|tgz|tar\.gz|tar\.bz2|tar\.xz)$/i.exec(f.name.normalize('NFC'));
      const d = m && dirs.get(m[1].toLowerCase());
      if (d && d.fileCount > 0 && d.size >= (f.size ?? 0) / 2) out.push({ archive: { entry: f, trail: n.trail }, dir: d });
    }
    n.dirs.forEach(walk);
  };
  walk(root);
  return out.sort((a, b) => sizeOf(b.archive) - sizeOf(a.archive));
}

const SHOT = /^(bildschirmfoto|bildschirmaufnahme|screenshot|screen shot|screen recording|screenrecording|screen_recording|screenrecorder)([\s_\-.\d(]|$)/i;
export const isScreenshot = (e: VaultEntry) => {
  const k = fileInfo(e.name).kind;
  return (k === 'image' || k === 'video') && SHOT.test(e.name);
};

export interface Leftovers { files: FileRef[]; dirs: DirNode[]; archives: Unpacked[]; shots: FileRef[] }
export function findLeftovers(root: DirNode): Leftovers {
  const files = relevantFiles(root);
  return {
    files: files.filter((f) => leftoverKind(f.entry)).sort((a, b) => sizeOf(b) - sizeOf(a)),
    dirs: emptyDirs(root),
    archives: unpackedArchives(root),
    shots: files.filter((f) => isScreenshot(f.entry) && !leftoverKind(f.entry)).sort((a, b) => age(a) - age(b)),
  };
}

/** Größe von Papierkorb und Vorschaubildern (`.webvault`) */
export function internalSizes(root: DirNode): { trash: number; rest: number } {
  const meta = root.dirs.find((d) => isInternal(d.trail));
  const trash = meta?.dirs.find((d) => d.name === 'papierkorb')?.size ?? 0;
  return { trash, rest: (meta?.size ?? 0) - trash };
}

// ---------------------------------------------------------------- Auswahl und Sicherheit

/** Kennt alle Gruppen und sorgt dafür, dass aus jeder mindestens eine Datei übrig bleibt. */
export class Groups {
  private readonly of = new Map<string, string[][]>();
  constructor(groups: FileRef[][]) {
    for (const g of groups) {
      const keys = g.map(refKey);
      for (const k of keys) { const l = this.of.get(k); if (l) l.push(keys); else this.of.set(k, [keys]); }
    }
  }
  /** Bliebe in jeder Gruppe der Datei noch eine andere übrig? */
  canSelect(key: string, selected: ReadonlySet<string>): boolean {
    return (this.of.get(key) ?? []).every((g) => g.some((k) => k !== key && !selected.has(k)));
  }
  /** Nur hinzufügen, was erlaubt ist */
  add(keys: Iterable<string>, selected: ReadonlySet<string>): Set<string> {
    const next = new Set(selected);
    for (const k of keys) if (!next.has(k) && this.canSelect(k, next)) next.add(k);
    return next;
  }
  /** Diese hier soll bleiben, alle anderen ihrer Gruppe gehen – in dieser Reihenfolge, damit nie alle markiert sind */
  keepOnly(key: string, group: FileRef[], selected: ReadonlySet<string>): Set<string> {
    const next = new Set(selected);
    next.delete(key);
    return this.add(group.map(refKey).filter((k) => k !== key), next);
  }
}

export interface Stat { withMetadata(entry: VaultEntry): Promise<VaultEntry> }
/** Liegt die Datei noch genauso da wie beim Einlesen? */
export async function stillThere(vault: Stat, f: FileRef): Promise<boolean> {
  try {
    const now = await vault.withMetadata({ ...f.entry, size: undefined, modified: undefined });
    // Cloud-Anbieter nennen in Listen Millisekunden, bei einer einzelnen Abfrage aber nur ganze Sekunden
    return now.size === f.entry.size && (f.entry.modified === undefined || Math.abs((now.modified ?? 0) - f.entry.modified) < 1000);
  } catch { return false; }
}

/** Ist der Ordner (samt Unterordnern) wirklich noch leer? */
export async function stillEmpty(vault: { listDir(dirId: string, o?: { stat?: boolean }): Promise<{ entries: VaultEntry[]; skipped: number }> }, dirId: string): Promise<boolean> {
  const { entries, skipped } = await vault.listDir(dirId, { stat: false });
  if (skipped > 0) return false; // etwas Unlesbares liegt darin – lieber stehen lassen
  for (const e of entries) if (e.kind !== 'directory' || e.dirId === undefined || !(await stillEmpty(vault, e.dirId))) return false;
  return true;
}

/**
 * Letzte Prüfung vor dem Löschen. `ok` sind Dateien, die unverändert daliegen und deren Gruppe außerhalb der Auswahl noch
 * mindestens ein unverändertes Mitglied hat; alles andere landet in `blocked` und wird nicht angefasst.
 */
export async function checkBeforeDelete(vault: Stat, chosen: FileRef[], groups: FileRef[][]): Promise<{ ok: FileRef[]; blocked: FileRef[] }> {
  const wanted = new Set(chosen.map(refKey));
  const blockedKeys = new Set<string>();
  await eachLimit(groups.filter((g) => g.some((f) => wanted.has(refKey(f)))), 4, async (g) => {
    for (const f of g) if (!wanted.has(refKey(f)) && (await stillThere(vault, f))) return;
    for (const f of g) if (wanted.has(refKey(f))) blockedKeys.add(refKey(f));
  });
  await eachLimit(chosen, 8, async (f) => { if (!blockedKeys.has(refKey(f)) && !(await stillThere(vault, f))) blockedKeys.add(refKey(f)); });
  return { ok: chosen.filter((f) => !blockedKeys.has(refKey(f))), blocked: chosen.filter((f) => blockedKeys.has(refKey(f))) };
}
