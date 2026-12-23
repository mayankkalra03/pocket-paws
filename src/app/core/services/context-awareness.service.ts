import { Injectable, OnDestroy, signal } from '@angular/core';
import { PersistenceService } from './persistence.service';
import { TauriBridgeService } from './tauri-bridge.service';

@Injectable({ providedIn: 'root' })
export class ContextAwarenessService implements OnDestroy {
  readonly autoHiddenByMeetingApp = signal(false);
  readonly activeMeetingApp = signal<string | null>(null);
  readonly isUserIdle = signal(false);

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private onIdleChanged: ((idle: boolean) => void) | null = null;
  private onMeetingHideChanged: ((hidden: boolean) => void) | null = null;

  constructor(
    private readonly bridge: TauriBridgeService,
    private readonly persistence: PersistenceService
  ) {}

  start(callbacks: {
    onIdleChanged: (idle: boolean) => void;
    onMeetingHideChanged: (hidden: boolean) => void;
  }): void {
    this.onIdleChanged = callbacks.onIdleChanged;
    this.onMeetingHideChanged = callbacks.onMeetingHideChanged;

    if (this.pollTimer) clearInterval(this.pollTimer);
    // Low-frequency 10s poll; does nothing when opt-in permissions are off
    this.pollTimer = setInterval(() => void this.pollOnce(), 10_000);
  }

  private async pollOnce(): Promise<void> {
    const ctx = this.persistence.state().context;
    if (!ctx.allowIdleDetection && !ctx.allowForegroundAppDetection) {
      if (this.isUserIdle()) {
        this.isUserIdle.set(false);
        this.onIdleChanged?.(false);
      }
      if (this.autoHiddenByMeetingApp()) {
        this.autoHiddenByMeetingApp.set(false);
        this.activeMeetingApp.set(null);
        this.onMeetingHideChanged?.(false);
      }
      return;
    }

    const snap = await this.bridge.querySystemContext(
      ctx.allowIdleDetection,
      ctx.allowForegroundAppDetection
    );

    if (ctx.allowIdleDetection) {
      const idleThresholdSec = ctx.idleSleepMinutes * 60;
      const nowIdle = snap.isLocked || snap.idleSeconds >= idleThresholdSec;
      if (nowIdle !== this.isUserIdle()) {
        this.isUserIdle.set(nowIdle);
        this.onIdleChanged?.(nowIdle);
      }
    }

    if (ctx.allowForegroundAppDetection) {
      const fg = snap.foregroundProcess?.toLowerCase() ?? null;
      const isMeeting = fg !== null && ctx.meetingApps.includes(fg);
      if (isMeeting !== this.autoHiddenByMeetingApp()) {
        this.autoHiddenByMeetingApp.set(isMeeting);
        this.activeMeetingApp.set(isMeeting ? fg : null);
        this.onMeetingHideChanged?.(isMeeting);
      }
    }
  }

  ngOnDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
