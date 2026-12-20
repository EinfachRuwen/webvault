import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useState } from 'react';
import type { VaultEntry } from '../../vault/vault';
import { extensionOf, fileInfo } from '../../ui/fileTypes';
import { DocGlyph, FolderGlyph } from '../icons';
import { type ThumbStore, thumbable, useThumb } from '../thumbs';

/** Art der Datei in Worten, wie in der Finder-Spalte „Art“. */
export function kindLabel(e: VaultEntry): string {
  if (e.kind === 'directory') return 'Ordner';
  if (e.kind === 'symlink') return 'Verknüpfung';
  const ext = extensionOf(e.name);
  const k = fileInfo(e.name).kind;
  const up = ext.toUpperCase();
  if (k === 'image') return ext === 'heic' || ext === 'heif' ? 'HEIC-Bild' : `${up === 'JPG' ? 'JPEG' : up}-Bild`;
  if (k === 'video') return ext === 'mov' ? 'QuickTime-Film' : `${up === 'M4V' ? 'MPEG-4' : up === 'MP4' ? 'MPEG-4' : up}-Video`;
  if (k === 'audio') return `${up}-Audio`;
  if (k === 'pdf') return 'PDF-Dokument';
  if (k === 'text') return ext === 'md' || ext === 'txt' ? 'Textdokument' : `${up}-Datei`;
  if (['zip', 'rar', '7z', 'gz', 'tar', 'tgz'].includes(ext)) return `${up}-Archiv`;
  return up ? `${up}-Datei` : 'Dokument';
}

function docKind(e: VaultEntry): string {
  const ext = extensionOf(e.name);
  if (['zip', 'rar', '7z', 'gz', 'tar', 'tgz'].includes(ext)) return 'archive';
  return fileInfo(e.name).kind ?? 'other';
}

export const formatDuration = (s: number) => {
  const t = Math.round(s);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

/**
 * Bild eines Eintrags: echtes Vorschaubild für Fotos und Videos (lazy, sobald sichtbar), sonst Ordner- bzw. Dokumentsymbol.
 * Solange das Vorschaubild entsteht, steht ein ruhiger Platzhalter in derselben Größe da – nichts springt.
 */
export function EntryVisual({ entry, store, variant }: { entry: VaultEntry; store: ThumbStore | null; variant: 'tile' | 'row' | 'strip' | 'large' }) {
  const can = thumbable(entry);
  const [ref, thumb] = useThumb(can ? store : null, entry);
  if (entry.kind === 'directory') return <FolderGlyph className={`fm-glyph fm-folder fm-glyph-${variant}`} />;
  if (can && thumb) {
    const portrait = thumb.height > thumb.width;
    return (
      <span ref={ref} className={`fm-thumb fm-thumb-${variant}${portrait ? ' portrait' : ''}`} style={{ aspectRatio: `${thumb.width} / ${thumb.height}` }}>
        <img src={thumb.url} alt="" decoding="async" draggable={false} onLoad={(e) => e.currentTarget.classList.add('in')} />
        {can === 'video' && <span className="fm-badge">{thumb.duration ? formatDuration(thumb.duration) : '▶'}</span>}
      </span>
    );
  }
  if (can && thumb === undefined) return <span ref={ref} className={`fm-thumb fm-thumb-${variant} fm-thumb-wait`} aria-hidden="true" />;
  return <DocGlyph ext={extensionOf(entry.name)} kind={docKind(entry)} className={`fm-glyph fm-doc fm-glyph-${variant}`} />;
}

/** Breite eines Elements (ResizeObserver). */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

/**
 * Virtualisierung: Nur die sichtbaren Zeilen (plus Puffer) werden gerendert – auch Ordner mit zehntausenden
 * Einträgen scrollen flüssig. Feste Zeilenhöhe; die Liste liegt irgendwo im Scrollbereich `scroller`.
 */
export function useVirtualRows(scroller: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, rowCount: number, rowH: number, overscan = 4) {
  const [range, setRange] = useState({ start: 0, end: Math.min(rowCount, 40) });
  useEffect(() => {
    const s = scroller.current;
    if (!s) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const l = list.current;
      if (!l) return;
      const offset = l.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop;
      const top = s.scrollTop - offset;
      const start = Math.max(0, Math.floor(top / rowH) - overscan);
      const end = Math.min(rowCount, Math.ceil((top + s.clientHeight) / rowH) + overscan);
      setRange((r) => (r.start === start && r.end === end ? r : { start, end }));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    s.addEventListener('scroll', onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(s);
    return () => { s.removeEventListener('scroll', onScroll); ro.disconnect(); cancelAnimationFrame(raf); };
  }, [scroller, list, rowCount, rowH, overscan]);
  return range;
}

/** Platzhalter beim Laden eines Ordners (statt „Lade …“ und Springen). */
export function Skeleton({ view, count = 12 }: { view: 'icons' | 'list'; count?: number }): ReactNode {
  return (
    <div className={`fm-skeleton fm-skeleton-${view}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="fm-skel-item" style={{ animationDelay: `${(i % 6) * 60}ms` }}>
          <span className="fm-skel-visual" />
          <span className="fm-skel-line" />
        </div>
      ))}
    </div>
  );
}
