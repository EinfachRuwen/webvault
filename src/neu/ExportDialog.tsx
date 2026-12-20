import type { PendingSummary } from '../storage/staged';
import { formatBytes } from './format';
import { DownloadIcon, ShieldIcon, ZipIcon } from './icons';
import { Modal, SheetHeader } from './Modal';

/** Änderungspaket: Sheet mit nummerierten Schritten (wie die Einrichtungshilfen in den Einstellungen) und einer Warnkarte. */
export function ExportDialog({ pending, onExport, onClose }: { pending: PendingSummary; onExport: () => void; onClose: () => void }) {
  return (
    <Modal onClose={onClose} className="sheet-tall export-modal" label="Änderungspaket herunterladen">
      <SheetHeader title="Änderungspaket" cancelLabel="Später" onCancel={onClose} />
      <div className="sheet-scroll sheet-body export">
        <div className="sheet-hero">
          <span className="tile-icon xl tile-brand" aria-hidden="true"><ZipIcon /></span>
          <h3>Änderungen in den Tresor bringen</h3>
          <p>
            Dein Browser darf nicht direkt in den Tresor-Ordner schreiben. Gesammelt wurden <strong>{pending.files} neue verschlüsselte Dateien</strong> ({formatBytes(pending.bytes)}).
          </p>
        </div>

        <section className="group">
          <h3 className="group-head">So geht’s</h3>
          <ol className="list steps-list">
            <li className="row"><span className="step-num" aria-hidden="true">1</span><span className="row-main"><span className="row-title wrap">ZIP herunterladen und entpacken</span><span className="row-sub wrap">Es enthält einen Ordner <code>d</code>.</span></span></li>
            <li className="row"><span className="step-num" aria-hidden="true">2</span><span className="row-main"><span className="row-title wrap"><code>d</code> in den Tresor-Ordner kopieren</span><span className="row-sub wrap">Dorthin, wo <code>vault.cryptomator</code> liegt. Bei der Rückfrage <strong>„Zusammenführen“</strong> bzw. „Beide behalten“ wählen.</span></span></li>
            <li className="row"><span className="step-num" aria-hidden="true">3</span><span className="row-main"><span className="row-title wrap">Sync abwarten, Tresor neu öffnen</span><span className="row-sub wrap">Danach sind die Änderungen überall sichtbar.</span></span></li>
          </ol>
        </section>

        <section className="warn-card" role="note">
          <span className="warn-glyph" aria-hidden="true">!</span>
          <div>
            <h3>Niemals „Ersetzen“ wählen</h3>
            <p>Das würde die vorhandenen Tresor-Inhalte im Ordner <code>d</code> löschen.</p>
            <p><strong>Mac:</strong> Der Finder bietet „Zusammenführen“ nur an, wenn du beim Ablegen die Wahltaste (⌥) gedrückt hältst. Windows und Linux führen Ordner standardmäßig zusammen.</p>
          </div>
        </section>

        <p className="group-foot export-tip"><ShieldIcon /> Das Paket enthält nur Neues; vorhandene Dateien werden nie überschrieben. Mach vorher eine Sicherungskopie – am Computer geht das Einspielen am sichersten.</p>
      </div>
      <footer className="picker-bar">
        <button className="btn btn-primary btn-large btn-block" onClick={onExport}><DownloadIcon /> Paket herunterladen</button>
      </footer>
    </Modal>
  );
}
