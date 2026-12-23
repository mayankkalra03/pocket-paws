export type PetAnimationState =
  | 'idle'
  | 'blink'
  | 'sit'
  | 'walk'
  | 'sleep'
  | 'tail_wag'
  | 'stretch'
  | 'happy'
  | 'eating'
  | 'playing'
  | 'curious';

export type CompanionSize = 'small' | 'medium' | 'large';
export type FocusDurationMinutes = 25 | 45 | 60 | 90;
export type AppTheme = 'light' | 'dark';
export type PanelTab = 'companion' | 'focus' | 'today' | 'settings';

export const COMPANION_SIZE_PX: Record<CompanionSize, number> = {
  small: 144,
  medium: 192,
  large: 240,
};

export interface AccessoryDefinition {
  id: string;
  name: string;
  description: string;
  unlockPoints: number;
  spriteFile: string;
}

export const ACCESSORIES: readonly AccessoryDefinition[] = [
  {
    id: 'sage-collar',
    name: 'Sage Collar',
    description: 'A soft woven collar with a tiny brass tag.',
    unlockPoints: 0,
    spriteFile: 'assets/sprites/acc-sage-collar.png',
  },
  {
    id: 'red-bandana',
    name: 'Trail Bandana',
    description: 'Unlocked after spending a little time together.',
    unlockPoints: 25,
    spriteFile: 'assets/sprites/acc-red-bandana.png',
  },
  {
    id: 'caramel-bowtie',
    name: 'Caramel Bow Tie',
    description: 'Dapper attire for calm focus afternoons.',
    unlockPoints: 75,
    spriteFile: 'assets/sprites/acc-caramel-bowtie.png',
  },
  {
    id: 'cozy-scarf',
    name: 'Winter Knit Scarf',
    description: 'A warm striped scarf for long desk companions.',
    unlockPoints: 150,
    spriteFile: 'assets/sprites/acc-cozy-scarf.png',
  },
];

export interface PocketPawsState {
  schemaVersion: 1;
  pet: {
    name: string;
    adoptedAtIso: string;
    totalSecondsTogether: number;
    friendshipPoints: number;
    equippedAccessoryId: string | null;
    unlockedAccessoryIds: string[];
    totalPets: number;
    totalTreats: number;
    totalBallsThrown: number;
  };
  window: {
    x: number | null;
    y: number | null;
    size: CompanionSize;
    alwaysOnTop: boolean;
    clickThrough: boolean;
    visible: boolean;
  };
  focus: {
    defaultDurationMinutes: FocusDurationMinutes;
    dailyLog: Record<string, number>;
    completedSessions: number;
  };
  workday: {
    enabled: boolean;
    startTime: string;
    endTime: string;
    endOfDayCelebratedDate: string | null;
  };
  reminders: {
    stretchEnabled: boolean;
    stretchIntervalMinutes: number;
    waterEnabled: boolean;
    waterIntervalMinutes: number;
    quietHoursEnabled: boolean;
    quietStart: string;
    quietEnd: string;
    breaksTakenToday: Record<string, number>;
  };
  context: {
    allowIdleDetection: boolean;
    idleSleepMinutes: number;
    meetingMode: boolean;
    allowForegroundAppDetection: boolean;
    meetingApps: string[];
  };
  preferences: {
    theme: AppTheme;
    hideShortcut: string;
    launchAtStartup: boolean;
  };
}

export interface SpriteAnimationEntry {
  file: string;
  frames: number;
  fps: number;
  loop: boolean;
}

export interface SpriteManifest {
  version: number;
  frameWidth: number;
  frameHeight: number;
  pixelArt: boolean;
  animations: Record<PetAnimationState, SpriteAnimationEntry>;
  accessories: Record<string, { file: string }>;
}

export interface SystemContextSnapshot {
  idleSeconds: number;
  isLocked: boolean;
  foregroundProcess: string | null;
}

export interface BreakReminderNotice {
  id: string;
  kind: 'stretch' | 'water';
  title: string;
  message: string;
}

