// Laden und Entschlüsseln einer Datei für die Vorschau (Quick Look, Galerie). Bilder werden in einem kleinen
// Zwischenspeicher im Arbeitsspeicher gehalten und die Nachbarn vorgeladen, damit Blättern sofort geht.
// Nur Object-URLs im Speicher dieses Tabs; beim Sperren wird alles freigegeben.
import { useEffect, useState } from 'react';
import type { Vault, VaultEntry } from '../vault/vault';
import { displayable } from '../media/heic';
import { fileInfo, isHeicName, playableMime } from '../ui/fileTypes';
import { errorMessage, formatBytes } from './format';

export const MAX_PREVIEW_BYTES = 256 * 1024 * 1024;
const MAX_TEXT_CHARS = 1_000_000;
const PREFETCH_BYTES = 40 * 1024 * 1024;
const CACHE_ENTRIES = 8;

export type FileState =
  | { phase: 'loading'; done: number }
  | { phase: 'ready'; url: string; blob?: Blob; text?: string; truncated?: boolean }
  | { phase: 'unsupported'; reason: string }
  | { phase: 'error'; message: string };

interface Ready { url: string; blob: Blob }
const keyOf = (e: VaultEntry) => e.storagePath.join('/');

/** Zwischenspeicher für entschlüsselte Bilder (LRU, wenige Einträge). */
export class ImageCache {
  private map = new Map<string, Promise<Ready>>();
  private settled = new Map<string, Ready>();
  constructor(private vault: Vault) {}

  load(e: VaultEntry, onProgress?: (done: number) => void, signal?: AbortSignal): Promise<Ready> {
    const k = keyOf(e);
    let p = this.map.get(k);
    if (!p) {
      p = (async () => {
        const raw = await this.vault.readFile(e, { type: fileInfo(e.name).mime, onProgress });
        const { blob } = await displayable(raw, isHeicName(e.name));
        const r = { blob, url: URL.createObjectURL(blob) };
        this.settled.set(k, r);
        return r;
      })();
      p.catch(() => this.map.delete(k));
      this.map.set(k, p);
      this.trim();
    } else {
      this.map.delete(k);
      this.map.set(k, p);
    }
    if (!signal) return p;
    return Promise.race([p, new Promise<never>((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('abgebrochen', 'AbortError')), { once: true }))]);
  }

  peek(e: VaultEntry): Ready | undefined {
    return this.settled.get(keyOf(e));
  }

  /** Nachbarn im Hintergrund laden (nur Bilder bis 40 MB). */
  prefetch(e: VaultEntry | undefined) {
    if (!e || fileInfo(e.name).kind !== 'image' || (e.size ?? 0) > PREFETCH_BYTES) return;
    void this.load(e).catch(() => {});
  }

  private trim() {
    while (this.map.size > CACHE_ENTRIES) {
      const [k] = this.map.keys();
      this.map.delete(k);
      const r = this.settled.get(k);
      // Bereits angezeigte <img> behalten ihr dekodiertes Bild, auch wenn die URL freigegeben wird.
      if (r) window.setTimeout(() => URL.revokeObjectURL(r.url), 4000);
      this.settled.delete(k);
    }
  }

  dispose() {
    for (const r of this.settled.values()) URL.revokeObjectURL(r.url);
    this.settled.clear();
    this.map.clear();
  }
}

/**
 * Inhalt einer Datei für die Anzeige laden (mit Fortschritt). Bilder über den Zwischenspeicher, alles andere direkt.
 */
export function useFileContent(vault: Vault, entry: VaultEntry | null, images: ImageCache | null): FileState {
  const [state, setState] = useState<FileState>({ phase: 'loading', done: 0 });
  const k = entry ? keyOf(entry) : '';
  useEffect(() => {
    if (!entry) return;
    const info = fileInfo(entry.name);
    const ac = new AbortController();
    let url: string | undefined;
    const cached = info.kind === 'image' ? images?.peek(entry) : undefined;
    if (cached) { setState({ phase: 'ready', url: cached.url, blob: cached.blob }); return; }
    setState({ phase: 'loading', done: 0 });
    (async () => {
      if (!info.kind) return setState({ phase: 'unsupported', reason: 'Für diesen Dateityp gibt es keine Vorschau.' });
      if ((entry.size ?? 0) > MAX_PREVIEW_BYTES) {
        return setState({ phase: 'unsupported', reason: `Die Datei ist mit ${formatBytes(entry.size)} zu groß für die Vorschau. Lade sie stattdessen herunter.` });
      }
      try {
        const onProgress = (done: number) => !ac.signal.aborted && setState({ phase: 'loading', done });
        if (info.kind === 'image' && images) {
          const r = await images.load(entry, onProgress, ac.signal);
          if (!ac.signal.aborted) setState({ phase: 'ready', url: r.url, blob: r.blob });
          return;
        }
        const raw = await vault.readFile(entry, { signal: ac.signal, type: info.kind === 'video' ? playableMime(entry.name) : info.mime, onProgress });
        if (ac.signal.aborted) return;
        const blob = info.kind === 'image' ? (await displayable(raw, isHeicName(entry.name))).blob : raw;
        if (ac.signal.aborted) return;
        let text: string | undefined;
        let truncated = false;
        if (info.kind === 'text') {
          text = await blob.slice(0, MAX_TEXT_CHARS * 2).text();
          if (text.length > MAX_TEXT_CHARS) { text = text.slice(0, MAX_TEXT_CHARS); truncated = true; } else truncated = blob.size > MAX_TEXT_CHARS * 2;
        }
        url = URL.createObjectURL(blob);
        setState({ phase: 'ready', url, blob, text, truncated });
      } catch (e) {
        if (!ac.signal.aborted) setState({ phase: 'error', message: errorMessage(e) });
      }
    })();
    return () => {
      ac.abort();
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, k, images]);
  return state;
}

/** Kann das System-Teilen-Menü diese Datei entgegennehmen (iOS/Android, Safari am Mac)? */
export function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}
