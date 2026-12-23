import { computed, Injectable, OnDestroy, signal } from '@angular/core';
import { ACCESSORIES } from '../models/pocket-paws.models';
import { PersistenceService } from './persistence.service';

const GENTLE_DISCOVERIES = [
  'Found a warm patch of afternoon sun.',
  'Brought you a perfectly smooth pebble.',
  'Tail wagged in her sleep — must be dreaming of biscuits.',
  'Checked the window for squirrels. All clear.',
  'Curled up right beside your keyboard.',
];

@Injectable({ providedIn: 'root' })
export class ProgressionService implements OnDestroy {
  readonly discoveryNote = signal<string | null>(null);

  readonly friendshipTier = computed(() => {
    const pts = this.persistence.state().pet.friendshipPoints;
    if (pts >= 200) return 'Inseparable Pal';
    if (pts >= 120) return 'Loyal Companion';
    if (pts >= 60) return 'Warm Desk Buddy';
    if (pts >= 20) return 'Growing Friend';
    return 'New Companion';
  });

  readonly nextUnlock = computed(() => {
    const pts = this.persistence.state().pet.friendshipPoints;
    const unlocked = new Set(this.persistence.state().pet.unlockedAccessoryIds);
    return ACCESSORIES.find((a) => !unlocked.has(a.id) && a.unlockPoints > pts) ?? null;
  });

  readonly adoptionDateLabel = computed(() => {
    const iso = this.persistence.state().pet.adoptedAtIso;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Today';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  });

  readonly timeTogetherLabel = computed(() => {
    const secs = this.persistence.state().pet.totalSecondsTogether;
    const hours = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    if (hours === 0) return `${Math.max(1, mins)} min`;
    return `${hours}h ${mins}m`;
  });

  private companionTick: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly persistence: PersistenceService) {}

  startTracking(): void {
    if (this.companionTick) clearInterval(this.companionTick);
    // Record gentle companionship every 60 seconds (low overhead, never punitive)
    this.companionTick = setInterval(() => {
      this.persistence.update((cur) => ({
        ...cur,
        pet: {
          ...cur.pet,
          totalSecondsTogether: cur.pet.totalSecondsTogether + 60,
          friendshipPoints: cur.pet.friendshipPoints + 1,
        },
      }));
      if (Math.random() < 0.08) {
        const note = GENTLE_DISCOVERIES[Math.floor(Math.random() * GENTLE_DISCOVERIES.length)];
        this.discoveryNote.set(note);
      }
    }, 60_000);
  }

  recordPet(): void {
    this.persistence.update((cur) => ({
      ...cur,
      pet: {
        ...cur.pet,
        totalPets: cur.pet.totalPets + 1,
        friendshipPoints: cur.pet.friendshipPoints + 1,
      },
    }));
  }

  recordTreat(): void {
    this.persistence.update((cur) => ({
      ...cur,
      pet: {
        ...cur.pet,
        totalTreats: cur.pet.totalTreats + 1,
        friendshipPoints: cur.pet.friendshipPoints + 2,
      },
    }));
  }

  recordBallThrow(): void {
    this.persistence.update((cur) => ({
      ...cur,
      pet: {
        ...cur.pet,
        totalBallsThrown: cur.pet.totalBallsThrown + 1,
        friendshipPoints: cur.pet.friendshipPoints + 2,
      },
    }));
  }

  equipAccessory(accessoryId: string | null): void {
    this.persistence.update((cur) => ({
      ...cur,
      pet: {
        ...cur.pet,
        equippedAccessoryId: accessoryId,
      },
    }));
  }

  renamePet(name: string): void {
    const clean = name.trim().slice(0, 24);
    if (!clean) return;
    this.persistence.update((cur) => ({
      ...cur,
      pet: { ...cur.pet, name: clean },
    }));
  }

  dismissDiscovery(): void {
    this.discoveryNote.set(null);
  }

  ngOnDestroy(): void {
    if (this.companionTick) {
      clearInterval(this.companionTick);
      this.companionTick = null;
    }
  }
}
