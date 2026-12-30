// Umschalter zwischen dem neuen Design (Apple-Stil, src/neu/) und dem klassischen (src/ui/, src/space/).
//
// Beide Stilsammlungen sind im Skript-Bundle enthalten und werden als „konstruierte“ Stylesheets
// (document.adoptedStyleSheets) eingehängt. Umgeschaltet wird nur über `sheet.disabled` – sofort, ohne
// Neuladen und ohne Netzwerkzugriff. Die CSP (`style-src 'self'`) bleibt unverändert: Konstruierte
// Stylesheets sind CSSOM und keine Inline-<style>-Elemente.
//
// Die Wahl gilt nur für diesen Tab und nur bis zum Neuladen (eine Variable im Arbeitsspeicher). Sie wird
// nirgends gespeichert – WebVault nutzt bewusst keinen localStorage, keine Cookies und kein IndexedDB.
import { useCallback, useSyncExternalStore } from 'react';
import altSpace from './space/space.css?inline';
import cleanup from './space/cleanup.css?inline';
import altStyles from './styles.css?inline';
// Reihenfolge wie beim früheren Import-Graphen: Komponenten zuerst, Grundstil zuletzt.
import neuDialogs from './neu/dialogs.css?inline';
import neuPreview from './neu/preview.css?inline';
import neuSpace from './neu/space/space.css?inline';
import neuFinder from './neu/finder/finder.css?inline';
import neuStart from './neu/start.css?inline';
import neuStyles from './neu/styles.css?inline';

export type Design = 'neu' | 'alt';

const CSS: Record<Design, string> = {
  alt: [altSpace, cleanup, altStyles].join('\n'),
  neu: [neuDialogs, neuPreview, neuSpace, cleanup, neuFinder, neuStart, neuStyles].join('\n'),
};

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** Tastenkürzel zum Umschalten (überall in der App): ⌥⇧D bzw. Alt+Umschalt+D. */
export const DESIGN_SHORTCUT = isMac ? '⌥⇧D' : 'Alt+Umschalt+D';

const VIEWPORT: Record<Design, string> = {
  alt: 'width=device-width, initial-scale=1',
  neu: 'width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content',
};

let current: Design = 'neu';
const listeners = new Set<() => void>();
let sheets: Record<Design, { disabled: boolean }> | null = null;

/** Baut beide Stylesheets einmal auf. Ältere Browser ohne konstruierbare Stylesheets bekommen leere <style>-Elemente,
 *  die per insertRule gefüllt werden (ebenfalls CSSOM, also CSP-konform). */
function ensureSheets(): Record<Design, { disabled: boolean }> | null {
  if (sheets || typeof document === 'undefined') return sheets;
  const supportsAdopted = 'adoptedStyleSheets' in Document.prototype && typeof CSSStyleSheet === 'function' && 'replaceSync' in CSSStyleSheet.prototype;
  if (supportsAdopted) {
    const alt = new CSSStyleSheet();
    const neu = new CSSStyleSheet();
    alt.replaceSync(CSS.alt);
    neu.replaceSync(CSS.neu);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, alt, neu];
    sheets = { alt, neu };
  } else {
    const make = (css: string) => {
      const el = document.createElement('style');
      document.head.appendChild(el);
      const sheet = el.sheet!;
      const doc = document.implementation.createHTMLDocument('');
      const tmp = doc.createElement('style');
      tmp.textContent = css;
      doc.head.appendChild(tmp);
      for (const rule of Array.from(tmp.sheet?.cssRules ?? [])) {
        try { sheet.insertRule(rule.cssText, sheet.cssRules.length); } catch { /* unbekannte Regel überspringen */ }
      }
      return sheet;
    };
    sheets = { alt: make(CSS.alt), neu: make(CSS.neu) };
  }
  return sheets;
}

function apply(d: Design) {
  const s = ensureSheets();
  if (!s) return;
  s.alt.disabled = d !== 'alt';
  s.neu.disabled = d !== 'neu';
  document.documentElement.dataset.design = d;
  // Das neue Design legt Leisten unter die Notch bzw. Home-Leiste (safe-area) und behält die Tastatur im Layout.
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', VIEWPORT[d]);
}

export function getDesign(): Design {
  return current;
}

export function setDesign(d: Design) {
  if (d === current && sheets) return;
  current = d;
  apply(d);
  listeners.forEach((l) => l());
}

export const toggleDesign = () => setDesign(current === 'neu' ? 'alt' : 'neu');

/** Beim Start einmal aufrufen: hängt die Stile ein und aktiviert das Tastenkürzel. */
export function initDesign() {
  apply(current);
  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyD' && !e.repeat) {
      e.preventDefault();
      toggleDesign();
    }
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useDesign(): [Design, (d: Design) => void] {
  const d = useSyncExternalStore(subscribe, getDesign, getDesign);
  return [d, useCallback((x: Design) => setDesign(x), [])];
}

/** Nur für Tests: Zustand zurücksetzen. */
export function _resetDesignForTests() {
  current = 'neu';
  sheets = null;
  listeners.clear();
}
