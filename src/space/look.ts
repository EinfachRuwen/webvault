// Vorschaubild → kleines Graustufenbild für den Ähnlichkeitsvergleich (cleanup.ts). Arbeitet nur mit dem, was ohnehin als
// Vorschau entsteht; das Ergebnis bleibt im Arbeitsspeicher und wird nirgends abgelegt.
import { type Look, makeLook, SIDE } from './cleanup';

export async function lookAt(thumb: { url: string; width: number; height: number; duration?: number }): Promise<Look | null> {
  const img = new Image();
  img.src = thumb.url;
  try { await img.decode(); } catch { return null; }
  const c = document.createElement('canvas');
  c.width = c.height = SIDE;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g || !img.naturalWidth) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, SIDE, SIDE);
  return makeLook(g.getImageData(0, 0, SIDE, SIDE).data, thumb.width, thumb.height, thumb.duration);
}
