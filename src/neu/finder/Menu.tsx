import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon } from '../icons';
import { reducedMotion, SpringValue } from '../kit/spring';

export interface MenuItem {
  label: string;
  /** zweite Zeile (iOS: kleiner, grau) */
  sub?: string;
  icon?: ReactNode;
  shortcut?: string;
  onSelect?: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Häkchen-Eintrag (z. B. Darstellung, Sortierung) */
  checked?: boolean;
}
/** Waagerechte Reihe großer Knöpfe oben im Menü (iOS: Kopieren – Teilen – Löschen) */
export interface MenuTiles { tiles: MenuItem[] }
export type MenuEntry = MenuItem | MenuTiles | 'sep' | 'gap' | { header: string } | null | false | undefined | 0 | '';

const isItem = (e: MenuEntry): e is MenuItem => !!e && typeof e === 'object' && 'label' in e;

/**
 * Aufklapp- bzw. Kontextmenü im Stil von iOS 26/macOS Tahoe: Glas-Material, wächst per Feder aus dem Auslöser,
 * Tastatur (↑/↓/Pos1/Ende/Enter/Esc), schließt bei Klick daneben, Scrollen oder Größenänderung.
 * Mit `preview` (Handy, langes Drücken): Hintergrund wird unscharf, das Objekt hebt sich als Vorschau ab, das Menü darunter.
 */
