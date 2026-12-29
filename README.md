# Pocket Paws — A Quiet Golden Retriever Companion for Your Windows Desktop

A calm, ambient golden retriever that lives unobtrusively on your Windows desktop while you work. Built with **Tauri 2 (Rust)** and **Angular 19 (standalone components, strict TypeScript)**—completely local, lightweight, and never steals keyboard focus.

<p align="center">
  <img src="docs/demo.gif" alt="Pocket Paws golden retriever companion in action on Windows" width="600" />
</p>

<p align="center">
  <a href="https://github.com/mayankkalra03/pocket-paws/releases/latest">
    <img src="https://img.shields.io/badge/Download_for_Windows-Latest_Release-879B83?style=for-the-badge&logo=windows&logoColor=F4EFE5" alt="Download Pocket Paws for Windows" />
  </a>
</p>

<p align="center">
  <sub>Windows 10 / 11 (x64) · No Node or Rust required · If Windows SmartScreen prompts on first run, choose <strong>More info → Run anyway</strong>.</sub>
</p>

## Highlights
- **Handcrafted 2D pixel-art golden retriever**: 11 animation states (`idle`, `blink`, `sit`, `walk`, `sleep`, `tail_wag`, `stretch`, `happy`, `eating`, `playing`, `curious`), 4 unlockable neck accessories, and custom Windows app/tray icons generated reproducibly via `scripts/generate-sprites.mjs`.
- **Unobtrusive Windows desktop companion**: Transparent, frameless, `WS_EX_NOACTIVATE` window that never steals keyboard focus, supports drag-to-move with multi-monitor & high-DPI clamping, adjustable size, always-on-top, click-through mode (always reversible from the system tray), and instant hide via global shortcut (`Ctrl+Shift+P` by default).
- **Thoughtful workday utilities**:
  - **Focus Companion**: 25 / 45 / 60 / 90 minute focus timer resilient to system sleep/hibernation, with daily focus logging and quiet resting animation.
  - **Gentle Break Reminders**: Optional stretch and water reminders with configurable intervals, quiet hours, snooze, and dismiss.
  - **Workday Countdown**: Configurable start/end hours with approximate progress and gentle end-of-day celebration.
  - **Mini Interactions & Non-Punitive Progression**: Pet, give a treat, throw a ball, let sleep, rename your pup, and unlock collars/accessories gently over time together.
- **Opt-In Context Awareness**: Read-only Win32 APIs (`GetLastInputInfo`, `OpenInputDesktop`, `QueryFullProcessImageNameW`) disabled by default; zero keystroke, screen, clipboard, or audio capture, and zero process injection.
- **Native System Tray & Single Instance**: Custom golden retriever tray icon with Show/Hide, Start/Stop Focus, Meeting Mode, Always on Top, Click-Through Mode, Settings, and Exit. Closing the panel hides it without terminating the companion.

## Prerequisites (Windows)
1. **Node.js 20+** and **npm 10+**
2. **Rust toolchain** (`rustup`, `cargo`, `rustc`) — install from [rustup.rs](https://rustup.rs/)
3. **Microsoft C++ Build Tools** (Desktop development with C++) & **WebView2 Runtime** (pre-installed on Windows 10/11) — see [Tauri 2 Windows Prerequisites](https://v2.tauri.app/start/prerequisites/#windows)

## Development Commands
```powershell
# Install frontend dependencies
npm install

# Regenerate sprite sheets, manifest.json, and Windows icons (optional)
npm run sprites

# Run TypeScript strict-mode check
npm run typecheck

# Run Angular browser preview (interactive pet + embedded companion panel at http://localhost:1420)
npm start

# Run full Windows desktop app with Tauri 2 + Rust backend
npm run tauri:dev
```

## Production Build & Windows Packaging
```powershell
# Build Angular production bundle
npm run build

# Build & package native Windows installers (NSIS .exe and MSI)
npm run tauri:build
```
Packaged installers are emitted to `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`.

## Project Structure
- `docs/ARCHITECTURE.md` — System architecture, state machine, persistent data models, and desktop interaction spec.
- `scripts/generate-sprites.mjs` — Zero-dependency pixel-art sprite sheet and Windows icon pipeline.
- `src/assets/sprites/` — Transparent PNG animation strips, accessory overlays, `manifest.json`, and `preview-sheet.png`.
- `src/app/core/` — Strict TypeScript models, Tauri IPC bridge (with browser fallback), atomic persistence service, animation state machine, sleep-safe focus timer, workday/break reminders, progression, and opt-in context awareness.
- `src/app/features/companion/` — Transparent desktop pet canvas renderer & hover/drag/pet interactions.
- `src/app/features/panel/` — Compact warm-parchment Companion Panel (Companion, Focus, Today, Settings) with light & dark themes.
- `src-tauri/` — Tauri 2 Rust backend: native Windows tray, Win32 `WS_EX_NOACTIVATE` & read-only context APIs, multi-monitor work-area clamping, atomic backup persistence, single-instance, autostart, and global shortcuts.
