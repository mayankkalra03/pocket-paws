# Pocket Paws — Architecture & Design Specification

## 1. Product Vision & Principles
Pocket Paws is a quiet, ambient Windows desktop companion: a small golden retriever that lives unobtrusively on your screen during the workday.
- **Calm, tactile, human**: Warm paper/parchment UI, gentle animations, zero guilt mechanics, zero currencies, zero clutter.
- **Unobtrusive by design**: Never steals keyboard focus (`WS_EX_NOACTIVATE`), stays clamped to visible monitors, pauses rendering when hidden, supports click-through and instant hide.
- **Local-first & rock solid**: Versioned atomic JSON persistence with backup recovery, zero network calls, zero telemetry.

---

## 2. Application Architecture

```
pocket-paws/
├── src/                          # Angular 19 (standalone, signals, strict TS)
│   ├── app/
│   │   ├── core/
│   │   │   ├── models/           # Persistent state, animation, focus, workday, progression models
│   │   │   ├── services/
│   │   │   │   ├── tauri-bridge.service.ts     # IPC bridge with browser fallback
│   │   │   │   ├── persistence.service.ts      # Versioned load/save, debounced writes, migrations
│   │   │   │   ├── pet-state-machine.service.ts# Animation state machine & personality AI
│   │   │   │   ├── focus-timer.service.ts      # Wall-clock resilient focus timer (sleep/resume safe)
│   │   │   │   ├── workday.service.ts          # Workday countdown & stretch/water break reminders
│   │   │   │   ├── progression.service.ts      # Gentle friendship, unlocks, adoption date
│   │   │   │   └── context-awareness.service.ts# Opt-in idle/lock/foreground-app integration
│   │   ├── features/
│   │   │   ├── companion/        # Transparent frameless pet window + canvas renderer
│   │   │   └── panel/            # Compact contextual panel (Companion, Focus, Today, Settings)
│   ├── assets/
│   │   └── sprites/              # Transparent PNG sprite sheets + manifest.json
│   └── styles/                   # Warm cream/espresso light & dark themes, typography
├── src-tauri/                    # Tauri 2 + Rust backend
│   ├── src/
│   │   ├── main.rs               # Entry point
│   │   ├── lib.rs                # App setup, plugins, tray, commands, window lifecycle
│   │   ├── tray.rs               # Native Windows system tray & dynamic menu state
│   │   ├── windows_api.rs        # Win32: WS_EX_NOACTIVATE, idle time, lock state, foreground exe
│   │   ├── storage.rs            # Atomic versioned JSON persistence + backup recovery
│   │   └── window_manager.rs     # Multi-monitor clamping, DPI scaling, panel positioning
│   ├── icons/                    # Generated golden retriever app & tray icons
│   ├── Cargo.toml
│   └── tauri.conf.json
├── scripts/
│   └── generate-sprites.mjs      # Deterministic pixel-art sprite sheet & icon pipeline
└── docs/
    └── ARCHITECTURE.md
```

### Dual-Window Topology
1. **`companion` window** (`/`):
   - Frameless, transparent, no shadow, `skipTaskbar: true`, `focus: false`, `WS_EX_NOACTIVATE`.
   - Fixed aspect square scaled by user size setting (`small`: 144px, `medium`: 192px, `large`: 240px logical).
   - Renders the golden retriever on an integer-scaled crisp HTML5 `<canvas>` with DPR awareness.
   - Supports drag-to-move (persisting logical/physical position clamped to visible monitors), click-through toggle, and quick pet interaction.
2. **`panel` window** (`/#/panel`):
   - Compact contextual utility window (372 × 540 logical px), frameless with custom warm title bar.
   - Opens anchored near the companion window (automatically flipped/clamped to stay inside the monitor work area).
   - Closing hides the window instead of exiting the app.

---

## 3. Character Animation State Machine

