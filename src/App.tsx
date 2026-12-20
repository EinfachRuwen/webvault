import { useCallback, useEffect, useRef, useState } from 'react';
import type { Crumb } from './vault/vault';
import { isStaged } from './storage/staged';
import type { VaultStorage } from './storage/types';
import type { Vault } from './vault/vault';
import { BrowserScreen as AltBrowserScreen } from './ui/BrowserScreen';
import { StartScreen as AltStartScreen } from './ui/StartScreen';
import { UnlockScreen as AltUnlockScreen } from './ui/UnlockScreen';
import { BrowserScreen as NeuBrowserScreen } from './neu/BrowserScreen';
import { StartScreen as NeuStartScreen } from './neu/StartScreen';
import { UnlockScreen as NeuUnlockScreen } from './neu/UnlockScreen';
import { ACTIVITY_EVENT } from './neu/useBackClose';
import { useDesign } from './design';

type Phase = { name: 'start' } | { name: 'unlock'; storage: VaultStorage } | { name: 'open'; vault: Vault };

/** Nach dieser Zeit ohne Eingabe wird der Tresor automatisch gesperrt. */
const IDLE_LOCK_MS = 15 * 60 * 1000;

export function App() {
  const [phase, setPhase] = useState<Phase>({ name: 'start' });
  const [lockedByIdle, setLockedByIdle] = useState(false);
  // Neues oder klassisches Design – umschaltbar ohne Neuladen; der Zustand (Tresor, Phase) bleibt erhalten.
  const [design] = useDesign();
  const neu = design === 'neu';
  const StartScreen = neu ? NeuStartScreen : AltStartScreen;
  const UnlockScreen = neu ? NeuUnlockScreen : AltUnlockScreen;
  const BrowserScreen = neu ? NeuBrowserScreen : AltBrowserScreen;
  // Zuletzt geöffneter Ordner (nur im Arbeitsspeicher), damit das Umschalten im selben Ordner bleibt
  const lastTrail = useRef<Crumb[]>([]);
  const rememberTrail = useCallback((t: Crumb[]) => { lastTrail.current = t; }, []);

  const lock = useCallback((idle = false) => {
    setLockedByIdle(idle);
    lastTrail.current = [];
    // Das Vault-Objekt (und damit alle Schlüssel) wird freigegeben. Gesammelte, nicht exportierte Änderungen
    // sind reines Chiffrat und bleiben erhalten: Es geht zurück zum Entsperren statt zur Startseite.
    setPhase((prev) => {
      if (prev.name === 'open' && isStaged(prev.vault.storage) && prev.vault.storage.pending().files > 0) {
        return { name: 'unlock', storage: prev.vault.storage };
      }
      return { name: 'start' };
    });
  }, []);

  useEffect(() => {
    if (phase.name !== 'open') return;
    let timer = window.setTimeout(() => lock(true), IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => lock(true), IDLE_LOCK_MS);
    };
    // ACTIVITY_EVENT: z. B. ein laufendes Video im neuen Design zählt als Aktivität
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', ACTIVITY_EVENT] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [phase.name, lock]);

  switch (phase.name) {
    case 'start':
      return (
        <>
          {lockedByIdle && <p className="alert alert-info idle-note">Der Tresor wurde nach 15 Minuten Inaktivität automatisch gesperrt.</p>}
          <StartScreen onStorage={(storage) => { setLockedByIdle(false); setPhase({ name: 'unlock', storage }); }} />
        </>
      );
    case 'unlock':
      return (
        <>
          {lockedByIdle && <p className="alert alert-info idle-note">Der Tresor wurde nach 15 Minuten Inaktivität automatisch gesperrt.</p>}
          <UnlockScreen storage={phase.storage} onUnlocked={(vault) => setPhase({ name: 'open', vault })} onBack={() => setPhase({ name: 'start' })} />
        </>
      );
    case 'open':
      return <BrowserScreen key={design} vault={phase.vault} onLock={() => lock(false)} startTrail={lastTrail.current} onTrail={rememberTrail} />;
  }
}
