import { type HTMLAttributes, type MutableRefObject, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../../vault/vault';
import { fileInfo, isHiddenName } from '../../ui/fileTypes';
import { formatBytes, formatDate, relativeDay } from '../format';
import { CheckIcon, ChevronIcon, MoreIcon, TrashIcon } from '../icons';
import { haptic, project, rubberband, SpringValue, VelocityTracker } from '../kit/spring';
import type { ImageCache } from '../media';
import { useFileContent } from '../media';
import type { ThumbStore } from '../thumbs';
import { EntryVisual, kindLabel, useVirtualRows, useWidth } from './Items';

export interface ViewRow { entry: VaultEntry; trail?: Crumb[] }
export type SortKey = 'name' | 'size' | 'modified' | 'kind';
export interface Layout { cols: number; rowH: number; list: HTMLElement | null; scroller: HTMLElement | null; colW?: number }
type ItemProps = HTMLAttributes<HTMLDivElement> & { className: string; 'data-key': string };

export interface ViewProps {
  rows: ViewRow[];
  store: ThumbStore | null;
  itemProps: (row: ViewRow, i: number) => ItemProps;
  scroller: RefObject<HTMLDivElement | null>;
  layout: MutableRefObject<Layout>;
  compact: boolean;
  selectMode: boolean;
  isSelected: (row: ViewRow) => boolean;
  onPath: (t: Crumb[]) => void;
  /** Vorangestellter Inhalt im Scrollbereich (z. B. großer Titel am Handy) */
  children?: ReactNode;
  /** Name samt Markierungen (Favorit, Tags) oder Eingabefeld beim Umbenennen */
  nameOf?: (row: ViewRow) => ReactNode;
  /** Handy, Listendarstellung: Wischaktionen */
  swipe?: SwipeActions;
}

export interface SwipeActions {
  onDelete?: (e: VaultEntry) => void;
  onMore: (e: VaultEntry, rect: DOMRect) => void;
}

const shortDate = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
const listDate = (ms?: number) => (ms === undefined ? '—' : formatDate(ms));
const pathOf = (t: Crumb[]) => ['Tresor', ...t.map((c) => c.name)].join(' / ');

function Check({ on }: { on: boolean }) {
  return <span className={`fm-check${on ? ' on' : ''}`} aria-hidden="true">{on && <CheckIcon />}</span>;
}

const plainName = (row: ViewRow) => <span className="name-text">{row.entry.name}</span>;

function PathButton({ row, onPath }: { row: ViewRow; onPath: (t: Crumb[]) => void }) {
  if (!row.trail) return null;
  return (
    <button className="path-btn" onClick={(e) => { e.stopPropagation(); onPath(row.trail!); }} onDoubleClick={(e) => e.stopPropagation()} title="Ordner öffnen">
      {pathOf(row.trail)}
    </button>
  );
}

// ---------------------------------------------------------------- Symbole (Raster)

export function IconsView({ rows, store, itemProps, scroller, layout, compact, selectMode, isSelected, onPath, iconSize, nameOf = plainName }: ViewProps & { iconSize: number }) {
  const list = useRef<HTMLDivElement>(null);
  const width = useWidth(list);
  const searching = rows.some((r) => r.trail);
  let cols: number, colW: number, visual: number, rowH: number;
  if (compact) {
    cols = Math.max(3, Math.floor(width / 116));
    colW = width / cols;
    visual = Math.round(colW - 22);
    rowH = visual + 72 + (searching ? 18 : 0);
  } else {
    cols = Math.max(1, Math.floor(width / Math.max(104, iconSize + 46)));
    colW = width / cols;
    visual = iconSize;
    rowH = iconSize + 58 + (searching ? 18 : 0);
  }
  const rowCount = Math.ceil(rows.length / cols);
  const { start, end } = useVirtualRows(scroller, list, rowCount, rowH);
  layout.current = { cols, rowH, list: list.current, scroller: scroller.current, colW };
  const items: ReactNode[] = [];
  for (let r = start; r < end; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const row = rows[i];
      if (!row) break;
      const p = itemProps(row, i);
      const sel = isSelected(row);
      const e = row.entry;
      items.push(
        <div {...p} key={p['data-key']} className={`${p.className} fm-tile`} style={{ transform: `translate3d(${c * colW}px, ${r * rowH}px, 0)`, width: colW, height: rowH }}>
          <div className="fm-tile-visual" style={{ height: visual, width: compact ? visual : Math.min(colW - 8, visual + 14) }}>
            <EntryVisual entry={e} store={store} variant="tile" />
            {selectMode && <Check on={sel} />}
          </div>
          <div className="fm-tile-name">{nameOf(row)}</div>
          {compact && (
            <div className="fm-tile-sub">
              {e.kind === 'directory' ? 'Ordner' : <>{e.modified !== undefined ? shortDate.format(e.modified) : ''}<br />{formatBytes(e.size)}</>}
            </div>
          )}
          <PathButton row={row} onPath={onPath} />
        </div>,
      );
    }
  }
  return (
    <div ref={list} className={`fm-items fm-icons${compact ? ' compact' : ''}`} role="listbox" aria-multiselectable="true" aria-label="Dateien" style={{ height: rowCount * rowH }}>
      {items}
    </div>
  );
}

