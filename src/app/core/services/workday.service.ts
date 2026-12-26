import { computed, effect, Injectable, OnDestroy, signal } from '@angular/core';
import { UnlistenFn } from '@tauri-apps/api/event';
import { BreakReminderNotice, todayKey } from '../models/pocket-paws.models';
import { PersistenceService } from './persistence.service';
import { TauriBridgeService } from './tauri-bridge.service';

interface ReminderSyncPayload {
  reminder: BreakReminderNotice | null;
  resetKind?: 'stretch' | 'water';
  snoozeMinutes?: number;
}

export interface WorkdaySummary {
  enabled: boolean;
  progressPercent: number;
  remainingLabel: string;
  phase: 'before' | 'during' | 'complete';
}

function parseMinutesOfDay(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60;
  return Math.min(23 * 60 + 59, Math.max(0, h * 60 + m));
}

@Injectable({ providedIn: 'root' })
export class WorkdayService implements OnDestroy {
  readonly nowTick = signal<number>(Date.now());
  readonly activeReminder = signal<BreakReminderNotice | null>(null);
  readonly endOfDayBanner = signal<string | null>(null);

  readonly workdaySummary = computed<WorkdaySummary>(() => {
    const now = new Date(this.nowTick());
    const wd = this.persistence.state().workday;
    if (!wd.enabled) {
      return { enabled: false, progressPercent: 0, remainingLabel: 'Off', phase: 'before' };
    }

    const startMin = parseMinutesOfDay(wd.startTime);
    const rawEndMin = parseMinutesOfDay(wd.endTime);
    const curMin = now.getHours() * 60 + now.getMinutes();

    // Support overnight shifts crossing midnight (e.g., 14:00 - 00:30)
    if (rawEndMin <= startMin) {
      const endMin = rawEndMin + 1440;
      const total = Math.max(30, endMin - startMin);

      if (curMin >= startMin) {
        const elapsed = curMin - startMin;
        const remaining = endMin - curMin;
        return {
          enabled: true,
          progressPercent: Math.min(100, Math.round((elapsed / total) * 100)),
          remainingLabel: `${this.formatMinutes(remaining)} left`,
          phase: 'during',
        };
      }

      if (curMin < rawEndMin) {
        const elapsed = curMin + 1440 - startMin;
        const remaining = rawEndMin - curMin;
        return {
          enabled: true,
          progressPercent: Math.min(100, Math.round((elapsed / total) * 100)),
          remainingLabel: `${this.formatMinutes(remaining)} left`,
          phase: 'during',
        };
      }

      // Between end of overnight shift and start of next shift
      if (curMin - rawEndMin <= 240) {
        return {
          enabled: true,
          progressPercent: 100,
          remainingLabel: 'Workday wrapped up',
          phase: 'complete',
        };
      }

      return {
        enabled: true,
        progressPercent: 0,
        remainingLabel: `Starts in ${this.formatMinutes(startMin - curMin)}`,
        phase: 'before',
      };
    }

    const endMin = Math.max(startMin + 30, rawEndMin);

    if (curMin < startMin) {
      const until = startMin - curMin;
      return {
        enabled: true,
        progressPercent: 0,
        remainingLabel: `Starts in ${this.formatMinutes(until)}`,
        phase: 'before',
      };
    }

    if (curMin >= endMin) {
      return {
        enabled: true,
        progressPercent: 100,
        remainingLabel: 'Workday wrapped up',
        phase: 'complete',
      };
    }

    const elapsed = curMin - startMin;
    const total = endMin - startMin;
    const remaining = endMin - curMin;
    return {
      enabled: true,
      progressPercent: Math.round((elapsed / total) * 100),
      remainingLabel: `${this.formatMinutes(remaining)} left`,
      phase: 'during',
    };
  });

  readonly breaksTakenToday = computed(() => {
    return this.persistence.state().reminders.breaksTakenToday[todayKey()] ?? 0;
  });

  private nextStretchAtMs = Date.now() + 60 * 60 * 1000;
  private nextWaterAtMs = Date.now() + 45 * 60 * 1000;
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private onEndOfDayCallback: (() => void) | null = null;
  private onStretchCallback: (() => void) | null = null;
  private unlistenReminder: UnlistenFn | null = null;
  private isPrimaryHost = false;
  private lastStretchInterval: number | null = null;
  private lastWaterInterval: number | null = null;

  constructor(
    private readonly persistence: PersistenceService,
    private readonly bridge: TauriBridgeService
  ) {
    // Re-sync reminder clocks in the companion window whenever intervals change from Settings
    effect(() => {
      if (!this.persistence.ready()) return;
      const r = this.persistence.state().reminders;
      const now = Date.now();
      if (this.lastStretchInterval !== null && r.stretchIntervalMinutes !== this.lastStretchInterval) {
        this.nextStretchAtMs = now + r.stretchIntervalMinutes * 60 * 1000;
      }
      if (this.lastWaterInterval !== null && r.waterIntervalMinutes !== this.lastWaterInterval) {
        this.nextWaterAtMs = now + r.waterIntervalMinutes * 60 * 1000;
      }
      this.lastStretchInterval = r.stretchIntervalMinutes;
      this.lastWaterInterval = r.waterIntervalMinutes;
    });
  }

