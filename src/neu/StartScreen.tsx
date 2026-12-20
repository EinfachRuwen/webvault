import { useRef, useState } from 'react';
import { FsAccessStorage, fsAccessSupported, pickDirectoryWithFsAccess } from '../storage/fsAccess';
import { FileListStorage, storageFromDroppedEntry } from '../storage/fileList';
import { StagedStorage } from '../storage/staged';
import type { VaultStorage } from '../storage/types';
import { ZipStorage } from '../storage/zipRead';
import { Modal, SheetHeader } from './Modal';
import { errorMessage } from './format';
import {
  ChevronIcon, DownloadIcon, FolderFillIcon, InfoIcon, LockIcon, ShieldIcon, VaultDial, ZipIcon,
} from './icons';
import { LegalLinks } from './LegalLinks';

/** Nur lesbare Speicher werden im Änderungspaket-Modus betrieben, damit trotzdem hochgeladen werden kann. */
const stage = (s: VaultStorage): VaultStorage => (s.writable ? s : new StagedStorage(s));

/** Das App-Symbol: Tresor-Rad auf Markengrün, wie ein iOS-Symbol mit kontinuierlichen Ecken. */
export function AppIcon({ size = 96 }: { size?: number }) {
  return (
    <span className="app-icon" style={{ width: size, height: size }} aria-hidden="true">
      <VaultDial className="app-icon-dial" />
    </span>
  );
}

