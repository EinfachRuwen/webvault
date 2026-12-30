import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../vault/vault';
import { isStaged } from '../storage/staged';
import { errorMessage, formatBytes, formatDate } from '../ui/format';
import { ChevronIcon, CloseIcon, DownloadIcon, FileIcon, FolderIcon, ImageIcon, PieIcon, TrashIcon, VideoIcon } from '../ui/icons';
import { ConfirmDialog } from '../ui/Modal';
import {
  byCategory, type Category, CATEGORIES, categoryOf, type DirNode, type FileRef,
  largest, removeAll, removeFromTree, scanTree,
} from './scan';
import { relevantFiles, sameSize, spare } from './cleanup';
import { CleanupView, newCleanupMemo } from './CleanupView';
import { displayable } from '../media/heic';
import { fileInfo, isHeicName } from '../ui/fileTypes';
import { ThumbStore, thumbable, useThumb } from '../neu/thumbs';
import { useBackClose } from '../ui/useBackClose';

type Tab = 'tree' | 'bigdirs' | 'largest';

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0.5, (part / whole) * 100) : 0);
const pathOf = (trail: Crumb[], root: string) => [root, ...trail.map((c) => c.name)].join(' › ');

function Picture({ entry, store }: { entry: VaultEntry; store: ThumbStore | null }) {
  const [ref, thumb] = useThumb(store, entry);
  const kind = fileInfo(entry.name).kind;
  const Glyph = kind === 'image' ? ImageIcon : kind === 'video' ? VideoIcon : FileIcon;
  return <span ref={ref} className="sp-pic">{thumb ? <img src={thumb.url} alt="" draggable={false} /> : <Glyph />}</span>;
}

