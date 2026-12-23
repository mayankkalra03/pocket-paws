import { Injectable, OnDestroy, signal } from '@angular/core';
import { PetAnimationState } from '../models/pocket-paws.models';

export interface FloatingMoodParticle {
  id: number;
  kind: 'heart' | 'zzz' | 'sparkle';
  x: number;
  y: number;
  createdAt: number;
}

@Injectable({ providedIn: 'root' })
export class PetStateMachineService implements OnDestroy {
  readonly state = signal<PetAnimationState>('idle');
  readonly facingLeft = signal(false);
  readonly walkOffsetX = signal(0);
  readonly statusCaption = signal('Relaxing by your desk');
  readonly particles = signal<FloatingMoodParticle[]>([]);

  private basePose: 'idle' | 'sit' | 'sleep' = 'idle';
  private focusSleeping = false;
  private osIdleSleeping = false;
  private isPaused = false;
  private behaviorTimer: ReturnType<typeof setTimeout> | null = null;
  private actionReturnTimer: ReturnType<typeof setTimeout> | null = null;
  private walkInterval: ReturnType<typeof setInterval> | null = null;
  private nextParticleId = 1;

  start(): void {
    this.isPaused = false;
    this.scheduleNextAutonomousBeat();
  }

  pause(): void {
    this.isPaused = true;
    this.clearTimers();
  }

  resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    this.scheduleNextAutonomousBeat();
  }

  setFocusResting(resting: boolean): void {
    this.focusSleeping = resting;
    if (resting) {
      this.clearActionTimers();
      this.basePose = 'sleep';
      this.state.set('sleep');
      this.statusCaption.set('Resting quietly while you focus');
      this.spawnParticle('zzz');
    } else if (!this.osIdleSleeping) {
      this.basePose = 'idle';
      this.triggerCelebration('Focus session complete!');
    }
  }

  setOsIdleSleeping(sleeping: boolean): void {
    if (this.osIdleSleeping === sleeping) return;
    this.osIdleSleeping = sleeping;
    if (sleeping) {
      this.clearActionTimers();
      this.basePose = 'sleep';
      this.state.set('sleep');
      this.statusCaption.set('Dozing while you are away');
      this.spawnParticle('zzz');
    } else if (!this.focusSleeping) {
      this.basePose = 'idle';
      this.triggerHappy('Welcome back!');
    }
  }

  triggerPet(): void {
    if (this.focusSleeping) {
      // Gentle tail thump without breaking quiet focus rest
      this.spawnParticle('heart');
      this.statusCaption.set('Happy tail thump');
      return;
    }
    this.clearActionTimers();
    this.basePose = 'idle';
    this.state.set('happy');
    this.statusCaption.set('Loves the ear scratches');
    this.spawnParticle('heart');
    this.spawnParticle('heart');
    this.actionReturnTimer = setTimeout(() => {
      this.state.set('tail_wag');
      this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1800);
    }, 2000);
  }

  triggerTreat(): void {
    this.clearActionTimers();
    this.focusSleeping = false;
    this.basePose = 'idle';
    this.state.set('eating');
    this.statusCaption.set('Crunching a warm biscuit');
    this.actionReturnTimer = setTimeout(() => {
      this.state.set('happy');
      this.statusCaption.set('Delicious!');
      this.spawnParticle('heart');
      this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1800);
    }, 1500);
  }

  triggerThrowBall(): void {
    this.clearActionTimers();
    this.focusSleeping = false;
    this.basePose = 'idle';
    this.state.set('playing');
    this.statusCaption.set('Chasing the ball!');
    this.spawnParticle('sparkle');
    this.actionReturnTimer = setTimeout(() => {
      this.state.set('happy');
      this.statusCaption.set('Good catch!');
      this.spawnParticle('heart');
      this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1800);
    }, 1900);
  }

  toggleSleep(): void {
    this.clearActionTimers();
    if (this.state() === 'sleep') {
      this.basePose = 'idle';
      this.state.set('stretch');
      this.statusCaption.set('Big morning stretch');
      this.actionReturnTimer = setTimeout(() => {
        this.state.set('tail_wag');
        this.statusCaption.set('Awake and ready');
        this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1400);
      }, 1500);
    } else {
      this.basePose = 'sleep';
      this.state.set('sleep');
      this.statusCaption.set('Curled up for a nap');
      this.spawnParticle('zzz');
    }
  }

  triggerStretch(): void {
    if (this.focusSleeping) return;
    this.clearActionTimers();
    this.basePose = 'idle';
    this.state.set('stretch');
    this.statusCaption.set('Time for a gentle stretch');
    this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1600);
  }

  triggerHappy(caption = 'So happy to see you'): void {
    this.clearActionTimers();
    this.state.set('happy');
    this.statusCaption.set(caption);
    this.spawnParticle('heart');
    this.actionReturnTimer = setTimeout(() => this.returnToBase(), 2600);
  }

  triggerCelebration(caption = 'Well done today!'): void {
    this.clearActionTimers();
    this.basePose = 'idle';
    this.state.set('happy');
    this.statusCaption.set(caption);
    this.spawnParticle('sparkle');
    this.spawnParticle('heart');
    this.actionReturnTimer = setTimeout(() => {
      this.state.set('tail_wag');
      this.actionReturnTimer = setTimeout(() => this.returnToBase(), 2400);
    }, 2600);
  }

  onCursorNearby(isNear: boolean, cursorOnLeft: boolean): void {
    if (this.isPaused || this.focusSleeping || this.osIdleSleeping) return;
    const current = this.state();
    if (isNear && (current === 'idle' || current === 'sit')) {
      this.facingLeft.set(cursorOnLeft);
      this.state.set('curious');
      this.statusCaption.set('Watching curiously');
    } else if (!isNear && current === 'curious') {
      this.returnToBase();
    }
  }

  onOneShotComplete(completedState: PetAnimationState): void {
    if (completedState === 'blink') {
      this.state.set(this.basePose);
    }
  }

  pruneParticles(now = Date.now()): void {
    const active = this.particles().filter((p) => now - p.createdAt < 1800);
    if (active.length !== this.particles().length) {
      this.particles.set(active);
    }
  }

  private spawnParticle(kind: FloatingMoodParticle['kind']): void {
    const p: FloatingMoodParticle = {
      id: this.nextParticleId++,
      kind,
      x: 42 + Math.round((Math.random() - 0.5) * 26),
      y: 26 + Math.round((Math.random() - 0.5) * 10),
      createdAt: Date.now(),
    };
    this.particles.update((list) => [...list.slice(-5), p]);
  }

  private returnToBase(): void {
    if (this.focusSleeping || this.osIdleSleeping) {
      this.basePose = 'sleep';
      this.state.set('sleep');
      return;
    }
    this.state.set(this.basePose);
    this.statusCaption.set(
      this.basePose === 'sit'
        ? 'Sitting quietly nearby'
        : this.basePose === 'sleep'
          ? 'Curled up for a nap'
          : 'Keeping you company'
    );
  }

  private scheduleNextAutonomousBeat(): void {
    if (this.behaviorTimer) clearTimeout(this.behaviorTimer);
    if (this.isPaused) return;

    // Randomized natural interval between 3.5s and 8.5s so the dog never feels robotic
    const delayMs = 3500 + Math.floor(Math.random() * 5000);
    this.behaviorTimer = setTimeout(() => {
      this.runAutonomousStep();
      this.scheduleNextAutonomousBeat();
    }, delayMs);
  }

  private runAutonomousStep(): void {
    if (this.isPaused) return;
    const current = this.state();

    if (current === 'sleep') {
      if (Math.random() < 0.45) {
        this.spawnParticle('zzz');
      }
      // Occasionally wake up naturally if not focus/idle locked
      if (!this.focusSleeping && !this.osIdleSleeping && Math.random() < 0.08) {
        this.toggleSleep();
      }
      return;
    }

    // Do not interrupt active user mini-interactions
    if (
      current === 'eating' ||
      current === 'playing' ||
      current === 'happy' ||
      current === 'stretch' ||
      current === 'curious' ||
      current === 'walk'
    ) {
      return;
    }

    const roll = Math.random();
    if (roll < 0.36) {
      // Gentle natural blink
      this.state.set('blink');
    } else if (roll < 0.52) {
      // Friendly tail wag
      this.state.set('tail_wag');
      this.actionReturnTimer = setTimeout(() => this.returnToBase(), 1800);
    } else if (roll < 0.68) {
      // Toggle between standing idle and sitting comfortably
      this.basePose = this.basePose === 'sit' ? 'idle' : 'sit';
      this.returnToBase();
    } else if (roll < 0.80) {
      // Short playful stroll within the companion window
      this.startShortStroll();
    } else if (roll < 0.90) {
      // Cozy play-bow stretch
      this.triggerStretch();
    } else {
      // Occasionally curl up for a cozy nap when left alone
      this.basePose = 'sleep';
      this.state.set('sleep');
      this.statusCaption.set('Taking a quiet nap');
      this.spawnParticle('zzz');
    }
  }

  private startShortStroll(): void {
    this.clearActionTimers();
    this.basePose = 'idle';
    this.state.set('walk');
    this.statusCaption.set('Pacing gently');

    const currentOffset = this.walkOffsetX();
    const targetOffset = currentOffset > 0 ? -12 : 12;
    this.facingLeft.set(targetOffset < currentOffset);

    this.walkInterval = setInterval(() => {
      const cur = this.walkOffsetX();
      const step = targetOffset > cur ? 2 : -2;
      const next = cur + step;
      this.walkOffsetX.set(next);
      if ((step > 0 && next >= targetOffset) || (step < 0 && next <= targetOffset)) {
        if (this.walkInterval) {
          clearInterval(this.walkInterval);
          this.walkInterval = null;
        }
        this.returnToBase();
      }
    }, 110);
  }

  private clearActionTimers(): void {
    if (this.actionReturnTimer) {
      clearTimeout(this.actionReturnTimer);
      this.actionReturnTimer = null;
    }
    if (this.walkInterval) {
      clearInterval(this.walkInterval);
      this.walkInterval = null;
    }
  }

  private clearTimers(): void {
    if (this.behaviorTimer) {
      clearTimeout(this.behaviorTimer);
      this.behaviorTimer = null;
    }
    this.clearActionTimers();
  }

  ngOnDestroy(): void {
    this.clearTimers();
  }
}