export function StartScreen({ onStorage }: { onStorage: (s: VaultStorage) => void }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [help, setHelp] = useState<'zip' | 'readonly' | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const canWrite = fsAccessSupported();
  // Touchgeräte haben praktisch nie eine Ordnerauswahl → ZIP als Hauptweg anbieten
  const touchFirst = !canWrite && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const guard = async (fn: () => Promise<VaultStorage | null>) => {
    setError(undefined);
    setBusy(true);
    try {
      const s = await fn();
      if (s) onStorage(stage(s));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setError(errorMessage(e)); // Abbruch der Auswahl ist kein Fehler
    } finally {
      setBusy(false);
    }
  };

  const pickFolder = () =>
    guard(async () => {
      if (canWrite) return pickDirectoryWithFsAccess();
      folderInput.current?.click();
      return null;
    });

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const item = e.dataTransfer.items[0];
    if (!item) return;
    // Alles synchron anstoßen, bevor das DataTransfer-Objekt ungültig wird.
    const file = item.kind === 'file' ? item.getAsFile() : null;
    const handleP = canWrite && 'getAsFileSystemHandle' in item ? item.getAsFileSystemHandle() : null;
    const entry = item.webkitGetAsEntry();
    void guard(async () => {
      if (file && /\.zip$/i.test(file.name) && !entry?.isDirectory) return ZipStorage.open(file);
      const handle = await handleP;
      if (handle && handle.kind === 'directory') {
        const dir = handle as FileSystemDirectoryHandle;
        if ((await dir.requestPermission({ mode: 'readwrite' })) === 'granted') return new FsAccessStorage(dir);
      }
      if (!entry) throw new Error('Das abgelegte Element konnte nicht gelesen werden.');
      return storageFromDroppedEntry(entry);
    });
  };

  const folderRow = (
    <li key="folder">
      <button className="row" onClick={pickFolder} disabled={busy}>
        <span className="tile-icon tile-blue"><FolderFillIcon /></span>
        <span className="row-main"><span className="row-title">Tresor-Ordner auswählen</span><span className="row-sub">Der Ordner mit „vault.cryptomator“</span></span>
        <ChevronIcon className="row-chevron" />
      </button>
    </li>
  );
  const zipRow = (
    <li key="zip">
      <button className="row" onClick={() => zipInput.current?.click()} disabled={busy}>
        <span className="tile-icon tile-gray"><ZipIcon /></span>
        <span className="row-main"><span className="row-title">Tresor als ZIP-Datei öffnen</span><span className="row-sub">{touchFirst ? 'Am iPhone der schnellste Weg' : 'Wird nur gelesen, nicht hochgeladen'}</span></span>
        <ChevronIcon className="row-chevron" />
      </button>
    </li>
  );

  return (
    <div
      className={`start${dragging ? ' dragging' : ''}`}
      onDragOver={(e) => { e.preventDefault(); if (!dragging) setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={onDrop}
    >
      <header className="start-hero">
        <AppIcon size={88} />
        <h1 className="t-large">WebVault</h1>
        <p className="start-lead">Cryptomator-Tresore direkt im Browser öffnen, ansehen und verschlüsselt ergänzen. Entschlüsselt nur hier, auf diesem Gerät.</p>
      </header>

      {error && <p className="alert alert-error start-error" role="alert"><InfoIcon />{error}</p>}

      <section className="group" aria-labelledby="open-head">
        <h2 className="group-head" id="open-head">Tresor öffnen</h2>
        <ul className="list" style={{ ['--sep-inset' as string]: '58px' }}>
          {touchFirst ? [zipRow, folderRow] : [folderRow, zipRow]}
        </ul>
        <p className="group-foot">
          {busy ? 'Lese Tresor …' : canWrite ? 'Oder den Tresor-Ordner einfach hierher ziehen.' : (
            <>Dieser Browser kann nicht direkt in Ordner schreiben – Neues wird verschlüsselt als Änderungspaket gesammelt. <button className="link-btn" onClick={() => setHelp('readonly')}>Mehr dazu</button></>
          )}
        </p>
      </section>

      <section className="group start-features" aria-label="So schützt WebVault deine Daten">
        <div className="feature">
          <span className="feature-icon tint-green"><ShieldIcon /></span>
          <div><strong>Alles bleibt auf deinem Gerät</strong><p>Kein Upload, kein Konto, kein Server. Passwort und Schlüssel verlassen diesen Tab nie – die Seite darf nach dem Laden keine Verbindungen aufbauen.</p></div>
        </div>
        <div className="feature">
          <span className="feature-icon tint-blue"><LockIcon /></span>
          <div><strong>Echte Cryptomator-Tresore</strong><p>Format 7 und 8, gegen die offizielle Bibliothek getestet. Mit jedem Sync-Ordner.</p></div>
        </div>
        <div className="feature">
          <span className="feature-icon tint-orange"><DownloadIcon /></span>
          <div><strong>Ansehen, suchen, sichern</strong><p>Vorschau für Fotos, Videos, PDF und Text, Suche im ganzen Tresor, Download einzeln oder als ZIP.</p></div>
        </div>
      </section>

      <section className="group">
        <ul className="list">
          <li>
            <button className="row" onClick={() => setHelp('zip')}>
              <span className="row-main"><span className="row-title">ZIP am iPhone – so geht’s</span></span>
              <ChevronIcon className="row-chevron" />
            </button>
          </li>
        </ul>
      </section>

      <LegalLinks />

      {dragging && (
        <div className="start-drop" aria-hidden="true">
          <div className="start-drop-card"><FolderFillIcon /><strong>Zum Öffnen loslassen</strong><span>Tresor-Ordner oder ZIP-Datei</span></div>
        </div>
      )}

      <input
        ref={folderInput}
        type="file"
        hidden
        // @ts-expect-error webkitdirectory ist nicht in den React-Typen
        webkitdirectory=""
        multiple
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) void guard(async () => FileListStorage.fromInput(files));
          e.target.value = '';
        }}
      />
      <input
        ref={zipInput}
        type="file"
        hidden
        accept=".zip,application/zip,application/x-zip-compressed"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void guard(() => ZipStorage.open(file));
          e.target.value = '';
        }}
      />

      {help === 'zip' && (
        <Modal onClose={() => setHelp(null)} label="Tresor als ZIP öffnen">
          <SheetHeader title="ZIP am iPhone" cancelLabel="Fertig" onCancel={() => setHelp(null)} />
          <div className="sheet-scroll sheet-body">
            <ol className="steps">
              <li><span className="step-no">1</span><div><strong>Tresor aufs Gerät holen</strong><p>Liegt er in iCloud, Dropbox & Co., den Ordner vorher laden („Offline verfügbar“).</p></div></li>
              <li><span className="step-no">2</span><div><strong>Komprimieren</strong><p>In der Dateien-App den <em>ganzen</em> Tresor-Ordner lange drücken und „Komprimieren“ wählen.</p></div></li>
              <li><span className="step-no">3</span><div><strong>Hier öffnen</strong><p>„Tresor als ZIP-Datei öffnen“ tippen. Die Datei wird nur gelesen, nicht hochgeladen – auch große ZIPs gehen.</p></div></li>
            </ol>
            <p className="hint">Gilt für Cryptomator-Format 7 und 8. Neues landet im Änderungspaket, das du danach in den Tresor-Ordner kopierst.</p>
          </div>
        </Modal>
      )}
      {help === 'readonly' && (
        <Modal onClose={() => setHelp(null)} label="Nur lesen">
          <SheetHeader title="Änderungspaket" cancelLabel="Fertig" onCancel={() => setHelp(null)} />
          <div className="sheet-scroll sheet-body">
            <p className="sheet-text">Direkt in einen Ordner schreiben können nur Chrome, Edge und Opera am Computer. Hier kannst du den Tresor trotzdem öffnen, durchsuchen, ansehen und herunterladen.</p>
            <p className="sheet-text">Was du hochlädst, wird sofort verschlüsselt gesammelt und lässt sich als <strong>Änderungspaket</strong> (ZIP) herunterladen. Dessen Ordner „d“ kopierst du in den Tresor-Ordner und wählst „Zusammenführen“.</p>
            <p className="sheet-text"><strong>Mac:</strong> Der Finder bietet „Zusammenführen“ nur bei gehaltener Wahltaste (⌥) an, sonst nur „Ersetzen“ – das würde Tresor-Inhalte löschen. Mach vorher eine Sicherung.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
