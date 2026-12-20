export function formatBytes(n: number | undefined): string {
  if (n === undefined) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

const dateFmt = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });

export function formatDate(ms: number | undefined): string {
  return ms === undefined ? '—' : dateFmt.format(ms);
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const shortFmt = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
/** Datum wie in der Dateien-App: „Heute, 16:07“, „Gestern, 09:12“, sonst „20.12.26“. */
export function relativeDay(ms: number | undefined, now = Date.now()): string {
  if (ms === undefined) return '—';
  const d = new Date(ms), t = new Date(now);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(t) - day(d)) / 86_400_000);
  if (diff === 0) return `Heute, ${timeFmt.format(ms)}`;
  if (diff === 1) return `Gestern, ${timeFmt.format(ms)}`;
  return shortFmt.format(ms);
}
