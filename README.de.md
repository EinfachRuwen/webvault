<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<p align="center">
  <img src="public/favicon.svg" alt="Logo von WebVault" width="96" height="96">
</p>

<h1 align="center">WebVault</h1>

<p align="center"><b>Cryptomator-Tresore im Browser. Kein Backend, kein Upload, kein Konto.</b></p>

<p align="center">
  <img src="https://img.shields.io/github/languages/top/EinfachRuwen/webvault?style=flat-square" alt="Top language">
  <a href="https://github.com/EinfachRuwen/webvault/commits"><img src="https://img.shields.io/github/last-commit/EinfachRuwen/webvault?style=flat-square" alt="Last commit"></a>
</p>

<p align="center">
  <a href="https://vault.deploy.by0.link"><b>▶ WebVault öffnen</b></a>
</p>

## Warum WebVault

Manchmal brauchst du eine Datei aus deinem [Cryptomator](https://cryptomator.org)-Tresor auf einem Rechner oder Handy, auf dem die Cryptomator-App nicht installiert ist. WebVault öffnet den Tresor direkt im Browser-Tab. Passwort, Schlüssel und Klartext verlassen diesen Tab nie: Es gibt kein Backend, keinen Upload und kein Konto, und die mitgelieferte Content-Security-Policy blockiert nach dem Laden jede Netzwerkverbindung.

## Funktionen

| Funktion | Details |
|---|---|
| 🔓 **Entsperren** | Cryptomator-Tresore im Format 7 und 8, Verfahren `SIV_GCM` und `SIV_CTRMAC` |
| 🗂️ **Navigieren & Suchen** | Ordner mit Pfadleiste und Sortierung, Suche im aktuellen Ordner oder im ganzen Tresor (Dateinamen) |
| 👀 **Vorschau** | Bilder, Video, Audio, PDF, Text und Code direkt im Browser, auch HEIC-Fotos vom iPhone |
| ⬇️ **Herunterladen** | Einzelne Dateien entschlüsselt und gestreamt, Ordner und Mehrfachauswahl als ZIP |
| ⬆️ **Hinzufügen** | Hochladen per Dialog oder Drag & Drop, auch ganze Ordner; alles wird vor dem Schreiben verschlüsselt |
| 🧰 **Dateimanager** | Neuer Ordner, Umbenennen, Löschen, Verschieben und Kopieren (Drag & Drop, Menü oder ⌘X / ⌘C / ⌘V), Verschieben lässt sich rückgängig machen |
| 📊 **Speicherplatz** | Aufklappbarer Ordnerbaum nach Größe, größte Ordner und Dateien, Dateitypen, dazu „Aufräumen“ |
| 🧹 **Aufräumen** | Doppelte Dateien (Stichprobe, dann SHA-256) mit Vorschlag, was bleibt; ähnliche Fotos mit Bildvergleich; doppelte und leere Ordner, Systemdateien, abgebrochene Downloads, alte Bildschirmfotos. Aus jeder Gruppe bleibt immer eine Datei |
| 📱 **Handy & Tablet** | Tresor als ZIP-Datei öffnen; sie wird nur lokal gelesen, nie hochgeladen oder entpackt |
| 🎨 **Zwei Designs** | Ein neues Design im Stil von iOS / macOS (Dateien-App und Finder) und das klassische Design, umschaltbar mit ⌥⇧D |
| 🔒 **Automatische Sperre** | Sperrt nach 15 Minuten ohne Aktivität |

## So öffnest du einen Tresor

Was möglich ist, hängt davon ab, ob der Browser in lokale Ordner **schreiben** darf. Das kann nur die File System Access API, und die gibt es nur in Chromium-Browsern am Computer.

| Browser / Gerät | So geht's | Was geht |
|---|---|---|
| **Chrome, Edge, Opera** (Computer) | Tresor-Ordner auswählen | Alles, direkt im Ordner |
| **Firefox, Safari** (Computer) | Tresor-Ordner auswählen oder hineinziehen | Lesen, Vorschau, Suche, Download; neue Dateien über ein Änderungspaket (siehe unten) |
| **Handy, Tablet** | Tresor in der Dateien-App zu einer ZIP-Datei komprimieren und öffnen | wie Firefox / Safari |

<details>
<summary><b>Änderungspaket-Modus</b></summary>

Darf der Browser nicht in den Ordner schreiben, bleibt der Tresor schreibgeschützt. Neue Dateien und Ordner werden **bereits verschlüsselt** gesammelt und lassen sich als ZIP („Änderungspaket“) herunterladen. Dessen Ordner `d` kopierst du in den Tresor-Ordner und wählst **Zusammenführen**.

> [!WARNING]
> Auf dem Mac bietet der Finder „Zusammenführen“ nur bei gehaltener Wahltaste (⌥) an, sonst nur „Ersetzen“, und das würde Tresor-Inhalte löschen. Mach vorher eine Sicherung.

</details>

<details>
<summary><b>Nicht unterstützt (bisher)</b></summary>

Tresore erstellen, Tresor-Formate 6 und älter, Tresore mit externem Schlüsselspeicher (Cryptomator Hub), Symlinks, Direktzugriff auf Cloud-Speicher (WebDAV, Dropbox …), Dateien über 4 GB im ZIP-Export, Streaming sehr großer Videos (die Vorschau lädt bis zu 256 MB in den Speicher; größere Dateien lassen sich herunterladen).

</details>

## Datenschutz & Sicherheit

- Abgeleitete Schlüssel liegen als **nicht exportierbare** WebCrypto-Schlüssel im Speicher; Rohschlüssel werden nach dem Entsperren überschrieben.
- Alle Inhalte sind **authentifiziert** (GCM-Tags bzw. HMAC): Manipulierte oder beschädigte Dateien führen zu einem Fehler statt zu falschen Daten. Auch die Signatur von `vault.cryptomator` wird geprüft.
- AES-SIV (RFC 5297) ist auf WebCrypto aufgebaut und gegen die RFC-Testvektoren geprüft, scrypt kommt aus `@noble/hashes`.
- Von WebVault geschriebene Tresore hat die **offizielle Java-Bibliothek** (`cryptofs`) gegengelesen, mit bitgenau identischem Ergebnis.
- Datenschutzerklärung: [vault.deploy.by0.link/datenschutz](https://vault.deploy.by0.link/datenschutz/) · technische Dokumentation: [docs/PRIVACY-TECHNICAL.md](docs/PRIVACY-TECHNICAL.md)

> [!IMPORTANT]
> WebVault wurde **nicht** von den Cryptomator-Entwicklern geprüft und steht in keiner Verbindung zu ihnen. Bei besonders sensiblen Daten den Tresor vor der ersten Nutzung sichern.

## Selbst hosten

WebVault ist eine statische Seite. Das Repository bei [Vercel](https://vercel.com/new) importieren; `vercel.json` enthält bereits Build-Befehl, Ausgabeordner und Sicherheits-Header. Umgebungsvariablen oder Serverfunktionen braucht es nicht.

Die Header aus `vercel.json`, besonders die Content-Security-Policy, gehören zum Sicherheitskonzept. Bei einem anderen Hoster müssen sie gleichwertig gesetzt werden.

## Entwicklung

```bash
npm install
npm run dev      # lokaler Dev-Server
npm test         # Unit- und Interop-Tests (Vitest)
npm run build    # Typprüfung und Produktions-Build nach dist/
npm run e2e      # Browser-Tests (benötigt: npx playwright install chromium; vorher npm run build)
```

## Technik

TypeScript · React · Vite · WebCrypto · `@noble/hashes` · Vitest · Playwright

---

<p align="center"><sub>Gefällt's dir? Du kannst mich <a href="https://ko-fi.com/ruwig">auf Ko-fi unterstützen</a> ☕</sub></p>
