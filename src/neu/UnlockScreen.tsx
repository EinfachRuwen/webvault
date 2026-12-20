import { type FormEvent, useRef, useState } from 'react';
import { isStaged } from '../storage/staged';
import type { VaultStorage } from '../storage/types';
import { ZipStorage } from '../storage/zipRead';
import { Vault } from '../vault/vault';
import { WrongPasswordError } from '../crypto/errors';
import { errorMessage } from './format';
import { BackIcon, EyeIcon, EyeOffIcon, InfoIcon, VaultDial } from './icons';
import { LegalLinks } from './LegalLinks';
import { ConfirmDialog } from './Modal';
import { haptic, reducedMotion } from './kit/spring';

function sourceLabel(storage: VaultStorage): string {
  if (isStaged(storage)) return 'Nur lesen – Neues als Änderungspaket';
  if (storage instanceof ZipStorage) return 'ZIP-Datei auf diesem Gerät';
  return 'Ordner auf diesem Computer';
}

export function UnlockScreen({ storage, onUnlocked, onBack }: { storage: VaultStorage; onUnlocked: (v: Vault) => void; onBack: () => void }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string>();
  const [confirmBack, setConfirmBack] = useState(false);
  const [caps, setCaps] = useState(false);
  const [shake, setShake] = useState(0);
  const [opened, setOpened] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pending = isStaged(storage) ? storage.pending() : null;
  const name = storage.name;

  const [wrongPw, setWrongPw] = useState(false);

  const unlockWith = async (pw: string): Promise<unknown> => {
    setBusy(true);
    setError(undefined);
    setProgress(0);
    try {
      const vault = await Vault.unlock(storage, pw, { onProgress: setProgress });
      setPassword('');
      setProgress(1);
      // Der Moment des Öffnens: Riegel springt auf, dann geht es weiter
      setOpened(true);
      haptic('success');
      window.setTimeout(() => onUnlocked(vault), reducedMotion() ? 0 : 420);
    } catch (err) {
      setError(errorMessage(err));
      setWrongPw(err instanceof WrongPasswordError);
      if (err instanceof WrongPasswordError) { setPassword(''); setShake((n) => n + 1); haptic('warning'); }
      setBusy(false);
      window.setTimeout(() => input.current?.focus(), 0);
      return err;
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || password === '') return;
    await unlockWith(password);
  };

  const R = 64;
  const C = 2 * Math.PI * R;
  return (
    <div className="unlock-screen">
      <nav className="unlock-nav">
        <button type="button" className="bar-btn" onClick={() => (pending && pending.files > 0 ? setConfirmBack(true) : onBack())} disabled={busy}>
          <BackIcon /> Tresore
        </button>
      </nav>
      <form className="unlock" onSubmit={submit}>
        <div className={`unlock-dial${busy ? ' busy' : ''}${opened ? ' opened' : ''}`} aria-hidden="true">
          <svg className="ring unlock-ring" viewBox="0 0 140 140">
            <circle className="ring-track" cx="70" cy="70" r={R} fill="none" strokeWidth="3" />
            <circle className="ring-bar" cx="70" cy="70" r={R} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - (busy ? Math.max(0.02, progress) : 0))} />
          </svg>
          <VaultDial className="unlock-vd" turn={progress * 2.25} open={opened} />
        </div>
        <h1 className="t-title2 unlock-name">{name}</h1>
        <p className="unlock-source">{sourceLabel(storage)}</p>

        {pending && pending.files > 0 && (
          <p className="alert alert-info"><InfoIcon /><span>{pending.files === 1 ? 'Eine Änderung wartet' : `${pending.files} Änderungen warten`} noch auf den Export. Nach dem Entsperren kannst du sie als Änderungspaket sichern.</span></p>
        )}

        <div key={shake} className={`pw-field${shake ? ' shake' : ''}${error && wrongPw ? ' invalid' : ''}`}>
          <input
            ref={input}
            type={show ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)}
            onKeyUp={(e) => setCaps(e.getModifierState?.('CapsLock') ?? false)}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            disabled={busy}
            placeholder="Tresor-Passwort"
            aria-label="Tresor-Passwort"
            aria-invalid={!!error && wrongPw}
            aria-describedby="unlock-msg"
          />
          <button type="button" className="pw-eye" onClick={() => setShow((s) => !s)} aria-label={show ? 'Passwort verbergen' : 'Passwort anzeigen'}>
            {show ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        </div>
        <p id="unlock-msg" className={`unlock-msg${error ? ' error' : ''}`} role={error ? 'alert' : undefined}>
          {busy ? 'Schlüssel wird abgeleitet – das dauert absichtlich einen Moment.'
            : error ? error
            : caps ? 'Feststelltaste ist aktiv.'
            : '\u00a0'}
        </p>

        <button className="btn btn-primary btn-large btn-block unlock-go" disabled={busy || password === ''}>
          {busy ? <><span className="spinner on-accent"><i /><i /><i /><i /><i /><i /><i /><i /></span> Entsperre …</> : 'Entsperren'}
        </button>
      </form>
      <LegalLinks />
      {confirmBack && (
        <ConfirmDialog
          title="Nicht exportierte Änderungen verwerfen?"
          danger
          confirmLabel="Verwerfen"
          message={<p>Die gesammelten neuen Dateien wurden noch nicht als Änderungspaket heruntergeladen und gehen verloren, wenn du einen anderen Tresor wählst.</p>}
          onConfirm={onBack}
          onClose={() => setConfirmBack(false)}
        />
      )}
    </div>
  );
}
