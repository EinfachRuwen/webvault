// Speicherplatz: Ordnerbaum mit Größen, Kategorien, größte Dateien, leere Ordner.
// Alles lokal: Größen kommen aus den Dateisystem-Metadaten (Klartextgröße aus der Chiffratgröße).
// Duplikate, ähnliche Bilder und Überbleibsel findet cleanup.ts.

import type { Crumb, Vault, VaultEntry } from '../vault/vault';
import { extensionOf, fileInfo } from '../ui/fileTypes';

export interface DirNode {
  name: string;
  dirId: string;
  /** Pfad vom Tresor-Root bis einschließlich dieses Ordners */
  trail: Crumb[];
  /** Eintrag im Elternordner (fehlt beim Startordner) */
  entry?: VaultEntry;
  files: VaultEntry[];
  dirs: DirNode[];
  /** rekursiv */
  size: number;
  fileCount: number;
  dirCount: number;
}

export interface FileRef { entry: VaultEntry; trail: Crumb[] }

export type Category = 'image' | 'video' | 'audio' | 'document' | 'archive' | 'other';
export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'video', label: 'Videos' },
  { id: 'image', label: 'Fotos' },
  { id: 'audio', label: 'Audio' },
  { id: 'document', label: 'Dokumente' },
  { id: 'archive', label: 'Archive' },
  { id: 'other', label: 'Sonstiges' },
];

const DOCS = new Set('doc docx xls xlsx ppt pptx odt ods odp pages numbers key rtf epub'.split(' '));
const ARCHIVES = new Set('zip rar 7z tar gz tgz bz2 xz dmg iso img pkg'.split(' '));

export function categoryOf(name: string): Category {
  const kind = fileInfo(name).kind;
  if (kind === 'image' || kind === 'video' || kind === 'audio') return kind;
  const ext = extensionOf(name);
  if (kind === 'pdf' || kind === 'text' || DOCS.has(ext)) return 'document';
  if (ARCHIVES.has(ext)) return 'archive';
  return 'other';
}

/** Eigene Ablage im Tresor (Vorschaubilder, Papierkorb, Merkdatei) – zählt zur Größe, ist aber nie ein Vorschlag zum Löschen. */
export const META_DIR = '.webvault';
export const isInternal = (trail: Crumb[], name?: string) => (trail[0]?.name ?? name) === META_DIR;

export const keyOf = (e: VaultEntry) => e.storagePath.join('/');

export async function eachLimit<T>(xs: T[], limit: number, fn: (x: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, xs.length) }, async () => { while (next < xs.length) await fn(xs[next++]); }));
}

/** Liest den Baum ab `start` (Pfad ab Root; leer = ganzer Tresor) Ebene für Ebene mit begrenzter Parallelität. */
export async function scanTree(
  vault: Vault,
  start: Crumb[],
  opts: { signal?: AbortSignal; onProgress?: (files: number, bytes: number) => void } = {},
): Promise<DirNode> {
  const last = start[start.length - 1];
  const root: DirNode = { name: last?.name ?? vault.storage.name, dirId: last?.dirId ?? vault.rootDirId, trail: start, files: [], dirs: [], size: 0, fileCount: 0, dirCount: 0 };
  let level = [root];
  let files = 0, bytes = 0;
  while (level.length > 0) {
    const nextLevel: DirNode[] = [];
    await eachLimit(level, 4, async (node) => {
      opts.signal?.throwIfAborted();
      const { entries } = await vault.listDir(node.dirId);
      for (const e of entries) {
        if (e.kind === 'file') {
          node.files.push(e);
          files++;
          bytes += e.size ?? 0;
        } else if (e.kind === 'directory' && e.dirId !== undefined) {
          const child: DirNode = { name: e.name, dirId: e.dirId, trail: [...node.trail, { dirId: e.dirId, name: e.name }], entry: e, files: [], dirs: [], size: 0, fileCount: 0, dirCount: 0 };
          node.dirs.push(child);
          nextLevel.push(child);
        }
      }
      opts.onProgress?.(files, bytes);
    });
    level = nextLevel;
  }
  recompute(root);
  return root;
}

/** Summen neu berechnen (nach dem Scan und nach Löschungen). */
export function recompute(node: DirNode): void {
  for (const d of node.dirs) recompute(d);
  node.size = node.files.reduce((s, f) => s + (f.size ?? 0), 0) + node.dirs.reduce((s, d) => s + d.size, 0);
  node.fileCount = node.files.length + node.dirs.reduce((s, d) => s + d.fileCount, 0);
  node.dirCount = node.dirs.length + node.dirs.reduce((s, d) => s + d.dirCount, 0);
}

export function allFiles(node: DirNode, out: FileRef[] = []): FileRef[] {
  for (const f of node.files) out.push({ entry: f, trail: node.trail });
  for (const d of node.dirs) allFiles(d, out);
  return out;
}

export function byCategory(files: FileRef[]): Map<Category, { bytes: number; count: number }> {
  const m = new Map<Category, { bytes: number; count: number }>();
  for (const { entry } of files) {
    const c = categoryOf(entry.name);
    const v = m.get(c) ?? { bytes: 0, count: 0 };
    v.bytes += entry.size ?? 0;
    v.count++;
    m.set(c, v);
  }
  return m;
}

export function largest(files: FileRef[], n = 100, category?: Category): FileRef[] {
  return files
    .filter((f) => !isInternal(f.trail) && (!category || categoryOf(f.entry.name) === category))
    .sort((a, b) => (b.entry.size ?? 0) - (a.entry.size ?? 0))
    .slice(0, n);
}

/** Ordner ohne eine einzige Datei (auch nicht in Unterordnern) – jeweils nur der oberste. */
export function emptyDirs(node: DirNode, out: DirNode[] = []): DirNode[] {
  for (const d of node.dirs) {
    if (isInternal(d.trail)) continue;
    if (d.fileCount === 0) out.push(d);
    else emptyDirs(d, out);
  }
  return out;
}

/** Einträge aus dem Baum entfernen (nach erfolgreichem Löschen) und Summen einmal neu berechnen. */
export function removeAll(root: DirNode, targets: VaultEntry[]): void {
  const gone = new Set(targets.map(keyOf));
  const walk = (n: DirNode) => {
    n.files = n.files.filter((f) => !gone.has(keyOf(f)));
    n.dirs = n.dirs.filter((d) => !d.entry || !gone.has(keyOf(d.entry)));
    n.dirs.forEach(walk);
  };
  walk(root);
  recompute(root);
}
export const removeFromTree = (root: DirNode, target: VaultEntry) => removeAll(root, [target]);
