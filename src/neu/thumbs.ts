// Vorschaubilder (Thumbnails) für die Dateiansicht: lazy, gecacht, mit begrenzter Parallelität.
// Alles bleibt im Speicher dieses Tabs (Object-URLs auf verkleinerte JPEGs) und wird beim Sperren freigegeben –
// nichts wird auf dem Gerät gespeichert. Keine Worker, keine Netzwerkzugriffe (bis auf das Lesen des Chiffrats aus
// dem jeweiligen Speicher, genau wie beim Öffnen der Datei).
import { useEffect, useRef, useState } from 'react';
import type { Vault, VaultEntry } from '../vault/vault';
import { displayable } from '../media/heic';
import { fileInfo, isHeicName, playableMime } from '../ui/fileTypes';

export interface Thumb {
  url: string;
  /** Abmessungen des Originals */
  width: number;
  height: number;
  /** Videos: Dauer in Sekunden */
  duration?: number;
}

/** Längste Kante der Vorschau in Pixeln (reicht für große Symbole auf Retina-Displays). */
const EDGE = 384;
const MAX_IMAGE_BYTES = 48 * 1024 * 1024;
const MAX_VIDEO_BYTES = 96 * 1024 * 1024;
const MAX_ENTRIES = 600;
const CONCURRENCY = 3;

export const thumbKey = (e: VaultEntry) => e.storagePath.join('/');

/** Lässt sich für diese Datei ein Vorschaubild erzeugen? */
export function thumbable(e: VaultEntry): 'image' | 'video' | null {
  if (e.kind !== 'file') return null;
  const k = fileInfo(e.name).kind;
  if (k === 'image') return e.size === undefined || e.size <= MAX_IMAGE_BYTES ? 'image' : null;
  if (k === 'video') return e.size === undefined || e.size <= MAX_VIDEO_BYTES ? 'video' : null;
  return null;
}

interface Job {
  entry: VaultEntry;
  resolve: (t: Thumb | null) => void;
  waiting: number;
  ac: AbortController;
  started?: boolean;
}

export class ThumbStore {
  private done = new Map<string, Thumb | null>();
  private jobs = new Map<string, Job>();
  private queue: string[] = [];
  private running = 0;
  private disposed = false;
  private listeners = new Set<() => void>();

  constructor(private vault: Vault) {}

  /** Bereits fertiges Vorschaubild (oder null = nicht möglich, undefined = noch nicht versucht). */
  peek(e: VaultEntry): Thumb | null | undefined {
    const k = thumbKey(e);
    const t = this.done.get(k);
    if (t !== undefined) { this.done.delete(k); this.done.set(k, t); } // LRU: zuletzt benutzt nach hinten
    return t;
  }

  /** Vorschaubild anfordern. Abbrechen (signal) nimmt die Anfrage aus der Warteschlange, solange sie noch nicht läuft. */
  get(e: VaultEntry, signal?: AbortSignal): Promise<Thumb | null> {
    const k = thumbKey(e);
    const known = this.peek(e);
    if (known !== undefined) return Promise.resolve(known);
    if (!thumbable(e) || this.disposed) return Promise.resolve(null);
    let job = this.jobs.get(k);
    return new Promise<Thumb | null>((resolve) => {
      if (!job) {
        job = { entry: e, resolve: () => {}, waiting: 0, ac: new AbortController() };
        this.jobs.set(k, job);
      }
      const j = job;
      const prev = j.resolve;
      j.resolve = (t) => { prev(t); resolve(t); };
      j.waiting++;
      // LIFO: was zuletzt sichtbar wurde, kommt zuerst dran (beim schnellen Scrollen das, worauf man gerade schaut)
      if (!j.started) {
        this.queue = this.queue.filter((q) => q !== k);
        this.queue.push(k);
      }
      signal?.addEventListener('abort', () => {
        j.waiting--;
        resolve(null);
        if (j.waiting <= 0 && this.queue.includes(k)) {
          this.queue = this.queue.filter((q) => q !== k);
          this.jobs.delete(k);
        }
      }, { once: true });
      this.pump();
    });
  }

  /** Benachrichtigt, sobald ein neues Vorschaubild fertig ist (z. B. für die Vorschau als Platzhalter). */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Einen Eintrag vergessen (z. B. nach Umbenennen/Löschen). */
  forget(e: VaultEntry) {
    const k = thumbKey(e);
    const t = this.done.get(k);
    if (t) URL.revokeObjectURL(t.url);
    this.done.delete(k);
  }

  dispose() {
    this.disposed = true;
    for (const j of this.jobs.values()) j.ac.abort();
    this.jobs.clear();
    this.queue = [];
    for (const t of this.done.values()) if (t) URL.revokeObjectURL(t.url);
    this.done.clear();
    this.listeners.clear();
  }

  private pump() {
    while (this.running < CONCURRENCY && this.queue.length) {
      const k = this.queue.pop()!;
      const job = this.jobs.get(k);
      if (!job || job.started) continue;
      job.started = true;
      this.running++;
      void this.make(job.entry, job.ac.signal)
        .catch(() => null)
        .then((t) => {
          this.running--;
          this.jobs.delete(k);
          if (this.disposed) { if (t) URL.revokeObjectURL(t.url); return; }
          this.store(k, t);
          job.resolve(t);
          this.listeners.forEach((l) => l());
          this.pump();
        });
    }
  }