  start(callbacks?: {
    isPrimaryHost?: boolean;
    onEndOfDay?: () => void;
    onStretch?: () => void;
  }): void {
    this.isPrimaryHost = callbacks?.isPrimaryHost ?? false;
    this.onEndOfDayCallback = callbacks?.onEndOfDay ?? null;
    this.onStretchCallback = callbacks?.onStretch ?? null;
    this.resetReminderClocks();

    if (!this.unlistenReminder) {
      void this.bridge
        .onEvent<ReminderSyncPayload | BreakReminderNotice | null>('reminder://updated', (raw) => {
          if (raw && 'reminder' in raw) {
            this.activeReminder.set(raw.reminder);
            if (raw.resetKind) {
              const r = this.persistence.state().reminders;
              const mins =
                raw.snoozeMinutes ??
                (raw.resetKind === 'stretch' ? r.stretchIntervalMinutes : r.waterIntervalMinutes);
              const nextAt = Date.now() + mins * 60 * 1000;
              if (raw.resetKind === 'stretch') {
                this.nextStretchAtMs = nextAt;
              } else {
                this.nextWaterAtMs = nextAt;
              }
            }
          } else {
            this.activeReminder.set(raw ?? null);
          }
        })
        .then((fn) => {
          this.unlistenReminder = fn;
        });
    }

    if (this.pollInterval) clearInterval(this.pollInterval);
    // Low-frequency 30s check — light on CPU and immune to drift via Date.now()
    this.pollInterval = setInterval(() => this.evaluate(), 30_000);
    this.evaluate();
  }

  resetReminderClocks(): void {
    const r = this.persistence.state().reminders;
    const now = Date.now();
    this.nextStretchAtMs = now + r.stretchIntervalMinutes * 60 * 1000;
    this.nextWaterAtMs = now + r.waterIntervalMinutes * 60 * 1000;
  }

  snoozeReminder(minutes = 10): void {
    const active = this.activeReminder();
    if (!active) return;
    const target = Date.now() + minutes * 60 * 1000;
    if (active.kind === 'stretch') {
      this.nextStretchAtMs = target;
    } else {
      this.nextWaterAtMs = target;
    }
    this.activeReminder.set(null);
    void this.bridge.broadcastReminder({
      reminder: null,
      resetKind: active.kind,
      snoozeMinutes: minutes,
    } satisfies ReminderSyncPayload);
  }

  dismissReminder(completed = false): void {
    const active = this.activeReminder();
    if (!active) return;
    const r = this.persistence.state().reminders;
    const now = Date.now();
    if (active.kind === 'stretch') {
      this.nextStretchAtMs = now + r.stretchIntervalMinutes * 60 * 1000;
    } else {
      this.nextWaterAtMs = now + r.waterIntervalMinutes * 60 * 1000;
    }
    this.activeReminder.set(null);
    void this.bridge.broadcastReminder({
      reminder: null,
      resetKind: active.kind,
    } satisfies ReminderSyncPayload);

    if (completed) {
      const key = todayKey();
      this.persistence.update((cur) => ({
        ...cur,
        reminders: {
          ...cur.reminders,
          breaksTakenToday: {
            ...cur.reminders.breaksTakenToday,
            [key]: (cur.reminders.breaksTakenToday[key] ?? 0) + 1,
          },
        },
        pet: {
          ...cur.pet,
          friendshipPoints: cur.pet.friendshipPoints + 2,
        },
      }));
    }
  }

  dismissEndOfDayBanner(): void {
    this.endOfDayBanner.set(null);
  }

  private evaluate(): void {
    const nowMs = Date.now();
    this.nowTick.set(nowMs);
    const state = this.persistence.state();

    // Check end-of-day celebration once per day; clear banner if schedule changed back to active
    const summary = this.workdaySummary();
    const today = todayKey(new Date(nowMs));
    if (summary.phase !== 'complete' && this.endOfDayBanner()) {
      this.endOfDayBanner.set(null);
    }
    if (
      summary.enabled &&
      summary.phase === 'complete' &&
      state.workday.endOfDayCelebratedDate !== today
    ) {
      this.persistence.update((cur) => ({
        ...cur,
        workday: { ...cur.workday, endOfDayCelebratedDate: today },
      }));
      this.endOfDayBanner.set('Workday complete.');
      this.onEndOfDayCallback?.();
    }

    // Only the primary companion window schedules new reminders so notifications never fire twice
    if (
      !this.isPrimaryHost ||
      state.context.meetingMode ||
      this.activeReminder() ||
      this.isQuietHours(new Date(nowMs))
    ) {
      return;
    }

    const r = state.reminders;
    if (r.stretchEnabled && nowMs >= this.nextStretchAtMs) {
      const notice: BreakReminderNotice = {
        id: `stretch-${nowMs}`,
        kind: 'stretch',
        title: 'Stretch break',
        message: 'Take a quick moment to stretch.',
      };
      this.activeReminder.set(notice);
      void this.bridge.broadcastReminder({ reminder: notice } satisfies ReminderSyncPayload);
      this.onStretchCallback?.();
    } else if (r.waterEnabled && nowMs >= this.nextWaterAtMs) {
      const notice: BreakReminderNotice = {
        id: `water-${nowMs}`,
        kind: 'water',
        title: 'Water break',
        message: 'Time for a glass of water.',
      };
      this.activeReminder.set(notice);
      void this.bridge.broadcastReminder({ reminder: notice } satisfies ReminderSyncPayload);
    }
  }

  private isQuietHours(now: Date): boolean {
    const r = this.persistence.state().reminders;
    if (!r.quietHoursEnabled) return false;
    const cur = now.getHours() * 60 + now.getMinutes();
    const start = parseMinutesOfDay(r.quietStart);
    const end = parseMinutesOfDay(r.quietEnd);
    if (start <= end) {
      return cur >= start && cur < end;
    }
    // Overnight quiet hours (e.g., 20:00 -> 08:00)
    return cur >= start || cur < end;
  }

  private formatMinutes(total: number): string {
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }

  ngOnDestroy(): void {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    if (this.unlistenReminder) {
      this.unlistenReminder();
      this.unlistenReminder = null;
    }
  }
}