// ---------------------------------------------------------------- Liste (Spalten Name, Datum, Größe, Art)

export function ListView({ rows, store, itemProps, scroller, layout, compact, selectMode, isSelected, onPath, sort, onSort, nameOf = plainName, swipe }: ViewProps & {
  sort: { key: SortKey; dir: 1 | -1 };
  onSort: (k: SortKey) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const searching = rows.some((r) => r.trail);
  const rowH = compact ? (searching ? 78 : 66) : searching ? 40 : 28;
  const { start, end } = useVirtualRows(scroller, list, rows.length, rowH, 8);
  layout.current = { cols: 1, rowH, list: list.current, scroller: scroller.current, colW: list.current?.clientWidth };
  const head = (k: SortKey, label: string, cls: string) => (
    <button role="columnheader" aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'} className={`fm-col ${cls}${sort.key === k ? ' sorted' : ''}`} onClick={() => onSort(k)}>
      <span>{label}</span>{sort.key === k && <span className="fm-sort-mark" aria-hidden="true">{sort.dir === 1 ? '⌃' : '⌄'}</span>}
    </button>
  );
  const items: ReactNode[] = [];
  for (let i = start; i < end; i++) {
    const row = rows[i];
    const p = itemProps(row, i);
    const e = row.entry;
    const cells = (
      <>
        {selectMode && <Check on={isSelected(row)} />}
        <div className="fm-cell fm-cell-name">
          <EntryVisual entry={e} store={store} variant="row" />
          <div className="fm-name-stack">
            <span className="fm-name-line">{nameOf(row)}</span>
            {compact && (
              <span className="fm-row-sub">
                {e.kind === 'directory' ? 'Ordner' : `${e.modified !== undefined ? `${relativeDay(e.modified)} – ` : ''}${formatBytes(e.size)}`}
              </span>
            )}
            <PathButton row={row} onPath={onPath} />
          </div>
        </div>
        {!compact && <div className="fm-cell fm-cell-date">{e.kind === 'file' ? listDate(e.modified) : '—'}</div>}
        {!compact && <div className="fm-cell fm-cell-size">{e.kind === 'file' ? formatBytes(e.size) : '—'}</div>}
        {!compact && <div className="fm-cell fm-cell-kind">{kindLabel(e)}</div>}
        {compact && e.kind === 'directory' && !selectMode && <ChevronIcon className="fm-disclosure" />}
      </>
    );
    items.push(
      <div {...p} key={p['data-key']} className={`${p.className} fm-row${i % 2 ? ' odd' : ''}`} style={{ transform: `translate3d(0, ${i * rowH}px, 0)`, height: rowH }}>
        {compact && swipe && !selectMode ? <SwipeRow entry={e} actions={swipe}>{cells}</SwipeRow> : cells}
      </div>,
    );
  }
  return (
    <div className={`fm-listview${compact ? ' compact' : ''}`}>
      {!compact && (
        <div className="fm-list-head" role="row">
          {head('name', 'Name', 'fm-cell-name')}
          {head('modified', 'Änderungsdatum', 'fm-cell-date')}
          {head('size', 'Größe', 'fm-cell-size')}
          {head('kind', 'Art', 'fm-cell-kind')}
        </div>
      )}
      <div ref={list} className="fm-items fm-list" role="listbox" aria-multiselectable="true" aria-label="Dateien" style={{ height: rows.length * rowH }}>
        {items}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Wischaktionen (Handy, Liste) wie in Mail/Dateien

const OPEN_AT = 148;
/**
 * Nach links wischen zeigt „Mehr“ und „Löschen“ (weit durchziehen löscht direkt). Die Zeile folgt dem Finger 1:1 und
 * federt mit der Geschwindigkeit des Wischens zurück bzw. ein.
 */
function SwipeRow({ entry, actions, children }: { entry: VaultEntry; actions: SwipeActions; children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const spring = useRef<SpringValue | null>(null);
  const g = useRef<{ id: number; x0: number; y0: number; base: number; vt: VelocityTracker; mode: null | 'h' | 'v' } | null>(null);
  const [open, setOpen] = useState(false);
  const swiped = useRef(false);
  const set = (x: number) => {
    const el = content.current;
    if (!el) return;
    el.style.transform = `translate3d(${x}px, 0, 0)`;
    host.current?.style.setProperty('--sx', String(x));
    host.current?.classList.toggle('swiping', x !== 0);
  };
  if (!spring.current) spring.current = new SpringValue(0, set);
  const close = () => { spring.current?.to(0, { response: 0.32, damping: 1 }); setOpen(false); };
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!host.current?.contains(e.target as Node)) close(); };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  });
  useEffect(() => () => spring.current?.stop(), []);
  return (
    <div
      ref={host}
      className={`swipe${open ? ' open' : ''}`}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse') return;
        g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, base: spring.current?.value ?? 0, vt: new VelocityTracker(), mode: null };
      }}
      onPointerMove={(e) => {
        const s = g.current;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
        if (!s.mode) {
          if (Math.hypot(dx, dy) < 10) return;
          s.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
          if (s.mode === 'v') { g.current = null; return; }
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }
        s.vt.add(e.clientX);
        let x = s.base + dx;
        const w = host.current?.clientWidth ?? 360;
        if (x > 0) x = 0; // nach rechts gibt es keine Aktion
        if (!actions.onDelete && x < -OPEN_AT / 2) x = -OPEN_AT / 2 - rubberband(-x - OPEN_AT / 2, w);
        spring.current?.set(x);
        host.current?.classList.toggle('commit-del', !!actions.onDelete && x < -w * 0.62);
      }}
      onPointerUp={(e) => {
        const s = g.current;
        g.current = null;
        if (!s || s.mode !== 'h') return;
        e.stopPropagation();
        swiped.current = true;
        window.setTimeout(() => { swiped.current = false; }, 400);
        const v = s.vt.get();
        const x = spring.current?.value ?? 0;
        const w = host.current?.clientWidth ?? 360;
        host.current?.classList.remove('commit-del');
        if (actions.onDelete && x < -w * 0.62) { haptic('medium'); spring.current?.to(0, { response: 0.3 }); setOpen(false); actions.onDelete(entry); return; }
        const end = x + project(v, 0.99);
        const target = end < -OPEN_AT / 2 ? -(actions.onDelete ? OPEN_AT : OPEN_AT / 2) : 0;
        setOpen(target !== 0);
        spring.current?.to(target, { response: 0.36, damping: target ? 0.86 : 1, velocity: v });
      }}
      onPointerCancel={() => { g.current = null; if (!open) close(); }}
      onClickCapture={(e) => { if (swiped.current || (open && !(e.target as HTMLElement).closest('.swipe-trail'))) { e.stopPropagation(); e.preventDefault(); if (!swiped.current) close(); } }}
    >
      <div className="swipe-trail" aria-hidden={!open}>
        <button type="button" className="swipe-more" tabIndex={-1} onClick={(e) => { e.stopPropagation(); close(); actions.onMore(entry, (e.currentTarget as HTMLElement).getBoundingClientRect()); }}><MoreIcon /><span>Mehr</span></button>
        {actions.onDelete && <button type="button" className="swipe-del" tabIndex={-1} onClick={(e) => { e.stopPropagation(); close(); actions.onDelete!(entry); }}><TrashIcon /><span>Löschen</span></button>}
      </div>
      <div ref={content} className="swipe-content">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------- Spalten (Miller-Spalten wie im Finder)

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
function sortedLevel(entries: VaultEntry[], showHidden: boolean) {
  return entries
    .filter((e) => showHidden || !isHiddenName(e.name))
    .sort((a, b) => (a.kind === 'directory' ? 0 : 1) - (b.kind === 'directory' ? 0 : 1) || collator.compare(a.name, b.name));
}

