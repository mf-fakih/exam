/**
 * Client-side exam integrity checks (deterrence only — the server is the source of truth:
 * it enforces deadlines, ownership and suspension). Mirrors the reference behaviour:
 * fullscreen required, tab switches / split screen / devtools / blocked shortcuts are violations.
 */
export const ANTICHEAT_ENABLED = (import.meta.env.VITE_ANTICHEAT || 'on') !== 'off';

let enabled = ANTICHEAT_ENABLED;
let cleanups = [];

export const guardActive = () => enabled;

const NATIVE = /\[native code\]/;

/** Detect extensions / scripts that tamper with the exam page. Returns a list of signal codes. */
export function tamperSignals() {
  const out = [];
  const natives = [
    ['addEventListener', EventTarget.prototype.addEventListener],
    ['preventDefault', Event.prototype.preventDefault],
    ['requestFullscreen', Element.prototype.requestFullscreen],
    ['fetch', window.fetch],
  ];
  for (const [name, fn] of natives) {
    try {
      if (typeof fn === 'function' && !NATIVE.test(Function.prototype.toString.call(fn))) out.push(`TAMPER_${name.toUpperCase()}`);
    } catch {
      out.push(`TAMPER_${name.toUpperCase()}_ERR`);
    }
  }
  for (const prop of ['hidden', 'visibilityState', 'hasFocus', 'fullscreenElement']) {
    if (Object.getOwnPropertyDescriptor(document, prop)) out.push(`DOC_OVERRIDE_${prop.toUpperCase()}`);
  }
  const root = document.getElementById('root');
  if (document.body && root) {
    for (const el of Array.from(document.body.children)) {
      if (el !== root && el.tagName !== 'SCRIPT' && el.tagName !== 'NOSCRIPT') out.push(`FLOATING_DOM_${el.tagName}`);
    }
  }
  for (const style of Array.from(document.querySelectorAll('style'))) {
    if ((style.textContent || '').includes('user-select: text !important')) out.push('CSS_FORCE_SELECT');
  }
  return out;
}

/** Split screen / docked devtools detection by comparing viewport and screen aspect ratios. */
export function layoutAnomalies({ requireFullscreen = false } = {}) {
  if (!enabled) return [];
  const out = [];
  if (requireFullscreen && !document.fullscreenElement) {
    out.push('NOT_FULLSCREEN: Layar tidak dalam mode layar penuh');
    return out;
  }
  const view = window.innerWidth / Math.max(1, window.innerHeight);
  const screenRatio = (window.screen.width || window.innerWidth) / Math.max(1, window.screen.height || window.innerHeight);
  if (Math.min(Math.abs(view / screenRatio - 1), Math.abs(view * screenRatio - 1)) > 0.15) {
    out.push(view < screenRatio
      ? 'SPLIT_SCREEN: Lebar layar ujian tidak penuh (split screen atau DevTools di samping)'
      : 'DEVTOOLS_OPEN: Tinggi layar ujian tidak penuh (DevTools atau panel lain di bawah)');
  }
  return out;
}

