import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Vault, VaultEntry } from '../vault/vault';
import { formatBytes, formatDate } from './format';
import { fileInfo } from '../ui/fileTypes';
import { BackIcon, ChevronIcon, CloseIcon, DownloadIcon, InfoIcon, PauseIcon, SlideshowIcon, TrashIcon } from './icons';
import { VideoPlayer } from './VideoPlayer';
import { Modal } from './Modal';
import { useBackClose } from './useBackClose';
import { type FileState, type ImageCache, useFileContent } from './media';
import type { ThumbStore } from './thumbs';
import { EntryVisual, formatDuration, kindLabel } from './finder/Items';

const MAX_ZOOM = 6;
const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const keyOf = (e: VaultEntry) => e.storagePath.join('/');
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Übersicht im Stil von Quick Look: Bilder, Videos, Audio, PDF und Text – blättern per Wischen, Pfeiltasten oder Trackpad,
 * Bilder per Zwei-Finger-Geste, Doppeltippen, ⌘-Mausrad oder +/− zoomen (nur das Bild, nie die Seite),
 * nach unten wischen schließt. Während eine Datei entschlüsselt wird, steht ihr Vorschaubild unscharf da.
 */
export function Preview({ vault, entry, siblings, onNavigate, onDownload, onClose, thumbs = null, images = null, where, onDelete }: {
  onDelete?: (e: VaultEntry) => void;
  vault: Vault;
  entry: VaultEntry;
  /** Weitere Dateien des Ordners für Vor/Zurück */
  siblings: VaultEntry[];
  onNavigate: (e: VaultEntry) => void;
  onDownload: (e: VaultEntry) => void;
  onClose: () => void;
  thumbs?: ThumbStore | null;
  images?: ImageCache | null;
  /** Ordnerpfad für die Infos */
  where?: string;
}) {
  useBackClose(onClose);
  const index = siblings.findIndex((s) => keyOf(s) === keyOf(entry));
  const prev = index > 0 ? siblings[index - 1] : undefined;
  const next = index >= 0 && index < siblings.length - 1 ? siblings[index + 1] : undefined;
  const info = fileInfo(entry.name);
  const state = useFileContent(vault, entry, images);
  const [slideshow, setSlideshow] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [showInfo, setShowInfo] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [meta, setMeta] = useState<{ w?: number; h?: number; duration?: number }>({});

  // Nachbarn vorladen, damit das Blättern sofort ein scharfes Bild zeigt
  useEffect(() => {
    if (state.phase !== 'ready') return;
    images?.prefetch(next);
    images?.prefetch(prev);
  }, [state.phase, next, prev, images]);

  // Diashow: Bilder nach 4 s weiter (Videos laufen bis zum Ende), Bedienelemente aus
  useEffect(() => {
    if (!slideshow) return;
    setChrome(false);
    if (info.kind === 'video' || state.phase !== 'ready') return;
    const t = window.setTimeout(() => (next ? go(next, 1) : setSlideshow(false)), 4000);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideshow, state.phase, keyOf(entry)]);

  useEffect(() => setMeta({}), [keyOf(entry)]);

  // ------------------------------------------------------------ Gesten: Wischen, Zoomen, Schließen
  const shell = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const zoomEl = useRef<HTMLDivElement>(null);
  const z = useRef({ s: 1, x: 0, y: 0 });
  const g = useRef<{
    pts: Map<number, { x: number; y: number; type: string }>;
    mode: null | 'swipe' | 'dismiss' | 'pan' | 'pinch' | 'none';
    sx: number; sy: number; t0: number; lx: number; ly: number; lt: number; vx: number; vy: number;
    base: { s: number; x: number; y: number; d: number; mx: number; my: number };
    lastTap: { t: number; x: number; y: number } | null;
    tapTimer: number;
    navigating: boolean;
  }>({ pts: new Map(), mode: null, sx: 0, sy: 0, t0: 0, lx: 0, ly: 0, lt: 0, vx: 0, vy: 0, base: { s: 1, x: 0, y: 0, d: 1, mx: 0, my: 0 }, lastTap: null, tapTimer: 0, navigating: false });
  const zoomable = info.kind === 'image' && state.phase === 'ready';

  const setTrack = (dx: number, animate: boolean) => {
    const t = track.current;
    if (!t) return;
    t.style.transition = animate && !reduceMotion() ? 'transform 0.32s cubic-bezier(0.2, 0.85, 0.25, 1)' : 'none';
    t.style.transform = `translate3d(${dx}px, 0, 0)`;
  };
  const setZoom = (s: number, x: number, y: number, animate: boolean) => {
    z.current = { s, x, y };
    const el = zoomEl.current;
    if (el) {
      el.style.transition = animate && !reduceMotion() ? 'transform 0.3s cubic-bezier(0.2, 0.85, 0.25, 1)' : 'none';
      el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${s})`;
    }
    const isZoomed = s > 1.01;
    setZoomed((p) => (p === isZoomed ? p : isZoomed));
  };
  const setDismiss = (dy: number, animate: boolean) => {
    const el = shell.current;
    if (!el) return;
    const p = clamp(dy / 400, 0, 1);
    el.style.setProperty('--ql-dismiss', String(p));
    const media = track.current;
    if (media) {
      media.style.transition = animate && !reduceMotion() ? 'transform 0.3s cubic-bezier(0.2, 0.85, 0.25, 1)' : 'none';
      media.style.transform = dy ? `translate3d(0, ${dy}px, 0) scale(${1 - p * 0.25})` : 'translate3d(0, 0, 0)';
    }
  };
  /** Verschiebung so begrenzen, dass das gezoomte Bild den Rahmen nicht verlässt */
  const bounds = (s: number) => {
    const st = stage.current, img = zoomEl.current?.querySelector('img');
    if (!st || !img) return { bx: 0, by: 0 };
    const w = img.clientWidth * s, h = img.clientHeight * s;
    return { bx: Math.max(0, (w - st.clientWidth) / 2), by: Math.max(0, (h - st.clientHeight) / 2) };
  };
  const clampPan = (s: number, x: number, y: number, rubber = false) => {
    const { bx, by } = bounds(s);
    const r = (v: number, b: number) => (v > b ? b + (rubber ? (v - b) * 0.3 : 0) : v < -b ? -b + (rubber ? (v + b) * 0.3 : 0) : v);
    return [r(x, bx), r(y, by)] as const;
  };
  /** Zoomen um einen Punkt (relativ zur Mitte der Bühne) */
  const zoomAt = (s: number, px: number, py: number, animate: boolean) => {
    const { s: s0, x: x0, y: y0 } = z.current;
    const ns = clamp(s, 1, MAX_ZOOM);
    let x = px - (px - x0) * (ns / s0);
    let y = py - (py - y0) * (ns / s0);
    if (ns <= 1.001) { x = 0; y = 0; }
    [x, y] = clampPan(ns, x, y);
    setZoom(ns, x, y, animate);
  };
  const center = (cx: number, cy: number) => {
    const r = stage.current!.getBoundingClientRect();
    return [cx - r.left - r.width / 2, cy - r.top - r.height / 2] as const;
  };

  // Neuer Eintrag: Zoom und Wischweg ohne Animation zurücksetzen (im selben Frame, damit nichts aufblitzt)
  useLayoutEffect(() => {
    setTrack(0, false);
    setZoom(1, 0, 0, false);
    setDismiss(0, false);
    g.current.navigating = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyOf(entry)]);

  const go = useCallback((target: VaultEntry | undefined, dir: 1 | -1) => {
    if (!target || g.current.navigating) return;
    const w = stage.current?.clientWidth ?? 0;
    if (reduceMotion() || !w) { onNavigate(target); return; }
    g.current.navigating = true;
    setTrack(-dir * (w + 24), true);
    window.setTimeout(() => onNavigate(target), 230);
  }, [onNavigate]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const s = g.current;
    s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (s.pts.size === 2 && zoomable) {
      const [a, b] = [...s.pts.values()];
      const [mx, my] = center((a.x + b.x) / 2, (a.y + b.y) / 2);
      s.mode = 'pinch';
      s.base = { ...z.current, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx, my };
      setTrack(0, true);
      stage.current?.setPointerCapture(e.pointerId);
      return;
    }
    if (s.pts.size > 1) return;
    s.mode = null;
    s.sx = s.lx = e.clientX; s.sy = s.ly = e.clientY; s.t0 = s.lt = performance.now(); s.vx = s.vy = 0;
    s.base = { ...z.current, d: 1, mx: 0, my: 0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s.pts.has(e.pointerId)) return;
    s.pts.set(e.pointerId, { x: e.clientX, y: e.clientY, type: e.pointerType });
    if (s.mode === 'pinch') {
      if (s.pts.size < 2) return;
      const [a, b] = [...s.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [mx, my] = center((a.x + b.x) / 2, (a.y + b.y) / 2);
      let ns = s.base.s * (d / s.base.d);
      if (ns < 1) ns = 1 - (1 - ns) * 0.4; // gummiartig unter 100 %
      ns = Math.min(ns, MAX_ZOOM * 1.15);
      const x = mx - (s.base.mx - s.base.x) * (ns / s.base.s);
      const y = my - (s.base.my - s.base.y) * (ns / s.base.s);
      setZoom(ns, x, y, false);
      return;
    }
    const now = performance.now();
    const dt = Math.max(1, now - s.lt);
    s.vx = (e.clientX - s.lx) / dt; s.vy = (e.clientY - s.ly) / dt;
    s.lx = e.clientX; s.ly = e.clientY; s.lt = now;
    const dx = e.clientX - s.sx, dy = e.clientY - s.sy;
    if (s.mode === null) {
      if (Math.hypot(dx, dy) < 8) return;
      if (e.pointerType === 'mouse' && !zoomed) { s.mode = 'none'; return; } // Maus: Text markieren, Video bedienen …
      if (z.current.s > 1.01) s.mode = 'pan';
      else if (Math.abs(dx) > Math.abs(dy)) s.mode = siblings.length > 1 ? 'swipe' : 'none';
      else s.mode = dy > 0 && e.pointerType !== 'mouse' && info.kind !== 'text' && info.kind !== 'pdf' ? 'dismiss' : 'none';
      if (s.mode !== 'none') stage.current?.setPointerCapture(e.pointerId);
    }
    if (s.mode === 'pan') {
      const [x, y] = clampPan(s.base.s, s.base.x + dx, s.base.y + dy, true);
      setZoom(s.base.s, x, y, false);
    } else if (s.mode === 'swipe') {
      const edge = (dx > 0 && !prev) || (dx < 0 && !next);
      setTrack(edge ? dx * 0.3 : dx, false);
    } else if (s.mode === 'dismiss') {
      setDismiss(Math.max(0, dy), false);
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s.pts.has(e.pointerId)) return;
    const p = s.pts.get(e.pointerId)!;
    s.pts.delete(e.pointerId);
    if (s.mode === 'pinch') {
      if (s.pts.size === 1) {
        // weiter mit einem Finger verschieben
        const [rest] = [...s.pts.values()];
        s.mode = 'pan'; s.sx = rest.x; s.sy = rest.y; s.base = { ...z.current, d: 1, mx: 0, my: 0 };
        return;
      }
      const { s: sc, x, y } = z.current;
      const ns = clamp(sc, 1, MAX_ZOOM);
      const [cx, cy] = ns <= 1.001 ? [0, 0] : clampPan(ns, x, y);
      setZoom(ns, cx, cy, true);
      s.mode = null;
      return;
    }
    if (s.pts.size) return;
    const dx = e.clientX - s.sx, dy = e.clientY - s.sy, dt = performance.now() - s.t0;
    const w = stage.current?.clientWidth ?? 1;
    if (s.mode === 'swipe') {
      if ((dx < -w * 0.18 || s.vx < -0.45) && next) go(next, 1);
      else if ((dx > w * 0.18 || s.vx > 0.45) && prev) go(prev, -1);
      else setTrack(0, true);
    } else if (s.mode === 'dismiss') {
      if (dy > 110 || s.vy > 0.6) onClose();
      else setDismiss(0, true);
    } else if (s.mode === 'pan') {
      const [x, y] = clampPan(z.current.s, z.current.x + s.vx * 120, z.current.y + s.vy * 120);
      setZoom(z.current.s, x, y, true);
    } else if (s.mode === null && dt < 350 && p.type !== 'mouse') {
      // Tippen: doppelt = zoomen, einfach = Bedienelemente ein/aus
      const now = performance.now();
      const last = s.lastTap;
      if (last && now - last.t < 320 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
        window.clearTimeout(s.tapTimer);
        s.lastTap = null;
        if (zoomable) toggleZoom(e.clientX, e.clientY);
      } else {
        s.lastTap = { t: now, x: e.clientX, y: e.clientY };
        const onMedia = (e.target as HTMLElement).closest('video, audio, iframe, pre, button, a');
        window.clearTimeout(s.tapTimer);
        if (!onMedia) s.tapTimer = window.setTimeout(() => setChrome((c) => !c), 280);
      }
    }
    s.mode = null;
  };
  const toggleZoom = (cx: number, cy: number) => {
    const [px, py] = center(cx, cy);
    if (z.current.s > 1.01) setZoom(1, 0, 0, true);
    else zoomAt(2.5, px, py, true);
  };
  useEffect(() => () => window.clearTimeout(g.current.tapTimer), []);
  // Fokus auf die Bühne statt auf „Schließen“ (Pfeiltasten und Leertaste wirken sofort, kein Fokusring auf dem Knopf)
  useEffect(() => { const t = window.setTimeout(() => stage.current?.focus({ preventScroll: true })); return () => window.clearTimeout(t); }, []);

  // Trackpad/Mausrad: ⌘/Strg bzw. Zwei-Finger-Zoom am Trackpad zoomt, waagerecht wischen blättert
  const wheelAcc = useRef({ x: 0, t: 0 });
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (fileInfo(entry.name).kind !== 'image') return;
        e.preventDefault();
        const [px, py] = center(e.clientX, e.clientY);
        zoomAt(z.current.s * Math.exp(-e.deltaY * 0.01), px, py, false);
        return;
      }
      if (z.current.s > 1.01) {
        e.preventDefault();
        const [x, y] = clampPan(z.current.s, z.current.x - e.deltaX, z.current.y - e.deltaY);
        setZoom(z.current.s, x, y, false);
        return;
      }
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) * 1.2) {
        e.preventDefault();
        const a = wheelAcc.current;
        const now = performance.now();
        if (now - a.t > 450) a.x = 0;
        a.t = now;
        a.x += e.deltaX;
        if (a.x > 90) { a.x = -10_000; go(next, 1); }
        else if (a.x < -90) { a.x = 10_000; go(prev, -1); }
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // Tastatur
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) {
        if ((e.key === '+' || e.key === '=') && zoomable) { e.preventDefault(); zoomAt(z.current.s * 1.5, 0, 0, true); }
        else if (e.key === '-' && zoomable) { e.preventDefault(); zoomAt(z.current.s / 1.5, 0, 0, true); }
        else if (e.key === '0') { e.preventDefault(); setZoom(1, 0, 0, true); }
        return;
      }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(prev, -1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); go(next, 1); }
      else if (e.key === ' ' && t?.tagName !== 'VIDEO' && t?.tagName !== 'AUDIO' && t?.tagName !== 'BUTTON') { e.preventDefault(); onClose(); }
      else if (e.key === 'i') setShowInfo((v) => !v);
      else if (e.key === 's') setSlideshow((v) => !v);
      else if ((e.key === '+' || e.key === '=') && zoomable) zoomAt(z.current.s * 1.5, 0, 0, true);
      else if (e.key === '-' && zoomable) zoomAt(z.current.s / 1.5, 0, 0, true);
      else if (e.key === '0') setZoom(1, 0, 0, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const sub = siblings.length > 1 && index >= 0 ? `${index + 1} von ${siblings.length}` : formatBytes(entry.size);
  const immersive = !chrome;
  const thumb = thumbs?.peek(entry) ?? undefined;
  const dims = meta.w ? `${meta.w} × ${meta.h}` : thumb ? `${thumb.width} × ${thumb.height}` : undefined;
  const duration = meta.duration ?? thumb?.duration;
  const media = info.kind === 'image' || info.kind === 'video';
  // Filmstreifen: Nachbarn um die aktuelle Datei (wie in Fotos)
  const strip = media && siblings.length > 1 ? siblings.slice(Math.max(0, index - 24), index + 25) : [];
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => { stripRef.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }); }, [index]);

  // Öffnen als Zoom aus dem Vorschaubild (wie Fotos): Ein Doppelgänger des Bildes wächst vom Rasterplatz an seine Stelle.
  // Nur transform + clip-path (GPU), Beschnitt von „cover“ auf das volle Bild, ruhige kritisch gedämpfte Kurve.
  useLayoutEffect(() => {
    if (reduceMotion()) return;
    const dialog = shell.current?.closest('dialog');
    const src = document.querySelector<HTMLElement>(`.fm-item[data-key="${CSS.escape(keyOf(entry))}"] .fm-thumb`);
    const dst = shell.current?.querySelector<HTMLImageElement>('.ql-current img.ql-media');
    if (!dialog || !src || !dst) return;
    const a = src.getBoundingClientRect(), box = dst.getBoundingClientRect();
    // Das Bild steht per object-fit: contain in seiner Box – das sichtbare Rechteck aus den Pixelmaßen bestimmen
    const nw = dst.naturalWidth || box.width, nh = dst.naturalHeight || box.height;
    const f = Math.min(box.width / nw, box.height / nh);
    const b = { width: nw * f, height: nh * f, left: box.left + (box.width - nw * f) / 2, top: box.top + (box.height - nh * f) / 2 };
    if (!a.width || !b.width || a.bottom < 0 || a.top > window.innerHeight) return;
    const s = Math.max(a.width / b.width, a.height / b.height);
    const ix = Math.max(0, (b.width - a.width / s) / 2), iy = Math.max(0, (b.height - a.height / s) / 2);
    const ghost = document.createElement('img');
    ghost.src = dst.currentSrc || dst.src;
    ghost.className = 'ql-ghost';
    Object.assign(ghost.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px`, height: `${b.height}px` });
    dialog.appendChild(ghost);
    dst.style.visibility = 'hidden';
    const tx = a.left + a.width / 2 - (b.left + b.width / 2), ty = a.top + a.height / 2 - (b.top + b.height / 2);
    const anim = ghost.animate([
      { transform: `translate(${tx}px, ${ty}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${8 / s}px)` },
      { transform: 'none', clipPath: 'inset(0px 0px round 0px)' },
    ], { duration: 440, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
    const end = () => { ghost.remove(); dst.style.visibility = ''; };
    anim.onfinish = end; anim.oncancel = end;
    return () => { anim.cancel(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal onClose={onClose} kind="cover" label={entry.name} className={`ql${immersive ? ' ql-immersive' : ''}${showInfo ? ' ql-with-info' : ''}${media ? ' ql-media-kind' : ' ql-doc-kind'}`}>
      <div className="ql-shell" ref={shell}>
        <header className="ql-bar ql-top">
          <button className="ql-btn ql-close" onClick={onClose} aria-label="Schließen" title="Schließen (Esc)"><CloseIcon /></button>
          <div className="ql-title">
            <strong title={entry.name}>{entry.name}</strong>
            <small>{sub}</small>
          </div>
          <div className="ql-tools">
            <div className="ql-group ql-desk">
              <button className="ql-btn" disabled={!prev} onClick={() => go(prev, -1)} aria-label="Vorherige Datei" title="Vorherige (←)"><BackIcon /></button>
              <button className="ql-btn" disabled={!next} onClick={() => go(next, 1)} aria-label="Nächste Datei" title="Nächste (→)"><ChevronIcon /></button>
            </div>
            <div className="ql-group">
              <button className={`ql-btn${showInfo ? ' on' : ''}`} onClick={() => setShowInfo((v) => !v)} aria-label="Informationen" aria-pressed={showInfo} title="Informationen (I)"><InfoIcon /></button>
              <button className="ql-btn" onClick={() => onDownload(entry)} aria-label="Herunterladen" title="Entschlüsselt herunterladen"><DownloadIcon /></button>
            </div>
          </div>
        </header>

        <div
          className={`ql-stage ql-kind-${info.kind ?? 'none'}${zoomed ? ' zoomed' : ''}`}
          ref={stage}
          tabIndex={-1}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={(e) => { if (zoomable && !(e.target as HTMLElement).closest('video, pre, iframe, button')) toggleZoom(e.clientX, e.clientY); }}
        >
          <div className="ql-track" ref={track}>
            {prev && <Neighbor key={keyOf(prev)} entry={prev} pos={-1} thumbs={thumbs} images={images} />}
            <div className="ql-slide ql-current preview-body" key={keyOf(entry)}>
              <Current entry={entry} state={state} thumbs={thumbs} zoomRef={zoomEl} onDownload={() => onDownload(entry)}
                onMeta={(m) => setMeta((o) => ({ ...o, ...m }))}
                onEnded={() => { if (slideshow) { if (next) go(next, 1); else setSlideshow(false); } }} />
            </div>
            {next && <Neighbor key={keyOf(next)} entry={next} pos={1} thumbs={thumbs} images={images} />}
          </div>
          {prev && <button className="ql-side ql-side-prev" onClick={() => go(prev, -1)} aria-hidden="true" tabIndex={-1}><BackIcon /></button>}
          {next && <button className="ql-side ql-side-next" onClick={() => go(next, 1)} aria-hidden="true" tabIndex={-1}><ChevronIcon /></button>}
        </div>

        <footer className="ql-bar ql-bottom">
          {strip.length > 0 && (
            <div className="ql-strip" ref={stripRef} role="listbox" aria-label="Weitere Dateien">
              {strip.map((s) => {
                const t = thumbs?.peek(s);
                const on = keyOf(s) === keyOf(entry);
                return (
                  <button key={keyOf(s)} role="option" aria-selected={on} aria-label={s.name} className={`ql-strip-item${on ? ' on' : ''}`} onClick={() => { if (!on) onNavigate(s); }} tabIndex={-1}>
                    {t ? <img src={t.url} alt="" draggable={false} /> : <EntryVisual entry={s} store={thumbs} variant="strip" />}
                  </button>
                );
              })}
            </div>
          )}
          <div className="ql-actions">
            <div className="ql-pod ql-pod-round">
            <button className="ql-btn ql-mob" onClick={() => onDownload(entry)} aria-label="Sichern"><DownloadIcon /></button>
            </div>
            <div className="ql-pod">
            {media && siblings.length > 1 && <button className={`ql-btn${slideshow ? ' on' : ''}`} onClick={() => setSlideshow((v) => !v)} aria-label={slideshow ? 'Diashow anhalten' : 'Diashow'} aria-pressed={slideshow}>{slideshow ? <PauseIcon /> : <SlideshowIcon />}</button>}
            <button className={`ql-btn ql-mob${showInfo ? ' on' : ''}`} onClick={() => setShowInfo((v) => !v)} aria-label="Informationen" aria-pressed={showInfo}><InfoIcon /></button>
            </div>
            {onDelete && <div className="ql-pod ql-pod-round">
              <button className="ql-btn" onClick={() => onDelete(entry)} aria-label="Löschen"><TrashIcon /></button>
            </div>}
          </div>
        </footer>

        {slideshow && immersive && <button className="ql-slideshow-pill" onClick={() => { setSlideshow(false); setChrome(true); }}><PauseIcon /> Diashow anhalten</button>}

        {showInfo && (
          <aside className="ql-info" aria-label="Informationen">
            <div className="ql-info-head">
              <EntryVisual entry={entry} store={thumbs} variant="row" />
              <div><strong>{entry.name}</strong><small>{kindLabel(entry)} – {formatBytes(entry.size)}</small></div>
              <button className="ql-btn ql-info-close" onClick={() => setShowInfo(false)} aria-label="Informationen schließen"><CloseIcon /></button>
            </div>
            <dl>
              <Row k="Art" v={kindLabel(entry)} />
              <Row k="Größe" v={entry.size !== undefined ? `${formatBytes(entry.size)} (${entry.size.toLocaleString('de-DE')} Byte)` : undefined} />
              <Row k="Geändert" v={entry.modified ? formatDate(entry.modified) : undefined} />
              {dims && <Row k="Abmessungen" v={dims} />}
              {duration ? <Row k="Dauer" v={formatDuration(duration)} /> : null}
              {where && <Row k="Ort" v={where} />}
              <Row k="Schutz" v="Im Tresor verschlüsselt, hier lokal entschlüsselt" />
            </dl>
            <button className="btn ql-info-dl" onClick={() => onDownload(entry)}><DownloadIcon /> Entschlüsselt herunterladen</button>
          </aside>
        )}
      </div>
    </Modal>
  );
}

function Row({ k, v }: { k: string; v?: ReactNode }) {
  if (v === undefined || v === '') return null;
  return <><dt>{k}</dt><dd>{v}</dd></>;
}

/** Nachbarseite beim Wischen: scharfes Bild aus dem Zwischenspeicher, sonst das Vorschaubild. */
function Neighbor({ entry, pos, thumbs, images }: { entry: VaultEntry; pos: -1 | 1; thumbs: ThumbStore | null; images: ImageCache | null }) {
  const full = fileInfo(entry.name).kind === 'image' ? images?.peek(entry) : undefined;
  const thumb = thumbs?.peek(entry);
  return (
    <div className={`ql-slide ${pos < 0 ? 'ql-prev' : 'ql-next'}`} aria-hidden="true">
      {full ? <img className="ql-media" src={full.url} alt="" draggable={false} />
        : thumb ? <img className="ql-media ql-placeholder" src={thumb.url} alt="" draggable={false} />
        : <div className="ql-glyph"><EntryVisual entry={entry} store={thumbs} variant="large" /></div>}
    </div>
  );
}

function Current({ entry, state, thumbs, zoomRef, onDownload, onMeta, onEnded }: {
  entry: VaultEntry; state: FileState; thumbs: ThumbStore | null; zoomRef: React.RefObject<HTMLDivElement | null>;
  onDownload: () => void; onMeta: (m: { w?: number; h?: number; duration?: number }) => void; onEnded: () => void;
}) {
  const info = fileInfo(entry.name);
  const thumb = thumbs?.peek(entry);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => setLoaded(false), [state.phase === 'ready' ? state.url : '']);
  const progress = state.phase === 'loading' && entry.size ? Math.min(1, state.done / entry.size) : undefined;
  const R = 15, C = 2 * Math.PI * R;
  const spinner = (
    <div className="ql-loading" role="status" aria-label="Entschlüssele …">
      <svg viewBox="0 0 36 36" className={`ring${progress === undefined ? ' spin' : ''}`}>
        <circle cx="18" cy="18" r={R} className="ring-track" fill="none" strokeWidth="3" />
        <circle cx="18" cy="18" r={R} className="ring-bar" fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - (progress ?? 0.25))} />
      </svg>
      <small>{state.phase === 'loading' && state.done ? `Entschlüssele … ${formatBytes(state.done)}` : 'Entschlüssele …'}</small>
    </div>
  );

  if (state.phase === 'unsupported') {
    return (
      <div className="empty-state ql-note">
        <div className="ql-glyph"><EntryVisual entry={entry} store={thumbs} variant="large" /></div>
        <h3>{kindLabel(entry)}</h3>
        <p>{state.reason}</p>
        <button className="btn btn-primary" onClick={onDownload}><DownloadIcon /> Entschlüsselt herunterladen</button>
      </div>
    );
  }
  if (state.phase === 'error') return <div className="empty-state ql-note"><InfoIcon /><h3>Lässt sich nicht öffnen</h3><p className="alert-error">{state.message}</p></div>;

  if (info.kind === 'image' || info.kind === 'video') {
    const ready = state.phase === 'ready';
    return (
      <>
        {thumb && !(ready && loaded) && <img className="ql-media ql-placeholder blur" src={thumb.url} alt="" draggable={false} />}
        {!thumb && !ready && <div className="ql-glyph dim"><EntryVisual entry={entry} store={thumbs} variant="large" /></div>}
        {ready && info.kind === 'image' && (
          <div className="ql-zoom" ref={zoomRef}>
            <img
              className={`ql-media ql-full${loaded ? ' in' : ''}`}
              src={state.url}
              alt={entry.name}
              draggable={false}
              onLoad={(e) => { setLoaded(true); onMeta({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }); }}
            />
          </div>
        )}
        {ready && info.kind === 'video' && (
          <VideoPlayer
            key={state.url}
            src={state.url}
            onReady={() => setLoaded(true)}
            onMeta={(m) => onMeta({ w: m.w, h: m.h, duration: m.duration })}
            onEnded={onEnded}
          />
        )}
        {!ready && spinner}
      </>
    );
  }
  if (state.phase === 'loading') return spinner;
  if (info.kind === 'audio') {
    return (
      <div className="ql-audio">
        <div className="ql-glyph"><EntryVisual entry={entry} store={thumbs} variant="large" /></div>
        <strong>{entry.name}</strong>
        <audio src={state.url} controls autoPlay />
      </div>
    );
  }
  if (info.kind === 'pdf') return <iframe src={state.url} title={entry.name} />;
  return (
    <div className="ql-text">
      <pre>{state.text}</pre>
      {state.truncated && <p className="hint">Anzeige gekürzt – lade die Datei herunter, um sie vollständig zu sehen.</p>}
    </div>
  );
}