export function ColumnsView({ vault, trail, showHidden, rows, store, itemProps, layout, selectMode, isSelected, onNavigate, onReveal, selectedFile, reloadTick, nameOf = plainName }: ViewProps & {
  vault: Vault;
  trail: Crumb[];
  showHidden: boolean;
  onNavigate: (t: Crumb[]) => void;
  /** Datei in einer übergeordneten Spalte angeklickt: dorthin wechseln und sie auswählen */
  onReveal: (t: Crumb[], e: VaultEntry) => void;
  selectedFile: VaultEntry | null;
  reloadTick: number;
}) {
  const [levels, setLevels] = useState<(VaultEntry[] | null)[]>([]);
  const ids = useMemo(() => [vault.rootDirId, ...trail.map((c) => c.dirId)], [vault, trail]);
  useEffect(() => {
    let stale = false;
    const parents = ids.slice(0, -1);
    setLevels((old) => parents.map((_, i) => old[i] ?? null));
    parents.forEach((id, i) => {
      void vault.listDir(id, { stat: false }).then((l) => {
        if (!stale) setLevels((old) => { const n = [...old]; n[i] = sortedLevel(l.entries, showHidden); return n; });
      }).catch(() => {});
    });
    return () => { stale = true; };
  }, [vault, ids, showHidden, reloadTick]);
  const wrap = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLDivElement>(null);
  layout.current = { cols: 1, rowH: 26, list: current.current, scroller: current.current };
  useEffect(() => { wrap.current?.scrollTo({ left: wrap.current.scrollWidth, behavior: 'smooth' }); }, [trail.length, selectedFile]);
  return (
    <div className="fm-columns" ref={wrap}>
      {ids.slice(0, -1).map((_, level) => (
        <div className="fm-column" key={ids[level]} role="listbox" aria-label={level === 0 ? 'Tresor' : trail[level - 1].name}>
          {levels[level] === null || levels[level] === undefined ? <div className="fm-column-wait" /> : levels[level]!.map((e) => {
            const open = e.kind === 'directory' && e.dirId === ids[level + 1];
            return (
              <div
                key={e.storagePath.join('/')}
                role="option"
                aria-selected={open}
                className={`fm-item fm-crow${open ? ' path-open' : ''}`}
                onClick={() => {
                  const base = trail.slice(0, level);
                  if (e.kind === 'directory' && e.dirId !== undefined) onNavigate([...base, { dirId: e.dirId, name: e.name }]);
                  else onReveal(base, e);
                }}
              >
                <EntryVisual entry={e} store={store} variant="row" />
                <span className="name-text">{e.name}</span>
                {e.kind === 'directory' && <ChevronIcon className="fm-crow-chev" />}
              </div>
            );
          })}
        </div>
      ))}
      <div className="fm-column fm-column-current" ref={current}>
        <div className="fm-items" role="listbox" aria-multiselectable="true" aria-label="Dateien">
          {rows.slice(0, 5000).map((row, i) => {
            const p = itemProps(row, i);
            return (
              <div {...p} key={p['data-key']} className={`${p.className} fm-crow`}>
                {selectMode && <Check on={isSelected(row)} />}
                <EntryVisual entry={row.entry} store={store} variant="row" />
                <span className="fm-name-line">{nameOf(row)}</span>
                {row.entry.kind === 'directory' && <ChevronIcon className="fm-crow-chev" />}
              </div>
            );
          })}
        </div>
      </div>
      {selectedFile && (
        <div className="fm-column fm-column-preview">
          <div className="fm-colprev-visual"><EntryVisual entry={selectedFile} store={store} variant="large" /></div>
          <strong className="fm-colprev-name">{selectedFile.name}</strong>
          <small className="muted">{kindLabel(selectedFile)} – {formatBytes(selectedFile.size)}</small>
          <dl className="fm-colprev-info">
            <dt>Geändert</dt><dd>{listDate(selectedFile.modified)}</dd>
          </dl>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Galerie (große Vorschau + Filmstreifen)

export function GalleryView({ vault, rows, store, itemProps, layout, focus, images, onOpen }: ViewProps & {
  vault: Vault;
  focus: VaultEntry | null;
  images: ImageCache | null;
  onOpen: (e: VaultEntry) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  layout.current = { cols: 1, rowH: 0, list: strip.current, scroller: strip.current };
  const media = focus && focus.kind === 'file' && ['image', 'video'].includes(fileInfo(focus.name).kind ?? '') ? focus : null;
  const state = useFileContent(vault, media, images);
  const thumb = focus ? store?.peek(focus) : undefined;
  useEffect(() => {
    const el = strip.current?.querySelector('.selected');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [focus]);
  return (
    <div className="fm-gallery">
      <div className="fm-gallery-stage" onDoubleClick={() => focus && onOpen(focus)}>
        {!focus && <p className="muted">Keine Objekte</p>}
        {focus && media && state.phase === 'ready' && fileInfo(focus.name).kind === 'image' && <img key={state.url} src={state.url} alt={focus.name} className="fm-gallery-media in" draggable={false} />}
        {focus && media && state.phase === 'ready' && fileInfo(focus.name).kind === 'video' && <video key={state.url} src={state.url} controls playsInline className="fm-gallery-media in" />}
        {focus && media && state.phase !== 'ready' && thumb && <img src={thumb.url} alt="" className="fm-gallery-media blur" draggable={false} />}
        {focus && media && state.phase === 'loading' && <span className="fm-gallery-spin" aria-label="Entschlüssele …" />}
        {focus && !media && <div className="fm-gallery-glyph"><EntryVisual entry={focus} store={store} variant="large" /></div>}
        {focus && media && state.phase === 'error' && <p className="alert alert-error">{state.message}</p>}
        {focus && media && state.phase === 'unsupported' && <div className="fm-gallery-glyph"><EntryVisual entry={focus} store={store} variant="large" /><p className="muted">{state.reason}</p></div>}
      </div>
      {focus && (
        <div className="fm-gallery-caption">
          <strong>{focus.name}</strong>
          <span className="muted">{kindLabel(focus)}{focus.kind === 'file' ? ` – ${formatBytes(focus.size)} – ${listDate(focus.modified)}` : ''}</span>
        </div>
      )}
      <div className="fm-gallery-strip" ref={strip}>
        <div className="fm-items" role="listbox" aria-multiselectable="true" aria-label="Dateien">
          {rows.slice(0, 5000).map((row, i) => {
            const p = itemProps(row, i);
            return (
              <div {...p} key={p['data-key']} className={`${p.className} fm-strip-item`} title={row.entry.name}>
                <EntryVisual entry={row.entry} store={store} variant="strip" />
                <span className="name-text sr-only">{row.entry.name}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
