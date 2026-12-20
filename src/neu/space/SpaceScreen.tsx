import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../../vault/vault';
import { isStaged } from '../../storage/staged';
import { errorMessage, formatBytes, formatDate } from '../format';
import { ArchiveIcon, AudioIcon, CheckIcon, ChevronIcon, DocIcon, DownloadIcon, DuplicateIcon, EllipsisIcon, FileIcon, FolderGlyph, FolderIcon, ImageIcon, ListIcon, RefreshIcon, TrashIcon, VideoIcon } from '../icons';
import { EntryVisual } from '../finder/Items';
import { Menu, type MenuEntry } from '../finder/Menu';
import { SegThumb } from '../BrowserScreen';
import { ConfirmDialog } from '../Modal';
import {
  allFiles, byCategory, type Category, CATEGORIES, categoryOf, type DirNode, emptyDirs, type FileRef,
  hashDuplicates, largest, removeFromTree, sameSizeGroups, scanTree, wasted,
} from '../../space/scan';
import { useBackClose } from '../useBackClose';

type Tab = 'tree' | 'bigdirs' | 'largest' | 'duplicates' | 'empty';
type Dupes = { phase: 'idle' } | { phase: 'running'; done: number; total: number; ac: AbortController } | { phase: 'done'; groups: FileRef[][] } | { phase: 'error'; message: string };

const pct = (part: number, whole: number) => (whole > 0 ? Math.max(0.5, (part / whole) * 100) : 0);
const pathOf = (trail: Crumb[], root: string) => [root, ...trail.map((c) => c.name)].join(' › ');