### States (11 core states)
| State | Trigger / Condition | FPS | Loop | Natural Transitions |
|---|---|---|---|---|
| `idle` | Default standing/breathing | 3 | Yes | `blink`, `tail_wag`, `sit`, `walk`, `stretch`, `curious` |
| `blink` | Randomized every 3–7s from `idle` or `sit` | 8 | Once | Returns to previous base state (`idle` or `sit`) |
| `sit` | Randomized rest or user calm moment | 3 | Yes | `blink`, `tail_wag`, `sleep`, `idle`, `curious` |
| `walk` | Occasional short patrol or returning to spot | 7 | Timed | `idle`, `sit` |
| `sleep` | Focus session, user "Let sleep", or prolonged OS idle | 2 | Yes | `stretch` (on wake), `happy` (on user return) |
| `tail_wag` | Hovering nearby, gentle mood boost, or petting | 8 | Timed | `idle`, `sit`, `happy` |
| `stretch` | Waking from sleep, or stretch break reminder | 5 | Once | `idle`, `tail_wag` |
| `happy` | Petted, focus complete, workday complete, user returns | 8 | Timed | `tail_wag`, `idle` |
| `eating` | User gives a treat | 6 | Once | `happy`, `tail_wag` |
| `playing` | User throws a ball | 8 | Once | `happy`, `sit` |
| `curious` | Cursor moves near companion window | 4 | Hold | `idle`, `tail_wag` |

### CPU & Power Discipline
- Uses `requestAnimationFrame` throttled strictly to the active state's target frame duration (2–8 FPS, so the canvas only repaints when the frame index actually changes or a short particle/ball effect is active).
- Pauses the loop completely when `document.hidden`, companion is hidden, or meeting mode hides the window.

---

## 4. Persistent Data Models (`schemaVersion: 1`)

```ts
export interface PocketPawsState {
  schemaVersion: 1;
  pet: {
    name: string;                    // Default: "Barnaby"
    adoptedAtIso: string;            // ISO timestamp of first launch
    totalSecondsTogether: number;    // Accumulated active companionship time
    friendshipPoints: number;        // Non-punitive, monotonically increasing
    equippedAccessoryId: string | null;
    unlockedAccessoryIds: string[];
    totalPets: number;
    totalTreats: number;
    totalBallsThrown: number;
  };
  window: {
    x: number | null;                // Saved physical/logical position
    y: number | null;
    size: 'small' | 'medium' | 'large';
    alwaysOnTop: boolean;
    clickThrough: boolean;
    visible: boolean;
  };
  focus: {
    defaultDurationMinutes: 25 | 45 | 60 | 90;
    dailyLog: Record<string, number>; // YYYY-MM-DD -> completed focus minutes
    completedSessions: number;
  };
  workday: {
    enabled: boolean;
    startTime: string;               // "09:00"
    endTime: string;                 // "17:30"
    endOfDayCelebratedDate: string | null;
  };
  reminders: {
    stretchEnabled: boolean;
    stretchIntervalMinutes: number;  // Default: 60
    waterEnabled: boolean;
    waterIntervalMinutes: number;    // Default: 45
    quietHoursEnabled: boolean;
    quietStart: string;              // "20:00"
    quietEnd: string;                // "08:00"
    breaksTakenToday: Record<string, number>;
  };
  context: {
    allowIdleDetection: boolean;     // Default: false (explicit opt-in)
    idleSleepMinutes: number;        // Default: 5
    meetingMode: boolean;
    allowForegroundAppDetection: boolean; // Default: false (explicit opt-in)
    meetingApps: string[];           // ["ms-teams.exe", "Teams.exe", "Zoom.exe"]
  };
  preferences: {
    theme: 'light' | 'dark';
    hideShortcut: string;            // Default: "Ctrl+Shift+P"
    launchAtStartup: boolean;        // Default: false
  };
}
```

---

## 5. Asset Manifest & Sprite Pipeline
- All character sprites are 48×48 logical pixel-art frames with transparent backgrounds, arranged as horizontal strips per animation state in `src/assets/sprites/`.
- `src/assets/sprites/manifest.json` declares frame size, frame count, FPS, anchor, and accessory overlay strips (red bandana, sage collar, caramel bow tie, cozy scarf).
- Rendered with `imageSmoothingEnabled = false` at clean integer scaling for razor-sharp pixel art across 100%, 125%, 150%, and 200% Windows DPI scaling.

---

## 6. Compact Desktop Interactions
- **Drag pet**: Click and drag anywhere on the dog to reposition on any monitor.
- **Pet the dog**: Quick click or gentle stroke over the dog triggers `happy` / `tail_wag` + floating warm hearts.
- **Open Companion Panel**: Double-click the dog, right-click the dog, or click the subtle hover paw button below the dog (or use System Tray).
- **Instant Hide**: Global shortcut (`Ctrl+Shift+P`, customizable) or System Tray -> Hide Companion.
- **Click-Through Safety**: When click-through is enabled, the pet ignores mouse events completely and can always be re-enabled from the System Tray.
