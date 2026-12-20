import { useState } from 'react';
import type { Transfer } from '../ui/transfers';
import { formatBytes } from './format';
import { CheckCircleFillIcon, ChevronDownIcon, CloseIcon, CopyIcon, DownloadIcon, InfoIcon, MoveIcon, PencilIcon, TrashIcon, UploadIcon } from './icons';

const KIND_LABEL = { upload: 'Hochladen', download: 'Herunterladen', delete: 'Löschen', rename: 'Umbenennen', move: 'Verschieben', copy: 'Kopieren' } as const;
const KIND_ICON = { upload: UploadIcon, download: DownloadIcon, delete: TrashIcon, rename: PencilIcon, move: MoveIcon, copy: CopyIcon } as const;

function Ring({ value }: { value?: number }) {
  const r = 9, c = 2 * Math.PI * r;
  return (
    <svg className={`ring tx-ring${value === undefined ? ' indeterminate' : ''}`} viewBox="0 0 24 24" aria-hidden="true">
      <circle className="ring-track" cx="12" cy="12" r={r} fill="none" strokeWidth="2.6" />
      <circle className="ring-bar" cx="12" cy="12" r={r} fill="none" strokeWidth="2.6" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (value ?? 0.28))} />
    </svg>
  );
}

/**
 * Übertragungen wie Safaris Downloads: am Computer ein Glas-Panel unten rechts, am Handy eine schwebende Kapsel über der
 * Tab-Leiste (Gesamtfortschritt), die sich per Tipp zur Liste öffnet.
 */
export function TransferPanel({ transfers, onCancel, onDismiss, onClear, compact = false }: {
  transfers: Transfer[];
  onCancel: (id: number) => void;
  onDismiss: (id: number) => void;
  onClear: () => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (transfers.length === 0) return null;
  const hasFinished = transfers.some((t) => t.status !== 'running');
  const running = transfers.filter((t) => t.status === 'running');
  const errors = transfers.filter((t) => t.status === 'error').length;
  const total = running.reduce((s, t) => s + (t.total ?? 0), 0);
  const done = running.reduce((s, t) => s + (t.total ? t.done : 0), 0);
  const overall = total ? done / total : undefined;
  const summary = running.length
    ? running.length === 1 ? running[0].label : `${running.length} Vorgänge laufen`
    : errors ? `${errors === 1 ? 'Ein Vorgang' : `${errors} Vorgänge`} fehlgeschlagen` : 'Erledigt';

  const list = (
    <ul className="tx-list">
      {transfers.map((t) => {
        const Icon = KIND_ICON[t.kind];
        return (
          <li key={t.id} className={`transfer transfer-${t.status}`}>
            <span className={`tx-icon tx-${t.status}`}>{t.status === 'done' ? <CheckCircleFillIcon /> : t.status === 'error' ? <InfoIcon /> : <Icon />}</span>
            <div className="tx-main">
              <span className="transfer-label" title={t.label}>{t.label}</span>
              {t.status === 'running' && <progress value={t.total ? t.done : undefined} max={t.total} />}
              <small className={t.status === 'error' ? 'error-text' : t.status === 'done' ? 'ok-text' : ''}>
                {t.status === 'running' && <>{KIND_LABEL[t.kind]}{t.total ? ` – ${formatBytes(t.done)} von ${formatBytes(t.total)}` : ' …'}</>}
                {t.status === 'done' && `${KIND_LABEL[t.kind]} abgeschlossen`}
                {t.status === 'cancelled' && 'Abgebrochen'}
                {t.status === 'error' && t.error}
              </small>
            </div>
            {t.status === 'running' ? (
              <button className="icon-btn tx-x" onClick={() => onCancel(t.id)} title="Abbrechen" aria-label="Abbrechen"><CloseIcon /></button>
            ) : (
              <button className="icon-btn tx-x" onClick={() => onDismiss(t.id)} title="Ausblenden" aria-label="Ausblenden"><CloseIcon /></button>
            )}
          </li>
        );
      })}
    </ul>
  );

  if (compact && !open) {
    return (
      <button className={`tx-capsule${errors ? ' has-error' : ''}`} onClick={() => setOpen(true)} aria-label={`Übertragungen: ${summary}`} aria-live="polite">
        {running.length ? <Ring value={overall} /> : errors ? <InfoIcon className="tx-cap-err" /> : <CheckCircleFillIcon className="tx-cap-ok" />}
        <span>{summary}</span>
        {overall !== undefined && <small className="tabular">{Math.round(overall * 100)} %</small>}
      </button>
    );
  }
  return (
    <aside className={`transfers${compact ? ' compact' : ''}`} aria-label="Übertragungen" aria-live="polite">
      <div className="transfers-head">
        <strong>Übertragungen</strong>
        {hasFinished && <button className="link-btn" onClick={onClear}>Erledigte entfernen</button>}
        {compact && <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Einklappen"><ChevronDownIcon /></button>}
      </div>
      {list}
    </aside>
  );
}