export function SpaceScreen({ vault, start, onClose, onReveal, onDownload, thumbs }: {
  vault: Vault;
  /** Startordner (Pfad ab Tresor-Root) */
  start: Crumb[];
  /** `changed`: es wurde etwas gelöscht */
  onClose: (changed: boolean) => void;
  onReveal: (trail: Crumb[], changed: boolean) => void;
  onDownload: (entries: VaultEntry[]) => void;
  thumbs?: import('../thumbs').ThumbStore | null;
}) {
  const canDelete = vault.writable && !isStaged(vault.storage);
  const rootName = vault.storage.name;
  const [root, setRoot] = useState<DirNode | null>(null);
  const [progress, setProgress] = useState({ files: 0, bytes: 0 });
  const [error, setError] = useState<string>();
  const [rescan, setRescan] = useState(0);
  const [, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>('tree');
  /** Aufgeklappte Ordner im Baum (dirId) */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<Category | undefined>();
  const [dupes, setDupes] = useState<Dupes>({ phase: 'idle' });
  const [confirm, setConfirm] = useState<{ entry: VaultEntry; label: string } | null>(null);
  const [changed, setChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; label: string } | null>(null);
  useBackClose(() => onClose(changed));

  useEffect(() => {
    const ac = new AbortController();
    setRoot(null);
    setError(undefined);
    setExpanded(new Set());
    setDupes({ phase: 'idle' });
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

  const dupeJob = useRef<AbortController | null>(null);
  useEffect(() => () => dupeJob.current?.abort(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !confirm && !menu) onClose(changed); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm, menu, changed, onClose]);

  const files = useMemo(() => (root ? allFiles(root) : []), [root, root?.fileCount, root?.size]);
  const cats = useMemo(() => byCategory(files), [files]);
  const candidates = useMemo(() => sameSizeGroups(files), [files]);
  const empties = useMemo(() => (root ? emptyDirs(root) : []), [root, root?.dirCount, root?.fileCount]);
  const candidateBytes = candidates.reduce((s, g) => s + g.reduce((t, f) => t + (f.entry.size ?? 0), 0), 0);
  const allDirs = useMemo(() => {
    const out: DirNode[] = [];
    const walk = (n: DirNode) => { for (const d of n.dirs) { out.push(d); walk(d); } };
    if (root) walk(root);
    return out.sort((a, b) => b.size - a.size);
  }, [root, root?.size, root?.dirCount]);
  const toggle = (id: string) => setExpanded((e) => { const n = new Set(e); if (n.has(id)) n.delete(id); else n.add(id); return n; });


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

  const runDupes = async () => {
    const ac = new AbortController();
    dupeJob.current = ac;
    setDupes({ phase: 'running', done: 0, total: candidateBytes, ac });
    try {
      const groups = await hashDuplicates(vault, candidates, { signal: ac.signal, onProgress: (done) => setDupes({ phase: 'running', done, total: candidateBytes, ac }) });
      setDupes({ phase: 'done', groups });
    } catch (e) {
      setDupes(ac.signal.aborted ? { phase: 'idle' } : { phase: 'error', message: errorMessage(e) });
    }
  };

  const doDelete = async (entry: VaultEntry) => {
    setConfirm(null);
    setBusy(true);
    try {
      await vault.deleteEntry(entry);
      if (root) removeFromTree(root, entry);
      if (dupes.phase === 'done') {
        const k = entry.storagePath.join('/');
        setDupes({ phase: 'done', groups: dupes.groups.map((g) => g.filter((f) => f.entry.storagePath.join('/') !== k)).filter((g) => g.length > 1) });
      }
      setChanged(true);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const deletable = (e: VaultEntry) => canDelete && e.removable !== false;

  const [scrolled, setScrolled] = useState(false);
  const [dirMode, setDirMode] = useState<'tree' | 'list'>('tree');
  const tabs: [Tab, string][] = [['tree', 'Ordner'], ['largest', 'Größte Dateien'], ['duplicates', 'Duplikate'], ['empty', 'Leere Ordner']];
  const shortTab: Record<string, string> = { tree: 'Ordner', largest: 'Dateien', duplicates: 'Duplikate', empty: 'Leer' };
  const tabIndex = tab === 'bigdirs' ? 0 : tabs.findIndex(([id]) => id === tab);
  const catIcon: Record<Category, ReactNode> = { video: <VideoIcon />, image: <ImageIcon />, audio: <AudioIcon />, document: <DocIcon />, archive: <ArchiveIcon />, other: <FileIcon /> };
  const biggestVideo = useMemo(() => largest(files, 1, 'video')[0], [files]);

  const openMenu = (ev: React.MouseEvent, f: FileRef) => {
    const r = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({
      x: r.right, y: r.bottom + 4, label: f.entry.name,
      items: [
        { header: f.entry.name },
        { label: 'Im Ordner zeigen', icon: <FolderIcon />, onSelect: () => onReveal(f.trail, changed) },
        { label: 'Entschlüsselt sichern', icon: <DownloadIcon />, onSelect: () => onDownload([f.entry]) },
        deletable(f.entry) && 'sep',
        deletable(f.entry) && { label: 'Löschen', icon: <TrashIcon />, danger: true, disabled: busy, onSelect: () => setConfirm({ entry: f.entry, label: `„${f.entry.name}“ (${formatBytes(f.entry.size)})` }) },
      ],
    });
  };

  const fileRow = (f: FileRef) => (
    <li key={f.entry.storagePath.join('/')} className="sp-row">
      <button className="row sp-row-btn" onClick={() => onReveal(f.trail, changed)} aria-label={`${f.entry.name} im Ordner zeigen`}>
        <span className={`sp-thumb cat-${categoryOf(f.entry.name)}`}><EntryVisual entry={f.entry} store={thumbs ?? null} variant="row" /></span>
        <span className="row-main sp-main">
          <strong className="row-title" title={f.entry.name}>{f.entry.name}</strong>
          <small className="row-sub">{pathOf(f.trail, rootName)} – {formatDate(f.entry.modified)}</small>
        </span>
        <span className="sp-size">{formatBytes(f.entry.size)}</span>
      </button>
      <button className="sp-more" aria-label={`Aktionen für ${f.entry.name}`} title="Aktionen" onClick={(e) => openMenu(e, f)}><EllipsisIcon /></button>
    </li>
  );

  const dirRow = (d: DirNode, sub: string, share: number) => (
    <li key={d.dirId} className="sp-row">
      <button className="row sp-row-btn" onClick={() => onReveal(d.trail, changed)} aria-label={`${d.name} im Tresor öffnen`}>
        <span className="sp-thumb sp-folder"><FolderGlyph /></span>
        <span className="row-main sp-main">
          <strong className="row-title">{d.name}</strong>
          <small className="row-sub">{sub}</small>
          <span className="sp-meter"><span style={{ width: `${share}%` }} /></span>
        </span>
        <span className="sp-size">{formatBytes(d.size)}</span>
        <ChevronIcon className="row-chevron" />
      </button>
    </li>
  );

  const dupeCount = candidates.reduce((n, g) => n + g.length, 0);

  return (
    <div className="space" role="dialog" aria-modal="true" aria-label="Speicherplatz" onScroll={(e) => setScrolled((e.currentTarget as HTMLElement).scrollTop > 40)}>
      <header className={`sp-nav${scrolled ? ' scrolled' : ''}`}>
        <button className="glass-btn sp-nav-btn" onClick={() => setRescan((n) => n + 1)} disabled={!root} aria-label="Neu einlesen" title="Neu einlesen"><RefreshIcon /></button>
        <strong className="sp-nav-title" aria-hidden={!scrolled}>Speicherplatz</strong>
        <button className="btn btn-primary sp-done" onClick={() => onClose(changed)} aria-label="Speicherplatz schließen" title="Schließen (Esc)">Fertig</button>
      </header>

      <div className="sp-content">
        <div className="sp-title">
          <h1>Speicherplatz</h1>
          <p title={pathOf(start, rootName)}>{pathOf(start, rootName)}</p>
        </div>

        {error && <div className="sheet-alert sp-error" role="alert"><p>{error}</p><button className="btn btn-plain" onClick={() => setError(undefined)}>OK</button></div>}

        {!root && !error && (
          <section className="sp-card sp-scan" aria-live="polite">
            <div className="sp-bar sp-bar-loading" aria-hidden="true"><span /></div>
            <p><strong className="tabular">{progress.files.toLocaleString('de')}</strong> Dateien – <span className="tabular">{formatBytes(progress.bytes)}</span></p>
            <small>Es werden nur Größen gelesen, nichts entschlüsselt.</small>
          </section>
        )}

        {root && (
          <>
            <section className="sp-card sp-summary" aria-label="Übersicht">
              <div className="sp-total">
                <span className="sp-big tabular">{formatBytes(root.size)}</span>
                <span className="sp-total-sub">{root.fileCount.toLocaleString('de')} Dateien in {root.dirCount.toLocaleString('de')} Ordnern</span>
              </div>
              <div className="sp-bar" role="img" aria-label="Verteilung nach Dateityp">
                {CATEGORIES.filter((c) => cats.get(c.id)?.bytes).map((c) => (
                  <span key={c.id} className={`cat-${c.id}${category && category !== c.id ? ' dim' : ''}`} style={{ flexGrow: pct(cats.get(c.id)!.bytes, root.size) }} title={`${c.label}: ${formatBytes(cats.get(c.id)!.bytes)}`} />
                ))}
              </div>
              <div className="sp-legend">
                {CATEGORIES.filter((c) => cats.get(c.id)?.count).map((c) => (
                  <button key={c.id} className={`sp-chip${category === c.id ? ' on' : ''}`} aria-pressed={category === c.id} onClick={() => { setCategory(category === c.id ? undefined : c.id); setTab('largest'); }}>
                    <span className={`sp-dot cat-${c.id}`} aria-hidden="true" /> {c.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="group">
              <h2 className="group-head">Empfehlungen</h2>
              <ul className="list sp-recs">
                <li><button className="row" onClick={() => setTab('duplicates')}>
                  <span className="tile-icon tile-orange"><DuplicateIcon /></span>
                  <span className="row-main"><span className="row-title">Duplikate finden</span><span className="row-sub">{candidates.length ? `${dupeCount} gleich große Dateien – bis zu ${formatBytes(candidateBytes)}` : 'Jede Größe kommt nur einmal vor'}</span></span>
                  <ChevronIcon className="row-chevron" />
                </button></li>
                {biggestVideo && <li><button className="row" onClick={() => { setCategory('video'); setTab('largest'); }}>
                  <span className="tile-icon tile-purple"><VideoIcon /></span>
                  <span className="row-main"><span className="row-title">Große Videos prüfen</span><span className="row-sub">{biggestVideo.entry.name} – {formatBytes(biggestVideo.entry.size)}</span></span>
                  <ChevronIcon className="row-chevron" />
                </button></li>}
                <li><button className="row" onClick={() => setTab('empty')}>
                  <span className="tile-icon tile-gray"><FolderIcon /></span>
                  <span className="row-main"><span className="row-title">Leere Ordner</span><span className="row-sub">{empties.length ? `${empties.length} ohne Inhalt` : 'Keine gefunden'}</span></span>
                  <ChevronIcon className="row-chevron" />
                </button></li>
              </ul>
            </section>

            <section className="group">
              <h2 className="group-head">Nach Art</h2>
              <ul className="list sp-cats">
                {CATEGORIES.filter((c) => cats.get(c.id)?.count).map((c) => {
                  const v = cats.get(c.id)!;
                  return (
                    <li key={c.id}>
                      <button className="row" onClick={() => { setCategory(c.id); setTab('largest'); }}>
                        <span className={`tile-icon sp-tile cat-${c.id}`}>{catIcon[c.id]}</span>
                        <span className="row-main"><span className="row-title">{c.label}</span><span className="row-sub">{v.count.toLocaleString('de')} {v.count === 1 ? 'Datei' : 'Dateien'}</span></span>
                        <span className="row-value tabular">{formatBytes(v.bytes)}</span>
                        <ChevronIcon className="row-chevron" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="sp-tabs-wrap">
              <nav className="seg sp-tabs" role="tablist" aria-label="Ansicht">
                <SegThumb index={tabIndex} count={tabs.length} />
                {tabs.map(([id, label]) => {
                  const on = id === 'tree' ? tab === 'tree' || tab === 'bigdirs' : tab === id;
                  const badge = id === 'duplicates' && dupes.phase === 'done' ? ` ${dupes.groups.length}` : id === 'empty' && empties.length ? ` ${empties.length}` : '';
                  return <button key={id} role="tab" aria-label={label} aria-selected={on} className={on ? 'on' : ''} onClick={() => setTab(id === 'tree' ? (dirMode === 'list' ? 'bigdirs' : 'tree') : id)}>{shortTab[id]}{badge}</button>;
                })}
              </nav>
            </div>

            <div className="sp-body">
              {(tab === 'tree' || tab === 'bigdirs') && (
                <section className="group">
                  <div className="sp-subhead">
                    <h2 className="group-head">{tab === 'tree' ? 'Ordner nach Größe' : 'Größte Ordner'}</h2>
                    <div className="sp-subtools">
                      {tab === 'tree' && <>
                        <button className="link-btn" onClick={() => setExpanded(new Set(allDirs.map((d) => d.dirId)))}>Alle aufklappen</button>
                        <button className="link-btn" onClick={() => setExpanded(new Set())}>Zuklappen</button>
                      </>}
                      <button className="link-btn sp-mode" onClick={() => { const m = tab === 'tree' ? 'list' : 'tree'; setDirMode(m); setTab(m === 'list' ? 'bigdirs' : 'tree'); }}><ListIcon /> {tab === 'tree' ? 'Liste' : 'Baum'}</button>
                    </div>
                  </div>
                  {tab === 'tree' && (treeRows.length === 0 ? <div className="list sp-empty"><p>Hier gibt es keine Unterordner.</p></div> : (
                    <ul className="list sp-tree" role="tree">
                      {treeRows.map((r) => r.kind === 'dir' ? (
                        <li key={r.node.dirId} role="treeitem" aria-expanded={r.node.dirs.length ? expanded.has(r.node.dirId) : undefined} className="sp-node" style={{ '--depth': r.depth } as React.CSSProperties}>
                          <button className="sp-node-btn" onClick={() => (r.node.dirs.length ? toggle(r.node.dirId) : onReveal(r.node.trail, changed))} title={pathOf(r.node.trail, rootName)}>
                            <span className={`sp-caret${r.node.dirs.length ? '' : ' none'}${expanded.has(r.node.dirId) ? ' open' : ''}`} aria-hidden="true"><ChevronIcon /></span>
                            <span className="sp-folder-ico"><FolderGlyph open={expanded.has(r.node.dirId)} /></span>
                            <span className="sp-node-main">
                              <span className="sp-node-name">{r.node.name}</span>
                              <span className="sp-meter sp-node-meter"><span style={{ width: `${pct(r.node.size, r.parent)}%` }} /></span>
                            </span>
                            <span className="sp-node-nums">
                              <span className="sp-size">{formatBytes(r.node.size)}</span>
                              <small>{r.parent ? `${Math.round((r.node.size / r.parent) * 100)} %` : ''} – {r.node.fileCount.toLocaleString('de')} Dat.</small>
                            </span>
                          </button>
                          <button className="sp-more" title="Im Tresor öffnen" aria-label={`${r.node.name} im Tresor öffnen`} onClick={() => onReveal(r.node.trail, changed)}><FolderIcon /></button>
                        </li>
                      ) : (
                        <li key={`${r.node.dirId}:files`} className="sp-node sp-node-files" style={{ '--depth': r.depth } as React.CSSProperties}>
                          <span className="sp-node-btn">
                            <span className="sp-caret none" aria-hidden="true" />
                            <span className="sp-folder-ico files"><FileIcon /></span>
                            <span className="sp-node-main">
                              <span className="sp-node-name">{r.node.files.length} {r.node.files.length === 1 ? 'Datei' : 'Dateien'} direkt hier</span>
                              <span className="sp-meter sp-node-meter"><span style={{ width: `${pct(r.size, r.node.size)}%` }} /></span>
                            </span>
                            <span className="sp-node-nums">
                              <span className="sp-size">{formatBytes(r.size)}</span>
                              <small>{r.node.size ? `${Math.round((r.size / r.node.size) * 100)} %` : ''}</small>
                            </span>
                          </span>
                          <span className="sp-more-spacer" />
                        </li>
                      ))}
                    </ul>
                  ))}
                  {tab === 'bigdirs' && (allDirs.length === 0 ? <div className="list sp-empty"><p>Keine Unterordner.</p></div> : (
                    <ul className="list sp-list">{allDirs.slice(0, 50).map((d) => dirRow(d, `${pathOf(d.trail.slice(0, -1), rootName)} – ${d.fileCount.toLocaleString('de')} Dateien – ${root.size ? Math.round((d.size / root.size) * 100) : 0} %`, pct(d.size, root.size)))}</ul>
                  ))}
                </section>
              )}

              {tab === 'largest' && (
                <section className="group">
                  <div className="sp-subhead">
                    <h2 className="group-head">{category ? `Größte Dateien – ${CATEGORIES.find((c) => c.id === category)?.label}` : 'Größte Dateien'}</h2>
                    {category && <button className="link-btn" onClick={() => setCategory(undefined)}>Alle Arten</button>}
                  </div>
                  <ul className="list sp-list">{largest(files, 100, category).map((f) => fileRow(f))}</ul>
                </section>
              )}

              {tab === 'duplicates' && (
                <section className="group">
                  {dupes.phase === 'idle' && (
                    <div className="sp-card sp-hero">
                      <span className="tile-icon lg tile-orange"><DuplicateIcon /></span>
                      {candidates.length === 0 ? <><h3>Keine Duplikate</h3><p>Keine zwei Dateien haben dieselbe Größe – es kann also keine Duplikate geben.</p></> : (
                        <>
                          <h3>Duplikate finden</h3>
                          <p><strong>{dupeCount} Dateien</strong> in {candidates.length} Gruppen sind jeweils gleich groß. Ob sie wirklich identisch sind, zeigt erst ein Inhaltsvergleich: Dafür werden {formatBytes(candidateBytes)} lokal entschlüsselt und per SHA-256 verglichen. Nichts verlässt dieses Gerät.</p>
                          <button className="btn btn-primary btn-large" onClick={() => void runDupes()}>Inhalte vergleichen</button>
                        </>
                      )}
                    </div>
                  )}
                  {dupes.phase === 'running' && (
                    <div className="sp-card sp-hero" aria-live="polite">
                      <h3>Vergleiche Inhalte …</h3>
                      <div className="sp-progress"><span style={{ width: `${(dupes.done / (dupes.total || 1)) * 100}%` }} /></div>
                      <p className="tabular">{formatBytes(dupes.done)} von {formatBytes(dupes.total)}</p>
                      <button className="btn" onClick={() => dupes.ac.abort()}>Abbrechen</button>
                    </div>
                  )}
                  {dupes.phase === 'error' && <div className="sheet-alert sp-error" role="alert"><p>{dupes.message}</p></div>}
                  {dupes.phase === 'done' && (dupes.groups.length === 0 ? <div className="sp-card sp-hero"><span className="tile-icon lg tile-green"><CheckIcon /></span><h3>Keine Duplikate</h3><p>Gleiche Größe, aber unterschiedlicher Inhalt.</p></div> : (
                    <>
                      <p className="group-foot sp-dupe-sum">{dupes.groups.length} Gruppen identischer Dateien – {formatBytes(dupes.groups.reduce((s, g) => s + wasted(g), 0))} doppelt belegt. Eine Datei pro Gruppe bleibt immer stehen.</p>
                      {dupes.groups.map((g) => (
                        <section key={g[0].entry.storagePath.join('/')} className="sp-group">
                          <h3 className="group-head">{g.length} × {formatBytes(g[0].entry.size)} – {formatBytes(wasted(g))} doppelt</h3>
                          <ul className="list sp-list">{g.map((f) => fileRow(f))}</ul>
                        </section>
                      ))}
                    </>
                  ))}
                </section>
              )}

              {tab === 'empty' && (
                <section className="group">
                  {empties.length === 0 ? <div className="sp-card sp-hero"><span className="tile-icon lg tile-green"><CheckIcon /></span><h3>Keine leeren Ordner</h3><p>Alles aufgeräumt.</p></div> : (
                    <ul className="list sp-list">
                      {empties.map((d) => (
                        <li key={d.dirId} className="sp-row">
                          <button className="row sp-row-btn" onClick={() => onReveal(d.trail, changed)} aria-label={`${d.name} öffnen`}>
                            <span className="sp-thumb sp-folder"><FolderGlyph /></span>
                            <span className="row-main sp-main"><strong className="row-title">{d.name}</strong><small className="row-sub">{pathOf(d.trail.slice(0, -1), rootName)}{d.dirCount ? ` – ${d.dirCount} leere Unterordner` : ''}</small></span>
                          </button>
                          {d.entry && deletable(d.entry) ? (
                            <button className="sp-more danger" title="Löschen" aria-label={`${d.name} löschen`} disabled={busy} onClick={() => setConfirm({ entry: d.entry!, label: `den leeren Ordner „${d.name}“` })}><TrashIcon /></button>
                          ) : <span className="sp-more-spacer" />}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
            </div>
            {!canDelete && <p className="group-foot sp-foot">Löschen geht hier nur mit Schreibzugriff, etwa in Chrome, Edge oder Opera am Computer.</p>}
          </>
        )}
      </div>

      {menu && <Menu x={menu.x} y={menu.y} align="end" label={menu.label} items={menu.items} onClose={() => setMenu(null)} />}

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
