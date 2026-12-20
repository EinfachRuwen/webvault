// Video mit eigener Steuerung im Stil von iOS/macOS: Glas-Kapsel mit Abspielen, ±10 s, Zeitleiste (ziehbar, mit Zeit),
// Ton, Bild-in-Bild und Vollbild. Blendet sich beim Abspielen aus, Tippen holt sie zurück. Tastatur: Leertaste/K, J/L, M, F.
import { type RefObject, useEffect, useRef, useState } from 'react';
import { BackwardIcon, ExpandIcon, ForwardIcon, MuteIcon, PauseIcon, PipIcon, PlayIcon, VolumeIcon } from './icons';
import { reportActivity } from './useBackClose';

export const clock = (sec: number) => {
  if (!Number.isFinite(sec)) return '0:00';
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
};

export function VideoPlayer({ src, className = '', autoPlay = true, onReady, onMeta, onError, videoRef, onEnded, loop = false }: {
  src: string;
  className?: string;
  autoPlay?: boolean;
  onReady?: () => void;
  onMeta?: (m: { w: number; h: number; duration: number }) => void;
  onError?: () => void;
  videoRef?: RefObject<HTMLVideoElement | null>;
  onEnded?: () => void;
  loop?: boolean;
}) {
  const own = useRef<HTMLVideoElement>(null);
  const video = videoRef ?? own;
  const bar = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [muted, setMuted] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [scrub, setScrub] = useState<number | null>(null);
  const [shown, setShown] = useState(true);
  const hideTimer = useRef(0);
  const resume = useRef(false);

  const poke = () => {
    setShown(true);
    window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => { if (!video.current?.paused) setShown(false); }, 2600);
  };
  useEffect(() => () => window.clearTimeout(hideTimer.current), []);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    let raf = 0;
    let last = 0;
    const tick = () => {
      setTime((t) => (Math.abs(t - v.currentTime) > 0.05 ? v.currentTime : t));
      if (v.buffered.length && v.duration) setBuffered(v.buffered.end(v.buffered.length - 1) / v.duration);
      if (!v.paused && performance.now() - last > 30_000) { last = performance.now(); reportActivity(); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [video, src]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
    poke();
  };
  const skip = (d: number) => {
    const v = video.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(v.duration, Math.max(0, v.currentTime + d));
    poke();
  };
  const ratioAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (x - r.left) / r.width));
  };
  const seek = (ratio: number) => {
    const v = video.current;
    if (!v || !duration) return;
    const t = ratio * duration;
    if (typeof v.fastSeek === 'function') v.fastSeek(t);
    else v.currentTime = t;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA'].includes(t.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') { e.preventDefault(); e.stopPropagation(); toggle(); }
      else if (k === 'j') skip(-10);
      else if (k === 'l') skip(10);
      else if (k === 'm') { const v = video.current; if (v) { v.muted = !v.muted; setMuted(v.muted); poke(); } }
      else if (k === 'f') { e.stopPropagation(); void (document.fullscreenElement ? document.exitFullscreen() : wrap.current?.requestFullscreen?.()); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const pct = duration ? ((scrub !== null ? scrub * duration : time) / duration) * 100 : 0;
  const canPip = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;
  return (
    <div ref={wrap} className={`vp${shown || !playing ? ' vp-shown' : ''}${scrub !== null ? ' vp-scrubbing' : ''} ${className}`} onPointerMove={(e) => { if (e.pointerType === 'mouse') poke(); }}>
      <video
        ref={video}
        className="ql-media ql-full ql-video vp-video"
        src={src}
        playsInline
        preload="auto"
        autoPlay={autoPlay}
        loop={loop}
        onClick={(e) => { e.stopPropagation(); if (!shown && playing) poke(); else toggle(); }}
        onPlay={() => { setPlaying(true); poke(); }}
        onPause={() => { setPlaying(false); setShown(true); }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onLoadedData={(e) => { setWaiting(false); e.currentTarget.classList.add('in'); onReady?.(); }}
        onLoadedMetadata={(e) => { const v = e.currentTarget; setDuration(Number.isFinite(v.duration) ? v.duration : 0); onMeta?.({ w: v.videoWidth, h: v.videoHeight, duration: v.duration }); }}
        onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
        onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
        onEnded={onEnded}
        onError={onError}
      />
      {waiting && <span className="vp-wait" aria-label="Lädt …"><span className="spinner lg"><i /><i /><i /><i /><i /><i /><i /><i /></span></span>}
      {!playing && !waiting && (
        <button className="vp-big" onClick={(e) => { e.stopPropagation(); toggle(); }} aria-label="Abspielen"><PlayIcon /></button>
      )}
      <div className="vp-bar" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <button className="vp-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Abspielen'}>{playing ? <PauseIcon /> : <PlayIcon />}</button>
        <button className="vp-btn vp-skip" onClick={() => skip(-10)} aria-label="10 Sekunden zurück"><BackwardIcon /></button>
        <span className="vp-time tabular">{clock(scrub !== null ? scrub * duration : time)}</span>
        <div
          ref={bar}
          className="vp-track"
          role="slider"
          tabIndex={0}
          aria-label="Videoposition"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(time)}
          aria-valuetext={`${clock(time)} von ${clock(duration)}`}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); skip(-5); } else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); skip(5); } }}
          onPointerDown={(e) => {
            const v = video.current;
            if (!v || !duration) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            resume.current = !v.paused;
            v.pause();
            const r = ratioAt(e.clientX);
            setScrub(r);
            seek(r);
          }}
          onPointerMove={(e) => { if (scrub === null) return; const r = ratioAt(e.clientX); setScrub(r); seek(r); }}
          onPointerUp={(e) => {
            if (scrub === null) return;
            const v = video.current;
            if (v) v.currentTime = ratioAt(e.clientX) * duration;
            setScrub(null);
            if (resume.current) void v?.play().catch(() => {});
            poke();
          }}
          onPointerCancel={() => setScrub(null)}
        >
          <span className="vp-rail"><span className="vp-buf" style={{ width: `${buffered * 100}%` }} /><span className="vp-fill" style={{ width: `${pct}%` }} /></span>
          <span className="vp-knob" style={{ left: `${pct}%` }} />
        </div>
        <span className="vp-time tabular vp-rest">-{clock(Math.max(0, duration - (scrub !== null ? scrub * duration : time)))}</span>
        <button className="vp-btn vp-skip" onClick={() => skip(10)} aria-label="10 Sekunden vor"><ForwardIcon /></button>
        <button className="vp-btn" onClick={() => { const v = video.current; if (v) { v.muted = !v.muted; setMuted(v.muted); } }} aria-label={muted ? 'Ton an' : 'Ton aus'}>{muted ? <MuteIcon /> : <VolumeIcon />}</button>
        {canPip && <button className="vp-btn vp-desk" onClick={() => { const v = video.current; void (document.pictureInPictureElement ? document.exitPictureInPicture() : v?.requestPictureInPicture?.())?.catch(() => {}); }} aria-label="Bild in Bild"><PipIcon /></button>}
        <button className="vp-btn" onClick={() => { const v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null; if (document.fullscreenElement) void document.exitFullscreen(); else if (wrap.current?.requestFullscreen) void wrap.current.requestFullscreen().catch(() => v?.webkitEnterFullscreen?.()); else v?.webkitEnterFullscreen?.(); }} aria-label="Vollbild"><ExpandIcon /></button>
      </div>
    </div>
  );
}
