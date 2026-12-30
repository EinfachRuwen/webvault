// „Aufräumen“: doppelte Dateien, ähnliche Bilder, Überbleibsel und Bildschirmfotos in einer Ansicht.
// Bewusst ohne eigene Abhängigkeiten zum Design (Dialog, Vorschaubild und Speicherzugriff kommen von außen): Dieselbe Datei
// läuft in Tresorfeed und in beiden Designs von WebVault. Die Logik steht in cleanup.ts.
import { type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../vault/vault';
import { errorMessage, formatBytes, formatDate } from '../ui/format';
import { type DirNode, eachLimit, type FileRef, keyOf } from './scan';
import {
  checkBeforeDelete, type ExactProgress, type ExactResult, findExact, findLeftovers, findSimilar, Groups, type HashMemo, internalSizes,
  type KeepRule, type Look, type LookedAt, newMemo, rankExact, redundantDirs, refKey, relevantFiles, sameSize, type SimilarGroup, spare, stillEmpty,
  leftoverKind,
} from './cleanup';
import { lookAt } from './look';

interface ThumbLike { url: string; width: number; height: number; duration?: number }
/** Papierkorb des Tresors; ohne ihn wird endgültig gelöscht */
export interface CleanupTrash {
  put(entry: VaultEntry, from: string[]): Promise<unknown>;
  restore(item: unknown): Promise<unknown>;
  empty(): Promise<unknown>;
}
/** Gemerktes für die Dauer der geöffneten Speicheransicht: Wer noch einmal sucht, wartet nicht noch einmal. */
export interface CleanupMemo { hashes: HashMemo; looks: Map<string, Look | null> }
export const newCleanupMemo = (): CleanupMemo => ({ hashes: newMemo(), looks: new Map() });

export interface CleanupProps {
  vault: Vault;
  root: DirNode;
  /** zählt hoch, wenn sich `root` in sich geändert hat */
  version: number;
  rootName: string;
  canDelete: boolean;
  /** Cloud-Speicher oder Fernzugriff: Vergleichen lädt Daten, deshalb erst auf Knopfdruck */
  cloud: boolean;
  memo: CleanupMemo;
  Visual: ComponentType<{ entry: VaultEntry }>;
  Confirm: ComponentType<{ title: string; message: ReactNode; confirmLabel: string; danger?: boolean; onConfirm: () => void; onClose: () => void }>;
  thumbKind: (e: VaultEntry) => 'image' | 'video' | null;
  thumb: (e: VaultEntry, signal: AbortSignal) => Promise<ThumbLike | null>;
  /** Original zum Anzeigen (HEIC schon umgewandelt) */
  picture: (e: VaultEntry, signal: AbortSignal) => Promise<Blob>;
  trash: CleanupTrash | null;
  /** Schlüssel (keyOf) derer, die Favorit sind, einen Tag haben oder in einem Album liegen: sollen möglichst bleiben */
  prized?: (entries: VaultEntry[]) => Promise<Set<string>>;
  onReveal: (trail: Crumb[]) => void;
  onRemoved: (entries: VaultEntry[]) => void;
  onRestored: () => void;
  onClose: () => void;
}

type Section = 'exact' | 'similar' | 'rest' | 'shots';
type Exact = { phase: 'idle' } | { phase: 'running'; p?: ExactProgress } | { phase: 'done'; r: ExactResult };
type Similar = { phase: 'idle' } | { phase: 'running'; done: number; total: number } | { phase: 'done'; groups: SimilarGroup[]; seen: number; total: number; blind: number };
interface Done { count: number; bytes: number; items: unknown[]; skipped: number; error?: string }

const PAGE = 30;
const num = (n: number) => n.toLocaleString('de');
const files = (n: number) => `${num(n)} ${n === 1 ? 'Datei' : 'Dateien'}`;
const sum = (l: FileRef[]) => l.reduce((s, f) => s + (f.entry.size ?? 0), 0);
const breathe = () => new Promise<void>((r) => { setTimeout(r, 0); });

const Icon = ({ d }: { d: string }) => <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const CHECK = 'M5 12.5l4.5 4.5L19 7.5';
const BIN = 'M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5';
const FOLDER = 'M3 7.5a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';
const BACK = 'M15 5l-7 7 7 7';
const SPLIT = 'M12 3v18M7 8l-4 4 4 4M17 8l4 4-4 4';

export function CleanupView(props: CleanupProps) {
  const { vault, root, version, rootName, canDelete, cloud, memo, Visual, Confirm, thumbKind, thumb, trash, prized: loadPrized, onReveal, onRemoved, onClose } = props;
  const [section, setSection] = useState<Section>('exact');
  const [exact, setExact] = useState<Exact>({ phase: 'idle' });
  const [similar, setSimilar] = useState<Similar>({ phase: 'idle' });
  const [rule, setRule] = useState<KeepRule>('smart');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [shown, setShown] = useState(PAGE);
  const [ask, setAsk] = useState<'trash' | 'forever' | 'empty' | null>(null);
  const [work, setWork] = useState<{ label: string; done: number; total: number } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [note, setNote] = useState('');
  const [trashed, setTrashed] = useState(0);
  const [prizedKeys, setPrizedKeys] = useState<ReadonlySet<string>>(new Set());
  const prized = useCallback((e: VaultEntry) => prizedKeys.has(keyOf(e)), [prizedKeys]);
  const [compare, setCompare] = useState<FileRef[] | null>(null);
  const job = useRef<AbortController | null>(null);
  const lookJob = useRef<AbortController | null>(null);
  const deleting = useRef(false);
  /** Während der Suche von Hand Umgeschaltetes – darüber geht die Empfehlung am Ende nicht hinweg */
  const touched = useRef(new Set<string>());
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);

  const place = useCallback((t: Crumb[]) => [rootName, ...t.map((c) => c.name)].join(' › '), [rootName]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => relevantFiles(root), [root, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const left = useMemo(() => findLeftovers(root), [root, version]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const inner = useMemo(() => internalSizes(root), [root, version]);
  const candidates = useMemo(() => sameSize(all), [all]);
  const media = useMemo(() => all.filter((f) => !leftoverKind(f.entry) && thumbKind(f.entry)), [all, thumbKind]);

  const ranked = useMemo(() => {
    const groups = exact.phase === 'done' ? exact.r.groups : exact.phase === 'running' ? exact.p?.groups ?? [] : [];
    return groups.map((g) => rankExact(g, rule, prized));
  }, [exact, rule, prized]);
  const twins = useMemo(() => (exact.phase === 'done' ? redundantDirs(root, exact.r.groups) : []), [exact, root]);
  const looks = similar.phase === 'done' ? similar.groups : [];
  const groupList = useMemo(() => [...ranked.map((r) => r.files), ...looks.map((g) => g.files.map((f) => f.ref))], [ranked, looks]);
  const guard = useMemo(() => new Groups(groupList), [groupList]);

  // Alles Auswählbare unter seinem Schlüssel: Dateien und leere Ordner
  const byKey = useMemo(() => new Map(all.map((f) => [refKey(f), f])), [all]);
  const emptyByKey = useMemo(() => new Map(left.dirs.filter((d) => d.entry).map((d) => [keyOf(d.entry!), d])), [left]);
  const chosen = useMemo(() => [...selected].flatMap((k) => byKey.get(k) ?? []), [selected, byKey]);
  const chosenDirs = useMemo(() => [...selected].flatMap((k) => emptyByKey.get(k) ?? []), [selected, emptyByKey]);
  const chosenBytes = sum(chosen);
  const count = chosen.length + chosenDirs.length;

  const removable = useCallback((e: VaultEntry | undefined) => canDelete && !!e && e.removable !== false, [canDelete]);
  const recommend = useCallback((r: { files: FileRef[] }[], base: ReadonlySet<string>) => {
    const g = new Groups(r.map((x) => x.files));
    return g.add(r.flatMap((x) => x.files.slice(1)).filter((f) => removable(f.entry)).map(refKey), base);
  }, [removable]);

  const flash = (t: string) => { setNote(t); };
  useEffect(() => { if (!note) return; const t = window.setTimeout(() => setNote(''), 3500); return () => window.clearTimeout(t); }, [note]);

  // ---------------------------------------------------------------- Suchen
  const askPrized = useCallback(async (list: FileRef[]) => {
    const found = loadPrized ? await loadPrized(list.map((f) => f.entry)).catch(() => new Set<string>()) : new Set<string>();
    setPrizedKeys((old) => (found.size ? new Set([...old, ...found]) : old));
    return (e: VaultEntry) => found.has(keyOf(e));
  }, [loadPrized]);
  const runExact = useCallback(async () => {
    job.current?.abort();
    const ac = new AbortController();
    job.current = ac;
    setExact({ phase: 'running' });
    touched.current.clear();
    try {
      const r = await findExact(vault, all, { signal: ac.signal, memo: memo.hashes, onProgress: (p) => { if (job.current === ac) setExact({ phase: 'running', p }); } });
      const isPrized = await askPrized(r.groups.flat());
      if (job.current !== ac) return;
      setRule('smart');
      setExact({ phase: 'done', r });
      // Bei echten Duplikaten ist die Empfehlung gefahrlos: Der Inhalt bleibt in jedem Fall erhalten
      const fresh = r.groups.filter((g) => !g.some((f) => touched.current.has(refKey(f))));
      setSelected((s) => recommend(fresh.map((g) => rankExact(g, 'smart', isPrized)), s));
    } catch (e) {
      if (job.current === ac) { setExact({ phase: 'idle' }); flash(errorMessage(e)); }
    }
  }, [vault, all, memo, askPrized, recommend]);

  // Beim Öffnen und nach „Rückgängig“ (neuer Baum); beim Cloud-Speicher erst auf Knopfdruck
  const started = useRef<DirNode | null>(null);
  useEffect(() => {
    if (started.current === root) return;
    const again = started.current !== null && exact.phase !== 'idle';
    started.current = root;
    setSimilar({ phase: 'idle' });
    if (!cloud || again) void runExact(); else setExact({ phase: 'idle' });
  }, [root, cloud, runExact, exact.phase]);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; job.current?.abort(); lookJob.current?.abort(); started.current = null; }; }, []);

  const runSimilar = async () => {
    lookJob.current?.abort();
    const ac = new AbortController();
    lookJob.current = ac;
    // Von gleichen Dateien reicht eine: Die übrigen stehen schon unter „Doppelt“
    const skip = new Set(ranked.flatMap((r) => r.files.slice(1).map(refKey)));
    const list = media.filter((f) => !skip.has(refKey(f)));
    const items: LookedAt[] = [];
    let n = 0, blind = 0, last = 0;
    setSimilar({ phase: 'running', done: 0, total: list.length });
    try {
      await eachLimit(list, 4, async (ref) => {
        if (ac.signal.aborted) return;
        const k = `${refKey(ref)}|${ref.entry.size}`;
        let look = memo.looks.get(k);
        if (look === undefined) {
          const t = await thumb(ref.entry, ac.signal).catch(() => null);
          if (ac.signal.aborted) return;
          look = t ? await lookAt(t) : null;
          memo.looks.set(k, look);
        }
        if (look) items.push({ ref, look }); else blind++;
        n++;
        const now = Date.now();
        if (now - last > 80) { last = now; setSimilar({ phase: 'running', done: n, total: list.length }); }
      });
      const groups = await findSimilar(items, { prized: await askPrized(items.map((i) => i.ref)), pause: breathe });
      if (lookJob.current === ac && live.current) setSimilar({ phase: 'done', groups, seen: n, total: list.length, blind });
    } catch (e) {
      if (lookJob.current === ac) { setSimilar({ phase: 'idle' }); flash(errorMessage(e)); }
    }
  };

  // ---------------------------------------------------------------- Auswählen
  const toggle = (k: string) => {
    if (work) return;
    touched.current.add(k);
    if (selected.has(k)) { const n = new Set(selected); n.delete(k); setSelected(n); return; }
    if (!guard.canSelect(k, selected)) { flash('Eine Datei aus jeder Gruppe bleibt immer. Wähle zuerst eine andere, die bleiben soll.'); return; }
    setSelected(new Set(selected).add(k));
  };
  const setMany = (keys: string[], on: boolean) => {
    if (on) { setSelected(guard.add(keys, selected)); return; }
    const n = new Set(selected);
    keys.forEach((k) => n.delete(k));
    setSelected(n);
  };
  const applyRule = (r: KeepRule) => {
    setRule(r);
    const n = new Set(selected);
    ranked.forEach((g) => g.files.forEach((f) => n.delete(refKey(f))));
    setSelected(recommend(ranked.map((g) => rankExact(g.files, r, prized)), n));
  };
  const chooseDir = (list: FileRef[]) => {
    // Erst die Gegenstücke behalten, dann den ganzen Ordner markieren
    const mine = new Set(list.map(refKey));
    const n = new Set(selected);
    for (const g of ranked) if (g.files.some((f) => mine.has(refKey(f)))) {
      const rest = g.files.filter((f) => !mine.has(refKey(f)));
      if (rest.length && rest.every((f) => n.has(refKey(f)))) n.delete(refKey(rest[0]));
    }
    setSelected(guard.add([...mine], n));
  };

  // ---------------------------------------------------------------- Löschen
  const remove = async (forever: boolean) => {
    setAsk(null);
    if (deleting.current) return;
    deleting.current = true;
    for (const j of [job, lookJob]) { j.current?.abort(); j.current = null; }
    const total = count;
    const gone: VaultEntry[] = [];
    const items: unknown[] = [];
    let bytes = 0, skipped = 0, error: string | undefined, n = 0;
    setWork({ label: 'Prüfe noch einmal', done: 0, total });
    try {
      const { ok, blocked } = await checkBeforeDelete(vault, chosen, groupList);
      skipped = blocked.length;
      const label = forever || !trash ? 'Lösche' : 'Lege in den Papierkorb';
      const one = async (e: VaultEntry, from: Crumb[]) => {
        try {
          if (forever || !trash) await vault.deleteEntry(e);
          else { const it = await trash.put(e, from.map((c) => c.name)); if (it) items.push(it); }
          gone.push(e);
          bytes += e.size ?? 0;
        } catch (x) { skipped++; error ??= errorMessage(x); }
        setWork({ label, done: ++n, total });
      };
      for (const f of ok) await one(f.entry, f.trail);
      for (const d of chosenDirs) {
        if (await stillEmpty(vault, d.dirId).catch(() => false)) await one(d.entry!, d.trail.slice(0, -1));
        else skipped++;
      }
    } catch (x) {
      error = errorMessage(x);
    }
    const goneKeys = new Set(gone.map(keyOf));
    const keep = (f: FileRef) => !goneKeys.has(refKey(f));
    setExact((x) => (x.phase === 'done' ? { phase: 'done', r: { ...x.r, groups: x.r.groups.map((g) => g.filter(keep)).filter((g) => g.length > 1) } } : x.phase === 'running' ? { phase: 'idle' } : x));
    setSimilar((x) => (x.phase === 'done' ? { ...x, groups: x.groups.map((g) => pruneSimilar(g, keep)).filter((g) => g.files.length > 1) } : x.phase === 'running' ? { phase: 'idle' } : x));
    setSelected(new Set());
    if (trash && !forever) setTrashed((t) => t + bytes);
    setDone({ count: gone.length, bytes, items, skipped, error });
    setWork(null);
    deleting.current = false;
    onRemoved(gone);
  };
  const undo = async () => {
    if (!done || !trash || deleting.current) return;
    deleting.current = true;
    let n = 0, failed = 0;
    for (const it of done.items) {
      setWork({ label: 'Lege zurück', done: n, total: done.items.length });
      await trash.restore(it).catch(() => { failed++; });
      n++;
    }
    setTrashed((t) => Math.max(0, t - done.bytes));
    setDone(null);
    setWork(null);
    deleting.current = false;
    flash(failed ? `${files(failed)} ließen sich nicht zurücklegen und liegen noch im Papierkorb.` : 'Alles liegt wieder an seinem Platz.');
    props.onRestored();
  };
  const emptyTrash = async () => {
    setAsk(null);
    if (!trash || deleting.current) return;
    deleting.current = true;
    setWork({ label: 'Leere den Papierkorb', done: 0, total: 0 });
    try { await trash.empty(); setTrashed(-inner.trash); setDone(null); flash('Der Papierkorb ist leer.'); } catch (e) { flash(errorMessage(e)); }
    setWork(null);
    deleting.current = false;
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || ask || work) return;
      if (compare) setCompare(null); else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ask, work, compare, onClose]);
  useEffect(() => { setShown(PAGE); setNote(''); }, [section]);

  // ---------------------------------------------------------------- Zahlen
  const dupBytes = ranked.reduce((s, g) => s + spare(g.files), 0);
  const dupCount = ranked.reduce((s, g) => s + g.files.length - 1, 0);
  const simBytes = looks.reduce((s, g) => s + sum(g.files.slice(1).map((f) => f.ref)), 0);
  const restFiles = [...left.files, ...left.archives.map((a) => a.archive)];
  const trashBytes = Math.max(0, inner.trash + trashed);
  const candBytes = candidates.reduce((s, g) => s + sum(g), 0);
  const share = (b: number) => `${root.size > 0 ? Math.min(100, (b / root.size) * 100) : 0}%`;
  const sections: { id: Section; label: string; n: number | null; sub: string }[] = [
    { id: 'exact', label: 'Doppelt', n: exact.phase === 'idle' ? null : dupCount, sub: exact.phase === 'idle' ? 'noch nicht geprüft' : formatBytes(dupBytes) },
    { id: 'similar', label: 'Ähnlich', n: similar.phase === 'done' ? looks.length : null, sub: similar.phase === 'done' ? `bis ${formatBytes(simBytes)}` : `${num(media.length)} Medien` },
    { id: 'rest', label: 'Überbleibsel', n: restFiles.length + left.dirs.length, sub: formatBytes(sum(restFiles)) },
    { id: 'shots', label: 'Bildschirmfotos', n: left.shots.length, sub: formatBytes(sum(left.shots)) },
  ];

  const row = (key: string, name: string, sub: string, size: string, visual: ReactNode, trail: Crumb[], able: boolean) => {
    const on = selected.has(key);
    return (
      <li key={key} className={`cu-row${on ? ' go' : ''}`}>
        <button className="cu-row-main" role="checkbox" aria-checked={on} aria-label={name} disabled={!able} onClick={() => toggle(key)}>
          <span className="cu-box" aria-hidden="true">{on && <Icon d={CHECK} />}</span>
          <span className="cu-row-pic">{visual}</span>
          <span className="cu-row-text"><strong>{name}</strong><small>{sub}</small></span>
          <span className="cu-num">{size}</span>
        </button>
        <button className="cu-icon" aria-label={`${name} im Ordner zeigen`} title="Im Ordner zeigen" onClick={() => onReveal(trail)}><Icon d={FOLDER} /></button>
      </li>
    );
  };
  const bulk = (title: string, hint: string, keys: string[], body: ReactNode) => {
    const on = keys.length > 0 && keys.every((k) => selected.has(k));
    return (
      <section className="cu-card">
        <header className="cu-head">
          <div><h3>{title}</h3><p>{hint}</p></div>
          {canDelete && keys.length > 0 && <button className="cu-link" onClick={() => setMany(keys, !on)}>{on ? 'Keine' : 'Alle auswählen'}</button>}
        </header>
        {body}
      </section>
    );
  };
  const more = (total: number) => total > shown && <button className="cu-btn cu-more" onClick={() => setShown((n) => n + PAGE)}>Weitere {num(Math.min(PAGE, total - shown))} von {num(total - shown)} zeigen</button>;

  const group = (key: string, list: FileRef[], head: string, why: string, tag?: (i: number) => string | undefined, dims?: (i: number) => string) => {
    const pictures = list.every((f) => thumbKind(f.entry) === 'image');
    const kept = list.filter((f) => !selected.has(refKey(f))).length;
    return (
      <section key={key} className="cu-card cu-group" aria-label={list[0].entry.name}>
        <header className="cu-head">
          <div><h3>{head}</h3><p>{why}</p></div>
          {tag && pictures && <button className="cu-link" onClick={() => setCompare(list)}><Icon d={SPLIT} /> Vergleichen</button>}
        </header>
        <ul className="cu-tiles">
          {list.map((f, i) => {
            const k = refKey(f);
            const go = selected.has(k);
            return (
              <li key={k} className={`cu-tile ${go ? 'go' : 'keep'}`}>
                <button className="cu-pic" aria-pressed={go} disabled={!removable(f.entry)} aria-label={`${f.entry.name} in ${place(f.trail)}: ${go ? 'wird entfernt' : 'bleibt'}`} onClick={() => toggle(k)}>
                  <Visual entry={f.entry} />
                  <span className="cu-mark"><Icon d={go ? BIN : CHECK} /> {go ? 'Weg' : 'Bleibt'}</span>
                  {tag?.(i) && <span className="cu-tag">{tag(i)}</span>}
                </button>
                <strong title={f.entry.name}>{f.entry.name}</strong>
                <button className="cu-path" title={`${place(f.trail)} – im Ordner zeigen`} onClick={() => onReveal(f.trail)}><Icon d={FOLDER} /><span>{f.trail.at(-1)?.name ?? rootName}</span></button>
                <small>{dims?.(i) ?? formatDate(f.entry.modified)}</small>
                {canDelete && (go || kept > 1) && <button className="cu-link cu-only" onClick={() => setSelected(guard.keepOnly(k, list.filter((x) => removable(x.entry) || x === f), selected))}>Nur diese behalten</button>}
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  const progress = (label: string, part: number, detail: string, stop: () => void) => (
    <section className="cu-card cu-run" aria-live="off">
      <div className="cu-run-text"><strong>{label}</strong><small>{detail}</small></div>
      <div className="cu-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}><span style={{ width: `${part * 100}%` }} /></div>
      <button className="cu-link" onClick={stop}>Anhalten</button>
    </section>
  );

  return (
    <div className="cleanup" role="dialog" aria-modal="true" aria-label="Aufräumen" data-thumb-root>
      <header className="cu-nav">
        <button className="cu-back" ref={back} onClick={onClose}><Icon d={BACK} /> Speicherplatz</button>
      </header>
      <div className="cu-content">
        <h1>Aufräumen</h1>

        <section className="cu-card cu-over" aria-label="Vorher und nachher">
          <div className="cu-after">
            <div><small>Jetzt</small><strong>{formatBytes(root.size)}</strong></div>
            <span className="cu-arrow" aria-hidden="true"><Icon d="M4 12h16M14 6l6 6-6 6" /></span>
            <div className={chosenBytes ? 'cu-win' : ''}><small>Nach dem Aufräumen</small><strong>{formatBytes(Math.max(0, root.size - chosenBytes))}</strong></div>
          </div>
          <div className="cu-bar" role="img" aria-label={`${formatBytes(chosenBytes)} von ${formatBytes(root.size)} ausgewählt`}><span className="cu-bar-go" style={{ width: share(chosenBytes) }} /></div>
          <p className="cu-hint">{chosenBytes ? `${formatBytes(chosenBytes)} sind ausgewählt.` : 'Noch nichts ausgewählt.'} {canDelete ? 'Gelöscht wird erst, wenn du unten bestätigst.' : 'Dieser Tresor ist hier nur lesbar; Löschen geht mit Schreibzugriff, etwa in Chrome oder Edge am Computer.'}</p>
          {trash && trashBytes > 0 && <p className="cu-trash"><span>Im Papierkorb liegen noch {formatBytes(trashBytes)}. Sie belegen weiter Platz, bis er geleert wird.</span><button className="cu-link" onClick={() => setAsk('empty')}>Leeren …</button></p>}
        </section>

        {done && (
          <section className="cu-card cu-done" role="status">
            <span className="cu-done-icon"><Icon d={CHECK} /></span>
            <div>
              <strong>{done.count === 0 ? 'Nichts gelöscht' : `${num(done.count)} ${done.count === 1 ? 'Eintrag' : 'Einträge'} aufgeräumt, ${formatBytes(done.bytes)}`}</strong>
              <small>
                {done.items.length > 0 && 'Alles liegt 30 Tage im Papierkorb. '}
                {done.skipped > 0 && `${num(done.skipped)} übersprungen, weil sich etwas geändert hat oder der Speicher es ablehnte. `}
                {done.error}
              </small>
            </div>
            {done.items.length > 0 && <button className="cu-btn" onClick={() => void undo()} disabled={!!work}>Rückgängig</button>}
          </section>
        )}

        <nav className="cu-sections" role="tablist" aria-label="Was aufräumen">
          {sections.map((s) => (
            <button key={s.id} role="tab" aria-selected={section === s.id} aria-label={s.label} onClick={() => setSection(s.id)}>
              <span>{s.label}</span><strong>{s.n === null ? '–' : num(s.n)}</strong><small>{s.sub}</small>
            </button>
          ))}
        </nav>

        {section === 'exact' && (
          <>
            {exact.phase === 'idle' && (candidates.length === 0
              ? <Empty title="Keine Duplikate" text="Keine zwei Dateien sind gleich groß, also ist auch nichts doppelt." />
              : <Start title="Doppelte Dateien suchen" button="Suchen" onStart={() => void runExact()}
                  text={`${files(candidates.reduce((n, g) => n + g.length, 0))} haben eine Größe, die mehrfach vorkommt. Zuerst genügt je Datei ein kleiner Ausschnitt. Nur was dort übereinstimmt, wird ganz gelesen: höchstens ${formatBytes(candBytes)}${cloud ? ', die dafür übers Netz geladen werden' : ''}.`} />)}
            {exact.phase === 'running' && progress(
              exact.p?.phase === 'full' ? 'Vergleiche ganze Inhalte' : 'Sortiere vor',
              exact.p && exact.p.total ? exact.p.done / exact.p.total : 0,
              !exact.p ? '' : exact.p.phase === 'full' ? `${formatBytes(exact.p.done)} von ${formatBytes(exact.p.total)}` : `${num(exact.p.done)} von ${files(exact.p.total)}`,
              () => job.current?.abort())}
            {exact.phase === 'done' && exact.r.partial && <p className="cu-info">Angehalten. Die gezeigten Duplikate sind geprüft, weitere kann es geben. <button className="cu-link" onClick={() => void runExact()}>Weitersuchen</button></p>}
            {exact.phase === 'done' && exact.r.failed.length > 0 && <p className="cu-info">{files(exact.r.failed.length)} ließen sich nicht lesen und gelten deshalb nicht als doppelt.</p>}
            {exact.phase === 'done' && ranked.length === 0 && !exact.r.partial && <Empty title="Keine Duplikate" text="Jede Datei gibt es hier genau einmal." />}
            {ranked.length > 0 && (
              <>
                <div className="cu-tools">
                  <label>Behalten: <select value={rule} onChange={(e) => applyRule(e.target.value as KeepRule)} disabled={exact.phase !== 'done'}>
                    <option value="smart">Empfehlung</option><option value="oldest">immer die älteste</option><option value="newest">immer die neueste</option>
                  </select></label>
                  {canDelete && exact.phase === 'done' && (ranked.some((g) => g.files.some((f) => selected.has(refKey(f))))
                    ? <button className="cu-link" onClick={() => setMany(ranked.flatMap((g) => g.files.map(refKey)), false)}>Auswahl aufheben</button>
                    : <button className="cu-link" onClick={() => applyRule(rule)}>Alle Kopien auswählen</button>)}
                </div>
                {twins.length > 0 && (
                  <section className="cu-card">
                    <header className="cu-head"><div><h3>Ganze Ordner doppelt</h3><p>Jede Datei darin gibt es noch einmal an anderer Stelle.</p></div></header>
                    <ul className="cu-rows">
                      {twins.slice(0, 12).map((t) => {
                        const on = t.files.every((f) => selected.has(refKey(f)));
                        return (
                          <li key={t.dir.dirId} className={`cu-row${on ? ' go' : ''}`}>
                            <button className="cu-row-main" role="checkbox" aria-checked={on} aria-label={`Ordner ${t.dir.name}`} disabled={!canDelete} onClick={() => (on ? setMany(t.files.map(refKey), false) : chooseDir(t.files))}>
                              <span className="cu-box" aria-hidden="true">{on && <Icon d={CHECK} />}</span>
                              <span className="cu-row-pic cu-folder"><Icon d={FOLDER} /></span>
                              <span className="cu-row-text"><strong>{t.dir.name}</strong><small>{files(t.files.length)}, auch in {place(t.twin)}</small></span>
                              <span className="cu-num">{formatBytes(t.bytes)}</span>
                            </button>
                            <button className="cu-icon" aria-label={`Ordner ${t.dir.name} zeigen`} title="Ordner zeigen" onClick={() => onReveal(t.dir.trail)}><Icon d={FOLDER} /></button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}
                {ranked.slice(0, shown).map((g) => group(refKey(g.files[0]), g.files, `${g.files.length} × ${formatBytes(g.files[0].entry.size)}`, `Vorschlag: „${g.files[0].entry.name}“ behalten. ${g.why}.`))}
                {more(ranked.length)}
              </>
            )}
          </>
        )}

        {section === 'similar' && (
          <>
            {similar.phase === 'idle' && (media.length < 2
              ? <Empty title="Nichts zu vergleichen" text="Hier liegen keine Fotos oder Videos." />
              : <Start title="Ähnliche Fotos und Videos suchen" button="Suchen" disabled={exact.phase === 'running'} onStart={() => void runSimilar()}
                  text={`Findet dasselbe Bild in anderer Größe oder anderem Format und fast gleiche Aufnahmen aus einer Serie. Verglichen werden ${num(media.length)} Vorschaubilder.${cloud ? ' Fehlende werden übers Netz geladen.' : ''}`} />)}
            {similar.phase === 'running' && progress('Sehe mir die Bilder an', similar.total ? similar.done / similar.total : 0, `${num(similar.done)} von ${num(similar.total)}`, () => lookJob.current?.abort())}
            {similar.phase === 'done' && (
              <>
                {similar.seen < similar.total && <p className="cu-info">Angehalten nach {num(similar.seen)} von {num(similar.total)}. <button className="cu-link" onClick={() => void runSimilar()}>Weitersuchen</button></p>}
                {similar.blind > 0 && <p className="cu-info">Von {files(similar.blind)} gibt es kein Vorschaubild, sie fehlen im Vergleich.</p>}
                {looks.length === 0 ? <Empty title="Nichts Ähnliches gefunden" text="Alle verglichenen Bilder unterscheiden sich deutlich." /> : (
                  <>
                    <p className="cu-info">Hier entscheidest du selbst, deshalb ist nichts vorausgewählt. Vorne steht jeweils die beste Fassung.</p>
                    {looks.slice(0, shown).map((g) => group(`s${refKey(g.files[0].ref)}`, g.files.map((f) => f.ref),
                      g.kind === 'version' ? 'Dasselbe Bild, andere Fassung' : 'Ähnliche Aufnahmen',
                      `Die übrigen belegen ${formatBytes(sum(g.files.slice(1).map((f) => f.ref)))}.`,
                      (i) => (i === 0 ? 'Beste' : undefined),
                      (i) => `${g.files[i].look.width} × ${g.files[i].look.height}, ${formatBytes(g.files[i].ref.entry.size)}`))}
                    {more(looks.length)}
                  </>
                )}
              </>
            )}
          </>
        )}

        {section === 'rest' && (
          <>
            {restFiles.length + left.dirs.length === 0 && <Empty title="Keine Überbleibsel" text="Keine Systemdateien, abgebrochenen Downloads oder leeren Ordner." />}
            {([['system', 'Systemdateien', 'Legen Mac und Windows nebenbei an. Im Tresor haben sie keinen Zweck.'], ['partial', 'Abgebrochene Downloads', 'Unvollständige Dateien aus dem Browser.'], ['empty', 'Leere Dateien', 'Ohne jeden Inhalt.']] as const).map(([kind, title, hint]) => {
              const l = left.files.filter((f) => leftoverKind(f.entry) === kind);
              return l.length > 0 && <div key={kind}>{bulk(title, hint, l.filter((f) => removable(f.entry)).map(refKey), <ul className="cu-rows">{l.slice(0, shown).map((f) => row(refKey(f), f.entry.name, place(f.trail), formatBytes(f.entry.size), <Visual entry={f.entry} />, f.trail, removable(f.entry)))}{more(l.length)}</ul>)}</div>;
            })}
            {left.archives.length > 0 && bulk('Schon entpackte Archive', 'Daneben liegt ein Ordner mit demselben Namen. Sieh kurz nach, ob wirklich alles darin ist.', left.archives.filter((a) => removable(a.archive.entry)).map((a) => refKey(a.archive)),
              <ul className="cu-rows">{left.archives.map(({ archive: f, dir }) => row(refKey(f), f.entry.name, `Ordner „${dir.name}“: ${files(dir.fileCount)}, ${formatBytes(dir.size)}`, formatBytes(f.entry.size), <Visual entry={f.entry} />, f.trail, removable(f.entry)))}</ul>)}
            {left.dirs.length > 0 && bulk('Leere Ordner', 'Enthalten auch in Unterordnern keine Datei.', left.dirs.filter((d) => removable(d.entry)).map((d) => keyOf(d.entry!)),
              <ul className="cu-rows">{left.dirs.slice(0, shown).map((d) => row(keyOf(d.entry!), d.name, place(d.trail.slice(0, -1)), '', <span className="cu-folder"><Icon d={FOLDER} /></span>, d.trail, removable(d.entry)))}{more(left.dirs.length)}</ul>)}
          </>
        )}

        {section === 'shots' && (left.shots.length === 0
          ? <Empty title="Keine Bildschirmfotos" text="Es gibt keine Dateien, die wie ein Bildschirmfoto heißen." />
          : bulk('Bildschirmfotos und Aufnahmen', 'Die ältesten zuerst.', left.shots.filter((f) => removable(f.entry)).map(refKey),
            <><ul className="cu-tiles">{left.shots.slice(0, shown).map((f) => {
              const k = refKey(f), go = selected.has(k);
              return (
                <li key={k} className={`cu-tile ${go ? 'go' : 'open'}`}>
                  <button className="cu-pic" aria-pressed={go} disabled={!removable(f.entry)} aria-label={`${f.entry.name}: ${go ? 'wird entfernt' : 'bleibt'}`} onClick={() => toggle(k)}>
                    <Visual entry={f.entry} />{go && <span className="cu-mark"><Icon d={BIN} /> Weg</span>}
                  </button>
                  <strong title={f.entry.name}>{f.entry.name}</strong>
                  <small>{formatDate(f.entry.modified)}, {formatBytes(f.entry.size)}</small>
                </li>
              );
            })}</ul>{more(left.shots.length)}</>))}
      </div>

      {(count > 0 || work) && canDelete && (
        <footer className="cu-foot">
          {work ? (
            <div className="cu-foot-text"><strong>{work.label} …</strong><small>{work.total ? `${num(work.done)} von ${num(work.total)}` : 'Einen Moment'}</small></div>
          ) : (
            <>
              <div className="cu-foot-text"><strong>{num(count)} ausgewählt</strong><small>{formatBytes(chosenBytes)}</small></div>
              {trash && <button className="cu-link" onClick={() => setAsk('forever')}>Sofort löschen …</button>}
              <button className="cu-btn cu-go" onClick={() => setAsk(trash ? 'trash' : 'forever')}>{trash ? 'In den Papierkorb' : 'Löschen …'}</button>
            </>
          )}
        </footer>
      )}
      <div className={`cu-note${note ? ' on' : ''}`} role="status">{note}</div>

      {ask === 'trash' && <Confirm title={`${num(count)} ${count === 1 ? 'Eintrag' : 'Einträge'} aufräumen?`} confirmLabel="In den Papierkorb"
        message={<p>{formatBytes(chosenBytes)} wandern in den Papierkorb und lassen sich 30 Tage lang zurückholen. Der Platz wird frei, sobald der Papierkorb geleert ist.</p>}
        onConfirm={() => void remove(false)} onClose={() => setAsk(null)} />}
      {ask === 'forever' && <Confirm danger title={`${num(count)} ${count === 1 ? 'Eintrag' : 'Einträge'} endgültig löschen?`} confirmLabel="Endgültig löschen"
        message={<p>{formatBytes(chosenBytes)} werden sofort frei. Das lässt sich nicht rückgängig machen.</p>}
        onConfirm={() => void remove(true)} onClose={() => setAsk(null)} />}
      {ask === 'empty' && <Confirm danger title="Papierkorb leeren?" confirmLabel="Papierkorb leeren"
        message={<p>Alles darin wird endgültig gelöscht, auch was du früher hineingelegt hast. Das lässt sich nicht rückgängig machen.</p>}
        onConfirm={() => void emptyTrash()} onClose={() => setAsk(null)} />}
      {compare && <Compare list={compare} selected={selected} canDelete={canDelete} picture={props.picture} thumb={thumb} place={place} removable={removable}
        onKeep={(f) => setSelected(guard.keepOnly(refKey(f), compare.filter((x) => removable(x.entry) || x === f), selected))} onClose={() => setCompare(null)} />}
    </div>
  );
}

/** Nach dem Löschen: Fehlt das führende Bild, rückt das nächste nach. */
function pruneSimilar(g: SimilarGroup, keep: (f: FileRef) => boolean): SimilarGroup {
  const idx = g.files.map((_, i) => i).filter((i) => keep(g.files[i].ref));
  return { ...g, files: idx.map((i) => g.files[i]), close: idx.map((i) => g.close[i]) };
}

const Empty = ({ title, text }: { title: string; text: string }) => (
  <section className="cu-card cu-empty"><span className="cu-done-icon"><Icon d={CHECK} /></span><h3>{title}</h3><p>{text}</p></section>
);
const Start = ({ title, text, button, disabled, onStart }: { title: string; text: string; button: string; disabled?: boolean; onStart: () => void }) => (
  <section className="cu-card cu-start"><h3>{title}</h3><p>{text}</p><button className="cu-btn cu-main" onClick={onStart} disabled={disabled}>{button}</button></section>
);

/** Zwei Bilder deckungsgleich übereinander; der Regler schiebt die Grenze. So fällt jeder Unterschied auf. */
function Compare({ list, selected, canDelete, picture, thumb, place, removable, onKeep, onClose }: {
  list: FileRef[]; selected: ReadonlySet<string>; canDelete: boolean;
  picture: CleanupProps['picture']; thumb: CleanupProps['thumb']; place: (t: Crumb[]) => string; removable: (e: VaultEntry) => boolean;
  onKeep: (f: FileRef) => void; onClose: () => void;
}) {
  const [right, setRight] = useState(1);
  const [cut, setCut] = useState(50);
  const [urls, setUrls] = useState<Record<string, { url: string; w: number; h: number } | 'failed'>>({});
  const box = useRef<HTMLDivElement>(null);
  const pair = [list[0], list[right]] as const;
  useEffect(() => { box.current?.querySelector('button')?.focus(); }, []);
  // Originale der beiden gezeigten Bilder laden; bis dahin steht die Vorschau da
  const wanted = useRef(new Set<string>());
  const made = useRef<string[]>([]);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => {
    ac.current = new AbortController();
    const mine = ac.current;
    wanted.current.clear();
    return () => { mine.abort(); made.current.forEach((u) => URL.revokeObjectURL(u)); made.current = []; };
  }, []);
  useEffect(() => {
    const signal = ac.current!.signal;
    for (const f of [list[0], list[right]]) {
      const k = refKey(f);
      if (wanted.current.has(k)) continue;
      wanted.current.add(k);
      void (async () => {
        const t = await thumb(f.entry, signal).catch(() => null);
        if (signal.aborted) return;
        if (t) setUrls((u) => (u[k] ? u : { ...u, [k]: { url: t.url, w: t.width, h: t.height } }));
        try {
          const blob = await picture(f.entry, signal);
          if (signal.aborted) return;
          const url = URL.createObjectURL(blob);
          made.current.push(url);
          const img = new Image();
          img.src = url;
          await img.decode();
          if (!signal.aborted) setUrls((u) => ({ ...u, [k]: { url, w: img.naturalWidth, h: img.naturalHeight } }));
        } catch { if (!signal.aborted) setUrls((u) => (u[k] ? u : { ...u, [k]: 'failed' })); }
      })();
    }
  }, [right, list, picture, thumb]);
  const img = (f: FileRef, side: 'left' | 'right') => {
    const u = urls[refKey(f)];
    if (!u) return <span className={`cu-cmp-wait ${side}`}>Lade …</span>;
    if (u === 'failed') return <span className={`cu-cmp-wait ${side}`}>Lässt sich nicht anzeigen</span>;
    return <img src={u.url} alt={f.entry.name} draggable={false} style={side === 'right' ? { clipPath: `inset(0 0 0 ${cut}%)` } : undefined} />;
  };
  const facts = (f: FileRef, side: string) => {
    const u = urls[refKey(f)];
    const go = selected.has(refKey(f));
    return (
      <div className={`cu-fact ${go ? 'go' : 'keep'}`}>
        <small>{side}</small>
        <strong title={f.entry.name}>{f.entry.name}</strong>
        <span>{u && u !== 'failed' ? `${u.w} × ${u.h}, ` : ''}{formatBytes(f.entry.size)}</span>
        <span>{formatDate(f.entry.modified)}</span>
        <span className="cu-fact-path">{place(f.trail)}</span>
        {canDelete && list.some((x) => x !== f && removable(x.entry)) && <button className="cu-btn" onClick={() => { onKeep(f); onClose(); }}>Nur diese behalten</button>}
      </div>
    );
  };
  return (
    <div className="cu-cmp" role="dialog" aria-modal="true" aria-label="Bilder vergleichen" ref={box}>
      <header><button className="cu-back" onClick={onClose}><Icon d={BACK} /> Zurück</button></header>
      <div className="cu-cmp-stage">
        {img(pair[0], 'left')}{img(pair[1], 'right')}
        <span className="cu-cmp-line" style={{ left: `${cut}%` }} aria-hidden="true"><i><Icon d={SPLIT} /></i></span>
        <input type="range" min={0} max={100} step={0.5} value={cut} onChange={(e) => setCut(Number(e.target.value))} aria-label="Grenze zwischen beiden Bildern verschieben" />
      </div>
      {list.length > 2 && (
        <div className="cu-cmp-pick" role="group" aria-label="Rechtes Bild wählen">
          {list.slice(1).map((f, i) => <button key={refKey(f)} aria-pressed={right === i + 1} onClick={() => setRight(i + 1)}>{f.entry.name}</button>)}
        </div>
      )}
      <div className="cu-facts">{facts(pair[0], 'Links')}{facts(pair[1], 'Rechts')}</div>
    </div>
  );
}
