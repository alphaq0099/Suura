<div align="center">

<img src="./build/icon.png" alt="Suura icon" width="84" />

# Suura

**A calm, local-first desktop music player for Windows & Linux.**<br />
Play the music you already own and the YouTube links you paste in — one library, one queue, one search box.

<p>
  <a href="https://github.com/alphaq0099/Suura/releases/latest"><img src="https://img.shields.io/badge/platform-Windows%2010%2F11%20%7C%20Linux%20x64-blue?style=flat-square" alt="Platform: Windows and Linux" /></a>
  <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License: MIT" />
  <img src="https://img.shields.io/badge/telemetry-none-brightgreen?style=flat-square" alt="Zero telemetry" />
  <img src="https://img.shields.io/badge/signing-unsigned%20pre--release-orange?style=flat-square" alt="Unsigned pre-release" />
</p>

<p>
  <a href="https://suura-player.pages.dev">Website</a> ·
  <a href="#download">Download</a> ·
  <a href="#features">Features</a> ·
  <a href="#the-youtube-engine">YouTube Engine</a> ·
  <a href="#updates">Updates</a> ·
  <a href="#privacy--legal">Privacy</a> ·
  <a href="#development">Development</a>
</p>

</div>

<br />

<p align="center">
  <img src="./site/media/home.webp" alt="Suura Home view with album shelves, collection stats, and active playback bar" width="100%" />
</p>

| Library | Now Playing | Synced Lyrics |
| :---: | :---: | :---: |
| <img src="./site/media/library.webp" alt="Suura Library view with indexed local tracks" width="100%" /> | <img src="./site/media/now-playing.webp" alt="Suura full-window Now Playing view" width="100%" /> | <img src="./site/media/lyrics.webp" alt="Suura synced .lrc lyrics panel" width="100%" /> |

---

## Why Suura?

| | |
| :--- | :--- |
| **Your files stay yours** | Indexes the folders you choose. Never moves, renames, or uploads your library. |
| **YouTube when you want it** | Paste a video, playlist, album, or mix and stream it via `yt-dlp`. Streaming is the default — saving to disk is always an explicit click. |
| **A real library** | Tags, synced lyrics, embedded cover art, virtualized sorting/search, custom playlists, persistent queue, and a mini player. |
| **Private by design** | Zero accounts, zero analytics, zero telemetry. Crash reports are local-only and opt-in. |

> **Status:** Early pre-release for **Windows 10/11 (64-bit)** and **Linux (x64)** — verified on Ubuntu 24.04 (`AppImage` & `.deb`). Windows installers are **not code-signed yet**. There is no Android app; desktop comes first (see [`ROADMAP.md`](./ROADMAP.md) §7/M9 and §14).

---

## Download

