const ALERT_PREFS_KEY = 'avencis_wfm_alert_prefs_v1';

export interface NotificationAlertPrefs {
  soundEnabled: boolean;
  vibrateEnabled: boolean;
  pushEnabled: boolean;
}

const DEFAULT_PREFS: NotificationAlertPrefs = {
  soundEnabled: true,
  vibrateEnabled: true,
  pushEnabled: true,
};

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function getAlertPrefs(): NotificationAlertPrefs {
  try {
    const raw = localStorage.getItem(ALERT_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveAlertPrefs(prefs: NotificationAlertPrefs): void {
  try {
    localStorage.setItem(ALERT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

export async function playNotificationRing(): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const now = ctx.currentTime;
    const notes = [880, 1174.66, 880, 1318.51];
    notes.forEach((freq, idx) => {
      const start = now + idx * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.24);
    });
    return true;
  } catch {
    return false;
  }
}

export function triggerVibrate(): boolean {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return navigator.vibrate([220, 100, 220]);
    }
  } catch {
    // Ignore unsupported platforms
  }
  return false;
}

export function dispatchBrowserNotification(
  title: string,
  body: string,
  onClick?: () => void
): boolean {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (Notification.permission !== 'granted') return false;
    const notif = new Notification(title, {
      body,
      tag: `avencis-wfm-${Date.now()}`,
      requireInteraction: false,
    });
    notif.onclick = () => {
      window.focus();
      if (onClick) onClick();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export async function unlockAlertsAndRequestPermission(): Promise<{
  permission: NotificationPermission | 'unsupported';
  soundPlayed: boolean;
}> {
  let permission = getBrowserNotificationPermission();
  if (permission === 'default' && 'Notification' in window) {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = getBrowserNotificationPermission();
    }
  }
  const soundPlayed = await playNotificationRing();
  triggerVibrate();
  return { permission, soundPlayed };
}
