import { type DragEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Crumb, DirListing, IndexedEntry, Vault, VaultEntry } from '../vault/vault';
import { isStaged } from '../storage/staged';
import { collectDropped, itemsFromFileList } from '../ui/dropped';
import { downloadEntries, exportStagedChanges } from '../ui/download';
import { ExportDialog } from './ExportDialog';
import { errorMessage } from './format';
import {
  BackIcon, CheckCircleFillIcon, ChevronDownIcon, ChevronIcon, ColumnsIcon, CopyIcon, DocIcon,
  DownloadIcon, DuplicateIcon, EllipsisIcon, EyeIcon, FolderFillIcon, FolderGlyph, FolderIcon, FolderPlusIcon, GalleryIcon, GearIcon, GridIcon,
  ImageIcon, InfoIcon, KeyboardIcon, ListIcon, LockFillIcon, LockIcon, MoveIcon, PasteIcon, PencilIcon, PieIcon,
  SearchIcon, SelectIcon, SidebarIcon, SliderIcon, SortIcon, TrashIcon,
  UndoIcon, UploadIcon, VideoIcon, XCircleIcon,
} from './icons';
import { LegalLinks } from './LegalLinks';
import { ConfirmDialog, PromptDialog } from './Modal';
import { Preview } from './Preview';
import { FolderPicker } from './FolderPicker';
import { SpaceScreen } from './space/SpaceScreen';
import { fileInfo, isHiddenName } from '../ui/fileTypes';
import { TransferPanel } from './TransferPanel';
import { useTransfers } from '../ui/transfers';
import { uploadItems, type UploadItem } from '../ui/upload';
import { programmaticBack } from './useBackClose';
import { ThumbStore } from './thumbs';
import { ImageCache } from './media';
import { Menu, type MenuEntry } from './finder/Menu';
import { EntryVisual, kindLabel, Skeleton } from './finder/Items';
import { ColumnsView, GalleryView, IconsView, type Layout, ListView, type SortKey, type SwipeActions, type ViewRow } from './finder/Views';
import { BrowseHome, InfoSheet, SettingsSheet, ShortcutsSheet } from './files/Sheets';
import { haptic, reducedMotion, SpringValue } from './kit/spring';

type View = 'icons' | 'list' | 'columns' | 'gallery';
type Row = ViewRow;
type Place = { kind: 'folder' } | { kind: 'browse' };
type KindFilter = 'all' | 'image' | 'video' | 'doc' | 'folder';
type DateFilter = 'any' | 'today' | 'week' | 'month' | 'year';
type SizeFilter = 'any' | '10m' | '100m' | '1g';
type Dialog =
  | { type: 'newFolder' }
  | { type: 'rename'; entry: VaultEntry }
  | { type: 'delete'; entries: VaultEntry[] }
  | { type: 'export' }
  | { type: 'pick'; mode: 'move' | 'copy'; entries: VaultEntry[] }
  | { type: 'info'; entry: VaultEntry; trail: Crumb[] }
  | { type: 'settings' }
  | { type: 'shortcuts' }
  | { type: 'welcome' };

/** Interner Drag-Typ: unterscheidet Verschieben im Tresor von Datei-Uploads vom Computer */
const DRAG_TYPE = 'application/x-webvault-entries';
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Strg+';

const MAX_SEARCH_ROWS = 500;
const keyOf = (e: VaultEntry) => e.storagePath.join('/');
const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const DAY = 86_400_000;

/** Darstellung, Symbolgröße und Sortierung gelten für die Sitzung in diesem Tab (nichts wird auf dem Gerät gespeichert). */
const prefs: { view: View; iconSize: number; sort: { key: SortKey; dir: 1 | -1 }; sidebar: boolean } = {
  view: 'icons', iconSize: 88, sort: { key: 'name', dir: 1 }, sidebar: true,
};

function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const f = () => setOn(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [query]);
  return on;
}

const KIND_FILTERS: [KindFilter, string, ReactNode][] = [
  ['all', 'Alle', null], ['image', 'Fotos', <ImageIcon key="i" />], ['video', 'Videos', <VideoIcon key="v" />], ['doc', 'Dokumente', <DocIcon key="d" />], ['folder', 'Ordner', <FolderIcon key="f" />],
];
const DATE_FILTERS: [DateFilter, string][] = [['any', 'Jederzeit'], ['today', 'Heute'], ['week', 'Letzte 7 Tage'], ['month', 'Letzte 30 Tage'], ['year', 'Letztes Jahr']];
const SIZE_FILTERS: [SizeFilter, string][] = [['any', 'Jede Größe'], ['10m', 'Größer als 10 MB'], ['100m', 'Größer als 100 MB'], ['1g', 'Größer als 1 GB']];
const SORTS: [SortKey, string][] = [['name', 'Name'], ['modified', 'Datum'], ['size', 'Größe'], ['kind', 'Art']];

function matchesKind(e: VaultEntry, f: KindFilter) {
  if (f === 'all') return true;
  if (f === 'folder') return e.kind === 'directory';
  if (e.kind !== 'file') return false;
  const k = fileInfo(e.name).kind;
  if (f === 'image') return k === 'image';
  if (f === 'video') return k === 'video';
  return k !== 'image' && k !== 'video';
}
function matchesDate(e: VaultEntry, f: DateFilter, now: number) {
  if (f === 'any') return true;
  if (e.modified === undefined) return e.kind === 'directory';
  const age = now - e.modified;
  return f === 'today' ? new Date(e.modified).toDateString() === new Date(now).toDateString() : f === 'week' ? age < 7 * DAY : f === 'month' ? age < 30 * DAY : age < 365 * DAY;
}
function matchesSize(e: VaultEntry, f: SizeFilter) {
  if (f === 'any') return true;
  if (e.kind !== 'file') return false;
  const s = e.size ?? 0;
  return f === '10m' ? s > 10 * 2 ** 20 : f === '100m' ? s > 100 * 2 ** 20 : s > 2 ** 30;
}

