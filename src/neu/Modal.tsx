// Präsentation wie in iOS/macOS: Blätter (Sheets) mit Greifer, Rastpunkten und Wegziehen am Handy, zentrierte Fenster am
// Computer, Hinweise (Alerts) und Aktionsblätter. Alles auf Basis des nativen <dialog> (Fokus-Falle, Escape, Top-Layer)
// und unterbrechbarer Federn (kit/spring.ts). Bei „Bewegung reduzieren“ wird nur überblendet.
import { createContext, type FormEvent, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { project, reducedMotion, rubberband, SpringValue, VelocityTracker } from './kit/spring';

type Kind = 'sheet' | 'alert' | 'action' | 'cover';
type Detent = 'medium' | 'large';

const DismissContext = createContext<() => void>(() => {});
/** Innerhalb eines Blatts: animiert schließen (statt sofort zu verschwinden). */
export const useDismiss = () => useContext(DismissContext);

function useCompact() {
  const q = '(max-width: 640px)';
  const [c, setC] = useState(() => typeof matchMedia === 'function' && matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const f = () => setC(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return c;
}

/**
 * Modales Blatt. Am Handy kommt es von unten (Greifer, Rastpunkte `detents`, nach unten wegziehen schließt – mit
 * Schwung), am Computer erscheint es als Fenster in der Mitte. `kind="alert"` ist ein kurzer Hinweis mit Knöpfen.
 */
export function Modal({ onClose, children, wide, className, kind = 'sheet', detents = ['large'], label }: {
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  kind?: Kind;
  detents?: Detent[];
  label?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const compact = useCompact();
  const asSheet = kind === 'sheet' && compact;
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // y: Verschiebung des Blatts nach unten (px); p: Sichtbarkeit 0…1 (Fenster/Alert)
  const y = useRef<SpringValue | null>(null);
  const p = useRef<SpringValue | null>(null);
  const [detent, setDetent] = useState<Detent>(detents[0]);
  const heightOf = (d: Detent) => {
    const h = panel.current?.offsetHeight ?? window.innerHeight;
    return d === 'medium' ? Math.max(0, h - window.innerHeight * 0.52) : 0;
  };

  const apply = useCallback(() => {
    const el = panel.current;
    const d = ref.current;
    if (!el || !d) return;
    if (asSheet || kind === 'action') {
      const v = y.current?.value ?? 0;
      el.style.transform = `translate3d(0, ${v}px, 0)`;
      const h = el.offsetHeight || 1;
      d.style.setProperty('--sp', String(Math.max(0, Math.min(1, 1 - v / h))));
    } else {
      const v = p.current?.value ?? 1;
      el.style.opacity = String(Math.max(0, Math.min(1, v)));
      el.style.transform = kind === 'cover' ? 'none' : `scale(${kind === 'alert' ? 1.12 - 0.12 * v : 0.94 + 0.06 * v})`;
      d.style.setProperty('--sp', String(Math.max(0, Math.min(1, v))));
    }
  }, [asSheet, kind]);

  useLayoutEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    y.current = new SpringValue(window.innerHeight, apply);
    p.current = new SpringValue(0, apply);
    if (asSheet || kind === 'action') {
      y.current.set(panel.current?.offsetHeight ?? window.innerHeight);
      y.current.to(heightOf(detents[0]), { response: 0.42, damping: 1 });
    } else {
      p.current.set(0);
      p.current.to(1, { response: kind === 'alert' ? 0.28 : 0.34, damping: 1 });
    }
    return () => { y.current?.stop(); p.current?.stop(); d?.close(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asSheet, kind]);

  const dismiss = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    let finished = false;
    const done = () => { if (!finished) { finished = true; onCloseRef.current(); } };
    if (reducedMotion()) { done(); return; }
    // Sicherheitsnetz: Bleibt die Feder hängen (kein requestAnimationFrame, z. B. gedrosselter Tab), schließt das Blatt trotzdem
    window.setTimeout(done, 900);
    if (asSheet || kind === 'action') y.current?.to(panel.current?.offsetHeight ?? window.innerHeight, { response: 0.3, damping: 1 }, done);
    else p.current?.to(0, { response: 0.2, damping: 1 }, done);
  }, [asSheet, kind]);

  // ---- Ziehen am Blatt (Greifer, Kopf oder Inhalt ganz oben)
  const drag = useRef<{ id: number; y0: number; base: number; vt: VelocityTracker; active: boolean; scroller: HTMLElement | null } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!asSheet || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, button:not(.sheet-grabber), a, [data-no-drag]')) return;
    const scroller = t.closest<HTMLElement>('.sheet-scroll');
    drag.current = { id: e.pointerId, y0: e.clientY, base: y.current?.value ?? 0, vt: new VelocityTracker(), active: false, scroller };
    drag.current.vt.add(e.clientY);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dy = e.clientY - g.y0;
    g.vt.add(e.clientY);
    if (!g.active) {
      if (Math.abs(dy) < 8) return;
      // Inhalt scrollt, solange er nicht ganz oben ist bzw. nach oben gezogen wird (außer ein höherer Rastpunkt wartet)
      const canGrow = detent === 'medium' && detents.includes('large');
      if (g.scroller && (g.scroller.scrollTop > 0 || (dy < 0 && !canGrow))) { drag.current = null; return; }
      g.active = true;
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    e.preventDefault();
    let v = g.base + dy;
    const min = Math.min(...detents.map(heightOf));
    if (v < min) v = min - rubberband(min - v, window.innerHeight);
    y.current?.set(v);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const g = drag.current;
    drag.current = null;
    if (!g || !g.active || g.id !== e.pointerId) return;
    const vel = g.vt.get();
    const cur = y.current?.value ?? 0;
    const end = cur + project(vel);
    const h = panel.current?.offsetHeight ?? window.innerHeight;
    const targets = detents.map((d) => ({ d, at: heightOf(d) }));
    const lowest = Math.max(...targets.map((t) => t.at));
    if (end > lowest + (h - lowest) * 0.45 || (vel > 900 && cur > lowest - 20)) {
      closing.current = true;
      y.current?.to(h, { response: 0.32, damping: 1, velocity: vel }, () => onCloseRef.current());
      return;
    }
    const best = targets.reduce((a, b) => (Math.abs(b.at - end) < Math.abs(a.at - end) ? b : a));
    setDetent(best.d);
    y.current?.to(best.at, { response: 0.36, damping: 0.86, velocity: vel });
  };

  const cls = [
    'sheet',
    `sheet-${kind === 'sheet' ? (compact ? 'bottom' : 'window') : kind}`,
    wide ? 'sheet-wide' : '',
    className ?? '',
  ].join(' ');
  return (
    <dialog
      ref={ref}
      className={cls}
      aria-label={label}
      onCancel={(e) => { e.preventDefault(); dismiss(); }}
      onMouseDown={(e) => { if (e.target === ref.current && kind !== 'alert') dismiss(); }}
    >
      <div className="sheet-scrim" aria-hidden="true" onClick={() => kind !== 'alert' && dismiss()} />
      <div
        ref={panel}
        className="sheet-panel"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {asSheet && <div className="sheet-grabber" aria-hidden="true" />}
        <DismissContext.Provider value={dismiss}>{children}</DismissContext.Provider>
      </div>
    </dialog>
  );
}

/** Kopfzeile eines Blatts wie in iOS: links Abbrechen, Mitte Titel, rechts die Hauptaktion. */
export function SheetHeader({ title, onCancel, cancelLabel = 'Abbrechen', action, large }: {
  title: ReactNode; onCancel?: () => void; cancelLabel?: string; action?: ReactNode; large?: boolean;
}) {
  const dismiss = useDismiss();
  return (
    <header className={`sheet-head${large ? ' sheet-head-large' : ''}`}>
      <div className="sheet-head-side">{onCancel !== undefined || cancelLabel ? <button type="button" className="bar-btn" onClick={onCancel ?? dismiss}>{cancelLabel}</button> : null}</div>
      <h2 className="sheet-title">{title}</h2>
      <div className="sheet-head-side end">{action}</div>
    </header>
  );
}

export function PromptDialog({ title, label, initial = '', confirmLabel, onSubmit, onClose, message }: {
  title: string; label: string; initial?: string; confirmLabel: string; onSubmit: (value: string) => void; onClose: () => void; message?: ReactNode;
}) {
  const [value, setValue] = useState(initial);
  const invalid = value.trim() === '' || /[/\\]/.test(value) || value === '.' || value === '..';
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!invalid) onSubmit(value.trim());
  };
  return (
    <Modal onClose={onClose} kind="alert" label={title}>
      <form onSubmit={submit} className="alert-body">
        <div className="alert-text">
          <h2>{title}</h2>
          {message && <div className="alert-message">{message}</div>}
          <label className="alert-field">
            <span className="sr-only">{label}</span>
            <input
              autoFocus
              aria-label={label}
              value={value}
              placeholder={label}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(e) => setValue(e.target.value)}
              onFocus={(e) => {
                const dot = initial.lastIndexOf('.');
                e.target.setSelectionRange(0, dot > 0 ? dot : initial.length);
              }}
            />
          </label>
          {/[/\\]/.test(value) && <p className="alert-error">Namen dürfen kein „/“ oder „\“ enthalten.</p>}
        </div>
        <div className="alert-actions">
          <button type="button" className="alert-btn" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="alert-btn strong" disabled={invalid}>{confirmLabel}</button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Bestätigung. Destruktiv (`danger`) am Handy als Aktionsblatt von unten (wie „Löschen“ in Fotos/Dateien),
 * sonst als Hinweis in der Mitte. „Abbrechen“ ist immer da und hat den Fokus.
 */
export function ConfirmDialog({ title, message, confirmLabel, danger, onConfirm, onClose }: {
  title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const compact = useCompact();
  if (danger && compact) {
    return (
      <Modal onClose={onClose} kind="action" label={title}>
        <div className="action-group">
          <div className="action-head">
            <strong>{title}</strong>
            <div className="action-message">{message}</div>
          </div>
          <button className="action-btn danger" onClick={onConfirm}>{confirmLabel}</button>
        </div>
        <div className="action-group">
          <button className="action-btn strong" onClick={onClose} autoFocus>Abbrechen</button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal onClose={onClose} kind="alert" label={title}>
      <div className="alert-body">
        <div className="alert-text">
          <h2>{title}</h2>
          <div className="alert-message">{message}</div>
        </div>
        <div className="alert-actions">
          <button className="alert-btn" onClick={onClose} autoFocus>Abbrechen</button>
          <button className={`alert-btn ${danger ? 'danger' : 'strong'}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </Modal>
  );
}
