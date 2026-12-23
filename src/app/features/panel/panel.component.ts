import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UnlistenFn } from '@tauri-apps/api/event';
import {
  ACCESSORIES,
  AppTheme,
  CompanionSize,
  FocusDurationMinutes,
  PanelTab,
} from '../../core/models/pocket-paws.models';
import { FocusTimerService } from '../../core/services/focus-timer.service';
import { PersistenceService } from '../../core/services/persistence.service';
import { PetStateMachineService } from '../../core/services/pet-state-machine.service';
import { ProgressionService } from '../../core/services/progression.service';
import { TauriBridgeService } from '../../core/services/tauri-bridge.service';
import { WorkdayService } from '../../core/services/workday.service';

@Component({
  selector: 'pp-panel',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './panel.component.html',
  styleUrl: './panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PanelComponent implements OnInit, OnDestroy {
  @Input() embedded = false;
  @Output() closeRequested = new EventEmitter<void>();
  @Output() localPetAction = new EventEmitter<string>();

  readonly activeTab = signal<PanelTab>('companion');
  readonly editingName = signal(false);
  readonly draftName = signal('');
  readonly draftShortcut = signal('');
  readonly draftMeetingApps = signal('');
  readonly actionFeedback = signal<string | null>(null);

  readonly accessories = ACCESSORIES;
  readonly focusPresets: readonly FocusDurationMinutes[] = [25, 45, 60, 90];
  readonly sizeOptions: readonly { value: CompanionSize; label: string }[] = [
    { value: 'small', label: 'Small' },
    { value: 'medium', label: 'Medium' },
    { value: 'large', label: 'Large' },
  ];

  readonly state = computed(() => this.persistence.state());
  readonly isSleeping = computed(() => this.petMachine.state() === 'sleep');
  readonly unlockedSet = computed(() => new Set(this.state().pet.unlockedAccessoryIds));

  private feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  private unlistenTab: UnlistenFn | null = null;

  constructor(
    readonly persistence: PersistenceService,
    readonly petMachine: PetStateMachineService,
    readonly focusTimer: FocusTimerService,
    readonly workday: WorkdayService,
    readonly progression: ProgressionService,
    private readonly bridge: TauriBridgeService
  ) {}

  async ngOnInit(): Promise<void> {
    if (!this.embedded) {
      await this.persistence.initialize(false);
      this.workday.start();
    }

    const s = this.persistence.state();
    this.draftShortcut.set(s.preferences.hideShortcut);
    this.draftMeetingApps.set(s.context.meetingApps.join(', '));
    this.focusTimer.selectedMinutes.set(s.focus.defaultDurationMinutes);

    this.unlistenTab = await this.bridge.onEvent<string>('panel://select-tab', (tab) => {
      if (tab === 'companion' || tab === 'focus' || tab === 'today' || tab === 'settings') {
        this.activeTab.set(tab);
      }
    });
  }

  selectTab(tab: PanelTab): void {
    this.activeTab.set(tab);
  }

  closePanel(): void {
    if (this.embedded) {
      this.closeRequested.emit();
    } else {
      void this.bridge.hidePanel();
    }
  }

  triggerAction(action: 'pet' | 'treat' | 'ball' | 'sleep' | 'stretch', message: string): void {
    if (this.embedded) {
      this.localPetAction.emit(action);
    } else {
      void this.bridge.emitPetAction(action);
    }
    if (message) {
      this.showFeedback(message);
    }
  }

  startRename(): void {
    this.draftName.set(this.state().pet.name);
    this.editingName.set(true);
  }

  saveRename(): void {
    this.progression.renamePet(this.draftName());
    this.editingName.set(false);
  }

  cancelRename(): void {
    this.editingName.set(false);
  }

  equipAccessory(id: string | null): void {
    this.progression.equipAccessory(id);
  }

  // ---- Focus Controls ----
  selectFocusDuration(min: FocusDurationMinutes): void {
    this.focusTimer.selectDuration(min);
  }

  startFocus(): void {
    this.focusTimer.start(this.focusTimer.selectedMinutes());
    if (!this.embedded) {
      void this.bridge.emitPetAction('focus-start');
    }
  }

  pauseFocus(): void {
    this.focusTimer.pause();
  }

  resumeFocus(): void {
    this.focusTimer.resume();
  }

  cancelFocus(): void {
    this.focusTimer.cancel();
    if (!this.embedded) {
      void this.bridge.emitPetAction('focus-stop');
    }
  }

  // ---- Settings Mutators ----
  setSize(size: CompanionSize): void {
    this.persistence.update((cur) => ({
      ...cur,
      window: { ...cur.window, size },
    }));
  }

  setTheme(theme: AppTheme): void {
    this.persistence.update((cur) => ({
      ...cur,
      preferences: { ...cur.preferences, theme },
    }));
  }

  toggleAlwaysOnTop(val: boolean): void {
    this.persistence.update((cur) => ({
      ...cur,
      window: { ...cur.window, alwaysOnTop: val },
    }));
  }

  toggleClickThrough(val: boolean): void {
    this.persistence.update((cur) => ({
      ...cur,
      window: { ...cur.window, clickThrough: val },
    }));
  }

  toggleMeetingMode(val: boolean): void {
    this.persistence.update((cur) => ({
      ...cur,
      context: { ...cur.context, meetingMode: val },
    }));
  }

  toggleCompanionVisible(): void {
    this.persistence.update((cur) => ({
      ...cur,
      window: { ...cur.window, visible: !cur.window.visible },
    }));
  }

  toggleAutostart(val: boolean): void {
    void this.persistence.updateLaunchAtStartup(val);
  }

  applyShortcut(): void {
    void this.persistence.updateHideShortcut(this.draftShortcut());
    this.showFeedback('Shortcut updated');
  }

  updateWorkday(patch: Partial<{ enabled: boolean; startTime: string; endTime: string }>): void {
    this.persistence.update((cur) => ({
      ...cur,
      workday: { ...cur.workday, ...patch },
    }));
  }

  updateReminders(
    patch: Partial<{
      stretchEnabled: boolean;
      stretchIntervalMinutes: number;
      waterEnabled: boolean;
      waterIntervalMinutes: number;
      quietHoursEnabled: boolean;
      quietStart: string;
      quietEnd: string;
    }>
  ): void {
    this.persistence.update((cur) => ({
      ...cur,
      reminders: { ...cur.reminders, ...patch },
    }));
    this.workday.resetReminderClocks();
  }

  updateContext(
    patch: Partial<{
      allowIdleDetection: boolean;
      idleSleepMinutes: number;
      allowForegroundAppDetection: boolean;
    }>
  ): void {
    this.persistence.update((cur) => ({
      ...cur,
      context: { ...cur.context, ...patch },
    }));
  }

  clamp(val: number, min: number, max: number): number {
    if (!Number.isFinite(val)) return min;
    return Math.min(max, Math.max(min, Math.round(val)));
  }

  stepStretch(delta: number): void {
    const next = this.clamp(this.state().reminders.stretchIntervalMinutes + delta, 15, 240);
    this.updateReminders({ stretchIntervalMinutes: next });
  }

  stepWater(delta: number): void {
    const next = this.clamp(this.state().reminders.waterIntervalMinutes + delta, 15, 240);
    this.updateReminders({ waterIntervalMinutes: next });
  }

  stepIdleDelay(delta: number): void {
    const next = this.clamp(this.state().context.idleSleepMinutes + delta, 1, 60);
    this.updateContext({ idleSleepMinutes: next });
  }

  saveMeetingApps(): void {
    const apps = this.draftMeetingApps()
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length > 0);
    this.persistence.update((cur) => ({
      ...cur,
      context: {
        ...cur.context,
        meetingApps: apps.length > 0 ? apps : ['ms-teams.exe', 'teams.exe', 'zoom.exe'],
      },
    }));
    this.showFeedback('Meeting apps saved');
  }

  private showFeedback(msg: string): void {
    this.actionFeedback.set(msg);
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => {
      this.actionFeedback.set(null);
    }, 2200);
  }

  ngOnDestroy(): void {
    if (this.feedbackTimer) clearTimeout(this.feedbackTimer);
    if (this.unlistenTab) this.unlistenTab();
  }
}
