import { afterEach, describe, expect, it } from 'vitest';
import { _resetDesignForTests, getDesign, setDesign, toggleDesign } from '../src/design';

// Der Umschalter selbst (ohne DOM): Standard „neu“, Umschalten, Benachrichtigung. Das Einhängen der Stylesheets,
// das Tastenkürzel und die Oberflächen prüft tests/e2e/design.mjs im Browser.
describe('Design-Umschalter', () => {
  afterEach(() => _resetDesignForTests());

  it('startet mit dem neuen Design', () => {
    expect(getDesign()).toBe('neu');
  });

  it('schaltet hin und her', () => {
    toggleDesign();
    expect(getDesign()).toBe('alt');
    toggleDesign();
    expect(getDesign()).toBe('neu');
    setDesign('alt');
    expect(getDesign()).toBe('alt');
  });

  it('speichert nichts außerhalb des Arbeitsspeichers', () => {
    setDesign('alt');
    _resetDesignForTests(); // entspricht einem Neuladen der Seite
    expect(getDesign()).toBe('neu');
  });
});
