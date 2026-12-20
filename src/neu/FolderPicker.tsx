import { type FormEvent, useEffect, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../vault/vault';
import { errorMessage } from './format';
import { isHiddenName } from '../ui/fileTypes';
import { BackIcon, ChevronIcon, DriveIcon, FolderFillIcon, FolderPlusIcon } from './icons';
import { Modal } from './Modal';

/** Zielordner wählen – für „Verschieben nach …“ / „Kopieren nach …“ (auch am Handy, wo es kein Drag & Drop gibt). */
export function FolderPicker({ vault, mode, entries, start, onPick, onClose }: {
  vault: Vault;
  mode: 'move' | 'copy';
  entries: VaultEntry[];
  start: Crumb[];
  onPick: (target: Crumb[]) => void;
  onClose: () => void;
}) {
  const [trail, setTrail] = useState<Crumb[]>(start);
  const [dirs, setDirs] = useState<VaultEntry[] | null>(null);
  const [error, setError] = useState<string>();
  const [newName, setNewName] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const dirId = trail.length ? trail[trail.length - 1].dirId : vault.rootDirId;
  /** Verschobene Ordner selbst sind als Ziel tabu (auch ihr Inneres) */
  const blocked = new Set(entries.filter((e) => e.kind === 'directory' && e.dirId).map((e) => e.dirId!));
  const insideBlocked = trail.some((c) => blocked.has(c.dirId));
  const sameFolder = mode === 'move' && entries.every((e) => e.parentDirId === dirId);

  useEffect(() => {
    let stale = false;
    setDirs(null);
    vault.listDir(dirId, { stat: false }).then(
      ({ entries: list }) => {
        if (stale) return;
        const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
        setDirs(list.filter((e) => e.kind === 'directory' && !isHiddenName(e.name)).sort((a, b) => collator.compare(a.name, b.name)));
      },
      (e) => !stale && setError(errorMessage(e)),
    );
    return () => { stale = true; };
  }, [vault, dirId, tick]);

  const createFolder = async (e: FormEvent) => {
    e.preventDefault();
    const name = newName?.trim();
    if (!name || /[/\\]/.test(name)) return;
    try {
      const created = await vault.createDirectory(dirId, name);
      setNewName(null);
      setTrail([...trail, { dirId: created.dirId!, name: created.name }]);
      setTick((t) => t + 1);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const what = entries.length === 1 ? `„${entries[0].name}“` : `${entries.length} Objekte`;
  const verb = mode === 'move' ? 'verschieben' : 'kopieren';
  const here = trail.length ? trail[trail.length - 1].name : 'Tresor';
  const disabled = insideBlocked || sameFolder || dirs === null;
  return (
    <Modal onClose={onClose} className="sheet-tall picker-modal" label={`${what} ${verb}`}>
      <header className="sheet-head picker-head">
        <div className="sheet-head-side">
          {trail.length > 0
            ? <button type="button" className="bar-btn picker-back" onClick={() => setTrail(trail.slice(0, -1))} aria-label={`Zurück zu ${trail.length > 1 ? trail[trail.length - 2].name : 'Tresor'}`}><BackIcon /><span>{trail.length > 1 ? trail[trail.length - 2].name : 'Tresor'}</span></button>
            : <button type="button" className="bar-btn" onClick={onClose}>Abbrechen</button>}
        </div>
        <h2 className="sheet-title">{here}</h2>
        <div className="sheet-head-side end">
          {vault.writable && <button type="button" className="bar-btn icon" onClick={() => setNewName(newName === null ? '' : null)} aria-label="Neuer Ordner" title="Neuer Ordner"><FolderPlusIcon /></button>}
        </div>
      </header>
      <p className="picker-what">{what} {verb} nach …</p>
      <div className="sheet-scroll sheet-body picker">
        <nav className="picker-crumbs" aria-label="Zielordner">
          <button className="picker-crumb" onClick={() => setTrail([])} disabled={trail.length === 0}><DriveIcon /> Tresor</button>
          {trail.map((c, i) => (
            <span key={c.dirId} className="picker-crumb-wrap">
              <ChevronIcon />
              <button className="picker-crumb" onClick={() => setTrail(trail.slice(0, i + 1))} disabled={i === trail.length - 1}>{c.name}</button>
            </span>
          ))}
        </nav>
        {newName !== null && (
          <form className="list picker-new" onSubmit={(e) => void createFolder(e)}>
            <label className="row">
              <span className="picker-folder" aria-hidden="true"><FolderFillIcon /></span>
              <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Neuer Ordner" aria-label="Name des neuen Ordners" enterKeyHint="done" />
              <button className="btn btn-primary picker-add" type="submit" disabled={!newName.trim() || /[/\\]/.test(newName)}>Anlegen</button>
            </label>
          </form>
        )}
        <ul className="list picker-list" aria-busy={dirs === null} style={{ ['--sep-inset' as string]: '58px' }}>
          {dirs === null && <li className="row picker-empty"><span className="spinner" aria-hidden="true">{Array.from({ length: 8 }, (_, k) => <i key={k} />)}</span> Lade …</li>}
          {dirs?.length === 0 && <li className="row picker-empty">Keine Unterordner</li>}
          {dirs?.map((d) => (
            <li key={d.dirId}>
              <button className="row picker-item" disabled={blocked.has(d.dirId!)} onClick={() => setTrail([...trail, { dirId: d.dirId!, name: d.name }])}
                title={blocked.has(d.dirId!) ? 'Ein Ordner kann nicht in sich selbst' : undefined}>
                <span className="picker-folder" aria-hidden="true"><FolderFillIcon /></span>
                <span className="row-main"><span className="row-title">{d.name}</span></span>
                <ChevronIcon className="row-chevron picker-go" />
              </button>
            </li>
          ))}
        </ul>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <footer className="picker-bar">
        {sameFolder && <p className="picker-note">Die Auswahl liegt bereits hier.</p>}
        <button className="btn btn-primary btn-large btn-block" disabled={disabled} onClick={() => onPick(trail)}>
          Hierher {verb}
        </button>
      </footer>
    </Modal>
  );
}
