// Tiny WebAudio beeps for six/wicket — no external audio files needed, so
// nothing to fetch or bundle, and it works offline inside the PWA shell too.
let audioCtx = null;
function ctx() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
  }
  return audioCtx;
}

function beep({ freq, duration, type = 'sine', gain = 0.15, delay = 0 }) {
  const ac = ctx();
  if (!ac) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.value = gain;
  osc.connect(g).connect(ac.destination);
  const t0 = ac.currentTime + delay;
  osc.start(t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
  osc.stop(t0 + duration + 0.02);
}

export function playSix() {
  // a short ascending flourish
  beep({ freq: 523, duration: 0.12 });
  beep({ freq: 659, duration: 0.12, delay: 0.1 });
  beep({ freq: 784, duration: 0.2, delay: 0.2 });
}

export function playFour() {
  beep({ freq: 587, duration: 0.15 });
  beep({ freq: 740, duration: 0.18, delay: 0.1 });
}

export function playWicket() {
  beep({ freq: 180, duration: 0.3, type: 'sawtooth', gain: 0.12 });
  beep({ freq: 140, duration: 0.35, type: 'sawtooth', gain: 0.12, delay: 0.15 });
}

// Unlocks the AudioContext on the first user gesture (required by browser
// autoplay policy) — call this from any click handler early in the session.
export function primeAudio() {
  const ac = ctx();
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
}

// --- Browser push-style notifications (bonus) ------------------------------
// Uses the plain Notification API so wicket/six alerts still reach the fan
// when the tab is backgrounded — no server-side push subscription/VAPID
// setup required for this to work while the tab/app is open.
export async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  return Notification.requestPermission();
}

export function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, icon: '/pwa-icon.svg', tag: 'krikbuzz-ball' };
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.ready
      .then((reg) => reg.showNotification(title, opts))
      .catch(() => {
        try {
          new Notification(title, opts);
        } catch {
          // ignore
        }
      });
    return;
  }
  try {
    new Notification(title, opts);
  } catch {
    // some browsers (e.g. iOS Safari without an installed PWA) can refuse
    // the constructor outright; fail silently rather than crash the feed
  }
}
