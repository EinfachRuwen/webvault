// Blätter der Dateiansicht: Einstellungen, Informationen (Ordner-Info), Tastaturkürzel, Durchsuchen.
import { type ReactNode, useEffect, useState } from 'react';
import type { Crumb, Vault, VaultEntry } from '../../vault/vault';
import { scanTree } from '../../space/scan';
import { EntryVisual, kindLabel } from '../finder/Items';
import { formatBytes, formatDate } from '../format';
import {
  ChevronIcon, FolderFillIcon, KeyboardIcon, LockFillIcon, PieIcon,
} from '../icons';
import { DESIGN_SHORTCUT, useDesign } from '../../design';
import { IMPRESSUM_URL, DATENSCHUTZ_PATH } from '../LegalLinks';
import { Modal, SheetHeader } from '../Modal';
import type { ThumbStore } from '../thumbs';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? '⌘' : 'Strg ';
const finePointer = typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;

export function Toggle({ label, sub, checked, disabled, onChange }: { label: string; sub?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="row">
      <span className="row-main"><span className="row-title">{label}</span>{sub && <span className="row-sub">{sub}</span>}</span>
      <span className="switch"><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} /><span /></span>
    </label>
  );
}

export function SettingsSheet({ vault, showHidden, onShowHidden, onSpace, onShortcuts, onLock, onClose }: {
  vault: Vault; showHidden: boolean; onShowHidden: (v: boolean) => void;
  onSpace: () => void; onShortcuts: () => void; onLock: () => void; onClose: () => void;
}) {
  const [design, setDesign] = useDesign();
  return (
    <Modal onClose={onClose} label="Einstellungen" className="sheet-tall">
      <SheetHeader title="Einstellungen" cancelLabel="Fertig" onCancel={onClose} />
      <div className="sheet-scroll sheet-body settings">
        <div className="settings-vault">
          <span className="tile-icon lg tile-brand"><LockFillIcon /></span>
          <div><strong>{vault.storage.name}</strong><span>Cryptomator-Format {vault.format} – {vault.cipherCombo === 'SIV_GCM' ? 'AES-GCM' : 'AES-CTR + HMAC'}</span></div>
        </div>

        <section className="group">
          <ul className="list">
            <li><Toggle label="Versteckte Dateien zeigen" sub="Namen mit Punkt, z. B. .DS_Store" checked={showHidden} onChange={onShowHidden} /></li>
          </ul>
        </section>

        <section className="group">
          <h3 className="group-head">Werkzeuge</h3>
          <ul className="list" style={{ ['--sep-inset' as string]: '58px' }}>
            <li><button className="row" onClick={onSpace}><span className="tile-icon tile-purple"><PieIcon /></span><span className="row-main"><span className="row-title">Speicherplatz</span></span><ChevronIcon className="row-chevron" /></button></li>
            <li><button className="row" onClick={onShortcuts}><span className="tile-icon tile-gray"><KeyboardIcon /></span><span className="row-main"><span className="row-title">Tastaturkürzel</span></span><ChevronIcon className="row-chevron" /></button></li>
          </ul>
        </section>

        <section className="group">
          <h3 className="group-head">Darstellung</h3>
          <ul className="list">
            <li><Toggle label="Neues Design" sub={finePointer ? `Aus = klassische Ansicht. Umschalten auch mit ${DESIGN_SHORTCUT}.` : 'Aus = klassische Ansicht.'} checked={design === 'neu'} onChange={(on) => setDesign(on ? 'neu' : 'alt')} /></li>
          </ul>
        </section>

        <section className="group">
          <ul className="list">
            <li><a className="row" href={DATENSCHUTZ_PATH} target="_blank" rel="noopener"><span className="row-main"><span className="row-title">Datenschutz</span></span><ChevronIcon className="row-chevron" /></a></li>
            <li><a className="row" href={IMPRESSUM_URL} target="_blank" rel="noopener"><span className="row-main"><span className="row-title">Impressum</span></span><ChevronIcon className="row-chevron" /></a></li>
          </ul>
        </section>

        <section className="group">
          <ul className="list">
            <li><button className="row danger settings-lock" onClick={onLock}><span className="row-main"><span className="row-title">Tresor sperren</span></span></button></li>
          </ul>
          <p className="group-foot">Nach 15 Minuten ohne Eingabe sperrt sich der Tresor von selbst.</p>
        </section>
      </div>
    </Modal>
  );
}

