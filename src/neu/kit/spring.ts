// Federn nach Apples „Designing Fluid Interfaces“: unterbrechbar (starten immer beim aktuellen Wert),
// übernehmen die Geschwindigkeit der Geste, und werden in den zwei Größen gedacht, die Apple verwendet:
// Dämpfung (1 = kein Überschwingen) und Antwortzeit (Sekunden). Nur transform/opacity werden damit bewegt.

export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface SpringOptions {
  /** Antwortzeit in Sekunden (kleiner = zackiger). Apple: 0,3–0,4. */
  response?: number;
  /** Dämpfungsverhältnis: 1 = kritisch gedämpft, < 1 federt nach. Federn nur nach Schwung (Wurf, Wischen). */
  damping?: number;
  /** Startgeschwindigkeit in Einheiten pro Sekunde (z. B. px/s vom Finger) */
  velocity?: number;
}

/**
 * Ein Wert, der per Feder seinem Ziel folgt. `to()` lässt sich jederzeit neu aufrufen: Die laufende Bewegung wird
 * vom aktuellen Wert mit der aktuellen Geschwindigkeit fortgesetzt – kein Sprung, keine „Wand“.
 */
export class SpringValue {
  value: number;
  velocity = 0;
  private target: number;
  private raf = 0;
  private last = 0;
  private k = 0;
  private c = 0;
  private done?: () => void;

  constructor(initial: number, private readonly onUpdate: (v: number) => void) {
    this.value = initial;
    this.target = initial;
  }

  get animating(): boolean {
    return this.raf !== 0;
  }

  /** Sofort setzen (z. B. 1:1 während einer Geste) – hält eine laufende Feder an. */
  set(v: number, velocity = 0) {
    this.stop();
    this.value = v;
    this.target = v;
    this.velocity = velocity;
    this.onUpdate(v);
  }

  to(target: number, opts: SpringOptions = {}, onDone?: () => void): void {
    const { response = 0.4, damping = 1 } = opts;
    if (opts.velocity !== undefined) this.velocity = opts.velocity;
    this.target = target;
    this.done = onDone;
    if (reducedMotion()) {
      this.set(target);
      onDone?.();
      return;
    }
    const w = (2 * Math.PI) / Math.max(0.05, response);
    this.k = w * w;
    this.c = 2 * damping * w;
    if (!this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.step);
    }
  }

  stop() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private step = (now: number) => {
    let dt = Math.min(0.064, (now - this.last) / 1000);
    this.last = now;
    // kleine Teilschritte: stabil auch bei steifen Federn
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      const a = -this.k * (this.value - this.target) - this.c * this.velocity;
      this.velocity += a * h;
      this.value += this.velocity * h;
      dt -= h;
    }
    const settled = Math.abs(this.value - this.target) < 0.01 && Math.abs(this.velocity) < 0.05;
    if (settled) {
      this.value = this.target;
      this.velocity = 0;
      this.raf = 0;
      this.onUpdate(this.value);
      const d = this.done;
      this.done = undefined;
      d?.();
      return;
    }
    this.onUpdate(this.value);
    this.raf = requestAnimationFrame(this.step);
  };
}

/** Wo käme eine geworfene Bewegung zur Ruhe? (Apples Projektion, wie das Auslaufen beim Scrollen) */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Gummiband am Rand: je weiter darüber hinaus, desto weniger folgt das Element. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Geschwindigkeitsmesser für Gesten: die letzten ~100 ms zählen (beim Loslassen steht der Finger oft schon). */
export class VelocityTracker {
  private samples: { v: number; t: number }[] = [];
  add(v: number, t = performance.now()) {
    this.samples.push({ v, t });
    while (this.samples.length > 2 && t - this.samples[0].t > 100) this.samples.shift();
  }
  reset() {
    this.samples = [];
  }
  /** Einheiten pro Sekunde */
  get(now = performance.now()): number {
    const s = this.samples;
    if (s.length < 2) return 0;
    const first = s.find((p) => now - p.t <= 100) ?? s[0];
    const last = s[s.length - 1];
    const dt = (last.t - first.t) / 1000;
    if (dt <= 0 || now - last.t > 80) return 0;
    return (last.v - first.v) / dt;
  }
}

/** Haptik-Ersatz: kurze Vibration, wo der Browser sie kann (Android), sonst nur das visuelle Feedback der Komponente. */
export function haptic(kind: 'light' | 'medium' | 'success' | 'warning' = 'light') {
  try {
    navigator.vibrate?.(kind === 'light' ? 8 : kind === 'medium' ? 14 : kind === 'success' ? [10, 40, 12] : [18, 50, 18]);
  } catch {
    /* nicht verfügbar */
  }
}