  private store(k: string, t: Thumb | null) {
    this.done.set(k, t);
    while (this.done.size > MAX_ENTRIES) {
      const [oldest, old] = this.done.entries().next().value as [string, Thumb | null];
      if (old) URL.revokeObjectURL(old.url);
      this.done.delete(oldest);
    }
  }

  private async make(e: VaultEntry, signal: AbortSignal): Promise<Thumb | null> {
    const kind = thumbable(e);
    if (!kind) return null;
    const raw = await this.vault.readFile(e, { signal, type: kind === 'video' ? playableMime(e.name) : fileInfo(e.name).mime });
    if (signal.aborted) return null;
    if (kind === 'image') {
      const { blob } = await displayable(raw, isHeicName(e.name));
      return imageThumb(blob);
    }
    const url = URL.createObjectURL(raw);
    try { return await videoThumb(url); } finally { URL.revokeObjectURL(url); }
  }
}

function fit(w: number, h: number) {
  const s = Math.min(1, EDGE / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))] as const;
}

async function encode(src: CanvasImageSource, w: number, h: number): Promise<string> {
  const [tw, th] = fit(w, h);
  let blob: Blob;
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(tw, th);
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, tw, th);
    blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
  } else {
    const c = document.createElement('canvas');
    c.width = tw;
    c.height = th;
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, tw, th);
    blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Kodieren fehlgeschlagen'))), 'image/jpeg', 0.82));
  }
  return URL.createObjectURL(blob);
}

async function imageThumb(blob: Blob): Promise<Thumb | null> {
  // createImageBitmap dekodiert abseits des Hauptthreads und beachtet die EXIF-Drehung
  try {
    const bmp = await createImageBitmap(blob);
    try {
      return { url: await encode(bmp, bmp.width, bmp.height), width: bmp.width, height: bmp.height };
    } finally {
      bmp.close();
    }
  } catch {
    // z. B. SVG: über ein <img> gehen
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 256, h = img.naturalHeight || 256;
      return { url: await encode(img, w, h), width: w, height: h };
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

function videoThumb(url: string): Promise<Thumb | null> {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  return new Promise<Thumb | null>((resolve) => {
    let settled = false;
    const finish = (t: Thumb | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      resolve(t);
    };
    const timer = window.setTimeout(() => finish(null), 10_000);
    v.onerror = () => finish(null);
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) ? v.duration : 0;
      v.currentTime = d > 0 ? Math.min(1, d * 0.1) : 0;
    };
    v.onseeked = () => {
      if (!v.videoWidth) return finish(null);
      encode(v, v.videoWidth, v.videoHeight).then(
        (u) => finish({ url: u, width: v.videoWidth, height: v.videoHeight, duration: Number.isFinite(v.duration) ? v.duration : undefined }),
        () => finish(null),
      );
    };
    v.src = url;
  });
}

// ---------------------------------------------------------------- React-Anbindung

let io: IntersectionObserver | null = null;
const ioCallbacks = new WeakMap<Element, (visible: boolean) => void>();
function observe(el: Element, cb: (visible: boolean) => void): () => void {
  io ??= new IntersectionObserver((list) => list.forEach((e) => ioCallbacks.get(e.target)?.(e.isIntersecting)), { rootMargin: '240px 0px' });
  ioCallbacks.set(el, cb);
  io.observe(el);
  return () => { io?.unobserve(el); ioCallbacks.delete(el); };
}

/**
 * Vorschaubild für ein Element: wird erst angefordert, wenn das Element (fast) sichtbar ist, und die Anfrage wird
 * zurückgezogen, wenn es vorher wieder verschwindet. Kurzes Verweilen (90 ms) verhindert Anfragen beim schnellen Scrollen.
 */
export function useThumb(store: ThumbStore | null, entry: VaultEntry): [React.RefCallback<Element>, Thumb | null | undefined] {
  const [thumb, setThumb] = useState<Thumb | null | undefined>(() => store?.peek(entry));
  const [el, setEl] = useState<Element | null>(null);
  const key = thumbKey(entry);
  const ref = useRef<React.RefCallback<Element>>((node) => setEl(node));
  useEffect(() => {
    if (!store) return;
    const known = store.peek(entry);
    setThumb(known);
    if (known !== undefined || !el || !thumbable(entry)) return;
    let ac: AbortController | null = null;
    let timer = 0;
    const stop = observe(el, (visible) => {
      if (visible && !ac && !timer) {
        timer = window.setTimeout(() => {
          timer = 0;
          ac = new AbortController();
          const mine = ac;
          void store.get(entry, mine.signal).then((t) => { if (!mine.signal.aborted) setThumb(t); });
        }, 90);
      } else if (!visible) {
        window.clearTimeout(timer);
        timer = 0;
        ac?.abort();
        ac = null;
      }
    });
    return () => { stop(); window.clearTimeout(timer); ac?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key, el, entry.size]);
  return [ref.current, thumb];
}
