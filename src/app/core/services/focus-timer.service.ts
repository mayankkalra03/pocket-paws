import { computed, Injectable, OnDestroy, signal } from '@angular/core';
import { FocusDurationMinutes, todayKey } from '../models/pocket-paws.models';
import { PersistenceService } from './persistence.service';

export type FocusStatus = 'idle' | 'running' | 'paused';

@Injectable({ providedIn: 'root' })
export class FocusTimerService implements OnDestroy {
  readonly status = signal<FocusStatus>('idle');
  readonly selectedMinutes = signal<FocusDurationMinutes>(25);
  readonly remainingMs = signal<number>(25 * 60 * 1000);
  readonly lastCompletedBanner = signal<string | null>(null);

  readonly isActive = computed(() => this.status() !== 'idle');
  readonly isRunning = computed(() => this.status() === 'running');

  readonly progressPercent = computed(() => {
    const total = this.selectedMinutes() * 60 * 1000;
    if (total <= 0) return 0;
    return Math.min(100, Math.max(0, ((total - this.remainingMs()) / total) * 100));
  });

  readonly formattedRemaining = computed(() => {
    const totalSeconds = Math.max(0, Math.ceil(this.remainingMs() / 1000));
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  });

  readonly todayFocusMinutes = computed(() => {
    const log = this.persistence.state().focus.dailyLog;
    return log[todayKey()] ?? 0;
  });

  private endEpochMs: number | null = null;
  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private onCompleteCallback: (() => void) | null = null;
  private onStateChangeCallback: ((active: boolean) => void) | null = null;

  constructor(private readonly persistence: PersistenceService) {}

  registerCallbacks(opts: {
    onComplete?: () => void;
    onStateChange?: (active: boolean) => void;
  }): void {
    this.onCompleteCallback = opts.onComplete ?? null;
    this.onStateChangeCallback = opts.onStateChange ?? null;
  }

  selectDuration(minutes: FocusDurationMinutes): void {
    this.selectedMinutes.set(minutes);
    this.persistence.update((cur) => ({
      ...cur,
      focus: { ...cur.focus, defaultDurationMinutes: minutes },
    }));
    if (this.status() === 'idle') {
      this.remainingMs.set(minutes * 60 * 1000);
    }
  }

  start(minutes?: FocusDurationMinutes): void {
    const dur = minutes ?? this.persistence.state().focus.defaultDurationMinutes;
    this.selectedMinutes.set(dur);
    const ms = dur * 60 * 1000;
    this.remainingMs.set(ms);
    this.endEpochMs = Date.now() + ms;
    this.status.set('running');
    this.lastCompletedBanner.set(null);
    this.startTickLoop();
    this.onStateChangeCallback?.(true);
  }

  pause(): void {
    if (this.status() !== 'running' || this.endEpochMs === null) return;
    this.remainingMs.set(Math.max(0, this.endEpochMs - Date.now()));
    this.endEpochMs = null;
    this.status.set('paused');
    this.stopTickLoop();
  }

  resume(): void {
    if (this.status() !== 'paused') return;
    this.endEpochMs = Date.now() + this.remainingMs();
    this.status.set('running');
    this.startTickLoop();
  }

  cancel(): void {
    this.stopTickLoop();
    this.endEpochMs = null;
    this.status.set('idle');
    this.remainingMs.set(this.selectedMinutes() * 60 * 1000);
    this.onStateChangeCallback?.(false);
  }

  toggleFromTray(): void {
    if (this.isActive()) {
      this.cancel();
    } else {
      this.start();
    }
  }

  dismissBanner(): void {
    this.lastCompletedBanner.set(null);
  }

  /**
   * Wall-clock calculation ensures sleep, hibernation, and system resume
   * immediately reflect true elapsed time without drift.
   */
  private tick(): void {
    if (this.status() !== 'running' || this.endEpochMs === null) return;
    const rem = this.endEpochMs - Date.now();
    if (rem <= 0) {
      this.completeSession();
    } else {
      this.remainingMs.set(rem);
    }
  }

  private completeSession(): void {
    const completedMins = this.selectedMinutes();
    this.stopTickLoop();
    this.endEpochMs = null;
    this.status.set('idle');
    this.remainingMs.set(completedMins * 60 * 1000);

    const key = todayKey();
    this.persistence.update((cur) => ({
      ...cur,
      focus: {
        ...cur.focus,
        completedSessions: cur.focus.completedSessions + 1,
        dailyLog: {
          ...cur.focus.dailyLog,
          [key]: (cur.focus.dailyLog[key] ?? 0) + completedMins,
        },
      },
      pet: {
        ...cur.pet,
        friendshipPoints: cur.pet.friendshipPoints + Math.max(4, Math.round(completedMins / 5)),
      },
    }));

    this.lastCompletedBanner.set(`${completedMins}m session logged.`);
    this.onStateChangeCallback?.(false);
    this.onCompleteCallback?.();
  }

  private startTickLoop(): void {
    this.stopTickLoop();
    this.tickInterval = setInterval(() => this.tick(), 1000);
  }

  private stopTickLoop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  ngOnDestroy(): void {
    this.stopTickLoop();
  }
}