/** `startTrail`/`onTrail`: geöffneter Ordner, damit ein Wechsel des Designs im selben Ordner weitergeht. */
export function BrowserScreen({ vault, onLock, startTrail = [], onTrail }: { vault: Vault; onLock: () => void; startTrail?: Crumb[]; onTrail?: (t: Crumb[]) => void }) {
  const writable = vault.writable;
  /** Änderungspaket-Modus: Tresor ist nur lesbar, Neues wird gesammelt und exportiert. */
  const staged = isStaged(vault.storage) ? vault.storage : null;
  const [pending, setPending] = useState(() => staged?.pending() ?? { files: 0, bytes: 0 });
  const { transfers, run, cancel, dismiss, clearFinished } = useTransfers();
  const vaultName = vault.storage.name;

  // Navigation
  const [place, setPlaceRaw] = useState<Place>({ kind: 'folder' });
  const [trail, setTrailRaw] = useState<Crumb[]>(startTrail);
  useEffect(() => onTrail?.(trail), [trail, onTrail]);
  // Verlauf für Zurück/Vor (wie im Finder: ⌘[ und ⌘])
  const [hist, setHist] = useState<{ back: { t: Crumb[]; p: Place }[]; fwd: { t: Crumb[]; p: Place }[] }>({ back: [], fwd: [] });
  const trailRef = useRef(trail);
  trailRef.current = trail;
  const placeRef = useRef(place);
  placeRef.current = place;
  const navigate = useCallback((t: Crumb[], p: Place = { kind: 'folder' }) => {
    const cur = trailRef.current;
    const cp = placeRef.current;
    if (cp.kind === p.kind && JSON.stringify(cp) === JSON.stringify(p) && cur.length === t.length && cur.every((c, i) => c.dirId === t[i].dirId)) return;
    setHist((h) => ({ back: [...h.back.slice(-49), { t: cur, p: cp }], fwd: [] }));
    setTrailRaw(t);
    setPlaceRaw(p);
  }, []);
  const setTrail = useCallback((t: Crumb[]) => navigate(t, { kind: 'folder' }), [navigate]);
  const goBack = () => { const t = hist.back.at(-1); if (!t) return; setHist((h) => ({ back: h.back.slice(0, -1), fwd: [{ t: trail, p: place }, ...h.fwd] })); setTrailRaw(t.t); setPlaceRaw(t.p); };
  const goForward = () => { const t = hist.fwd[0]; if (!t) return; setHist((h) => ({ back: [...h.back, { t: trail, p: place }], fwd: h.fwd.slice(1) })); setTrailRaw(t.t); setPlaceRaw(t.p); };
  const inFolder = place.kind === 'folder';
  const dirId = trail.length > 0 ? trail[trail.length - 1].dirId : vault.rootDirId;
  const [listing, setListing] = useState<DirListing | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [reloadTick, setReloadTick] = useState(0);
  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  // Suche und Filter
  const [query, setQuery] = useState('');
  const [scopeAll, setScopeAll] = useState(false);
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateFilter>('any');
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('any');
  const filtering = kindFilter !== 'all' || dateFilter !== 'any' || sizeFilter !== 'any';
  const [index, setIndex] = useState<IndexedEntry[] | null>(null);
  const [indexing, setIndexing] = useState<number | null>(null);

  // Ansicht
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(() => prefs.sort);
  useEffect(() => { prefs.sort = sort; }, [sort]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preview, setPreview] = useState<VaultEntry | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ text: string; kind?: 'error' | 'ok' }>();
  const [dragging, setDragging] = useState(false);
  /** Punkt-Dateien (.DS_Store, ._Fotos …) sind standardmäßig ausgeblendet. */
  const [showHidden, setShowHidden] = useState(false);
  /** Zwischenablage für Ausschneiden/Kopieren/Einfügen */
  const [clip, setClip] = useState<{ mode: 'move' | 'copy'; entries: VaultEntry[] } | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ text: string; run: () => void } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const dragged = useRef<VaultEntry[]>([]);
  const [space, setSpace] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);

  // Verzeichnis laden
  const shownDir = useRef(dirId);
  useEffect(() => {
    let stale = false;
    setLoading(true);
    // Beim Ordnerwechsel nicht kurz den alten Inhalt unter dem neuen Pfad zeigen (Fehlklick-Gefahr); beim Neuladen schon
    if (shownDir.current !== dirId) setListing(null);
    shownDir.current = dirId;
    vault
      .listDir(dirId)
      .then((l) => {
        if (stale) return;
        setListing(l);
        setLoadError(undefined);
      })
      .catch((e) => !stale && setLoadError(errorMessage(e)))
      .finally(() => !stale && setLoading(false));
    return () => {
      stale = true;
    };
  }, [vault, dirId, reloadTick]);

  useEffect(() => setSelected(new Set()), [dirId, reloadTick, query, scopeAll, place.kind]);
  useEffect(() => setRenaming(null), [dirId, place.kind, query]);

  // Index für die Suche im ganzen Tresor (lazy, einmalig; nach Änderungen neu)
  const searchingAll = inFolder && scopeAll && query.trim() !== '';
  const needIndex = searchingAll;
  const indexJob = useRef<{ ac: AbortController; generation: number } | null>(null);
  const indexGeneration = useRef(0);
  const [indexVersion, setIndexVersion] = useState(0);
  useEffect(() => {
    if (!needIndex || index || indexJob.current) return;
    const job = { ac: new AbortController(), generation: indexGeneration.current };
    indexJob.current = job;
    setIndexing(0);
    vault
      .buildIndex({ signal: job.ac.signal, onProgress: setIndexing })
      .then((result) => {
        if (job.generation === indexGeneration.current) setIndex(result);
      })
      .catch((e) => !job.ac.signal.aborted && setNotice({ text: `Suche fehlgeschlagen: ${errorMessage(e)}`, kind: 'error' }))
      .finally(() => {
        indexJob.current = null;
        setIndexing(null);
        if (job.generation !== indexGeneration.current) setIndexVersion((v) => v + 1);
      });
  }, [vault, needIndex, index, indexVersion]);
  useEffect(() => () => indexJob.current?.ac.abort(), [vault]);

  const afterChange = useCallback(() => {
    indexGeneration.current++;
    setIndex(null);
    setMeta(new Map());
    if (staged) setPending(staged.pending());
    reload();
  }, [reload, staged]);

  // Nicht exportierte Änderungen: vor versehentlichem Schließen des Tabs warnen
  useEffect(() => {
    if (pending.files === 0) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending.files]);

  // Größe/Datum von Index-Treffern (Index enthält nur Namen) nachladen
  const [meta, setMeta] = useState<Map<string, VaultEntry>>(new Map());

  // Zeilen
  const rows: Row[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const now = Date.now();
    let base: Row[];
    if (searchingAll) {
      base = (index ?? []).filter((i) => i.entry.name.toLowerCase().includes(q)).map((i) => ({ entry: meta.get(keyOf(i.entry)) ?? i.entry, trail: i.trail }));
    } else {
      base = (listing?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q)).map((entry) => ({ entry }));
    }
    if (!showHidden) base = base.filter((r) => !isHiddenName(r.entry.name) && !(r.trail ?? []).some((c) => isHiddenName(c.name)));
    if (filtering) base = base.filter((r) => matchesKind(r.entry, kindFilter) && matchesDate(r.entry, dateFilter, now) && matchesSize(r.entry, sizeFilter));
    base.sort((a, b) => {
      const da = a.entry.kind === 'directory' ? 0 : 1;
      const db = b.entry.kind === 'directory' ? 0 : 1;
      if (da !== db) return da - db;
      let c = 0;
      if (sort.key === 'size') c = (a.entry.size ?? -1) - (b.entry.size ?? -1);
      else if (sort.key === 'kind') c = collator.compare(kindLabel(a.entry), kindLabel(b.entry));
      else if (sort.key === 'modified') c = (a.entry.modified ?? 0) - (b.entry.modified ?? 0);
      return (c || collator.compare(a.entry.name, b.entry.name)) * sort.dir;
    });
    return base;
  }, [listing, index, query, searchingAll, sort, showHidden, meta, filtering, kindFilter, dateFilter, sizeFilter]);
  const hiddenCount = useMemo(() => (showHidden || !inFolder ? 0 : (listing?.entries ?? []).filter((e) => isHiddenName(e.name)).length), [listing, showHidden, inFolder]);
  const shownRows = useMemo(() => (searchingAll ? rows.slice(0, MAX_SEARCH_ROWS) : rows), [rows, searchingAll]);
  const withTrail = searchingAll;

  useEffect(() => {
    if (!withTrail) return;
    // Bei Datums-/Größenfilter alle Kandidaten, sonst die ersten sichtbaren
    const pool = filtering && (dateFilter !== 'any' || sizeFilter !== 'any') ? (index ?? []).map((i) => i.entry) : shownRows.map((r) => r.entry);
    const todo = pool.filter((e) => e.kind === 'file' && e.size === undefined && !meta.has(keyOf(e))).slice(0, filtering ? 1000 : 100);
    if (todo.length === 0) return;
    let stale = false;
    void Promise.all(todo.map((e) => vault.withMetadata(e).catch(() => e))).then((done) => {
      if (stale) return;
      setMeta((m) => {
        const n = new Map(m);
        for (const e of done) n.set(keyOf(e), e);
        return n;
      });
    });
    return () => {
      stale = true;
    };
  }, [vault, withTrail, shownRows, meta, filtering, dateFilter, sizeFilter, index]);

  const previewable = useMemo(() => rows.map((r) => r.entry).filter((e) => e.kind === 'file'), [rows]);

  // Aktionen
  const openRow = async (row: Row) => {
    const { entry } = row;
    if (entry.kind === 'directory' && entry.dirId !== undefined) {
      setTrail([...(row.trail ?? trail), { dirId: entry.dirId, name: entry.name }]);
      setQuery('');
    } else if (entry.kind === 'file') {
      setPreview(await vault.withMetadata(entry));
    }
  };

  const doUpload = (items: UploadItem[], target = dirId) => {
    if (!writable || items.length === 0) return;
    const label = items.length === 1 ? `„${items[0].file.name}“ hochladen` : `${items.length} Dateien hochladen`;
    void run('upload', label, (ctl) => uploadItems(vault, target, items, ctl)).then(afterChange);
  };

  const doDownload = (entries: VaultEntry[]) => {
    const label = entries.length === 1 ? `„${entries[0].name}“ herunterladen` : `${entries.length} Einträge herunterladen`;
    void run('download', label, async (ctl) => {
      const done = await downloadEntries(vault, entries, ctl);
      if (!done) throw new DOMException('abgebrochen', 'AbortError');
    });
  };

  const doDelete = (entries: VaultEntry[]) => {
    setDialog(null);
    const label = entries.length === 1 ? `„${entries[0].name}“ löschen` : `${entries.length} Einträge löschen`;
    void run('delete', label, async (ctl) => {
      for (const [i, e] of entries.entries()) {
        ctl.signal.throwIfAborted();
        ctl.progress(i, entries.length);
        await vault.deleteEntry(e);
      }
    }).then(() => { afterChange(); setSelectMode(false); });
  };

  // ---------------------------------------------------------------- Verschieben, Kopieren, Duplizieren
  const idsOf = (t: Crumb[]) => t.map((c) => c.dirId);
  const doTransfer = (mode: 'move' | 'copy', entries: VaultEntry[], target: Crumb[]) => {
    setDialog(null);
    if (!writable || entries.length === 0) return;
    const targetDirId = target.length ? target[target.length - 1].dirId : vault.rootDirId;
    const where = target.length ? target[target.length - 1].name : vaultName;
    // Originale im Änderungspaket-Modus können nicht gelöscht werden → dort nur kopieren
    const effective = mode === 'move' && entries.some((e) => e.removable === false) ? 'copy' : mode;
    if (effective !== mode) setNotice({ text: 'Originale lassen sich in diesem Browser nicht verschieben – sie werden stattdessen kopiert.' });
    const what = entries.length === 1 ? `„${entries[0].name}“` : `${entries.length} Einträge`;
    const moved: { from: string; old: VaultEntry; to: VaultEntry }[] = [];
    void run(effective, `${what} → „${where}“`, async (ctl) => {
      for (const [i, e] of entries.entries()) {
        ctl.signal.throwIfAborted();
        ctl.progress(i, entries.length);
        if (effective === 'move') {
          const to = await vault.moveEntry(e, targetDirId, idsOf(target));
          if (to !== e) moved.push({ from: e.parentDirId, old: e, to });
        } else {
          await vault.copyEntry(e, targetDirId, idsOf(target), { signal: ctl.signal });
        }
      }
      ctl.progress(entries.length, entries.length);
    }).then(() => {
      afterChange();
      setSelected(new Set());
      setSelectMode(false);
      if (moved.length) {
        setUndo({
          text: `${moved.length === 1 ? `„${moved[0].to.name}“` : `${moved.length} Einträge`} nach „${where}“ verschoben.`,
          run: () => {
            setUndo(null);
            void run('move', 'Verschieben rückgängig', async () => {
              for (const m of moved) await vault.moveEntry(m.to, m.from, []);
            }).then(afterChange);
          },
        });
      }
    });
  };
  const doDuplicate = (entries: VaultEntry[]) => {
    const what = entries.length === 1 ? `„${entries[0].name}“` : `${entries.length} Einträge`;
    void run('copy', `${what} duplizieren`, async (ctl) => {
      for (const [i, e] of entries.entries()) {
        ctl.signal.throwIfAborted();
        ctl.progress(i, entries.length);
        await vault.copyEntry(e, e.parentDirId, [], { signal: ctl.signal });
      }
    }).then(afterChange);
  };
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 12_000);
    return () => window.clearTimeout(t);
  }, [undo]);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(undefined), notice.kind === 'error' ? 9000 : 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const validName = (n: string) => n.trim() !== '' && !/[/\\]/.test(n) && n !== '.' && n !== '..';
  const doRename = (entry: VaultEntry, name: string) => {
    setDialog(null);
    setRenaming(null);
    if (name === entry.name || !validName(name)) return;
    void run('rename', `„${entry.name}“ → „${name}“`, async () => { await vault.renameEntry(entry, name); }).then(afterChange);
  };

  const doExport = () => {
    if (!staged) return;
    setDialog(null);
    void run('download', 'Änderungspaket erstellen', async (ctl) => {
      const done = await exportStagedChanges(staged, ctl);
      if (!done) throw new DOMException('abgebrochen', 'AbortError');
    });
  };

  const doNewFolder = async (name: string) => {
    setDialog(null);
    try {
      await vault.createDirectory(dirId, name);
      afterChange();
    } catch (e) {
      setNotice({ text: errorMessage(e), kind: 'error' });
    }
  };

  // Drag & Drop
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const onDragOver = (e: DragEvent) => {
    if (!writable || !hasFiles(e) || !inFolder) return;
    e.preventDefault();
    setDragging(true);
  };
  const onDrop = (e: DragEvent) => {
    if (!writable || !hasFiles(e) || !inFolder) return;
    e.preventDefault();
    setDragging(false);
    void collectDropped(e.dataTransfer).then(doUpload).catch((err) => setNotice({ text: errorMessage(err), kind: 'error' }));
  };

  const isInternal = (e: DragEvent) => Array.from(e.dataTransfer.types).includes(DRAG_TYPE);
  const onRowDragStart = (e: DragEvent, entry: VaultEntry) => {
    const list = selected.has(keyOf(entry)) ? selectedEntries : [entry];
    dragged.current = list;
    e.dataTransfer.setData(DRAG_TYPE, String(list.length));
    e.dataTransfer.effectAllowed = 'copyMove';
    if (list.length > 1) {
      const ghost = document.createElement('div');
      ghost.className = 'drag-ghost';
      ghost.textContent = `${list.length} Objekte`;
      document.body.appendChild(ghost);
      e.dataTransfer.setDragImage(ghost, 12, 12);
      window.setTimeout(() => ghost.remove());
    }
  };
  /** Ordnerzeilen, Pfad und Seitenleiste als Ablageziel: intern = verschieben (⌥/Strg = kopieren), vom Computer = hochladen */
  const dropProps = (target: Crumb[], key: string) => ({
    onDragOver: (e: DragEvent) => {
      const internal = isInternal(e);
      if (!writable || (!internal && !hasFiles(e))) return;
      const tid = target.length ? target[target.length - 1].dirId : vault.rootDirId;
      if (internal && dragged.current.some((d) => d.kind === 'directory' && (d.dirId === tid || idsOf(target).includes(d.dirId ?? '')))) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = internal ? (e.altKey || e.ctrlKey ? 'copy' : 'move') : 'copy';
      if (dropTarget !== key) setDropTarget(key);
    },
    onDragLeave: () => setDropTarget((t) => (t === key ? null : t)),
    onDrop: (e: DragEvent) => {
      setDropTarget(null);
      setDragging(false);
      if (!writable) return;
      const tid = target.length ? target[target.length - 1].dirId : vault.rootDirId;
      if (isInternal(e)) {
        e.preventDefault();
        e.stopPropagation();
        doTransfer(e.altKey || e.ctrlKey ? 'copy' : 'move', dragged.current, target);
        dragged.current = [];
      } else if (hasFiles(e)) {
        e.preventDefault();
        e.stopPropagation();
        void collectDropped(e.dataTransfer).then((items) => doUpload(items, tid)).catch((err) => setNotice({ text: errorMessage(err), kind: 'error' }));
      }
    },
  });

  // iOS Safari: Zwei-Finger-Zoom der Seite in der App unterbinden – gezoomt wird nur das Bild in der Vorschau
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    const evs = ['gesturestart', 'gesturechange'];
    evs.forEach((n) => document.addEventListener(n, stop, { passive: false }));
    return () => evs.forEach((n) => document.removeEventListener(n, stop));
  }, []);

  // Zurück-Geste (iOS-Randwischen, Android-Zurück, Browser-Zurück) führt in den übergeordneten Ordner statt aus der App heraus.
  const overlayOpen = !!(preview || dialog || space);
  const navState = useRef({ armed: false, overlayOpen, trail, place });
  navState.current.overlayOpen = overlayOpen;
  navState.current.trail = trail;
  navState.current.place = place;
  const deep = trail.length > 0 || place.kind !== 'folder';
  useEffect(() => {
    if (deep && !navState.current.armed) {
      history.pushState({ fmFolder: true }, '');
      navState.current.armed = true;
    }
  }, [deep]);
  useEffect(() => {
    const onPop = () => {
      if (programmaticBack.pending > 0) { programmaticBack.pending--; return; }
      const n = navState.current;
      if (!n.armed || n.overlayOpen) return; // der Eintrag gehörte der offenen Ansicht
      n.armed = false;
      if (n.place.kind !== 'folder') { navigate([], { kind: 'folder' }); return; }
      if (n.trail.length === 0) return;
      const up = n.trail.slice(0, -1);
      setTrail(up);
      setQuery('');
      if (up.length > 0) { history.pushState({ fmFolder: true }, ''); n.armed = true; }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [setTrail, navigate]);

  // Am Handy verschwinden erledigte Übertragungen nach kurzer Zeit von selbst (Fehler bleiben stehen)
  const compactRef = useRef(false);
  useEffect(() => {
    if (!compactRef.current || !transfers.length || transfers.some((t) => t.status === 'running' || t.status === 'error')) return;
    const t = window.setTimeout(clearFinished, 3500);
    return () => window.clearTimeout(t);
  }, [transfers, clearFinished]);

  // ---------------------------------------------------------------- Darstellung
  // Handy auch quer (iPhone quer ist bis 932 px breit) bleibt in der Handy-Ansicht wie die Dateien-App
  const compact = useMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)');
  compactRef.current = compact;
  const coarse = useMedia('(pointer: coarse)');
  const [viewPref, setViewPref] = useState<View>(prefs.view);
  const view: View = compact && (viewPref === 'columns' || viewPref === 'gallery') ? 'icons' : (withTrail || !inFolder) && viewPref === 'columns' ? 'list' : viewPref;
  const setView = (v: View) => { prefs.view = v; setViewPref(v); };
  const [iconSize, setIconSizeRaw] = useState(prefs.iconSize);
  const setIconSize = (n: number) => { const v = Math.max(56, Math.min(176, n)); prefs.iconSize = v; setIconSizeRaw(v); };
  const [sidebar, setSidebarRaw] = useState(prefs.sidebar);
  const setSidebar = (b: boolean) => { prefs.sidebar = b; setSidebarRaw(b); };
  const [selectMode, setSelectMode] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; label: string; align?: 'start' | 'end'; preview?: ReactNode; anchor?: DOMRect; previewAspect?: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const layout = useRef<Layout>({ cols: 1, rowH: 28, list: null, scroller: null });
  const searchInput = useRef<HTMLInputElement>(null);
  const [scrolled, setScrolled] = useState(false);
  // Vorschaubilder und Bild-Zwischenspeicher leben genau so lange wie der entsperrte Tresor
  const thumbs = useMemo(() => new ThumbStore(vault), [vault]);
  const images = useMemo(() => new ImageCache(vault), [vault]);
  useEffect(() => () => { thumbs.dispose(); images.dispose(); }, [thumbs, images]);

  // Ordner der obersten Ebene für die Seitenleiste bzw. „Durchsuchen“
  const [rootDirs, setRootDirs] = useState<VaultEntry[]>([]);
  useEffect(() => {
    let stale = false;
    const use = (l: DirListing) => !stale && setRootDirs(l.entries.filter((e) => e.kind === 'directory' && !isHiddenName(e.name)).sort((a, b) => collator.compare(a.name, b.name)));
    if (trail.length === 0 && listing) use(listing);
    else void vault.listDir(vault.rootDirId, { stat: false }).then(use).catch(() => {});
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault, reloadTick, trail.length === 0 ? listing : null]);

  // Beim Ordnerwechsel nach oben scrollen; Auswahlmodus endet
  useLayoutEffect(() => { scroller.current?.scrollTo({ top: 0 }); setSelectMode(false); setScrolled(false); }, [dirId, place.kind]);

  // Auswahl
  const visibleKeys = shownRows.map((r) => keyOf(r.entry));
  const allSelected = visibleKeys.length > 0 && visibleKeys.every((k) => selected.has(k));
  const selectedEntries = shownRows.map((r) => meta.get(keyOf(r.entry)) ?? r.entry).filter((e) => selected.has(keyOf(e)));
  const selectedRows = shownRows.filter((r) => selected.has(keyOf(r.entry)));
  const anchor = useRef<number | null>(null);
  const toggle = (k: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const selectOnly = (i: number) => {
    const k = visibleKeys[i];
    if (k === undefined) return;
    anchor.current = i;
    setSelected(new Set([k]));
    reveal(i);
  };
  /** Element i in den sichtbaren Bereich scrollen (die Ansichten sind virtualisiert – es gibt nicht immer ein DOM-Element). */
  const reveal = (i: number) => {
    const { cols, rowH, list, scroller: own } = layout.current;
    const s = own ?? scroller.current;
    if (!s || !list) return;
    const el = list.querySelector<HTMLElement>(`[data-index="${i}"]`);
    if (el && (view === 'columns' || view === 'gallery')) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return; }
    if (!rowH) return;
    const offset = list.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop;
    const top = offset + Math.floor(i / cols) * rowH;
    const head = compact ? 100 : view === 'list' ? 28 : 0;
    if (top - head < s.scrollTop) s.scrollTop = top - head - 8;
    else if (top + rowH > s.scrollTop + s.clientHeight) s.scrollTop = top + rowH - s.clientHeight + 8;
  };
  const focusIndex = (() => {
    if (anchor.current !== null && selected.has(visibleKeys[anchor.current] ?? '')) return anchor.current;
    const i = visibleKeys.findIndex((k) => selected.has(k));
    return i < 0 ? null : i;
  })();
  const single = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const singleRow = selectedRows.length === 1 ? selectedRows[0] : null;
  const selecting = selectMode || (coarse && selected.size > 0);

  const quickLook = () => {
    const f = selectedEntries.find((e) => e.kind === 'file');
    if (f) void vault.withMetadata(f).then(setPreview);
  };

  /** Vorschau fürs Kontextmenü am Handy: Vorschaubild bzw. großes Symbol mit Namen */
  const previewFor = (e: VaultEntry): { node: ReactNode; aspect: number } => {
    const t = thumbs.peek(e);
    if (t) return { node: <img src={t.url} alt="" />, aspect: Math.max(0.6, Math.min(1.6, t.width / t.height)) };
    return { node: <div className="ctx-glyph"><EntryVisual entry={e} store={null} variant="large" /><strong>{e.name}</strong></div>, aspect: 1.1 };
  };

  // Handy: langes Drücken öffnet das Kontextmenü mit Vorschau; im Auswahlmodus wählt Antippen aus statt zu öffnen.
  const press = useRef<{ timer: number; x: number; y: number; fired: boolean; type: string } | null>(null);
  const lastPointer = useRef('mouse');
  const itemProps = (row: Row, index: number) => {
    const entry = meta.get(keyOf(row.entry)) ?? row.entry;
    const k = keyOf(entry);
    const isSel = selected.has(k);
    const isCut = clip?.mode === 'move' && clip.entries.some((c) => keyOf(c) === k);
    const folderTarget = entry.kind === 'directory' && entry.dirId ? [...(row.trail ?? trail), { dirId: entry.dirId, name: entry.name }] : null;
    return {
      'data-key': k,
      'data-index': index,
      role: 'option',
      'aria-selected': isSel,
      'aria-label': entry.name,
      className: `fm-item${isSel ? ' selected' : ''}${dropTarget === k ? ' drop-target' : ''}${isCut ? ' cut' : ''}${entry.kind === 'directory' ? ' is-dir' : ''}`,
      draggable: writable && !coarse && entry.kind !== 'symlink' && renaming !== k,
      onDragStart: (e: DragEvent) => onRowDragStart(e, entry),
      onDragEnd: () => { dragged.current = []; setDropTarget(null); },
      ...(folderTarget ? dropProps(folderTarget, k) : {}),
      onPointerDown: (e: React.PointerEvent) => {
        lastPointer.current = e.pointerType;
        if (e.pointerType !== 'touch' || (e.target as HTMLElement).closest('.path-btn, .swipe-trail')) return;
        const el = (e.target as HTMLElement).closest<HTMLElement>('.fm-item');
        el?.classList.add('pressing');
        const p = { x: e.clientX, y: e.clientY, fired: false, timer: 0, type: e.pointerType };
        p.timer = window.setTimeout(() => {
          p.fired = true;
          el?.classList.remove('pressing');
          haptic('medium');
          if (selecting) { setSelected((s) => new Set(s).add(k)); return; }
          const vis = el?.querySelector<HTMLElement>('.fm-tile-visual, .fm-cell-name') ?? el;
          const pv = previewFor(entry);
          const list = [entry];
          setMenu({ x: p.x, y: p.y, items: itemMenu(list, row, true), label: 'Aktionen', preview: pv.node, previewAspect: pv.aspect, anchor: vis?.getBoundingClientRect() });
        }, 480);
        press.current = p;
      },
      onPointerMove: (e: React.PointerEvent) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(p.timer); press.current = null; (e.target as HTMLElement).closest('.fm-item')?.classList.remove('pressing'); }
      },
      onPointerUp: (e: React.PointerEvent) => {
        (e.target as HTMLElement).closest('.fm-item')?.classList.remove('pressing');
        if (press.current && !press.current.fired) { clearTimeout(press.current.timer); press.current = null; }
      },
      onPointerCancel: (e: React.PointerEvent) => { (e.target as HTMLElement).closest('.fm-item')?.classList.remove('pressing'); if (press.current) clearTimeout(press.current.timer); press.current = null; },
      onClick: (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest('.path-btn, .rename-input')) return;
        if (press.current?.fired) { press.current = null; return; }
        const touchLike = lastPointer.current === 'touch' || lastPointer.current === 'pen' || (coarse && !e.detail);
        if (touchLike || selectMode) {
          if (selecting) toggle(k);
          else void openRow(row);
          return;
        }
        if (e.metaKey || e.ctrlKey) { toggle(k); anchor.current = index; return; }
        if (e.shiftKey && anchor.current !== null) {
          const [a, b] = anchor.current < index ? [anchor.current, index] : [index, anchor.current];
          setSelected(new Set(visibleKeys.slice(a, b + 1)));
          return;
        }
        // Finder: Klick auf den Namen eines schon ausgewählten Objekts benennt um
        if (isSel && selected.size === 1 && writable && entry.removable !== false && (e.target as HTMLElement).closest('.name-text') && !compact) {
          const t = window.setTimeout(() => setRenaming(k), 600);
          renameTimer.current = t;
          return;
        }
        anchor.current = index;
        setSelected(new Set([k]));
      },
      onDoubleClick: () => { window.clearTimeout(renameTimer.current); if (lastPointer.current === 'mouse' && entry.kind !== 'symlink') void openRow(row); },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (press.current?.fired || lastPointer.current === 'touch') return; // langes Drücken am Handy öffnet selbst
        let list = selectedEntries;
        if (!isSel) { anchor.current = index; setSelected(new Set([k])); list = [entry]; }
        openItemMenu(e.clientX, e.clientY, list, row);
      },
    };
  };
  const renameTimer = useRef(0);

  /** Name – oder das Eingabefeld beim Umbenennen (Finder). */
  const nameOf = (row: Row): ReactNode => {
    const e = row.entry;
    const k = keyOf(e);
    if (renaming === k) {
      return (
        <input
          className="rename-input"
          aria-label="Neuer Name"
          defaultValue={e.name}
          autoFocus
          spellCheck={false}
          onFocus={(ev) => { const dot = e.kind === 'file' ? e.name.lastIndexOf('.') : -1; ev.currentTarget.setSelectionRange(0, dot > 0 ? dot : e.name.length); }}
          onKeyDown={(ev) => {
            ev.stopPropagation();
            if (ev.key === 'Enter') { ev.preventDefault(); doRename(e, ev.currentTarget.value.trim()); }
            else if (ev.key === 'Escape') { ev.preventDefault(); setRenaming(null); }
          }}
          onBlur={(ev) => doRename(e, ev.currentTarget.value.trim())}
          onClick={(ev) => ev.stopPropagation()}
          onDoubleClick={(ev) => ev.stopPropagation()}
          onPointerDown={(ev) => ev.stopPropagation()}
        />
      );
    }
    return <span className="name-text">{e.name}</span>;
  };

  // ---------------------------------------------------------------- Menüs
  const canEdit = (list: VaultEntry[]) => writable && list.length > 0 && !list.some((e) => e.removable === false);
  const itemMenu = (list: VaultEntry[], row?: Row, touch = false): MenuEntry[] => {
    const one = list.length === 1 ? list[0] : null;
    const files = list.filter((e) => e.kind === 'file');
    const rowTrail = row?.trail ?? trail;
    return [
      touch && {
        tiles: [
          { label: 'Sichern', icon: <DownloadIcon />, onSelect: () => doDownload(list) },
          { label: 'Bewegen', icon: <MoveIcon />, onSelect: () => setDialog({ type: 'pick', mode: 'move', entries: list }), disabled: !writable },
          { label: 'Infos', icon: <InfoIcon />, onSelect: () => one && setDialog({ type: 'info', entry: one, trail: rowTrail }), disabled: !one },
        ],
      },
      one && !touch && { label: 'Öffnen', shortcut: `${MOD}O`, onSelect: () => void openRow(row ?? { entry: one }) },
      files.length > 0 && { label: 'Übersicht', icon: touch ? <EyeIcon /> : undefined, shortcut: touch ? undefined : 'Leertaste', onSelect: () => void vault.withMetadata(files[0]).then(setPreview) },
      row?.trail && { label: 'Umgebenden Ordner öffnen', icon: touch ? <FolderIcon /> : undefined, onSelect: () => { setTrail(row.trail!); setQuery(''); } },
      one && { label: 'Informationen', icon: <InfoIcon />, shortcut: touch ? undefined : `${MOD}I`, onSelect: () => setDialog({ type: 'info', entry: one, trail: rowTrail }) },
      'sep',
      writable && one && { label: 'Umbenennen', icon: <PencilIcon />, shortcut: touch ? undefined : isMac ? '↩' : 'F2', disabled: one.removable === false, onSelect: () => (compact ? setDialog({ type: 'rename', entry: one }) : setRenaming(keyOf(one))) },
      writable && { label: 'Duplizieren', icon: <DuplicateIcon />, shortcut: touch ? undefined : `${MOD}D`, onSelect: () => doDuplicate(list) },
      'sep',
      !touch && { label: 'Kopieren', shortcut: `${MOD}C`, onSelect: () => setClip({ mode: 'copy', entries: list }) },
      !touch && writable && { label: 'Ausschneiden', shortcut: `${MOD}X`, onSelect: () => setClip({ mode: 'move', entries: list }) },
      writable && { label: 'Kopieren nach …', icon: <CopyIcon />, onSelect: () => setDialog({ type: 'pick', mode: 'copy', entries: list }) },
      writable && !touch && { label: 'Verschieben nach …', icon: <MoveIcon />, onSelect: () => setDialog({ type: 'pick', mode: 'move', entries: list }) },
      { label: list.length > 1 ? `${list.length} Objekte herunterladen` : 'Herunterladen', icon: <DownloadIcon />, onSelect: () => doDownload(list) },
      touch && compact && { label: 'Auswählen', icon: <SelectIcon />, onSelect: () => { setSelectMode(true); setSelected(new Set(list.map(keyOf))); } },
      writable && 'sep',
      writable && { label: 'Löschen', shortcut: touch ? undefined : `${MOD}⌫`, danger: true, icon: <TrashIcon />, disabled: !canEdit(list), onSelect: () => setDialog({ type: 'delete', entries: list }) },
    ];
  };
  const viewMenu = (): MenuEntry[] => [
    { label: 'Symbole', icon: <GridIcon />, checked: view === 'icons', shortcut: compact ? undefined : `${MOD}1`, onSelect: () => setView('icons') },
    { label: 'Liste', icon: <ListIcon />, checked: view === 'list', shortcut: compact ? undefined : `${MOD}2`, onSelect: () => setView('list') },
    !compact && { label: 'Spalten', icon: <ColumnsIcon />, checked: view === 'columns', shortcut: `${MOD}3`, onSelect: () => setView('columns') },
    !compact && { label: 'Galerie', icon: <GalleryIcon />, checked: view === 'gallery', shortcut: `${MOD}4`, onSelect: () => setView('gallery') },
  ];
  const sortMenu = (): MenuEntry[] => [
    { header: 'Sortieren nach' },
    ...SORTS.map(([k, l]) => ({
      label: l,
      sub: sort.key === k ? (sort.dir === 1 ? (k === 'name' || k === 'kind' ? 'A bis Z' : k === 'size' ? 'Kleinste zuerst' : 'Älteste zuerst') : (k === 'name' || k === 'kind' ? 'Z bis A' : k === 'size' ? 'Größte zuerst' : 'Neueste zuerst')) : undefined,
      checked: sort.key === k,
      onSelect: () => sortBy(k),
    })),
  ];
  const filterMenu = (): MenuEntry[] => [
    { header: 'Art' },
    ...KIND_FILTERS.map(([k, l, icon]) => ({ label: l, icon: icon ?? undefined, checked: kindFilter === k, onSelect: () => setKindFilter(k) })),
    { header: 'Geändert' },
    ...DATE_FILTERS.map(([k, l]) => ({ label: l, checked: dateFilter === k, onSelect: () => setDateFilter(k) })),
    { header: 'Größe' },
    ...SIZE_FILTERS.map(([k, l]) => ({ label: l, checked: sizeFilter === k, onSelect: () => setSizeFilter(k) })),
    filtering && 'sep',
    filtering && { label: 'Filter zurücksetzen', onSelect: () => { setKindFilter('all'); setDateFilter('any'); setSizeFilter('any'); } },
  ];
  const folderMenu = (): MenuEntry[] => [
    writable && inFolder && { label: 'Neuer Ordner', shortcut: `${MOD}⇧N`, icon: <FolderPlusIcon />, onSelect: () => setDialog({ type: 'newFolder' }) },
    writable && inFolder && { label: 'Dateien hochladen …', icon: <UploadIcon />, onSelect: () => fileInput.current?.click() },
    writable && inFolder && { label: 'Ordner hochladen …', onSelect: () => folderInput.current?.click() },
    clip && writable && inFolder && { label: `Einfügen (${clip.entries.length})`, icon: <PasteIcon />, shortcut: `${MOD}V`, onSelect: paste },
    'sep',
    ...viewMenu(),
    'sep',
    ...sortMenu(),
    'sep',
    { label: 'Versteckte Dateien einblenden', checked: showHidden, shortcut: `${MOD}⇧.`, onSelect: () => setShowHidden((v) => !v) },
    'sep',
    { label: 'Tastaturkürzel', icon: <KeyboardIcon />, shortcut: '?', onSelect: () => setDialog({ type: 'shortcuts' }) },
    { label: 'Einstellungen', icon: <GearIcon />, onSelect: () => setDialog({ type: 'settings' }) },
  ];
  const openItemMenu = (x: number, y: number, list: VaultEntry[], row?: Row) => setMenu({ x, y, items: itemMenu(list, row), label: 'Aktionen' });
  const openFolderMenu = (x: number, y: number, align?: 'end') => setMenu({ x, y, items: folderMenu(), label: 'Ordneraktionen', align });
  const fromButton = (e: React.MouseEvent, build: () => MenuEntry[], label: string, align: 'start' | 'end' = 'end') => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: align === 'end' ? r.right : r.left, y: r.bottom + 6, items: build(), label, align });
  };
  const mobileMenu = (): MenuEntry[] => [
    shownRows.length > 0 && { label: selectMode ? 'Auswahl beenden' : 'Auswählen', icon: <SelectIcon />, onSelect: () => { setSelectMode((v) => !v); setSelected(new Set()); } },
    writable && inFolder && { label: 'Neuer Ordner', icon: <FolderPlusIcon />, onSelect: () => setDialog({ type: 'newFolder' }) },
    writable && inFolder && { label: 'Dateien hochladen', icon: <UploadIcon />, onSelect: () => fileInput.current?.click() },
    clip && writable && inFolder && { label: `Einfügen (${clip.entries.length})`, icon: <PasteIcon />, onSelect: paste },
    staged && pending.files > 0 && { label: `Änderungspaket (${pending.files})`, icon: <DownloadIcon />, onSelect: () => setDialog({ type: 'export' }) },
    'gap',
    ...viewMenu(),
    'gap',
    ...sortMenu(),
    'gap',
    { label: 'Versteckte Dateien einblenden', checked: showHidden, onSelect: () => setShowHidden((v) => !v) },
    { label: 'Einstellungen', icon: <GearIcon />, onSelect: () => setDialog({ type: 'settings' }) },
    // Sperren auch aus jedem Ordner heraus (oben rechts gibt es den Knopf nur in „Durchsuchen“)
    'gap',
    { label: 'Sperren', icon: <LockIcon />, onSelect: onLock },
  ];
  const paste = () => {
    if (!clip || !writable) return;
    doTransfer(clip.mode, clip.entries, trail);
    if (clip.mode === 'move') setClip(null);
  };

  // ---------------------------------------------------------------- Tastatur (Finder-Kürzel)
  const typeahead = useRef({ text: '', t: 0 });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!!dialog || !!preview || space || menu) return;
      const target = e.target as HTMLElement | null;
      const inField = !!target?.closest?.('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select, [contenteditable]');
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'f') { e.preventDefault(); searchInput.current?.focus(); searchInput.current?.select(); return; }
      if (inField) {
        if (k === 'escape' && target === searchInput.current) { setQuery(''); searchInput.current?.blur(); }
        return;
      }
      if (target?.closest?.('button, a') && (k === 'enter' || k === ' ')) return; // Knöpfe bedienen sich selbst
      const n = visibleKeys.length;
      const cur = focusIndex;
      const step = (d: number) => {
        e.preventDefault();
        if (!n) return;
        const next = cur === null ? (d > 0 ? 0 : n - 1) : Math.min(n - 1, Math.max(0, cur + d));
        if (e.shiftKey && anchor.current !== null) {
          const a = Math.min(anchor.current, next), b = Math.max(anchor.current, next);
          setSelected(new Set(visibleKeys.slice(a, b + 1)));
          reveal(next);
          return;
        }
        selectOnly(next);
      };
      const cols = view === 'icons' ? layout.current.cols : 1;
      if (mod && k === 'a') { e.preventDefault(); setSelected(new Set(visibleKeys)); }
      else if (mod && (k === 'c' || k === 'x') && selectedEntries.length) { e.preventDefault(); setClip({ mode: k === 'x' && writable ? 'move' : 'copy', entries: selectedEntries }); }
      else if (mod && k === 'v' && clip && writable && inFolder) { e.preventDefault(); paste(); }
      else if (mod && k === 'd' && selectedEntries.length && writable) { e.preventDefault(); doDuplicate(selectedEntries); }
      else if (mod && k === 'i' && single) { e.preventDefault(); setDialog({ type: 'info', entry: single, trail: singleRow?.trail ?? trail }); }
      else if (mod && k === 'l') { e.preventDefault(); onLock(); }
      else if (mod && e.shiftKey && k === 'n' && writable && inFolder) { e.preventDefault(); setDialog({ type: 'newFolder' }); }
      else if (mod && (e.key === '.' || e.key === '>' || e.code === 'Period') && e.shiftKey) { e.preventDefault(); setShowHidden((v) => !v); }
      else if (mod && ['1', '2', '3', '4'].includes(e.key)) { e.preventDefault(); setView((['icons', 'list', 'columns', 'gallery'] as const)[Number(e.key) - 1]); }
      else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); setIconSize(iconSize + 16); }
      else if (mod && e.key === '-') { e.preventDefault(); setIconSize(iconSize - 16); }
      else if ((mod && e.key === '[') || (e.altKey && e.key === 'ArrowLeft' && !mod)) { e.preventDefault(); goBack(); }
      else if ((mod && e.key === ']') || (e.altKey && e.key === 'ArrowRight' && !mod)) { e.preventDefault(); goForward(); }
      else if (mod && e.key === 'ArrowUp') { e.preventDefault(); if (trail.length) setTrail(trail.slice(0, -1)); }
      else if ((mod && (e.key === 'ArrowDown' || k === 'o')) && singleRow) { e.preventDefault(); void openRow(singleRow); }
      else if ((k === 'delete' || (k === 'backspace' && mod)) && selectedEntries.length && writable) { e.preventDefault(); if (canEdit(selectedEntries)) setDialog({ type: 'delete', entries: selectedEntries }); }
      else if ((k === 'f2' || (k === 'enter' && isMac)) && single && writable && single.removable !== false) { e.preventDefault(); setRenaming(keyOf(single)); }
      else if (k === 'enter' && singleRow) { e.preventDefault(); void openRow(singleRow); }
      else if (e.key === ' ' && selectedEntries.length) { e.preventDefault(); quickLook(); }
      else if (e.key === '?' || (mod && e.key === '/')) { e.preventDefault(); setDialog({ type: 'shortcuts' }); }
      else if (e.key === 'ArrowRight') { if (view === 'columns' && singleRow?.entry.kind === 'directory') { e.preventDefault(); void openRow(singleRow); } else if (view === 'icons' || view === 'gallery') step(1); }
      else if (e.key === 'ArrowLeft') { if (view === 'columns') { e.preventDefault(); if (trail.length) setTrail(trail.slice(0, -1)); } else if (view === 'icons' || view === 'gallery') step(-1); }
      else if (e.key === 'ArrowDown') step(view === 'gallery' ? 1 : cols);
      else if (e.key === 'ArrowUp') step(view === 'gallery' ? -1 : -cols);
      else if (e.key === 'Home') { e.preventDefault(); if (n) selectOnly(0); }
      else if (e.key === 'End') { e.preventDefault(); if (n) selectOnly(n - 1); }
      else if (k === 'escape' && (selected.size || clip || selectMode)) { setSelected(new Set()); setClip(null); setSelectMode(false); }
      else if (!mod && !e.altKey && e.key.length === 1 && e.key !== ' ') {
        // Tippen springt zum ersten passenden Namen
        const t = typeahead.current;
        const now = performance.now();
        t.text = now - t.t > 900 ? e.key.toLowerCase() : t.text + e.key.toLowerCase();
        t.t = now;
        const i = shownRows.findIndex((r) => r.entry.name.toLowerCase().startsWith(t.text));
        if (i >= 0) selectOnly(i);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'modified' || key === 'size' ? -1 : 1 }));
  const folderName = place.kind === 'browse' ? 'Durchsuchen' : trail.length ? trail[trail.length - 1].name : vaultName;
  const parentName = !inFolder ? 'Durchsuchen' : trail.length > 1 ? trail[trail.length - 2].name : trail.length === 1 ? vaultName : 'Durchsuchen';
  const statusText = (() => {
    if (searchingAll) return rows.length === 1 ? '1 Treffer' : `${Math.min(rows.length, MAX_SEARCH_ROWS)}${rows.length > MAX_SEARCH_ROWS ? ` von ${rows.length}` : ''} Treffer`;
    const n = shownRows.length;
    return `${n === 1 ? '1 Objekt' : `${n} Objekte`}${hiddenCount ? `, ${hiddenCount} versteckt` : ''}`;
  })();
  const formatText = `Format ${vault.format} – ${vault.cipherCombo === 'SIV_GCM' ? 'AES-GCM' : 'AES-CTR + HMAC'} – lokal entschlüsselt`;

  const swipe: SwipeActions = {
    onDelete: writable ? (e) => { if (canEdit([e])) setDialog({ type: 'delete', entries: [e] }); else setNotice({ text: 'Originale lassen sich in diesem Browser nicht löschen.' }); } : undefined,
    onMore: (e, r) => { const row = shownRows.find((x) => keyOf(x.entry) === keyOf(e)); setMenu({ x: r.right, y: r.bottom + 6, items: itemMenu([e], row, true), label: 'Aktionen', align: 'end' }); },
  };

  const viewProps = {
    rows: shownRows,
    store: thumbs,
    itemProps,
    scroller,
    layout,
    compact,
    selectMode: selecting,
    isSelected: (r: Row) => selected.has(keyOf(r.entry)),
    onPath: (t: Crumb[]) => { setTrail(t); setQuery(''); },
    nameOf,
  };
  const galleryFocus = single ?? (focusIndex !== null ? shownRows[focusIndex]?.entry : shownRows[0]?.entry) ?? null;

  const searchField = (
    <div className={`search fm-search${query ? ' has-query' : ''}`} role="search">
      <SearchIcon />
      <input
        ref={searchInput}
        type="search"
        enterKeyHint="search"
        placeholder={scopeAll ? 'Im ganzen Tresor suchen' : 'Suchen'}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Suche"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {query && <button className="search-clear" onClick={() => { setQuery(''); searchInput.current?.focus(); }} aria-label="Eingabe löschen"><XCircleIcon /></button>}
    </div>
  );
  const scopeBar = inFolder && query.trim() !== '' && (
    <div className="fm-scope seg-wrap">
      <div className="seg" role="radiogroup" aria-label="Suchbereich">
        <SegThumb index={scopeAll ? 1 : 0} count={2} />
        <button role="radio" aria-checked={!scopeAll} className={!scopeAll ? 'on' : ''} onClick={() => setScopeAll(false)}>„{folderName}“</button>
        <button role="radio" aria-checked={scopeAll} className={scopeAll ? 'on' : ''} onClick={() => setScopeAll(true)} title="Durchsucht die Namen aller Ordner (Index wird einmalig aufgebaut)">ganzer Tresor</button>
      </div>
    </div>
  );
  const filterChips = (
    <div className="chips fm-chips" role="toolbar" aria-label="Filter">
      {KIND_FILTERS.map(([k, l, icon]) => (
        <button key={k} className={`chip${kindFilter === k ? ' on' : ''}`} aria-pressed={kindFilter === k} onClick={() => setKindFilter(kindFilter === k && k !== 'all' ? 'all' : k)}>{icon}{l}</button>
      ))}
      <button className={`chip${dateFilter !== 'any' || sizeFilter !== 'any' ? ' on' : ''}`} onClick={(e) => fromButton(e, filterMenu, 'Filter', 'start')} aria-haspopup="menu">
        <SliderIcon />{dateFilter !== 'any' ? DATE_FILTERS.find((d) => d[0] === dateFilter)![1] : sizeFilter !== 'any' ? SIZE_FILTERS.find((d) => d[0] === sizeFilter)![1] : 'Datum & Größe'}
      </button>
    </div>
  );

  const banners = (
    <>
      {!writable && (
        <p className="fm-banner"><LockIcon /><span><strong>Schreibgeschützt</strong> – dieser Browser erlaubt keinen Schreibzugriff auf Ordner (Chrome oder Edge verwenden).</span></p>
      )}
      {staged && (
        <details className="fm-banner fm-banner-staged">
          <summary><UploadIcon /><span><strong>Änderungspaket-Modus</strong> – Neues wird verschlüsselt gesammelt{pending.files > 0 ? ` (${pending.files} bereit)` : ''}.</span><ChevronDownIcon className="fm-banner-chev" /></summary>
          <p>
            Dieser Browser kann nicht direkt in den Tresor-Ordner schreiben. Ansehen, Suchen und Herunterladen funktionieren normal.
            Neu Hochgeladenes wird verschlüsselt gesammelt und lässt sich als <strong>Änderungspaket</strong> herunterladen. Vorhandene Dateien können hier nicht gelöscht oder
            umbenannt werden (dafür Chrome, Edge oder Opera am Computer nutzen).
          </p>
        </details>
      )}
      {indexing !== null && needIndex && <p className="fm-banner fm-banner-quiet"><span className="spinner"><i /><i /><i /><i /><i /><i /><i /><i /></span> Durchsuche Tresor … {indexing.toLocaleString('de-DE')} Einträge</p>}
      {loadError && inFolder && <p className="alert alert-error" role="alert"><InfoIcon /><span>{loadError}</span></p>}
      {listing && listing.skipped > 0 && inFolder && !searchingAll && (
        <p className="fm-banner fm-banner-quiet">{listing.skipped} Einträge konnten nicht entschlüsselt werden (z. B. Sync-Konfliktkopien) und werden nicht angezeigt.</p>
      )}
    </>
  );

  const emptyState = (() => {
    if (loading && inFolder) return null;
    if (indexing !== null && needIndex) return null;
    if (shownRows.length > 0) return null;
    if (query || filtering) {
      return (
        <div className="empty-state">
          <SearchIcon />
          <h3>Keine Treffer</h3>
          <p>{query ? `Nichts passt zu „${query}“${filtering ? ' mit diesen Filtern' : ''}.` : 'Nichts passt zu diesen Filtern.'}</p>
          {filtering && <button className="btn" onClick={() => { setKindFilter('all'); setDateFilter('any'); setSizeFilter('any'); }}>Filter zurücksetzen</button>}
          {!scopeAll && query && inFolder && <button className="btn" onClick={() => setScopeAll(true)}>Im ganzen Tresor suchen</button>}
        </div>
      );
    }
    return (
      <div className="empty-state">
        <FolderGlyph className="empty-folder" />
        <h3>Dieser Ordner ist leer</h3>
        {writable ? <p>{compact ? 'Lade Fotos, Videos oder Dokumente hoch – sie werden vorher verschlüsselt.' : 'Zieh Dateien hierher, um sie verschlüsselt hinzuzufügen.'}</p> : <p>Hier liegt noch nichts.</p>}
        {writable && <button className="btn btn-primary" onClick={() => fileInput.current?.click()}><UploadIcon /> Dateien hinzufügen</button>}
      </div>
    );
  })();

  const content = place.kind === 'browse' ? (
    <BrowseHome
      vault={vault}
      folders={rootDirs}
      writable={writable}
      onOpenRoot={() => navigate([], { kind: 'folder' })}
      onOpenFolder={(f) => navigate([{ dirId: f.dirId!, name: f.name }], { kind: 'folder' })}
      onSpace={() => setSpace(true)}
    />
  ) : (
    <>
      {loading && !listing && inFolder && !searchingAll ? (
        <Skeleton view={view === 'list' ? 'list' : 'icons'} count={compact ? 9 : 14} />
      ) : view === 'list' ? (
        <ListView {...viewProps} sort={sort} onSort={sortBy} swipe={compact ? swipe : undefined} />
      ) : view === 'columns' ? (
        <ColumnsView {...viewProps} vault={vault} trail={trail} showHidden={showHidden} reloadTick={reloadTick}
          onNavigate={(t) => setTrail(t)}
          onReveal={(t, e) => { setTrail(t); pendingSelect.current = keyOf(e); }}
          selectedFile={single?.kind === 'file' ? single : null} />
      ) : view === 'gallery' ? (
        <GalleryView {...viewProps} vault={vault} focus={galleryFocus} images={images} onOpen={(e) => { const r = shownRows.find((x) => keyOf(x.entry) === keyOf(e)); if (r) void openRow(r); }} />
      ) : (
        <IconsView {...viewProps} iconSize={iconSize} />
      )}
      {emptyState}
    </>
  );

  // In einer übergeordneten Spalte angeklickte Datei nach dem Laden auswählen
  const pendingSelect = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingSelect.current || !listing) return;
    const k = pendingSelect.current;
    pendingSelect.current = null;
    const i = visibleKeys.indexOf(k);
    if (i >= 0) selectOnly(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing]);

  // Auswahlrechteck (Gummiband) mit der Maus – wie im Finder; die Treffer werden aus dem festen Raster berechnet
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const band = useRef<{ x0: number; y0: number; base: Set<string>; moved: boolean } | null>(null);
  const onBackgroundPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || compact || (view !== 'icons' && view !== 'list')) return;
    if ((e.target as HTMLElement).closest('.fm-item, button, input, a, details, .fm-list-head, .fm-banner, .empty-state')) return;
    const list = layout.current.list;
    const sc = e.currentTarget as HTMLElement;
    if (!list || e.clientX > sc.getBoundingClientRect().left + sc.clientWidth) return; // Bildlaufleiste
    const r = list.getBoundingClientRect();
    band.current = { x0: e.clientX - r.left, y0: e.clientY - r.top, base: e.metaKey || e.ctrlKey || e.shiftKey ? new Set(selected) : new Set(), moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onBackgroundPointerMove = (e: React.PointerEvent) => {
    const b = band.current;
    const { list, cols, rowH, colW } = layout.current;
    if (!b || !list || !rowH) return;
    const r = list.getBoundingClientRect();
    const x1 = e.clientX - r.left, y1 = e.clientY - r.top;
    if (!b.moved && Math.hypot(x1 - b.x0, y1 - b.y0) < 4) return;
    b.moved = true;
    const box = { x: Math.min(b.x0, x1), y: Math.min(b.y0, y1), w: Math.abs(x1 - b.x0), h: Math.abs(y1 - b.y0) };
    setMarquee(box);
    const cw = colW ?? r.width;
    const n = new Set(b.base);
    const r0 = Math.max(0, Math.floor(box.y / rowH)), r1 = Math.floor((box.y + box.h) / rowH);
    for (let row = r0; row <= r1; row++) {
      for (let c = 0; c < cols; c++) {
        const i = row * cols + c;
        if (i >= visibleKeys.length) break;
        const ix = c * cw;
        if (ix + cw - 6 > box.x && ix + 6 < box.x + box.w) n.add(visibleKeys[i]);
      }
    }
    setSelected(n);
    const s = scroller.current;
    if (s) {
      const sr = s.getBoundingClientRect();
      if (e.clientY > sr.bottom - 24) s.scrollTop += 14;
      else if (e.clientY < sr.top + 24) s.scrollTop -= 14;
    }
  };
  const onBackgroundPointerUp = () => {
    const b = band.current;
    band.current = null;
    setMarquee(null);
    if (b?.moved) suppressClick.current = true;
  };
  const suppressClick = useRef(false);

  const onBackgroundClick = (e: React.MouseEvent) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if ((e.target as HTMLElement).closest('.fm-item, button, input, a, details, .fm-list-head')) return;
    if (!selectMode) setSelected(new Set());
  };
  const onBackgroundMenu = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('.fm-item, input, a')) return;
    e.preventDefault();
    if (lastPointer.current === 'touch') return;
    setSelected(new Set());
    openFolderMenu(e.clientX, e.clientY);
  };

  // Ziehen zum Aktualisieren (Handy): oben nach unten ziehen lädt den Ordner neu
  const ptr = useRef<{ y0: number; active: boolean } | null>(null);
  const ptrEl = useRef<HTMLDivElement>(null);
  const ptrSpring = useRef<SpringValue | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const setPull = (v: number) => {
    const el = ptrEl.current;
    if (!el) return;
    el.style.setProperty('--pull', String(Math.min(1, v / 70)));
    el.style.transform = `translate3d(0, ${Math.min(v, 90) * 0.55}px, 0)`;
  };
  ptrSpring.current ??= new SpringValue(0, setPull);
  const onTouchStart = (e: React.TouchEvent) => { if (compact && (scroller.current?.scrollTop ?? 1) <= 0 && inFolder && !selecting) ptr.current = { y0: e.touches[0].clientY, active: false }; };
  const onTouchMove = (e: React.TouchEvent) => {
    const p = ptr.current;
    if (!p) return;
    const dy = e.touches[0].clientY - p.y0;
    if (dy <= 0 || (scroller.current?.scrollTop ?? 0) > 0) { if (p.active) ptrSpring.current?.set(0); ptr.current = null; return; }
    p.active = true;
    ptrSpring.current?.set(dy * 0.8);
  };
  const onTouchEnd = () => {
    const p = ptr.current;
    ptr.current = null;
    if (!p?.active) return;
    if ((ptrSpring.current?.value ?? 0) >= 70) {
      haptic('medium');
      setRefreshing(true);
      ptrSpring.current?.to(70, { response: 0.3 });
      afterChange();
      window.setTimeout(() => { setRefreshing(false); ptrSpring.current?.to(0, { response: 0.35 }); }, 700);
    } else ptrSpring.current?.to(0, { response: 0.3 });
  };

  const viewSwitch = (
    <div className="seg fm-viewseg" role="radiogroup" aria-label="Darstellung">
      <SegThumb index={['icons', 'list', 'columns', 'gallery'].indexOf(view)} count={4} />
      {([['icons', 'Symbole', GridIcon], ['list', 'Liste', ListIcon], ['columns', 'Spalten', ColumnsIcon], ['gallery', 'Galerie', GalleryIcon]] as const).map(([v, label, Icon], i) => (
        <button key={v} role="radio" aria-checked={view === v} aria-label={label} data-view-switch={v} title={`Als ${label} (${MOD}${i + 1})`} className={view === v ? 'on' : ''} disabled={(v === 'columns') && (withTrail || !inFolder)} onClick={() => setView(v)}><Icon /></button>
      ))}
    </div>
  );
  const crumbs = (
    <nav className="fm-pathbar" aria-label="Ordnerpfad">
      <button className={`crumb ${dropTarget === 'crumb:' ? 'drop-target' : ''}`} onClick={() => setTrail([])} disabled={trail.length === 0 && inFolder} {...dropProps([], 'crumb:')}>
        <LockFillIcon className="fm-path-icon" /> {vaultName}
      </button>
      {inFolder && trail.map((c, i) => (
        <span key={c.dirId} className="crumb-wrap">
          <ChevronIcon className="fm-path-sep" />
          <button className={`crumb ${dropTarget === `crumb:${c.dirId}` ? 'drop-target' : ''}`} onClick={() => setTrail(trail.slice(0, i + 1))} disabled={i === trail.length - 1} {...dropProps(trail.slice(0, i + 1), `crumb:${c.dirId}`)}>
            <FolderGlyph className="fm-path-folder" /> {c.name}
          </button>
        </span>
      ))}
      {!inFolder && <span className="crumb-wrap"><ChevronIcon className="fm-path-sep" /><span className="crumb current">{folderName}</span></span>}
    </nav>
  );

  const sideItem = (key: string, on: boolean, icon: ReactNode, label: string, onClick: () => void, extra?: ReactNode, drop?: Crumb[]) => (
    <button key={key} className={`fm-side-item${on ? ' on' : ''}${dropTarget === `side:${key}` ? ' drop-target' : ''}`} onClick={onClick} title={label} {...(drop ? dropProps(drop, `side:${key}`) : {})}>
      {icon}<span>{label}</span>{extra}
    </button>
  );

  const fmClass = `fm${compact ? ' fm-compact' : ''}${sidebar && !compact ? ' with-sidebar' : ''}${transfers.length > 0 ? ' has-transfers' : ''}${selecting ? ' selecting' : ''}${scrolled ? ' is-scrolled' : ''}`;

  return (
    <div className={fmClass} onDragOver={onDragOver} onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)} onDrop={onDrop}>
      {!compact && sidebar && (
        <aside className="fm-sidebar" aria-label="Seitenleiste">
          <div className="fm-side-section">Tresor</div>
          {sideItem('root', inFolder && trail.length === 0, <LockIcon className="tint-accent" />, vaultName, () => setTrail([]), undefined, [])}
          <div className="fm-side-section">Ordner</div>
          {rootDirs.slice(0, 40).map((d) => {
            const t = [{ dirId: d.dirId!, name: d.name }];
            return sideItem(`dir:${d.dirId}`, inFolder && trail[0]?.dirId === d.dirId, <FolderIcon className="tint-accent" />, d.name, () => setTrail(t), undefined, t);
          })}
          <div className="fm-side-section">Werkzeuge</div>
          {sideItem('space', false, <PieIcon className="tint-accent" />, 'Speicherplatz', () => setSpace(true))}
          {sideItem('settings', false, <GearIcon className="tint-accent" />, 'Einstellungen', () => setDialog({ type: 'settings' }))}
          <div className="fm-side-foot">
            <small title={formatText}>{formatText}</small>
            <LegalLinks className="legal-links fm-legal" />
          </div>
        </aside>
      )}

      <div className="fm-main">
        {compact ? (
          <header className={`fm-nav${scrolled ? ' scrolled' : ''}`}>
            <div className="fm-nav-left">
              {selecting ? (
                <button className="bar-btn" onClick={() => setSelected(allSelected ? new Set() : new Set(visibleKeys))}>{allSelected ? 'Keine' : 'Alle'}</button>
              ) : deep && place.kind !== 'browse' ? (
                <button className="bar-btn fm-back" onClick={() => (inFolder && trail.length ? setTrail(trail.slice(0, -1)) : navigate([], { kind: 'browse' }))} aria-label={`Zurück zu ${parentName}`}><BackIcon /> <span>{parentName}</span></button>
              ) : place.kind === 'folder' ? (
                <button className="bar-btn fm-back" onClick={() => navigate([], { kind: 'browse' })} aria-label="Durchsuchen"><BackIcon /> <span>Durchsuchen</span></button>
              ) : null}
            </div>
            <div className="fm-nav-title" aria-hidden={!scrolled && !selecting}>
              {selecting ? (selected.size ? `${selected.size} ausgewählt` : 'Objekte auswählen') : folderName}
            </div>
            <div className="fm-nav-right">
              {clip && writable && inFolder && !selecting && <button className="glass-btn" onClick={paste} aria-label={`Einfügen (${clip.entries.length})`}><PasteIcon /></button>}
              {selecting ? (
                <button className="bar-btn strong" onClick={() => { setSelectMode(false); setSelected(new Set()); }}>Fertig</button>
              ) : place.kind === 'browse' ? (
                <button className="glass-btn" onClick={onLock} aria-label="Sperren"><LockIcon /></button>
              ) : (
                <>
                  {shownRows.length > 0 && <button className="glass-btn" onClick={() => { setSelectMode(true); setSelected(new Set()); }} aria-label="Auswählen"><SelectIcon /></button>}
                  <button className="glass-btn" onClick={(e) => fromButton(e, mobileMenu, 'Mehr')} aria-label="Mehr" aria-haspopup="menu"><EllipsisIcon /></button>
                </>
              )}
            </div>
          </header>
        ) : (
          <header className="fm-toolbar">
            <button className={`fm-tool${sidebar ? ' on' : ''}`} onClick={() => setSidebar(!sidebar)} aria-label="Seitenleiste" aria-pressed={sidebar} title="Seitenleiste ein/aus"><SidebarIcon /></button>
            <div className="fm-nav-pair">
              <button className="fm-tool" onClick={goBack} disabled={!hist.back.length} aria-label="Zurück" title={`Zurück (${MOD}[)`}><BackIcon /></button>
              <button className="fm-tool" onClick={goForward} disabled={!hist.fwd.length} aria-label="Vor" title={`Vor (${MOD}])`}><ChevronIcon /></button>
            </div>
            <div className="fm-title-wrap">
              <h1 className="fm-title" title={folderName}>{folderName}</h1>
              <span className="fm-subtitle">{statusText}</span>
            </div>
            <div className="fm-toolbar-space" />
            {viewSwitch}
            <button className="fm-tool fm-tool-menu" onClick={(e) => fromButton(e, sortMenu, 'Sortieren')} aria-label="Sortieren" aria-haspopup="menu" title="Sortieren"><SortIcon /><ChevronDownIcon className="fm-tool-chev" /></button>
            <span className="fm-toolbar-sep" />
            {clip && writable && inFolder && (
              <button className="btn fm-paste" onClick={paste} title={`${clip.mode === 'move' ? 'Ausgeschnittenes hierher verschieben' : 'Kopiertes hier einfügen'} (${MOD}V)`}><PasteIcon /> Einfügen ({clip.entries.length})</button>
            )}
            {staged && pending.files > 0 && (
              <button className="btn btn-primary fm-paste" onClick={() => setDialog({ type: 'export' })}><DownloadIcon /> Änderungspaket ({pending.files})</button>
            )}
            <button className="fm-tool" onClick={() => doDownload(selectedEntries)} disabled={!selectedEntries.length} aria-label="Herunterladen" title="Entschlüsselt herunterladen"><DownloadIcon /></button>
            <button className="fm-tool fm-tool-menu" onClick={(e) => (selectedEntries.length ? fromButton(e, () => itemMenu(selectedEntries, singleRow ?? undefined), 'Aktionen') : fromButton(e, folderMenu, 'Ordneraktionen'))} aria-label="Weitere Aktionen" aria-haspopup="menu" title="Aktionen"><EllipsisIcon /><ChevronDownIcon className="fm-tool-chev" /></button>
            {writable && inFolder && (
              <>
                <span className="fm-toolbar-sep" />
                <button className="fm-tool" onClick={() => setDialog({ type: 'newFolder' })} aria-label="Neuer Ordner" title={`Neuer Ordner (${MOD}⇧N)`}><FolderPlusIcon /></button>
                <button className="fm-tool" onClick={() => fileInput.current?.click()} aria-label="Dateien hochladen" title="Dateien hochladen (verschlüsselt)"><UploadIcon /></button>
              </>
            )}
            {searchField}
            <button className="fm-tool" onClick={onLock} aria-label="Sperren" title={`Sperren (${MOD}L)`}><LockIcon /></button>
          </header>
        )}

        {!compact && (query.trim() !== '' || filtering) && place.kind !== 'browse' && (
          <div className="fm-filterbar">
            {scopeBar}
            <span className="fm-filter-label">Art</span>
            <button className="fm-popup" onClick={(e) => fromButton(e, () => KIND_FILTERS.map(([k, l, icon]) => ({ label: l, icon: icon ?? undefined, checked: kindFilter === k, onSelect: () => setKindFilter(k) })), 'Art', 'start')}>{KIND_FILTERS.find((k) => k[0] === kindFilter)![1]}<ChevronDownIcon /></button>
            <span className="fm-filter-label">Geändert</span>
            <button className="fm-popup" onClick={(e) => fromButton(e, () => DATE_FILTERS.map(([k, l]) => ({ label: l, checked: dateFilter === k, onSelect: () => setDateFilter(k) })), 'Geändert', 'start')}>{DATE_FILTERS.find((k) => k[0] === dateFilter)![1]}<ChevronDownIcon /></button>
            <span className="fm-filter-label">Größe</span>
            <button className="fm-popup" onClick={(e) => fromButton(e, () => SIZE_FILTERS.map(([k, l]) => ({ label: l, checked: sizeFilter === k, onSelect: () => setSizeFilter(k) })), 'Größe', 'start')}>{SIZE_FILTERS.find((k) => k[0] === sizeFilter)![1]}<ChevronDownIcon /></button>
            {filtering && <button className="link-btn fm-filter-reset" onClick={() => { setKindFilter('all'); setDateFilter('any'); setSizeFilter('any'); }}>Zurücksetzen</button>}
          </div>
        )}

        <div
          className={`fm-scroll fm-view-${place.kind === 'browse' ? 'browse' : view}`}
          ref={scroller}
          onClick={onBackgroundClick}
          onContextMenu={onBackgroundMenu}
          onPointerDown={onBackgroundPointerDown}
          onPointerMove={onBackgroundPointerMove}
          onPointerUp={onBackgroundPointerUp}
          onPointerCancel={onBackgroundPointerUp}
          onTouchStart={onTouchStart}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onScroll={compact ? (e) => { const s = e.currentTarget.scrollTop > 44; if (s !== scrolled) setScrolled(s); } : undefined}
          aria-busy={loading}
        >
          {compact && (
            <div className="fm-ptr" ref={ptrEl} aria-hidden={!refreshing}>
              <span className={`spinner${refreshing ? '' : ' paused'}`}><i /><i /><i /><i /><i /><i /><i /><i /></span>
            </div>
          )}
          {compact && (
            <div className="fm-mobile-head">
              <h1 className="fm-large-title">{folderName}</h1>
              {place.kind !== 'browse' && searchField}
              {place.kind !== 'browse' && filterChips}
              {place.kind !== 'browse' && scopeBar}
            </div>
          )}
          {banners}
          {content}
          {marquee && layout.current.list && (
            <div className="fm-marquee" style={{
              left: marquee.x + layout.current.list.offsetLeft, top: marquee.y + layout.current.list.getBoundingClientRect().top - (scroller.current?.getBoundingClientRect().top ?? 0) + (scroller.current?.scrollTop ?? 0),
              width: marquee.w, height: marquee.h,
            }} />
          )}
          {compact && !loading && (
            <footer className="fm-mobile-foot">
              {place.kind !== 'browse' && <span>{statusText}</span>}
              <small>{formatText}</small>
              <LegalLinks />
            </footer>
          )}
        </div>

        {!compact && (
          <footer className="fm-statusbar">
            {crumbs}
            <span className="fm-status-text">{statusText}{selected.size ? `, ${selected.size} ausgewählt` : ''}</span>
            {view === 'icons' && place.kind !== 'browse' && (
              <input className="fm-zoom" type="range" min={56} max={176} step={8} value={iconSize} onChange={(e) => setIconSize(Number(e.target.value))} aria-label="Symbolgröße" title="Symbolgröße" />
            )}
          </footer>
        )}

        {compact && (selecting ? (
          <nav className="fm-tabbar fm-selectbar glass-bar" aria-label="Auswahl-Aktionen">
            <button disabled={!selectedEntries.length} onClick={() => doDownload(selectedEntries)} aria-label="Sichern"><DownloadIcon /><span>Sichern</span></button>
            {writable && <button disabled={!selectedEntries.length} onClick={() => setDialog({ type: 'pick', mode: 'move', entries: selectedEntries })} aria-label="Bewegen"><MoveIcon /><span>Bewegen</span></button>}
            {writable && <button className="danger" disabled={!canEdit(selectedEntries)} onClick={() => setDialog({ type: 'delete', entries: selectedEntries })} aria-label="Löschen"><TrashIcon /><span>Löschen</span></button>}
            <button disabled={!selectedEntries.length} onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.right, y: r.top - 8, items: itemMenu(selectedEntries, singleRow ?? undefined), label: 'Aktionen', align: 'end' }); }} aria-label="Mehr Aktionen"><EllipsisIcon /><span>Mehr</span></button>
          </nav>
        ) : (
          <nav className="fm-tabbar glass-bar" aria-label="Bereiche">
            <TabLens index={0} />
            <button className="on" aria-current="page" onClick={() => { if (deep) navigate([], { kind: 'browse' }); else scroller.current?.scrollTo({ top: 0, behavior: 'smooth' }); }}>
              <FolderFillIcon className="fm-tab-folder" /><span>Dateien</span>
            </button>
            <button onClick={() => setSpace(true)}><PieIcon /><span>Speicher</span></button>
            <button onClick={() => setDialog({ type: 'settings' })}><GearIcon /><span>Einstellungen</span></button>
          </nav>
        ))}
      </div>

      <input ref={fileInput} type="file" multiple hidden onChange={(e) => {
        if (e.target.files) doUpload(Array.from(e.target.files, (file) => ({ file, folder: [] })));
        e.target.value = '';
      }} />
      <input ref={folderInput} type="file" hidden multiple
        // @ts-expect-error webkitdirectory ist nicht in den React-Typen
        webkitdirectory=""
        onChange={(e) => {
          if (e.target.files) doUpload(itemsFromFileList(e.target.files));
          e.target.value = '';
        }} />

      {(notice || undo) && (
        <div className="toasts" style={{ ['--toast-lift' as string]: compact ? '76px' : '36px' }}>
          {notice && (
            <p className={`toast${notice.kind ? ` ${notice.kind}` : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
              {notice.kind === 'error' ? <InfoIcon /> : notice.kind === 'ok' ? <CheckCircleFillIcon /> : <InfoIcon />}
              <span>{notice.text}</span> <button className="btn btn-plain" onClick={() => setNotice(undefined)}>OK</button>
            </p>
          )}
          {undo && (
            <p className="toast undo-bar" role="status">
              <UndoIcon /><span>{undo.text}</span> <button className="btn" onClick={undo.run}>Rückgängig</button>
              <button className="btn btn-plain" onClick={() => setUndo(null)} aria-label="Hinweis schließen">OK</button>
            </p>
          )}
        </div>
      )}

      {dragging && writable && (
        <div className="drop-overlay"><div className="drop-card"><UploadIcon /><strong>Zum Hinzufügen loslassen</strong><span>Wird vor dem Speichern in „{folderName}“ verschlüsselt</span></div></div>
      )}

      <TransferPanel transfers={transfers} onCancel={cancel} onDismiss={dismiss} onClear={clearFinished} compact={compact} />

      {menu && <Menu {...menu} onClose={() => setMenu(null)} />}

      {preview && (
        <Preview
          vault={vault}
          entry={preview}
          siblings={previewable}
          thumbs={thumbs}
          images={images}
          where={withTrail ? undefined : [vaultName, ...trail.map((c) => c.name)].join(' › ')}
          onNavigate={(e) => {
            void vault.withMetadata(e).then(setPreview);
            const i = visibleKeys.indexOf(keyOf(e));
            if (i >= 0) { anchor.current = i; setSelected(new Set([keyOf(e)])); reveal(i); }
          }}
          onDownload={(e) => doDownload([e])}
          onDelete={writable ? (e) => { if (canEdit([e])) { setPreview(null); setDialog({ type: 'delete', entries: [e] }); } } : undefined}
          onClose={() => setPreview(null)}
        />
      )}
      {space && (
        <SpaceScreen
          vault={vault}
          start={inFolder ? trail : []}
          thumbs={thumbs}
          onClose={(changed) => { setSpace(false); if (changed) afterChange(); }}
          onReveal={(t, changed) => { setSpace(false); setQuery(''); setTrail(t); if (changed) afterChange(); }}
          onDownload={doDownload}
        />
      )}
      {dialog?.type === 'export' && <ExportDialog pending={pending} onExport={doExport} onClose={() => setDialog(null)} />}
      {dialog?.type === 'pick' && (
        <FolderPicker vault={vault} mode={dialog.mode} entries={dialog.entries} start={trail} onPick={(t) => doTransfer(dialog.mode, dialog.entries, t)} onClose={() => setDialog(null)} />
      )}
      {dialog?.type === 'newFolder' && (
        <PromptDialog title="Neuer Ordner" label="Name des Ordners" initial="Neuer Ordner" confirmLabel="Anlegen" message={<p>in „{folderName}“</p>} onSubmit={doNewFolder} onClose={() => setDialog(null)} />
      )}
      {dialog?.type === 'rename' && (
        <PromptDialog title="Umbenennen" label="Neuer Name" initial={dialog.entry.name} confirmLabel="Umbenennen" onSubmit={(n) => doRename(dialog.entry, n)} onClose={() => setDialog(null)} />
      )}
      {dialog?.type === 'info' && <InfoSheet vault={vault} entry={dialog.entry} trail={dialog.trail} thumbs={thumbs} onClose={() => setDialog(null)} />}
      {dialog?.type === 'shortcuts' && <ShortcutsSheet onClose={() => setDialog(null)} />}
      {dialog?.type === 'settings' && (
        <SettingsSheet
          vault={vault}
          showHidden={showHidden}
          onShowHidden={setShowHidden}
          onSpace={() => { setDialog(null); setSpace(true); }}
          onShortcuts={() => setDialog({ type: 'shortcuts' })}
          onLock={onLock}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'delete' && (
        <ConfirmDialog
          title={dialog.entries.length === 1 ? `„${dialog.entries[0].name}“ löschen?` : `${dialog.entries.length} Objekte löschen?`}
          danger
          confirmLabel={dialog.entries.length === 1 ? 'Löschen' : `${dialog.entries.length} Objekte löschen`}
          message={<p>{dialog.entries.some((e) => e.kind === 'directory') ? 'Ordner werden samt Inhalt gelöscht. ' : ''}Das lässt sich nicht rückgängig machen.</p>}
          onConfirm={() => doDelete(dialog.entries)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/** Der weiße „Knopf“ eines Segment-Schalters, der zum gewählten Segment gleitet. */
export function SegThumb({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return <span className="seg-thumb" aria-hidden="true" style={{ width: `calc((100% - 4px) / ${count})`, transform: `translateX(calc(${index} * 100% + 2px))` }} />;
}

/** Die Glas-Linse der Tab-Leiste (iOS 26), gleitet per Feder zum aktiven Tab. */
function TabLens({ index }: { index: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const s = useRef<SpringValue | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    s.current ??= new SpringValue(index, (v) => { el.style.transform = `translateX(${v * 100}%)`; });
    if (reducedMotion()) s.current.set(index);
    else s.current.to(index, { response: 0.36, damping: 0.78 });
  }, [index]);
  useEffect(() => () => s.current?.stop(), []);
  return <span ref={ref} className="tab-lens" aria-hidden="true" />;
}