export function todayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createDefaultState(): PocketPawsState {
  return {
    schemaVersion: 1,
    pet: {
      name: 'Maple',
      adoptedAtIso: new Date().toISOString(),
      totalSecondsTogether: 0,
      friendshipPoints: 5,
      equippedAccessoryId: 'sage-collar',
      unlockedAccessoryIds: ['sage-collar'],
      totalPets: 0,
      totalTreats: 0,
      totalBallsThrown: 0,
    },
    window: {
      x: null,
      y: null,
      size: 'medium',
      alwaysOnTop: true,
      clickThrough: false,
      visible: true,
    },
    focus: {
      defaultDurationMinutes: 25,
      dailyLog: {},
      completedSessions: 0,
    },
    workday: {
      enabled: true,
      startTime: '09:00',
      endTime: '17:30',
      endOfDayCelebratedDate: null,
    },
    reminders: {
      stretchEnabled: true,
      stretchIntervalMinutes: 60,
      waterEnabled: true,
      waterIntervalMinutes: 45,
      quietHoursEnabled: true,
      quietStart: '20:00',
      quietEnd: '08:00',
      breaksTakenToday: {},
    },
    context: {
      allowIdleDetection: false,
      idleSleepMinutes: 5,
      meetingMode: false,
      allowForegroundAppDetection: false,
      meetingApps: ['ms-teams.exe', 'teams.exe', 'zoom.exe', 'webex.exe'],
    },
    preferences: {
      theme: 'light',
      hideShortcut: 'Ctrl+Shift+P',
      launchAtStartup: false,
    },
  };
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asString(v: unknown, fallback: string): string {
  return typeof v === 'string' && v.trim().length > 0 ? v : fallback;
}

function asNumber(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

function asBool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function asNumberRecord(v: unknown): Record<string, number> {
  if (!isObject(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      out[k] = val;
    }
  }
  return out;
}

/**
 * Safely migrates and sanitizes persisted JSON so missing fields, corrupted types,
 * or future schema tweaks never crash the application.
 */
export function migrateAndSanitizeState(raw: unknown): PocketPawsState {
  const def = createDefaultState();
  if (!isObject(raw)) return def;

  const petRaw = isObject(raw['pet']) ? raw['pet'] : {};
  const winRaw = isObject(raw['window']) ? raw['window'] : {};
  const focusRaw = isObject(raw['focus']) ? raw['focus'] : {};
  const workRaw = isObject(raw['workday']) ? raw['workday'] : {};
  const remRaw = isObject(raw['reminders']) ? raw['reminders'] : {};
  const ctxRaw = isObject(raw['context']) ? raw['context'] : {};
  const prefRaw = isObject(raw['preferences']) ? raw['preferences'] : {};

  const sizeCandidate = winRaw['size'];
  const validSize: CompanionSize =
    sizeCandidate === 'small' || sizeCandidate === 'medium' || sizeCandidate === 'large'
      ? sizeCandidate
      : def.window.size;

  const durCandidate = focusRaw['defaultDurationMinutes'];
  const validDur: FocusDurationMinutes =
    durCandidate === 25 || durCandidate === 45 || durCandidate === 60 || durCandidate === 90
      ? durCandidate
      : def.focus.defaultDurationMinutes;

  const themeCandidate = prefRaw['theme'];
  const validTheme: AppTheme = themeCandidate === 'dark' ? 'dark' : 'light';

  const unlockedRaw = Array.isArray(petRaw['unlockedAccessoryIds'])
    ? petRaw['unlockedAccessoryIds'].filter((id): id is string => typeof id === 'string')
    : def.pet.unlockedAccessoryIds;
  const unlockedSet = new Set<string>(['sage-collar', ...unlockedRaw]);

  const equippedRaw = petRaw['equippedAccessoryId'];
  const equippedAccessoryId =
    typeof equippedRaw === 'string' && unlockedSet.has(equippedRaw)
      ? equippedRaw
      : equippedRaw === null
        ? null
        : def.pet.equippedAccessoryId;

  const meetingAppsRaw = Array.isArray(ctxRaw['meetingApps'])
    ? ctxRaw['meetingApps']
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().toLowerCase())
    : def.context.meetingApps;

  return {
    schemaVersion: 1,
    pet: {
      name: asString(petRaw['name'], def.pet.name).slice(0, 24),
      adoptedAtIso: asString(petRaw['adoptedAtIso'], def.pet.adoptedAtIso),
      totalSecondsTogether: asNumber(petRaw['totalSecondsTogether'], 0, 0),
      friendshipPoints: asNumber(petRaw['friendshipPoints'], def.pet.friendshipPoints, 0),
      equippedAccessoryId,
      unlockedAccessoryIds: Array.from(unlockedSet),
      totalPets: asNumber(petRaw['totalPets'], 0, 0),
      totalTreats: asNumber(petRaw['totalTreats'], 0, 0),
      totalBallsThrown: asNumber(petRaw['totalBallsThrown'], 0, 0),
    },
    window: {
      x: typeof winRaw['x'] === 'number' && Number.isFinite(winRaw['x']) ? Math.round(winRaw['x']) : null,
      y: typeof winRaw['y'] === 'number' && Number.isFinite(winRaw['y']) ? Math.round(winRaw['y']) : null,
      size: validSize,
      alwaysOnTop: asBool(winRaw['alwaysOnTop'], def.window.alwaysOnTop),
      clickThrough: asBool(winRaw['clickThrough'], def.window.clickThrough),
      visible: asBool(winRaw['visible'], def.window.visible),
    },
    focus: {
      defaultDurationMinutes: validDur,
      dailyLog: asNumberRecord(focusRaw['dailyLog']),
      completedSessions: asNumber(focusRaw['completedSessions'], 0, 0),
    },
    workday: {
      enabled: asBool(workRaw['enabled'], def.workday.enabled),
      startTime: asString(workRaw['startTime'], def.workday.startTime),
      endTime: asString(workRaw['endTime'], def.workday.endTime),
      endOfDayCelebratedDate:
        typeof workRaw['endOfDayCelebratedDate'] === 'string'
          ? workRaw['endOfDayCelebratedDate']
          : null,
    },
    reminders: {
      stretchEnabled: asBool(remRaw['stretchEnabled'], def.reminders.stretchEnabled),
      stretchIntervalMinutes: asNumber(remRaw['stretchIntervalMinutes'], 60, 15, 240),
      waterEnabled: asBool(remRaw['waterEnabled'], def.reminders.waterEnabled),
      waterIntervalMinutes: asNumber(remRaw['waterIntervalMinutes'], 45, 15, 240),
      quietHoursEnabled: asBool(remRaw['quietHoursEnabled'], def.reminders.quietHoursEnabled),
      quietStart: asString(remRaw['quietStart'], def.reminders.quietStart),
      quietEnd: asString(remRaw['quietEnd'], def.reminders.quietEnd),
      breaksTakenToday: asNumberRecord(remRaw['breaksTakenToday']),
    },
    context: {
      allowIdleDetection: asBool(ctxRaw['allowIdleDetection'], false),
      idleSleepMinutes: asNumber(ctxRaw['idleSleepMinutes'], 5, 1, 60),
      meetingMode: asBool(ctxRaw['meetingMode'], false),
      allowForegroundAppDetection: asBool(ctxRaw['allowForegroundAppDetection'], false),
      meetingApps: meetingAppsRaw.length > 0 ? meetingAppsRaw : def.context.meetingApps,
    },
    preferences: {
      theme: validTheme,
      hideShortcut: typeof prefRaw['hideShortcut'] === 'string' ? prefRaw['hideShortcut'] : def.preferences.hideShortcut,
      launchAtStartup: asBool(prefRaw['launchAtStartup'], false),
    },
  };
}
