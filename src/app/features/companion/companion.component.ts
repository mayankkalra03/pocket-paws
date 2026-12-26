import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { UnlistenFn } from '@tauri-apps/api/event';
import {
  COMPANION_SIZE_PX,
  PetAnimationState,
  SpriteManifest,
} from '../../core/models/pocket-paws.models';
import { ContextAwarenessService } from '../../core/services/context-awareness.service';
import { FocusTimerService } from '../../core/services/focus-timer.service';
import { PersistenceService } from '../../core/services/persistence.service';
import { PetStateMachineService } from '../../core/services/pet-state-machine.service';
import { ProgressionService } from '../../core/services/progression.service';
import { TauriBridgeService } from '../../core/services/tauri-bridge.service';
import { WorkdayService } from '../../core/services/workday.service';
import { PanelComponent } from '../panel/panel.component';

const ACCESSORY_COMPATIBLE_STATES = new Set<PetAnimationState>([
  'idle',
  'blink',
  'tail_wag',
  'happy',
  'curious',
  'walk',
]);

@Component({
  selector: 'pp-companion',
  standalone: true,
  imports: [CommonModule, PanelComponent],
  templateUrl: './companion.component.html',
  styleUrl: './companion.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CompanionComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('petCanvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  readonly isHovered = signal(false);
  readonly previewPanelOpen = signal(false);
  readonly spritesReady = signal(false);
  readonly loadError = signal<string | null>(null);

  readonly isTauri: boolean;
  readonly petName = computed(() => this.persistence.state().pet.name);
  readonly logicalSize = computed(() => COMPANION_SIZE_PX[this.persistence.state().window.size]);
  readonly isEffectivelyHidden = computed(
    () =>
      !this.persistence.state().window.visible ||
      this.persistence.state().context.meetingMode ||
      this.contextAwareness.autoHiddenByMeetingApp()
  );

  private manifest: SpriteManifest | null = null;
  private stripImages = new Map<PetAnimationState, HTMLImageElement>();
  private accessoryImages = new Map<string, HTMLImageElement>();

  private rafId: number | null = null;
  private currentState: PetAnimationState = 'idle';
  private frameIndex = 0;
  private lastFrameTime = 0;
  private lastDrawnSignature = '';

  private pointerDownPos: { x: number; y: number } | null = null;
  private draggedDuringPress = false;
  private clickTimer: ReturnType<typeof setTimeout> | null = null;
  private moveSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastWindowConfigKey = '';
  private unlisteners: UnlistenFn[] = [];

  constructor(
    readonly persistence: PersistenceService,
    readonly petMachine: PetStateMachineService,
    readonly focusTimer: FocusTimerService,
    readonly workday: WorkdayService,
    readonly progression: ProgressionService,
    readonly contextAwareness: ContextAwarenessService,
    private readonly bridge: TauriBridgeService
  ) {
    this.isTauri = bridge.isTauri;

    // Sync Tauri window ONLY when window-affecting settings actually change
    // (never on pet clicks/counters, so Maple never snaps back after dragging).
    effect(() => {
      if (!this.persistence.ready()) return;
      const s = this.persistence.state();
      const autoHidden = this.contextAwareness.autoHiddenByMeetingApp();
      const focusActive = this.focusTimer.isActive();

      const winKey = `${s.window.size}|${s.window.alwaysOnTop}|${s.window.clickThrough}|${s.window.visible}|${s.context.meetingMode}|${autoHidden}`;
      if (winKey !== this.lastWindowConfigKey) {
        this.lastWindowConfigKey = winKey;
        void this.persistence.syncCompanionWindow(s, autoHidden);
      }

      void this.bridge.syncTray({
        visible: s.window.visible && !s.context.meetingMode && !autoHidden,
        focusActive,
        meetingMode: s.context.meetingMode,
        alwaysOnTop: s.window.alwaysOnTop,
        clickThrough: s.window.clickThrough,
      });

      if (this.isEffectivelyHidden()) {
        this.petMachine.pause();
      } else {
        this.petMachine.resume();
      }
    });
  }

  async ngOnInit(): Promise<void> {
    await this.persistence.initialize(true);
    await this.loadSprites();

    this.focusTimer.registerCallbacks({
      onStateChange: (active) => {
        this.petMachine.setFocusResting(active);
      },
      onComplete: () => {
        this.petMachine.triggerCelebration('Focus session complete!');
      },
    });

    this.workday.start({
      isPrimaryHost: true,
      onEndOfDay: () => this.petMachine.triggerCelebration('Workday complete!'),
      onStretch: () => this.petMachine.triggerStretch(),
    });

    this.progression.startTracking();

    this.contextAwareness.start({
      onIdleChanged: (idle) => this.petMachine.setOsIdleSleeping(idle),
      onMeetingHideChanged: (hidden) => {
        void this.persistence.syncCompanionWindow(this.persistence.state(), hidden);
      },
    });

    this.petMachine.start();
    await this.bindEvents();
  }

  ngAfterViewInit(): void {
    this.startRenderLoop();
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (document.hidden) {
      this.petMachine.pause();
    } else if (!this.isEffectivelyHidden()) {
      this.petMachine.resume();
      this.lastDrawnSignature = '';
    }
  }

  onPointerEnter(): void {
    this.isHovered.set(true);
  }

  onPointerLeave(): void {
    this.isHovered.set(false);
    this.petMachine.onCursorNearby(false, false);
  }

  onPointerMove(ev: MouseEvent): void {
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    const relX = ev.clientX - rect.left;
    const isLeft = relX < rect.width * 0.45;
    this.petMachine.onCursorNearby(true, isLeft);

    if (this.pointerDownPos && !this.draggedDuringPress) {
      const dist = Math.hypot(
        ev.clientX - this.pointerDownPos.x,
        ev.clientY - this.pointerDownPos.y
      );
      if (dist > 4) {
        this.draggedDuringPress = true;
        void this.startWindowDrag();
      }
    }
  }

  onPointerDown(ev: MouseEvent): void {
    if (ev.button !== 0) return;
    this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
    this.draggedDuringPress = false;
  }

  onPointerUp(ev: MouseEvent): void {
    if (ev.button !== 0) return;
    const wasDrag = this.draggedDuringPress;
    this.pointerDownPos = null;
    this.draggedDuringPress = false;

    if (!wasDrag) {
      // Delay single-click slightly so double-click can open panel cleanly
      if (this.clickTimer) {
        clearTimeout(this.clickTimer);
        this.clickTimer = null;
        this.openPanel();
      } else {
        this.clickTimer = setTimeout(() => {
          this.clickTimer = null;
          this.petDog();
        }, 210);
      }
    }
  }

  onContextMenu(ev: MouseEvent): void {
    ev.preventDefault();
    this.openPanel();
  }

  petDog(): void {
    this.petMachine.triggerPet();
    this.progression.recordPet();
  }

  completeBubbleReminder(ev: MouseEvent): void {
    ev.stopPropagation();
    this.workday.dismissReminder(true);
    this.petMachine.triggerHappy('Good break!');
  }

  snoozeBubbleReminder(ev: MouseEvent): void {
    ev.stopPropagation();
    this.workday.snoozeReminder(10);
  }

  dismissBubbleReminder(ev: MouseEvent): void {
    ev.stopPropagation();
    this.workday.dismissReminder(false);
  }

  openPanel(tab?: string): void {
    if (this.isTauri) {
      void this.bridge.togglePanel(tab);
    } else {
      this.previewPanelOpen.update((v) => !v);
    }
  }

  private async startWindowDrag(): Promise<void> {
    if (!this.isTauri) return;
    await this.bridge.startCompanionDragging();
  }

  private async bindEvents(): Promise<void> {
    this.unlisteners.push(
      await this.bridge.onEvent<{ x: number; y: number }>('companion://moved', (pos) => {
        if (this.moveSaveTimer) clearTimeout(this.moveSaveTimer);
        this.moveSaveTimer = setTimeout(() => {
          this.moveSaveTimer = null;
          this.persistence.update((cur) => {
            if (cur.window.x === pos.x && cur.window.y === pos.y) return cur;
            return {
              ...cur,
              window: { ...cur.window, x: pos.x, y: pos.y },
            };
          });
        }, 220);
      }),
      await this.bridge.onEvent<void>('tray://toggle-visible', () => {
        this.persistence.update((cur) => ({
          ...cur,
          window: { ...cur.window, visible: !cur.window.visible },
        }));
      }),
      await this.bridge.onEvent<void>('tray://toggle-focus', () => {
        this.focusTimer.toggleFromTray();
      }),
      await this.bridge.onEvent<void>('tray://toggle-meeting-mode', () => {
        this.persistence.update((cur) => ({
          ...cur,
          context: { ...cur.context, meetingMode: !cur.context.meetingMode },
        }));
      }),
      await this.bridge.onEvent<void>('tray://toggle-always-on-top', () => {
        this.persistence.update((cur) => ({
          ...cur,
          window: { ...cur.window, alwaysOnTop: !cur.window.alwaysOnTop },
        }));
      }),
      await this.bridge.onEvent<void>('tray://toggle-click-through', () => {
        this.persistence.update((cur) => ({
          ...cur,
          window: { ...cur.window, clickThrough: !cur.window.clickThrough },
        }));
      }),
      await this.bridge.onEvent<string>('pet://action', (action) => {
        this.handlePetAction(action);
      })
    );
  }

  handlePetAction(action: string): void {
    switch (action) {
      case 'pet':
        this.petDog();
        break;
      case 'treat':
        this.petMachine.triggerTreat();
        this.progression.recordTreat();
        break;
      case 'ball':
        this.petMachine.triggerThrowBall();
        this.progression.recordBallThrow();
        break;
      case 'sleep':
        this.petMachine.toggleSleep();
        break;
      case 'stretch':
        this.petMachine.triggerStretch();
        break;
      case 'focus-start':
        this.petMachine.setFocusResting(true);
        break;
      case 'focus-stop':
        this.petMachine.setFocusResting(false);
        break;
    }
  }

  private async loadSprites(): Promise<void> {
    try {
      const resp = await fetch('assets/sprites/manifest.json');
      if (!resp.ok) throw new Error('Sprite manifest missing');
      const manifest = (await resp.json()) as SpriteManifest;
      this.manifest = manifest;

      const animPromises = (
        Object.entries(manifest.animations) as [PetAnimationState, SpriteManifest['animations'][PetAnimationState]][]
      ).map(async ([key, entry]) => {
        const img = await this.loadImage(entry.file);
        this.stripImages.set(key, img);
      });

      const accPromises = Object.entries(manifest.accessories).map(async ([id, entry]) => {
        const img = await this.loadImage(entry.file);
        this.accessoryImages.set(id, img);
      });

      await Promise.all([...animPromises, ...accPromises]);
      this.spritesReady.set(true);
      this.lastDrawnSignature = '';
    } catch {
      this.loadError.set('Could not load companion sprites.');
    }
  }

  private loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed loading ${src}`));
      img.src = src;
    });
  }

  private startRenderLoop(): void {
    const step = (now: number) => {
      this.rafId = requestAnimationFrame(step);

      if (document.hidden || this.isEffectivelyHidden() || !this.manifest || !this.spritesReady()) {
        return;
      }

      const desiredState = this.petMachine.state();
      if (desiredState !== this.currentState) {
        this.currentState = desiredState;
        this.frameIndex = 0;
        this.lastFrameTime = now;
      }

      const anim = this.manifest.animations[this.currentState];
      if (!anim) return;

      const frameDuration = 1000 / Math.max(1, anim.fps);
      if (now - this.lastFrameTime >= frameDuration) {
        this.lastFrameTime = now;
        if (this.frameIndex + 1 < anim.frames) {
          this.frameIndex++;
        } else if (anim.loop) {
          this.frameIndex = 0;
        } else {
          this.petMachine.onOneShotComplete(this.currentState);
        }
      }

      this.petMachine.pruneParticles(Date.now());
      const particles = this.petMachine.particles();
      const accId = this.persistence.state().pet.equippedAccessoryId ?? '';
      const facingLeft = this.petMachine.facingLeft();
      const walkX = this.petMachine.walkOffsetX();
      const size = this.logicalSize();

      // Skip canvas repaint if nothing visual changed (keeps idle CPU near 0%)
      const sig = `${this.currentState}:${this.frameIndex}:${accId}:${facingLeft}:${walkX}:${size}:${particles.length > 0 ? Math.floor(now / 50) : 0}`;
      if (sig === this.lastDrawnSignature) return;
      this.lastDrawnSignature = sig;

      this.drawFrame(size, facingLeft, walkX, accId, particles);
    };

    this.rafId = requestAnimationFrame(step);
  }

  private drawFrame(
    logicalPx: number,
    facingLeft: boolean,
    walkOffsetX: number,
    accessoryId: string,
    particles: ReturnType<PetStateMachineService['particles']>
  ): void {
    const canvas = this.canvasRef.nativeElement;
    const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
    const targetW = Math.round(logicalPx * dpr);
    const targetH = Math.round(logicalPx * dpr);

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx || !this.manifest) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, logicalPx, logicalPx);
    ctx.imageSmoothingEnabled = false;

    const strip = this.stripImages.get(this.currentState);
    if (!strip) return;

    const fw = this.manifest.frameWidth;
    const fh = this.manifest.frameHeight;
    // Integer pixel scale for razor-sharp handcrafted pixel art
    const scale = Math.max(2, Math.floor((logicalPx * 0.86) / fw));
    const drawW = fw * scale;
    const drawH = fh * scale;
    const drawX = Math.round((logicalPx - drawW) / 2 + walkOffsetX);
    const drawY = Math.round(logicalPx - drawH - 12);

    ctx.save();
    if (facingLeft) {
      ctx.translate(drawX + drawW / 2, 0);
      ctx.scale(-1, 1);
      ctx.translate(-(drawX + drawW / 2), 0);
    }

    ctx.drawImage(strip, this.frameIndex * fw, 0, fw, fh, drawX, drawY, drawW, drawH);

    // Draw equipped collar/bandana/scarf overlay on standing/walking poses
    if (accessoryId && ACCESSORY_COMPATIBLE_STATES.has(this.currentState)) {
      const accImg = this.accessoryImages.get(accessoryId);
      if (accImg) {
        ctx.drawImage(accImg, 0, 0, fw, fh, drawX, drawY, drawW, drawH);
      }
    }
    ctx.restore();

    // Draw gentle floating mood particles (hearts, zzz, sparkles)
    const now = Date.now();
    for (const p of particles) {
      const age = (now - p.createdAt) / 1800;
      if (age < 0 || age > 1) continue;
      const px = (p.x / 100) * logicalPx;
      const py = (p.y / 100) * logicalPx - age * 26;
      const alpha = age < 0.2 ? age / 0.2 : Math.max(0, 1 - (age - 0.2) / 0.8);

      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'heart') {
        this.drawPixelHeart(ctx, Math.round(px), Math.round(py), 2);
      } else if (p.kind === 'zzz') {
        ctx.font = '600 12px "DM Sans", sans-serif';
        ctx.fillStyle = '#302A24';
        ctx.fillText('z', Math.round(px) + 1, Math.round(py) + 1);
        ctx.fillStyle = '#F4EFE5';
        ctx.fillText('z', Math.round(px), Math.round(py));
      } else {
        this.drawPixelSparkle(ctx, Math.round(px), Math.round(py), 2);
      }
      ctx.restore();
    }
  }

  private drawPixelHeart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const pattern = [
      '01010',
      '11111',
      '11111',
      '01110',
      '00100',
    ];
    ctx.fillStyle = '#C96152';
    pattern.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        if (row[rx] === '1') {
          ctx.fillRect(x + rx * s, y + ry * s, s, s);
        }
      }
    });
  }

  private drawPixelSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    ctx.fillStyle = '#E6B75A';
    ctx.fillRect(x + s, y, s, s * 3);
    ctx.fillRect(x, y + s, s * 3, s);
    ctx.fillStyle = '#FFFDF5';
    ctx.fillRect(x + s, y + s, s, s);
  }

  ngOnDestroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.clickTimer) {
      clearTimeout(this.clickTimer);
      this.clickTimer = null;
    }
    if (this.moveSaveTimer) {
      clearTimeout(this.moveSaveTimer);
      this.moveSaveTimer = null;
    }
    this.unlisteners.forEach((fn) => fn());
    this.unlisteners = [];
  }
}