Visit **[suura-player.pages.dev](https://suura-player.pages.dev)** or grab the latest build from the **[GitHub Releases page](https://github.com/alphaq0099/Suura/releases/latest)** next to `SHA256SUMS.txt`.

### Windows

- Installer: `Suura-<version>-Setup.exe` (also mirrored on Cloudflare at [`Suura-Setup.exe`](https://suura-downloads.grey-alex0099.workers.dev/Suura-Setup.exe)).
- **Per-user install** to `%LOCALAPPDATA%\Programs\Suura` — no administrator rights required. Creates desktop and Start-menu shortcuts.
- **SmartScreen note:** Because builds are unsigned, Windows may show *"Windows protected your PC"*. Choose **More info → Run anyway**, and verify the hash against `SHA256SUMS.txt`:

```powershell
Get-FileHash .\Suura-0.1.0-Setup.exe -Algorithm SHA256
```

- **Uninstall:** Via *Apps & features* or Start menu. Keeping your library database, settings, caches, and logs is the default (**No**), and files saved to `Music\Suura` are never deleted.

### Linux

Verified on stock **Ubuntu 24.04** (2× HiDPI, playback, close-to-tray, sign-in autostart, sandbox, and `AppImage` updates):

- **`Suura-<version>.AppImage`** — portable, includes in-app updates via `latest-linux.yml`. On stock Ubuntu 24.04 AppArmor restrictions, it automatically falls back to `--no-sandbox` when needed.
- **`Suura-<version>.deb`** — managed by `dpkg`/`apt`, keeps Chromium's sandbox enabled, and intentionally omits in-app update metadata so `dpkg` stays the owner.

See [`docs/release/linux.md`](./docs/release/linux.md) for full Linux packaging and verification notes.

### Build from source

Requires **Node.js 22.12+**:

```bash
npm install
npm run package:win    # Windows NSIS installer in release/
npm run package:linux  # Linux AppImage + .deb in release/
```

Or run `npm run dev` for a hot-reloading build (shares the installed app's data folder).

---

## Requirements & The YouTube Engine

Local playback works out of the box with no extra tools.

For **YouTube features**, Suura uses **`yt-dlp`** and **`ffmpeg`** (not bundled):

- **In-app setup (easiest):** The **YouTube** view and **Settings → Streaming → YouTube engine** detect missing tools and offer **Download engine** — fetching pinned versions into `%APPDATA%\Suura\engine` (or `~/.config/Suura/engine`), verifying each file's **SHA-256** before installing, with progress and **Cancel**.
- **Optional fingerprinting:** `fpcalc` is installed alongside them for AcoustID matching (requires your own free key from [acoustid.org](https://acoustid.org/new-application)).
- **Already installed?** Suura automatically reuses copies on `PATH` (or common folders such as `%USERPROFILE%\yt-dlp`, `%USERPROFILE%\bin`, WinGet links, Python `Scripts`). Point **Settings → Streaming → Engine folder** at a custom folder if needed.

```powershell
# Optional manual install on Windows
winget install --id yt-dlp.yt-dlp -e
winget install --id Gyan.FFmpeg -e
```

`yt-dlp` updates itself at most once a day in the background (toggleable in Settings).

---

## First Run

1. Open Suura (starts on **Home**).
2. Click **Add music folder** or drag a folder onto the window.
3. Suura recursively indexes tags and embedded artwork in the background.
4. Double-click any track (or click the hover play button) to play.

**Supported formats:** `.mp3`, `.m4a`, `.m4b`, `.aac`, `.flac`, `.ogg`, `.oga`, `.opus`, `.wav`, `.wave`, `.wma`, `.aiff`, `.aif`, `.aifc`, `.ape`, `.wv`, `.mpc`, `.spx`.

Folders are watched for live additions/deletions. On slow or network drives, disable **Watch folders for changes** in **Settings → General** and use **Rescan** when needed.

---

## Features

### Views

| View | Purpose |
| :--- | :--- |
| **Home** | Recently played & added shelves, artist/playlist cards, library stats, and unified **All tracks** list merging local files, streamed listens, imported entries, and remembered links. |
| **Library** | Virtualized, sortable full track list with quick chips: **All**, **Recently added** (30 days), **Most played**, **Never played**, and **YouTube**. |
| **YouTube** | Three tabs: **Links** (pasted history), **Saved** (queued, active, paused, failed, completed saves), and **Cache** (bounded offline stream cache). |
| **Search** | Searches your local library, imported lists, and YouTube in one place. |
| **Playlists** | Custom local playlists alongside snapshotted **Imported** YouTube playlists. |
| **Queue** | Play order with jump, drag-reorder, remove, and clear. |
| **Settings** | **General**, **Appearance**, **Streaming**, **Misc**, and **About**. |

### Playback & Desktop Integration

- **Gapless playback** — the next track decodes before the current one ends (no silence, no crossfade).
- **Full-window Now Playing** & **Mini player** — large artwork, full-width scrubber, sliding queue, **Escape** to close without interrupting audio.
- **Equalizer & ReplayGain** — built-in EQ presets/bands and loudness normalization.
- **OS integration** — tray icon & optional **Close to tray**, global media keys, Windows SMTC / Linux MPRIS media overlay, taskbar thumbnail controls, and optional **Start when I sign in**.
- **Session resume** — restores queue, track, and position paused on launch (or auto-plays when **Resume playback automatically** is enabled).

### YouTube Streaming, Saving & Offline Cache

- **Single tracks, playlists, albums & mixes** — smart title cleanup (`Official Audio`, `4K`, `Remastered` stripped; `(Live)` preserved). Account lists (`LL`, `WL`, `FL`) are refused; Suura never signs into your account.
- **Configurable limits & prefetch** — defaults to 200 entries/playlist, 50/mix (override 1–1000 on **Re-import**), and prefetches the next track ~4 seconds in.
- **Three retention modes** (**Settings → Streaming**):
  - **Stream only** *(default)* — nothing written to disk.
  - **Cache played tracks** — LRU offline cache (default **5 GB**, **30 days** max age, pinning supported).
  - **Save every played track** — automatically saves to your library folder (`Music\Suura\<Artist>\<Album>\<Title>.<ext>`).
- **Format choice:** **Opus** *(default remux)*, **MP3 320**, or **M4A**, with tags and cover art embedded. Removing a saved file keeps the library row playable from its YouTube origin.

### Tags, Artwork & Synced Lyrics

- **Safe tag editing** — MP3, FLAC, M4A/M4B, Ogg, and Opus are written to a temp file, verified, and atomically swapped in (previous copy saved to `backups/tags`). Locked or currently playing files are safely queued and reported.
- **Keyless tag & cover lookup** — **Find tags** queries iTunes and MusicBrainz independently; existing fields stay unticked by default so nothing is overwritten silently.
- **Fingerprint matching** — optional **Match by fingerprint** via AcoustID + `fpcalc` for untagged files.
- **Lyrics & Lyrics Stage** — reads embedded tags (`USLT`/`SYLT`, `LYRICS`, `©lyr`) and `.lrc` sidecars (`.lrc` wins), supports click-to-seek, smooth line fill, per-track timing offset (`−0.5 s` / `+0.5 s`), keyless **Find lyrics** via LRCLIB, and a fullscreen blurred-cover **Lyrics Stage**.

### Playlists, Backups & Library Health

- **Playlists** — drag or `Alt` + `↑`/`↓` reorder, export to `.m3u8` / `.m3u` / JSON, and **To phone** export (copies local tracks + relative `.m3u8` into one folder).
- **Backups & restore** — consistent SQLite + settings snapshots with manifest validation; automatic daily backup before upgrades (3–50 kept, default 10). Restores validate before applying on next start.
- **Library health** — finds byte-identical duplicates (safely merging play counts & playlists while only deleting files inside configured library folders) and **Find moved files** (fingerprint first, then size + mtime).

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `Space` | Play / pause |
| `←` / `→` | Seek back / forward 5 seconds (`Shift`: 30 seconds) |
| `↑` / `↓` | Volume up / down 5% |
| `N` / `P` | Next / previous track |
| `M` | Mute / unmute |
| `/` or `Ctrl` + `F` | Jump to search |
| `Esc` | Close player window, menu, dialog, or leave text field |
| `Shift` + `F10` / Menu key | Row context menu |
| `Alt` + `↑` / `↓` | Reorder selected playlist row |

Mouse click behavior (select / play / select-and-play / nothing) and wheel volume step (1–15%, `Shift` for 1%) are configurable in **Settings → General**. Drag folders onto the window to index them.

---

## Updates

Updates use a static HTTPS feed and **never install automatically behind your back**:

1. **Settings → About** displays the current **Status** and daily background check toggle (disabled while updates are off).
2. If updates are turned off, click **Turn on updates** to re-enable the default feed. Channel and feed folder live neatly under **Advanced**.
3. **Check now** → **Download update** → **Restart and install**.

Published Windows and `AppImage` builds ship pre-configured; Linux `.deb` builds omit update metadata so `dpkg` manages upgrades.

---

## Data Locations

`<userData>` is `%APPDATA%\Suura` on Windows (`~/.config/Suura` on Linux).

| Data | Location |
| :--- | :--- |
| Library database | `<userData>/library.db` |
| Settings | `<userData>/config.json` |
| Logs (rotated at 5 MB) | `<userData>/logs/suura.log` |
| Artwork cache | `<userData>/cache/artwork/` |
| Offline stream cache | `<userData>/cache/stream/` |
| Temp downloads | `<userData>/downloads/` |
| Engine binaries | `<userData>/engine/` |
| Backups & tag backups | `<userData>/backups/` |
| Crash reports *(opt-in)* | `<userData>/crashes/` |
| Saved tracks | `Music/Suura/` *(default)* |

---

## Troubleshooting

<details>
<summary><strong>Windows says "Windows protected your PC"</strong></summary>

The installer is currently unsigned. Choose **More info → Run anyway** and verify the file hash against `SHA256SUMS.txt`. See [Code signing](#code-signing).
</details>

<details>
<summary><strong>YouTube engine missing or bot check errors</strong></summary>

Use **Download engine** in the **YouTube** view or **Settings → Streaming → YouTube engine**. Most playback failures come from an outdated `yt-dlp` (which auto-updates daily unless disabled). If YouTube triggers a bot check, enable **cookie fallback** (off by default): on Windows prefer **Firefox** (Chrome/Edge use App-Bound Encryption) or export a Netscape `cookies.txt`. Alternatively, configure a **PO Token provider**.
</details>

<details>
<summary><strong>Moved tracks show as missing, or library is slow on a network drive</strong></summary>

Run **Settings → Misc → Find moved files** to relink moved audio without losing playlists or play counts. For slow/network drives, disable **Watch folders for changes** under **Settings → General**.
</details>

<details>
<summary><strong>Damaged database, refused tag edit, or crash diagnostics</strong></summary>

- **Damaged database:** On startup, Suura detects SQLite corruption and offers to restore the newest automatic backup, start fresh (renaming the damaged file for inspection), or quit.
- **Refused tag edit:** Stop playback or close the program holding the file; edits made during playback are queued.
- **Diagnostics:** **Settings → About → Save diagnostics** writes versions, paths, and log tail locally — nothing is uploaded. Opt-in **Crash reports** live under **Settings → Misc**.
</details>

---

## Privacy & Legal

- **No accounts, no telemetry, no analytics.** Local playback never touches the network.
- Network requests occur only when you use YouTube streaming/search, cover/tag/lyrics/AcoustID lookups, or `yt-dlp`/app update checks.
- **Crash reports are off by default**, stored locally (max 20), and only leave your machine if you export them.
- Suura is a music player, not a downloader — streaming is the default. `yt-dlp` is a separate tool with its own licence; Suura never circumvents DRM or paywalls and ships no media. Users are responsible for complying with YouTube's Terms of Service and local copyright law.

### Code signing

Public Windows installers are **unsigned** today. Suura intends to apply to the [SignPath Foundation](https://signpath.org) for free open-source code signing. See [`CODE_SIGNING.md`](./CODE_SIGNING.md) for the full policy.

---

## Development

See [`docs/development.md`](./docs/development.md) for architecture and layout, [`ROADMAP.md`](./ROADMAP.md) for milestones, [`docs/release/windows.md`](./docs/release/windows.md) & [`docs/release/linux.md`](./docs/release/linux.md) for release runbooks, [`docs/adr/0001-stack-and-storage.md`](./docs/adr/0001-stack-and-storage.md) for the stack decision, and [`CONTRIBUTING.md`](./CONTRIBUTING.md) / [`SECURITY.md`](./SECURITY.md) for contributing and security reports.

```bash
npm run dev            # Run from source with hot reload
npm run build          # Type-check and bundle into out/
npm run ratchet        # Architectural hygiene & import-boundary ratchets
npm run smoke          # Core checks against real audio files (ffmpeg)
npm run selftest       # End-to-end Electron run (real playback, IPC, sandbox)
npm run perf           # Performance budgets on a 10,000-track library
npm run package:win    # Build Windows NSIS installer into release/
npm run package:linux  # Build Linux AppImage + .deb into release/
```

**Security baseline:** Renderer runs with `sandbox: true`, `contextIsolation: true`, and `nodeIntegration: false`; local files and streams are served via custom protocols with `GET`/`HEAD`-only checks and `realpath` containment; `src/core` and `src/engine` stay Electron-free.

---

## Licence

[MIT](./LICENSE) — early pre-release software; free to use, modify, and redistribute under the terms of the licence.
