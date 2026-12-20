import { useEffect, useRef } from 'react';

/** Zählt selbst ausgelöste history.back()-Aufrufe, damit andere popstate-Empfänger sie nicht für eine Zurück-Geste halten. */
export const programmaticBack = { pending: 0 };

/**
 * Zurück-Geste (Android-Zurück, iOS-Randwischen, Browser-Zurück) schließt die oberste Ansicht statt die Seite zu verlassen –
 * sonst wäre der entsperrte Tresor weg. `onBack` darf `true` zurückgeben, um offen zu bleiben (z. B. ein Untermenü).
 */
export function useBackClose(onBack: () => boolean | void): void {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    const id = Math.random().toString(36).slice(2);
    const push = () => history.pushState({ overlay: id }, '');
    // leicht verzögert: React StrictMode (Entwicklung) bindet Effekte doppelt ein – so entsteht kein Geister-Eintrag
    const timer = window.setTimeout(push, 0);
    let popped = false;
    const onPop = () => {
      if (ref.current() === true) push();
      else popped = true;
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('popstate', onPop);
      if (!popped && (history.state as { overlay?: string } | null)?.overlay === id) {
        programmaticBack.pending++;
        history.back();
      }
    };
  }, []);
}

/** Meldet Aktivität an die Auto-Sperre (z. B. während ein Video läuft). */
export const ACTIVITY_EVENT = 'webvault:activity';
export const reportActivity = () => window.dispatchEvent(new Event(ACTIVITY_EVENT));