const pathText = (t: Crumb[], root: string) => [root, ...t.map((c) => c.name)].join(' › ');

/** Informationen zu einem Eintrag – bei Ordnern mit Anzahl und Gesamtgröße (nur Größen werden gelesen). */
export function InfoSheet({ vault, entry, trail, thumbs, onClose }: { vault: Vault; entry: VaultEntry; trail: Crumb[]; thumbs: ThumbStore | null; onClose: () => void }) {
  const [full, setFull] = useState<VaultEntry>(entry);
  const [folder, setFolder] = useState<{ size: number; files: number; dirs: number } | null | 'error'>(null);
  useEffect(() => { void vault.withMetadata(entry).then(setFull).catch(() => {}); }, [vault, entry]);
  useEffect(() => {
    if (entry.kind !== 'directory' || entry.dirId === undefined) return;
    const ac = new AbortController();
    const t = [...trail, { dirId: entry.dirId, name: entry.name }];
    scanTree(vault, t, { signal: ac.signal, onProgress: (files, bytes) => setFolder({ size: bytes, files, dirs: 0 }) })
      .then((r) => !ac.signal.aborted && setFolder({ size: r.size, files: r.fileCount, dirs: r.dirCount }), () => !ac.signal.aborted && setFolder('error'));
    return () => ac.abort();
  }, [vault, entry, trail]);
  const rows: [string, ReactNode][] = [
    ['Art', kindLabel(full)],
    full.kind === 'file' ? ['Größe', full.size !== undefined ? `${formatBytes(full.size)} (${full.size.toLocaleString('de-DE')} Byte)` : '—'] : ['Größe', folder === null ? 'wird berechnet …' : folder === 'error' ? '—' : formatBytes(folder.size)],
    ...(full.kind === 'directory' && folder && folder !== 'error' ? [['Inhalt', `${folder.files.toLocaleString('de-DE')} ${folder.files === 1 ? 'Datei' : 'Dateien'}${folder.dirs ? ` in ${folder.dirs.toLocaleString('de-DE')} Ordnern` : ''}`] as [string, ReactNode]] : []),
    ['Geändert', full.modified ? formatDate(full.modified) : '—'],
    ['Ort', pathText(trail, vault.storage.name)],
    ['Schutz', 'Im Tresor verschlüsselt, hier lokal entschlüsselt'],
  ];
  return (
    <Modal onClose={onClose} label={`Informationen zu ${entry.name}`} detents={['medium', 'large']}>
      <SheetHeader title="Informationen" cancelLabel="Fertig" onCancel={onClose} />
      <div className="sheet-scroll sheet-body info-sheet">
        <div className="info-hero">
          <div className="info-visual"><EntryVisual entry={full} store={thumbs} variant="large" /></div>
          <strong>{full.name}</strong>
          <span>{kindLabel(full)}{full.kind === 'file' ? ` – ${formatBytes(full.size)}` : ''}</span>
        </div>
        <section className="group">
          <dl className="list info-list">
            {rows.map(([k, v]) => <div key={k} className="row"><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </section>
      </div>
    </Modal>
  );
}

const SHORTCUTS: [string, [string, string][]][] = [
  ['Ablage', [[`${MOD}⇧N`, 'Neuer Ordner'], [`${MOD}O  –  ${MOD}↓`, 'Öffnen'], ['Leertaste', 'Übersicht (Quick Look)'], [`${MOD}I`, 'Informationen'], [isMac ? '↩' : 'F2', 'Umbenennen'], [`${MOD}D`, 'Duplizieren'], [`${MOD}⌫  –  Entf`, 'Löschen']]],
  ['Bearbeiten', [[`${MOD}C`, 'Kopieren'], [`${MOD}X`, 'Ausschneiden'], [`${MOD}V`, 'Einfügen'], [`${MOD}A`, 'Alles auswählen'], [`${MOD}F`, 'Suchen'], ['Esc', 'Auswahl aufheben']]],
  ['Darstellung', [[`${MOD}1 – 4`, 'Symbole, Liste, Spalten, Galerie'], [`${MOD}⇧.`, 'Versteckte Dateien'], [`${MOD}+  –  ${MOD}−`, 'Symbole größer/kleiner']]],
  ['Navigation', [[`${MOD}[  –  ${MOD}]`, 'Zurück – Vor'], [`${MOD}↑`, 'Übergeordneter Ordner'], ['← → ↑ ↓', 'Auswahl bewegen'], ['Tippen', 'Zum Namen springen'], [`${MOD}L`, 'Tresor sperren'], ['?', 'Diese Übersicht']]],
  ['Übersicht', [['← →', 'Blättern'], ['+ − 0', 'Zoomen'], ['S', 'Diashow'], ['I', 'Infos']]],
  ['Darstellung der App', [[DESIGN_SHORTCUT, 'Neues/klassisches Design']]],
];

export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  return (
    <Modal onClose={onClose} label="Tastaturkürzel" wide>
      <SheetHeader title="Tastaturkürzel" cancelLabel="Fertig" onCancel={onClose} />
      <div className="sheet-scroll sheet-body shortcuts">
        {SHORTCUTS.map(([group, keys]) => (
          <section key={group} className="shortcut-group">
            <h3 className="group-head">{group}</h3>
            <dl className="list plain-sep">
              {keys.map(([k, v]) => <div key={v} className="row"><dt>{v}</dt><dd><kbd>{k}</kbd></dd></div>)}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}

/** Startseite „Durchsuchen“ am Handy: Orte und Werkzeuge – wie die Dateien-App. */
export function BrowseHome({ vault, folders, onOpenRoot, onOpenFolder, onSpace, writable }: {
  vault: Vault; folders: VaultEntry[]; onOpenRoot: () => void; onOpenFolder: (e: VaultEntry) => void; onSpace: () => void; writable: boolean;
}) {
  return (
    <div className="browse">
      <section className="group">
        <h2 className="group-head big">Orte</h2>
        <ul className="list" style={{ ['--sep-inset' as string]: '58px' }}>
          <li><button className="row" onClick={onOpenRoot}><span className="tile-icon tile-brand"><LockFillIcon /></span><span className="row-main"><span className="row-title">{vault.storage.name}</span><span className="row-sub">{writable ? 'Tresor' : 'Tresor – nur lesen'}</span></span><ChevronIcon className="row-chevron" /></button></li>
          {folders.slice(0, 12).map((f) => (
            <li key={f.dirId}><button className="row" onClick={() => onOpenFolder(f)}><span className="browse-folder"><FolderFillIcon /></span><span className="row-main"><span className="row-title">{f.name}</span></span><ChevronIcon className="row-chevron" /></button></li>
          ))}
        </ul>
      </section>
      <section className="group">
        <h2 className="group-head big">Werkzeuge</h2>
        <ul className="list" style={{ ['--sep-inset' as string]: '58px' }}>
          <li><button className="row" onClick={onSpace}><span className="tile-icon tile-purple"><PieIcon /></span><span className="row-main"><span className="row-title">Speicherplatz</span><span className="row-sub">Größte Ordner, Dateien und Duplikate</span></span><ChevronIcon className="row-chevron" /></button></li>
        </ul>
      </section>
    </div>
  );
}
