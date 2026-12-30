<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<p align="center">
  <img src="public/favicon.svg" alt="WebVault logo" width="96" height="96">
</p>

<h1 align="center">WebVault</h1>

<p align="center"><b>Cryptomator vaults in your browser. No backend, no upload, no account.</b></p>

<p align="center">
  <img src="https://img.shields.io/github/languages/top/EinfachRuwen/webvault?style=flat-square" alt="Top language">
  <a href="https://github.com/EinfachRuwen/webvault/commits"><img src="https://img.shields.io/github/last-commit/EinfachRuwen/webvault?style=flat-square" alt="Last commit"></a>
</p>

<p align="center">
  <a href="https://vault.deploy.by0.link"><b>▶ Open WebVault</b></a>
</p>

## Why WebVault

Sometimes you need a file from your [Cryptomator](https://cryptomator.org) vault on a computer or phone where the Cryptomator app isn't installed. WebVault opens the vault right in the browser tab. Password, keys and plaintext never leave that tab: there is no backend, no upload and no account, and the shipped Content-Security-Policy blocks every network connection after the page has loaded.

## Features

| Feature | Details |
|---|---|
| 🔓 **Unlock** | Cryptomator vault formats 7 and 8, ciphers `SIV_GCM` and `SIV_CTRMAC` |
| 🗂️ **Browse & search** | Folders with breadcrumbs and sorting, search in the current folder or the whole vault (file names) |
| 👀 **Preview** | Images, video, audio, PDF, text and code in the browser, including HEIC photos from iPhones |
| ⬇️ **Download** | Single files decrypted and streamed, folders and multiple files as a ZIP |
| ⬆️ **Add files** | Upload by dialog or drag and drop, whole folders too; everything is encrypted before it is written |
| 🧰 **File manager** | New folder, rename, delete, move and copy (drag and drop, menu or ⌘X / ⌘C / ⌘V), undo for moves |
| 📊 **Storage view** | Expandable folder tree by size, largest folders and files, types |
| 🧹 **Clean up** | Duplicate files (sample, then SHA-256) with a suggestion of what to keep; similar photos with side-by-side slider; duplicate and empty folders, system files, aborted downloads, old screenshots. One file of every group always stays |
| 📱 **Phones & tablets** | Open the vault as a ZIP archive; it is read locally, never uploaded or unpacked |
| 🎨 **Two designs** | A new design in the style of iOS / macOS (Files and Finder) and the classic design, switchable with ⌥⇧D |
| 🔒 **Auto-lock** | Locks after 15 minutes of inactivity |

## How to open a vault

What works depends on whether the browser may **write** to local folders. Only the File System Access API allows that, and it exists only in Chromium browsers on desktop.

| Browser / device | How | What works |
|---|---|---|
| **Chrome, Edge, Opera** (desktop) | Pick the vault folder | Everything, directly in the folder |
| **Firefox, Safari** (desktop) | Pick the vault folder or drop it | Read, preview, search, download; new files via a change package (see below) |
| **Phone, tablet** | Compress the vault to a ZIP in the Files app and open it | Like Firefox / Safari |

<details>
<summary><b>Change package mode</b></summary>

When the browser cannot write to the folder, the vault stays read-only. New files and folders are collected **already encrypted** and can be downloaded as a ZIP (“change package”). Copy its `d` folder into the vault folder and choose **Merge**.

> [!WARNING]
> On a Mac, Finder only offers “Merge” while you hold the Option key (⌥); otherwise it offers “Replace”, which would delete vault contents. Make a backup first.

</details>

<details>
<summary><b>Not supported (yet)</b></summary>

Creating vaults, vault formats 6 and older, vaults with an external key store (Cryptomator Hub), symlinks, direct access to cloud storage (WebDAV, Dropbox …), files over 4 GB in a ZIP export, streaming very large videos (the preview loads up to 256 MB into memory; larger files can be downloaded).

</details>

## Privacy & security

- Derived keys are kept as **non-exportable** WebCrypto keys; raw keys are overwritten after unlocking.
- All content is **authenticated** (GCM tags or HMAC), so tampered or damaged files raise an error instead of returning wrong data. The signature of `vault.cryptomator` is checked too.
- AES-SIV (RFC 5297) is built on WebCrypto and tested against the RFC test vectors; scrypt comes from `@noble/hashes`.
- Vaults written by WebVault were read back by the **official Java library** (`cryptofs`) and matched bit for bit.
- Privacy policy: [vault.deploy.by0.link/datenschutz](https://vault.deploy.by0.link/datenschutz/) · technical notes: [docs/PRIVACY-TECHNICAL.md](docs/PRIVACY-TECHNICAL.md)

> [!IMPORTANT]
> WebVault has **not** been audited by the Cryptomator developers and is not affiliated with them. For very sensitive data, back up your vault before the first use.

## Self-hosting

WebVault is a static site. Import the repository at [Vercel](https://vercel.com/new); `vercel.json` already contains the build command, output folder and security headers. No environment variables or server functions are needed.

The headers in `vercel.json`, especially the Content-Security-Policy, are part of the security model. On another host, set equivalent headers.

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # unit and interop tests (Vitest)
npm run build    # type check and production build to dist/
npm run e2e      # browser tests (needs: npx playwright install chromium; run npm run build first)
```

## Tech stack

TypeScript · React · Vite · WebCrypto · `@noble/hashes` · Vitest · Playwright

---

<p align="center"><sub>Like it? You can <a href="https://ko-fi.com/ruwig">support me on Ko-fi</a> ☕</sub></p>