export function SpaceScreen({ vault, start, onClose, onReveal, onDownload }: {
  vault: Vault;
  /** Startordner (Pfad ab Tresor-Root) */
  start: Crumb[];
  /** `changed`: es wurde etwas gelöscht */
  onClose: (changed: boolean) => void;
  onReveal: (trail: Crumb[], changed: boolean) => void;
  onDownload: (entries: VaultEntry[]) => void;
}) {
  const canDelete = vault.writable && !isStaged(vault.storage);
  const rootName = vault.storage.name;
  const [root, setRoot] = useState<DirNode | null>(null);
  const [progress, setProgress] = useState({ files: 0, bytes: 0 });
  const [error, setError] = useState<string>();
  const [rescan, setRescan] = useState(0);
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>('tree');
  /** Aufgeklappte Ordner im Baum (dirId) */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<Category | undefined>();
  const [cleanup, setCleanup] = useState(false);
  const memo = useRef(newCleanupMemo());
  const [thumbs, setThumbs] = useState<ThumbStore | null>(null);
  useEffect(() => { const t = new ThumbStore(vault); setThumbs(t); return () => t.dispose(); }, [vault]);
  const [confirm, setConfirm] = useState<{ entry: VaultEntry; label: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  // Zurück schließt erst „Aufräumen“, dann die Speicheransicht
  useBackClose(() => { if (cleanup) { setCleanup(false); return true; } onClose(changed); });

  useEffect(() => {
    const ac = new AbortController();
    setRoot(null);
    setError(undefined);
    setExpanded(new Set());
    scanTree(vault, start, { signal: ac.signal, onProgress: (files, bytes) => setProgress({ files, bytes }) }).then(
      (r) => {
        if (ac.signal.aborted) return;
        // Wie TreeSize: Wurzel und der jeweils größte Unterordner zwei Ebenen tief aufgeklappt
        const open = new Set([r.dirId]);
        let n: DirNode | undefined = r;
        for (let i = 0; i < 2 && n; i++) { n = [...n.dirs].sort((a, b) => b.size - a.size)[0]; if (n) open.add(n.dirId); }
        setRoot(r);
        setExpanded(open);
      },
      (e) => { if (!ac.signal.aborted) setError(errorMessage(e)); },
    );
    return () => ac.abort();
  }, [vault, start, rescan]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirm && !cleanup) onClose(changed); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, cleanup, changed, onClose]);

  const files = useMemo(() => (root ? relevantFiles(root) : []), [root, root?.fileCount, root?.size]);
  const cats = useMemo(() => byCategory(files), [files]);
  const candidates = useMemo(() => sameSize(files), [files]);
  const maybeSpare = candidates.reduce((s, g) => s + spare(g), 0);
  const allDirs = useMemo(() => {
    const out: DirNode[] = [];
    const walk = (n: DirNode) => { for (const d of n.dirs) { out.push(d); walk(d); } };
    if (root) walk(root);
    return out.sort((a, b) => b.size - a.size);
  }, [root, root?.size, root?.dirCount]);
  const toggle = (id: string) => setExpanded((e) => { const n = new Set(e); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const showInTree = (d: DirNode) => {
    setExpanded((e) => new Set([...e, ...(root ? [root.dirId] : []), ...d.trail.slice(start.length).map((c) => c.dirId)]));
    setTab('tree');
  };

  /** Baum als flache Zeilenliste: nur aufgeklappte Äste, größte zuerst, lose Dateien als eigene Zeile. */
  const treeRows = useMemo(() => {
    const rows: ({ kind: 'dir'; node: DirNode; depth: number; parent: number } | { kind: 'files'; node: DirNode; depth: number; size: number })[] = [];
    const walk = (n: DirNode, depth: number) => {
      for (const d of [...n.dirs].sort((a, b) => b.size - a.size)) {
        rows.push({ kind: 'dir', node: d, depth, parent: n.size });
        if (expanded.has(d.dirId)) walk(d, depth + 1);
      }
      if (n.files.length > 0 && n.dirs.length > 0) rows.push({ kind: 'files', node: n, depth, size: n.files.reduce((s, f) => s + (f.size ?? 0), 0) });
    };
    if (root) walk(root, 0);
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, root?.size, root?.dirCount, expanded]);

  const Visual = useMemo(() => function CleanupVisual({ entry }: { entry: VaultEntry }) { return <Picture entry={entry} store={thumbs} />; }, [thumbs]);
  const thumb = useCallback((e: VaultEntry, signal: AbortSignal) => thumbs?.get(e, signal) ?? Promise.resolve(null), [thumbs]);
  const picture = useCallback(async (e: VaultEntry, signal: AbortSignal) => (await displayable(await vault.readFile(e, { signal, type: fileInfo(e.name).mime }), isHeicName(e.name))).blob, [vault]);
  const afterCleanup = (gone: VaultEntry[]) => {
    if (!root || !gone.length) return;
    removeAll(root, gone);
    for (const e of gone) thumbs?.forget(e);
    setChanged(true);
    setVersion((v) => v + 1);
  };

  const doDelete = async (entry: VaultEntry) => {
    setConfirm(null);
    setBusy(true);
    try {
      await vault.deleteEntry(entry);
      if (root) removeFromTree(root, entry);
      setChanged(true);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const deletable = (e: VaultEntry) => canDelete && e.removable !== false;

  const fileRow = (f: FileRef, extra?: ReactNode) => (
    <li key={f.entry.storagePath.join('/')} className="sp-row">
      <span className={`sp-dot cat-${categoryOf(f.entry.name)}`} aria-hidden="true" />
      <div className="sp-main">
        <strong title={f.entry.name}>{f.entry.name}</strong>
        <small>{pathOf(f.trail, rootName)} · {formatDate(f.entry.modified)}</small>
      </div>
      <span className="sp-size">{formatBytes(f.entry.size)}</span>
      <div className="sp-actions">
        {extra}
        <button className="icon-btn" title="Im Ordner zeigen" aria-label={`${f.entry.name} im Ordner zeigen`} onClick={() => onReveal(f.trail, changed)}><FolderIcon /></button>
        <button className="icon-btn" title="Herunterladen" aria-label={`${f.entry.name} herunterladen`} onClick={() => onDownload([f.entry])}><DownloadIcon /></button>
        {deletable(f.entry) && (
          <button className="icon-btn danger" title="Löschen" aria-label={`${f.entry.name} löschen`} disabled={busy} onClick={() => setConfirm({ entry: f.entry, label: `„${f.entry.name}“ (${formatBytes(f.entry.size)})` })}><TrashIcon /></button>
        )}
      </div>
    </li>
  );

  return (
    <div className="space" role="dialog" aria-modal="true" aria-label="Speicherplatz">
      <header className="sp-head">
        <h2><PieIcon /> Speicherplatz</h2>
        <span className="sp-scope" title={pathOf(start, rootName)}>{pathOf(start, rootName)}</span>
        <button className="btn" onClick={() => setRescan((n) => n + 1)} disabled={!root}>Neu einlesen</button>
        <button className="icon-btn" onClick={() => onClose(changed)} aria-label="Speicherplatz schließen" title="Schließen (Esc)"><CloseIcon /></button>
      </header>

      {error && <p className="alert alert-error" role="alert">{error} <button className="link-btn" onClick={() => setError(undefined)}>OK</button></p>}

      {!root && !error && (
        <div className="sp-scan">
          <div className="sp-spinner" />
          <p>Lese Ordner … <strong>{progress.files.toLocaleString('de')}</strong> Dateien, {formatBytes(progress.bytes)}</p>
          <small className="muted">Es werden nur Größen gelesen, nichts entschlüsselt.</small>
        </div>
      )}

      {root && (
        <>
          <section className="sp-summary">
            <div className="sp-total">
              <span className="sp-big">{formatBytes(root.size)}</span>
              <span className="muted">{root.fileCount.toLocaleString('de')} Dateien in {root.dirCount.toLocaleString('de')} Ordnern</span>
            </div>
            <div className="sp-bar" role="img" aria-label="Verteilung nach Dateityp">
              {CATEGORIES.filter((c) => cats.get(c.id)?.bytes).map((c) => (
                <span key={c.id} className={`cat-${c.id}`} style={{ width: `${pct(cats.get(c.id)!.bytes, root.size)}%` }} title={`${c.label}: ${formatBytes(cats.get(c.id)!.bytes)}`} />
              ))}
            </div>
            <div className="sp-legend">
              {CATEGORIES.filter((c) => cats.get(c.id)?.count).map((c) => (
                <button key={c.id} className={`sp-chip ${category === c.id ? 'on' : ''}`} onClick={() => { setCategory(category === c.id ? undefined : c.id); setTab('largest'); }}>
                  <span className={`sp-dot cat-${c.id}`} /> {c.label} <b>{formatBytes(cats.get(c.id)!.bytes)}</b> <small>{cats.get(c.id)!.count}</small>
                </button>
              ))}
            </div>
          </section>

          <button className="sp-clean" onClick={() => setCleanup(true)}>
            <span>
              <strong>Aufräumen</strong>
              <small>Doppelte Dateien, ähnliche Fotos, leere Ordner und Überbleibsel finden{maybeSpare > 0 ? <>. Bis zu <b>{formatBytes(maybeSpare)}</b> könnten doppelt sein.</> : '.'}</small>
            </span>
            <ChevronIcon />
          </button>

          <nav className="sp-tabs" role="tablist">
            {([['tree', 'Ordnerbaum'], ['bigdirs', 'Größte Ordner'], ['largest', 'Größte Dateien']] as [Tab, string][]).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
            ))}
          </nav>

          <div className="sp-body">
            {tab === 'tree' && (
              <>
                <div className="sp-crumbs">
                  <span className="muted">Ordner nach Größe · Klick klappt auf und zu</span>
                  <button className="link-btn sp-open" onClick={() => setExpanded(new Set(allDirs.map((d) => d.dirId)))}>Alle aufklappen</button>
                  <button className="link-btn" onClick={() => setExpanded(new Set())}>Alle zuklappen</button>
                </div>
                {treeRows.length === 0 ? <p className="hint">Hier gibt es keine Unterordner.</p> : (
                  <ul className="sp-tree" role="tree">
                    <li className="sp-node sp-node-files sp-tree-head" aria-hidden="true">
                      <span className="sp-node-btn">
                        <span />
                        <span />
                        <span className="sp-node-name">Ordner</span>
                        <span className="sp-node-bar-label">Anteil</span>
                        <span className="sp-node-pct">%</span>
                        <span className="sp-node-count">Dateien</span>
                        <span className="sp-size">Größe</span>
                      </span>
                      <span className="sp-node-spacer" />
                    </li>
                    {treeRows.map((r) => r.kind === 'dir' ? (
                      <li key={r.node.dirId} role="treeitem" aria-expanded={r.node.dirs.length ? expanded.has(r.node.dirId) : undefined} className="sp-node" style={{ paddingLeft: `${r.depth * 1.15}rem` }}>
                        <button className="sp-node-btn" onClick={() => r.node.dirs.length && toggle(r.node.dirId)} title={pathOf(r.node.trail, rootName)}>
                          <span className={`sp-caret ${r.node.dirs.length ? '' : 'none'} ${expanded.has(r.node.dirId) ? 'open' : ''}`} aria-hidden="true">▸</span>
                          <FolderIcon className="entry-icon folder" />
                          <span className="sp-node-name">{r.node.name}</span>
                          <span className="sp-meter sp-node-meter" title={`${Math.round((r.node.size / (r.parent || 1)) * 100)} % des Elternordners`}><span style={{ width: `${pct(r.node.size, r.parent)}%` }} /></span>
                          <span className="sp-node-pct">{r.parent ? `${Math.round((r.node.size / r.parent) * 100)} %` : ''}</span>
                          <span className="sp-node-count" title="Dateien (mit Unterordnern)">{r.node.fileCount.toLocaleString('de')}</span>
                          <span className="sp-size">{formatBytes(r.node.size)}</span>
                        </button>
                        <button className="icon-btn" title="Im Tresor öffnen" aria-label={`${r.node.name} im Tresor öffnen`} onClick={() => onReveal(r.node.trail, changed)}><FolderIcon /></button>
                      </li>
                    ) : (
                      <li key={`${r.node.dirId}:files`} className="sp-node sp-node-files" style={{ paddingLeft: `${r.depth * 1.15}rem` }}>
                        <span className="sp-node-btn">
                          <span className="sp-caret none" aria-hidden="true">▸</span>
                          <span />
                          <span className="sp-node-name muted">{r.node.files.length} {r.node.files.length === 1 ? 'Datei' : 'Dateien'} direkt hier</span>
                          <span className="sp-meter sp-node-meter"><span style={{ width: `${pct(r.size, r.node.size)}%` }} /></span>
                          <span className="sp-node-pct">{r.node.size ? `${Math.round((r.size / r.node.size) * 100)} %` : ''}</span>
                          <span className="sp-node-count">{r.node.files.length}</span>
                          <span className="sp-size">{formatBytes(r.size)}</span>
                        </span>
                        <span className="sp-node-spacer" />
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}

            {tab === 'bigdirs' && (
              <ul className="sp-list">
                {allDirs.slice(0, 50).map((d) => (
                  <li key={d.dirId} className="sp-row">
                    <FolderIcon className="entry-icon folder" />
                    <div className="sp-main">
                      <strong>{d.name}</strong>
                      <small>{pathOf(d.trail.slice(0, -1), rootName)} · {d.fileCount.toLocaleString('de')} Dateien</small>
                      <span className="sp-meter"><span style={{ width: `${pct(d.size, root.size)}%` }} /></span>
                    </div>
                    <span className="sp-size">{formatBytes(d.size)}<small>{root.size ? `${Math.round((d.size / root.size) * 100)} %` : ''}</small></span>
                    <div className="sp-actions">
                      <button className="icon-btn" title="Im Baum zeigen" aria-label={`${d.name} im Baum zeigen`} onClick={() => showInTree(d)}><PieIcon /></button>
                      <button className="icon-btn" title="Im Tresor öffnen" aria-label={`${d.name} im Tresor öffnen`} onClick={() => onReveal(d.trail, changed)}><FolderIcon /></button>
                    </div>
                  </li>
                ))}
                {allDirs.length === 0 && <p className="hint">Keine Unterordner.</p>}
              </ul>
            )}

            {tab === 'largest' && (
              <>
                {category && <p className="hint">Gefiltert: {CATEGORIES.find((c) => c.id === category)?.label} · <button className="link-btn" onClick={() => setCategory(undefined)}>alle zeigen</button></p>}
                <ul className="sp-list">{largest(files, 100, category).map((f) => fileRow(f))}</ul>
              </>
            )}
          </div>
          {!canDelete && <p className="hint sp-foot">Löschen geht hier nur in Chrome, Edge oder Opera am Computer mit Schreibzugriff.</p>}
        </>
      )}

      {cleanup && root && (
        <CleanupView
          vault={vault} root={root} version={version} rootName={rootName} canDelete={canDelete} cloud={false} memo={memo.current}
          Visual={Visual} Confirm={ConfirmDialog} thumbKind={thumbable} thumb={thumb} picture={picture} trash={null}
          onReveal={(t) => onReveal(t, changed)} onRemoved={afterCleanup} onRestored={() => undefined} onClose={() => setCleanup(false)}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title="Endgültig löschen?"
          danger
          confirmLabel="Löschen"
          message={<p>{confirm.label} wird aus dem Tresor gelöscht. Das lässt sich nicht rückgängig machen.</p>}
          onConfirm={() => void doDelete(confirm.entry)}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
