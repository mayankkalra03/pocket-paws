import { Injectable, OnDestroy, signal } from '@angular/core';
import { UnlistenFn } from '@tauri-apps/api/event';
import {
  ACCESSORIES,
  COMPANION_SIZE_PX,
  createDefaultState,
  migrateAndSanitizeState,
  PocketPawsState,
} from '../models/pocket-paws.models';
import { TauriBridgeService } from './tauri-bridge.service';

@Injectable({ providedIn: 'root' })
export class PersistenceService implements OnDestroy {
  readonly state = signal<PocketPawsState>(createDefaultState());
  readonly ready = signal(false);
  readonly shortcutError = signal<string | null>(null);

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSavedJson = '';
  private unlistenState: UnlistenFn | null = null;

  constructor(private readonly bridge: TauriBridgeService) {}

  async initialize(isCompanionWindow: boolean): Promise<void> {
    const rawJson = await this.bridge.loadStateJson();
    let loaded = createDefaultState();

    if (rawJson) {
      try {
        loaded = migrateAndSanitizeState(JSON.parse(rawJson));
        this.lastSavedJson = JSON.stringify(loaded);
      } catch {
        loaded = createDefaultState();
      }
    }

    this.state.set(loaded);
    this.applyTheme(loaded.preferences.theme);

    if (isCompanionWindow) {
      await this.syncCompanionWindow(loaded);
      const err = await this.bridge.registerHideShortcut(loaded.preferences.hideShortcut);
      this.shortcutError.set(err);
    }

    this.unlistenState = await this.bridge.onEvent<string>('state://updated', (json) => {
      if (json === this.lastSavedJson) return;
      try {
        const synced = migrateAndSanitizeState(JSON.parse(json));
        this.lastSavedJson = json;
        this.state.set(synced);
        this.applyTheme(synced.preferences.theme);
      } catch {
        // Ignore malformed broadcast
      }
    });

    this.ready.set(true);
  }

  update(mutator: (current: PocketPawsState) => PocketPawsState): void {
    const prev = this.state();
    let next = mutator(prev);

    // Gently unlock any accessories whose friendship threshold has been reached
    const unlocked = new Set(next.pet.unlockedAccessoryIds);
    for (const acc of ACCESSORIES) {
      if (next.pet.friendshipPoints >= acc.unlockPoints) {
        unlocked.add(acc.id);
      }
    }
    if (unlocked.size !== next.pet.unlockedAccessoryIds.length) {
      next = {
        ...next,
        pet: {
          ...next.pet,
          unlockedAccessoryIds: Array.from(unlocked),
        },
      };
    }

    this.state.set(next);
    if (prev.preferences.theme !== next.preferences.theme) {
      this.applyTheme(next.preferences.theme);
    }
    this.scheduleSave(next);
  }

  async syncCompanionWindow(s: PocketPawsState, temporarilyHidden = false): Promise<void> {
    const effectiveVisible = s.window.visible && !s.context.meetingMode && !temporarilyHidden;
    const pos = await this.bridge.applyCompanionWindow({
      x: s.window.x,
      y: s.window.y,
      logicalSize: COMPANION_SIZE_PX[s.window.size],
      alwaysOnTop: s.window.alwaysOnTop,
      clickThrough: s.window.clickThrough,
      visible: effectiveVisible,
    });
    if (pos && (s.window.x !== pos.x || s.window.y !== pos.y)) {
      this.update((cur) => ({
        ...cur,
        window: { ...cur.window, x: pos.x, y: pos.y },
      }));
    }
  }

  async updateHideShortcut(shortcut: string): Promise<void> {
    const trimmed = shortcut.trim();
    const err = await this.bridge.registerHideShortcut(trimmed);
    this.shortcutError.set(err);
    if (!err) {
      this.update((cur) => ({
        ...cur,
        preferences: { ...cur.preferences, hideShortcut: trimmed },
      }));
    }
  }

  async updateLaunchAtStartup(enabled: boolean): Promise<void> {
    const ok = await this.bridge.setAutostart(enabled);
    if (ok) {
      this.update((cur) => ({
        ...cur,
        preferences: { ...cur.preferences, launchAtStartup: enabled },
      }));
    }
  }

  private applyTheme(theme: 'light' | 'dark'): void {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }

  private scheduleSave(next: PocketPawsState): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      const json = JSON.stringify(next);
      if (json === this.lastSavedJson) return;
      this.lastSavedJson = json;
      void this.bridge.saveStateJson(json);
    }, 180);
  }

  ngOnDestroy(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (this.unlistenState) {
      this.unlistenState();
      this.unlistenState = null;
    }
  }
}