/** requestAnimationFrame stalls → the tab is hidden behind another window ("always on top" bypass). */
function watchBackground(onDetected) {
  let last = performance.now(), strikes = 0, stopped = false, raf = 0;
  const tick = (t) => {
    if (stopped) return;
    const gap = t - last;
    last = t;
    if (gap > 650) {
      strikes += 1;
      if (strikes >= 2) { strikes = 0; onDetected(`BACKGROUND_THROTTLE: Tab tidak aktif selama ${Math.round(gap)}ms`); }
    } else strikes = 0;
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { stopped = true; cancelAnimationFrame(raf); };
}

/** Block copy/paste, shortcuts, mouse back/forward and history navigation during the exam. */
function lockInput(onViolation) {
  navigator.keyboard?.lock?.(['Escape', 'Tab', 'AltLeft', 'AltRight']).catch(() => {});
  const html = document.documentElement;
  html.setAttribute('data-cbt-exam', '1');
  let shieldTimer = null;
  const shield = (ms) => {
    html.setAttribute('data-cbt-shield', '1');
    clearTimeout(shieldTimer);
    shieldTimer = setTimeout(() => html.removeAttribute('data-cbt-shield'), ms);
  };

  const onKeyDown = (e) => {
    const key = (e.key || '').toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    if (key === 'meta' || key === 'os') { shield(1500); return; }
    if (e.metaKey && key !== 'meta') {
      e.preventDefault(); e.stopPropagation();
      onViolation('SHORTCUT_WIN', `Percobaan menekan tombol sistem Windows (${e.key})`);
    } else if (e.altKey && ['tab', 'f4', 'escape'].includes(key)) {
      e.preventDefault(); e.stopPropagation();
      onViolation('SHORTCUT_ALT', `Percobaan menekan shortcut Alt+${e.key}`);
    } else if (ctrl && ['c', 'v', 'x', 'a', 's', 'p', 'u', 'r', 'w', 't', 'n', 'f', 'g', 'h', 'j', 'k'].includes(key)) {
      e.preventDefault(); e.stopPropagation();
    } else if (key === 'f12' || key === 'printscreen' || (ctrl && e.shiftKey && ['i', 'j', 'c'].includes(key))) {
      e.preventDefault(); e.stopPropagation();
      onViolation('SHORTCUT_DEVTOOLS', `Percobaan membuka DevTools atau Screenshot (${e.key})`);
    }
  };
  const onKeyUp = (e) => {
    if ((e.key || '').toLowerCase() === 'printscreen') {
      shield(1500);
      navigator.clipboard?.writeText?.(' ').catch(() => {});
      onViolation('SCREENSHOT', 'Percobaan mengambil screenshot (tombol PrintScreen)');
    }
  };
  const block = (e) => { e.preventDefault(); e.stopPropagation(); };
  const onMouse = (e) => {
    if (e.button === 3 || e.button === 4) {
      block(e);
      onViolation('MOUSE_NAV_BUTTON', `Percobaan menggunakan tombol navigasi mouse (button ${e.button})`);
    }
  };
  window.history.pushState(null, '', window.location.href);
  const onPop = () => {
    window.history.pushState(null, '', window.location.href);
    onViolation('BROWSER_HISTORY_NAV', 'Percobaan navigasi Back/Forward browser saat ujian');
  };

  window.addEventListener('keydown', onKeyDown, { capture: true });
  window.addEventListener('keyup', onKeyUp, { capture: true });
  window.addEventListener('mousedown', onMouse, { capture: true });
  window.addEventListener('auxclick', onMouse, { capture: true });
  window.addEventListener('popstate', onPop);
  for (const ev of ['copy', 'paste', 'cut', 'contextmenu']) document.addEventListener(ev, block, { capture: true });

  return () => {
    clearTimeout(shieldTimer);
    html.removeAttribute('data-cbt-shield');
    html.removeAttribute('data-cbt-exam');
    navigator.keyboard?.unlock?.();
    window.removeEventListener('keydown', onKeyDown, { capture: true });
    window.removeEventListener('keyup', onKeyUp, { capture: true });
    window.removeEventListener('mousedown', onMouse, { capture: true });
    window.removeEventListener('auxclick', onMouse, { capture: true });
    window.removeEventListener('popstate', onPop);
    for (const ev of ['copy', 'paste', 'cut', 'contextmenu']) document.removeEventListener(ev, block, { capture: true });
  };
}

/** Turn the guard on (with callbacks) or off. Returns the new state. */
export function setGuard(on, { onViolation = () => {}, onBackground = () => {} } = {}) {
  if (!ANTICHEAT_ENABLED) { enabled = false; return false; }
  enabled = on;
  if (on) {
    if (cleanups.length === 0) cleanups = [watchBackground(onBackground), lockInput(onViolation)];
    return true;
  }
  cleanups.forEach((fn) => { try { fn(); } catch { /* noop */ } });
  cleanups = [];
  return false;
}
