import { Injectable } from '@angular/core';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { SystemContextSnapshot } from '../models/pocket-paws.models';

export interface CompanionWindowPayload {
  x: number | null;
  y: number | null;
  logicalSize: number;
  alwaysOnTop: boolean;
  clickThrough: boolean;
  visible: boolean;
}

const LOCAL_STORAGE_KEY = 'pocket_paws_state_v1';

@Injectable({ providedIn: 'root' })
export class TauriBridgeService {
  readonly isTauri: boolean;
  private readonly channel: BroadcastChannel | null;

  constructor() {
    this.isTauri =
      typeof window !== 'undefined' &&
      '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>);
    this.channel =
      !this.isTauri && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('pocket-paws-sync')
        : null;
  }

  async loadStateJson(): Promise<string | null> {
    if (this.isTauri) {
      try {
        return await invoke<string | null>('load_state');
      } catch {
        return null;
      }
    }
    try {
      return localStorage.getItem(LOCAL_STORAGE_KEY);
    } catch {
      return null;
    }
  }

  async saveStateJson(json: string): Promise<void> {
    if (this.isTauri) {
      await invoke('save_state', { json });
      return;
    }
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, json);
      this.channel?.postMessage({ event: 'state://updated', payload: json });
    } catch {
      // Ignore storage quota errors in preview mode
    }
  }

  async applyCompanionWindow(options: CompanionWindowPayload): Promise<{ x: number; y: number } | null> {
    if (!this.isTauri) return null;
    try {
      return await invoke<{ x: number; y: number }>('apply_companion_window', { options });
    } catch {
      return null;
    }
  }

  async getClampedCompanionPosition(): Promise<{ x: number; y: number } | null> {
    if (!this.isTauri) return null;
    try {
      return await invoke<{ x: number; y: number } | null>('get_clamped_companion_position');
    } catch {
      return null;
    }
  }

  async startCompanionDragging(): Promise<void> {
    if (!this.isTauri) return;
    try {
      await getCurrentWindow().startDragging();
    } catch {
      // Ignore drag cancellation
    }
  }

  async togglePanel(tab?: string): Promise<void> {
    if (!this.isTauri) {
      this.channel?.postMessage({ event: 'panel://toggle-preview', payload: tab ?? null });
      return;
    }
    await invoke('toggle_panel', { tab: tab ?? null });
  }

  async hidePanel(): Promise<void> {
    if (!this.isTauri) {
      this.channel?.postMessage({ event: 'panel://hide-preview', payload: null });
      return;
    }
    await invoke('hide_panel');
  }

  async syncTray(args: {
    visible: boolean;
    focusActive: boolean;
    meetingMode: boolean;
    alwaysOnTop: boolean;
    clickThrough: boolean;
  }): Promise<void> {
    if (!this.isTauri) return;
    try {
      await invoke('sync_tray', args);
    } catch {
      // Tray may not exist on unsupported targets
    }
  }

  async querySystemContext(
    includeIdle: boolean,
    includeForeground: boolean
  ): Promise<SystemContextSnapshot> {
    if (!this.isTauri) {
      return { idleSeconds: 0, isLocked: false, foregroundProcess: null };
    }
    try {
      return await invoke<SystemContextSnapshot>('query_system_context', {
        includeIdle,
        includeForeground,
      });
    } catch {
      return { idleSeconds: 0, isLocked: false, foregroundProcess: null };
    }
  }

  async setAutostart(enabled: boolean): Promise<boolean> {
    if (!this.isTauri) return true;
    try {
      await invoke('set_autostart', { enabled });
      return true;
    } catch {
      return false;
    }
  }

  async registerHideShortcut(shortcut: string): Promise<string | null> {
    if (!this.isTauri) return null;
    try {
      await invoke('register_hide_shortcut', { shortcut });
      return null;
    } catch (err) {
      return typeof err === 'string' ? err : 'Could not register shortcut';
    }
  }

  async emitPetAction(action: string): Promise<void> {
    if (this.isTauri) {
      await invoke('emit_pet_action', { action });
    } else {
      this.channel?.postMessage({ event: 'pet://action', payload: action });
    }
  }

  async broadcastReminder(payload: unknown): Promise<void> {
    if (this.isTauri) {
      try {
        await invoke('broadcast_reminder', { payload });
      } catch {
        // Ignore broadcast error
      }
    } else {
      this.channel?.postMessage({ event: 'reminder://updated', payload });
    }
  }

  async onEvent<T>(eventName: string, handler: (payload: T) => void): Promise<UnlistenFn> {
    if (this.isTauri) {
      return listen<T>(eventName, (ev) => handler(ev.payload));
    }
    const listener = (ev: MessageEvent<{ event: string; payload: T }>) => {
      if (ev.data?.event === eventName) {
        handler(ev.data.payload);
      }
    };
    this.channel?.addEventListener('message', listener);
    return () => {
      this.channel?.removeEventListener('message', listener);
    };
  }
}