export function Menu({ x, y, items, onClose, label, align = 'start', preview, anchor, previewAspect = 1 }: {
  x: number;
  y: number;
  items: MenuEntry[];
  onClose: () => void;
  label: string;
  /** 'end': rechte Kante des Menüs an x ausrichten (für Knöpfe am rechten Rand) */
  align?: 'start' | 'end';
  preview?: ReactNode;
  anchor?: DOMRect;
  previewAspect?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; origin: string; pv?: { left: number; top: number; w: number; h: number } } | null>(null);
  const anim = useRef<SpringValue | null>(null);
  const closing = useRef(false);
  /** Nach langem Drücken: Das Loslassen des Fingers darf keinen Eintrag auslösen – erst ein neuer Tipp. */
  const armed = useRef(!preview);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    if (preview && anchor) {
      // Vorschau so groß wie sinnvoll, Menü darunter (oder darüber, wenn unten kein Platz ist)
      const w = Math.min(vw - 48, 300, Math.max(anchor.width * 1.6, 200));
      const h = Math.min(w / previewAspect, vh * 0.42);
      const pw = h * previewAspect < w ? h * previewAspect : w;
      const left = Math.min(Math.max(16, anchor.left + anchor.width / 2 - pw / 2), vw - 16 - pw);
      const safeTop = 16 + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 0);
      let top = Math.max(safeTop + 24, anchor.top + anchor.height / 2 - h / 2);
      if (top + h + 12 + r.height > vh - m) top = Math.max(safeTop + 24, vh - m - r.height - 12 - h);
      const menuTop = Math.min(vh - m - r.height, top + h + 12);
      const menuLeft = anchor.left + anchor.width / 2 > vw / 2 ? Math.min(vw - m - r.width, left + pw - r.width) : Math.max(m, left);
      setPos({ left: Math.min(Math.max(m, menuLeft), vw - m - r.width), top: menuTop, origin: 'top center', pv: { left, top, w: pw, h } });
    } else {
      let left = align === 'end' ? x - r.width : x;
      let top = y;
      let up = false;
      if (top + r.height > vh - m) { top = Math.max(m, y - r.height - 8); up = true; }
      if (top + r.height > vh - m) top = Math.max(m, vh - m - r.height);
      left = Math.min(Math.max(m, left), vw - m - r.width);
      setPos({ left, top, origin: `${up ? 'bottom' : 'top'} ${align === 'end' ? 'right' : 'left'}` });
    }
    if (!preview) el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    // Feder: wächst aus dem Auslöser
    anim.current = new SpringValue(0, (v) => {
      if (ref.current) { ref.current.style.opacity = String(Math.min(1, v * 1.6)); ref.current.style.transform = `scale(${0.55 + 0.45 * v})`; }
      if (prevRef.current) prevRef.current.style.transform = `scale(${0.94 + 0.06 * v})`;
      const layer = ref.current?.parentElement;
      if (layer?.classList.contains('ctx-layer')) layer.style.opacity = String(Math.min(1, v * 1.4));
    });
    anim.current.to(1, { response: 0.32, damping: 0.82 });
    return () => anim.current?.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [x, y, align]);

  const close = (then?: () => void) => {
    if (then && !armed.current) return;
    if (closing.current) return;
    closing.current = true;
    const finish = () => { onClose(); then?.(); };
    if (reducedMotion() || !anim.current) { finish(); return; }
    // Aktion sofort auslösen, Menü schrumpft noch kurz weg (fühlt sich schneller an)
    if (then) { onClose(); then(); return; }
    anim.current.to(0, { response: 0.18, damping: 1 }, finish);
  };

  useEffect(() => {
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.ctx-preview')) close(); };
    const onResize = () => close();
    const t = window.setTimeout(() => {
      window.addEventListener('pointerdown', outside, true);
      window.addEventListener('wheel', outside, { capture: true, passive: true });
    });
    window.addEventListener('resize', onResize);
    window.addEventListener('blur', onResize);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('blur', onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); buttons[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); buttons[buttons.length - 1]?.focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); close(); }
  };

  const list = items.filter((it): it is Exclude<MenuEntry, null | false | undefined | 0 | ''> => !!it);
  // keine doppelten oder randständigen Trennlinien
  const clean = list.filter((it, i) => (it !== 'sep' && it !== 'gap') || (i > 0 && i < list.length - 1 && list[i - 1] !== 'sep' && list[i - 1] !== 'gap'));
  const hasChecks = clean.some((it) => isItem(it) && it.checked !== undefined);

  const menu = (
    <div
      ref={ref}
      className="menu"
      role="menu"
      aria-label={label}
      style={pos ? { left: pos.left, top: pos.top, ['--origin' as string]: pos.origin, opacity: 0 } : { left: x, top: y, visibility: 'hidden' }}
      onKeyDown={(e) => { armed.current = true; onKey(e); }}
      onPointerDown={() => { armed.current = true; }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {clean.map((it, i) => {
        if (it === 'sep') return <div key={i} className="menu-sep" role="separator" />;
        if (it === 'gap') return <div key={i} className="menu-sep thick" role="separator" />;
        if ('header' in it) return <div key={i} className="menu-header">{it.header}</div>;
        if ('tiles' in it) {
          return (
            <div key={i} className="menu-row">
              {it.tiles.map((t) => (
                <button key={t.label} type="button" role="menuitem" className={`menu-tile${t.danger ? ' danger' : ''}`} disabled={t.disabled} aria-label={t.label} onClick={() => close(t.onSelect)}>
                  {t.icon}<span>{t.label}</span>
                </button>
              ))}
            </div>
          );
        }
        return (
          <button
            key={i}
            type="button"
            role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={it.checked}
            aria-label={it.label}
            className={`menu-item${it.danger ? ' danger' : ''}`}
            disabled={it.disabled}
            onClick={() => close(it.onSelect)}
          >
            {hasChecks && <span className="menu-check">{it.checked ? <CheckIcon /> : null}</span>}
            <span className="menu-label">{it.label}{it.sub && <span className="menu-sub">{it.sub}</span>}</span>
            {it.shortcut && <kbd>{it.shortcut}</kbd>}
            {it.icon && <span className="menu-icon">{it.icon}</span>}
          </button>
        );
      })}
    </div>
  );

  if (preview && anchor) {
    return createPortal(
      <div className="ctx-layer" style={{ opacity: 0 }} onContextMenu={(e) => e.preventDefault()}>
        <div className="ctx-backdrop" onClick={() => close()} />
        {pos?.pv && (
          <div ref={prevRef} className="ctx-preview" style={{ left: pos.pv.left, top: pos.pv.top, width: pos.pv.w, height: pos.pv.h }}>
            {preview}
          </div>
        )}
        {menu}
      </div>,
      document.body,
    );
  }
  return createPortal(menu, document.body);
}
