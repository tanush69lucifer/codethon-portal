// Split-screen / floating-window detection for phones and tablets.
//
// A browser cannot turn split-screen off, but it leaves traces. Older versions of this
// file compared the window with `screen.width/height` only, which candidates could beat:
//   * many Android builds report the *window* size as screen.width/height while in
//     multi-window mode, so the ratio stayed ~1 and nothing fired;
//   * the check was skipped entirely while a text field or the code editor had focus,
//     and on the coding screen the editor almost always has focus.
//
// Now four independent signals are combined; any one of them is enough:
//   1. ABSOLUTE   the window is smaller than any real phone screen (long side < 500 CSS px).
//   2. SCREEN     window vs reported screen size (still catches iPad Split View etc.).
//   3. BASELINE   window shrank compared with the largest size seen this session in the
//                 same orientation (catches the Android builds that lie about screen size).
//   4. FOREIGN    (separate watcher) the page is still visible but another app has focus.
//
// The on-screen keyboard is NOT split-screen. Modern mobile Chrome/Safari shrink only the
// visual viewport for it, and a keyboard never changes the window *width*, so while the
// candidate is typing we only trust width-based checks.

export const isTouchDevice = () =>
  typeof window !== 'undefined' &&
  (navigator.maxTouchPoints > 0 || 'ontouchstart' in window) &&
  Boolean(window.matchMedia?.('(pointer: coarse)').matches);

const typingNow = () => {
  const el = document.activeElement;
  if (!el) return false;
  return Boolean(el.closest?.('input, textarea, [contenteditable="true"], .monaco-editor'));
};

// Smallest real phone in portrait inside a browser is ~375 x 548 CSS px (iPhone SE + Safari bars).
const MIN_LONG_SIDE = 500;

const baseline = { portrait: { w: 0, h: 0 }, landscape: { w: 0, h: 0 } };
const orient = () => (window.innerHeight >= window.innerWidth ? 'portrait' : 'landscape');

/** Remember the largest window seen, so a later shrink can be spotted. Exported for tests. */
export function recordBaseline(w = window.innerWidth, h = window.innerHeight, o = h >= w ? 'portrait' : 'landscape') {
  const b = baseline[o];
  b.w = Math.max(b.w, w);
  // Height is only trusted when nobody is typing (old Android resizes the layout for the keyboard).
  if (!typingNow()) b.h = Math.max(b.h, h);
}

export function resetBaseline() {
  baseline.portrait = { w: 0, h: 0 };
  baseline.landscape = { w: 0, h: 0 };
}

/**
 * Pure decision function so it can be unit-tested without a browser.
 * Returns the name of the signal that fired, or '' when the window looks normal.
 */
export function splitReason({ innerW, innerH, screenW, screenH, base, typing }) {
  // While typing, an old Android keyboard can shrink the height, so only the width counts.
  const long = typing ? innerW : Math.max(innerW, innerH);
  if (long > 0 && long < (typing ? 300 : MIN_LONG_SIDE)) return 'ABSOLUTE';

  if (screenW && screenH) {
    const sLong = Math.max(screenW, screenH);
    const sShort = Math.min(screenW, screenH);
    const portrait = innerH >= innerW;
    const sw = portrait ? sShort : sLong;
    const sh = portrait ? sLong : sShort;
    if (innerW / sw < 0.8) return 'SCREEN';
    // Toolbars eat up to ~25% of the height on small phones; split-screen halves it.
    if (!typing && innerH / sh < 0.6) return 'SCREEN';
  }

  if (base) {
    if (base.w && innerW < base.w * 0.8) return 'BASELINE';
    if (!typing && base.h && innerH < base.h * 0.65) return 'BASELINE';
  }
  return '';
}

/** Current reason on this device ('' if not split). */
export function currentSplitReason() {
  if (!isTouchDevice()) return '';
  return splitReason({
    innerW: window.innerWidth,
    innerH: window.innerHeight,
    screenW: window.screen?.width || 0,
    screenH: window.screen?.height || 0,
    base: baseline[orient()],
    typing: typingNow(),
  });
}

export const isSplitScreen = () => Boolean(currentSplitReason());

/**
 * Calls onChange(boolean, reason) whenever split-screen state flips. Returns stop().
 */
export function watchSplitScreen(onChange) {
  if (!isTouchDevice()) return () => {};
  let last = isSplitScreen();
  if (!last) recordBaseline();
  onChange(last, currentSplitReason());
  let raf = 0;
  const check = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const reason = currentSplitReason();
      const now = Boolean(reason);
      if (!now) recordBaseline();
      if (now !== last) {
        last = now;
        onChange(now, reason);
      }
    });
  };
  window.addEventListener('resize', check);
  window.addEventListener('orientationchange', check);
  window.visualViewport?.addEventListener('resize', check);
  document.addEventListener('focusout', check);
  document.addEventListener('focusin', check);
  const poll = setInterval(check, 1000); // some Android builds skip resize on split entry
  return () => {
    cancelAnimationFrame(raf);
    clearInterval(poll);
    window.removeEventListener('resize', check);
    window.removeEventListener('orientationchange', check);
    window.visualViewport?.removeEventListener('resize', check);
    document.removeEventListener('focusout', check);
    document.removeEventListener('focusin', check);
  };
}

/**
 * Signal 4: the test is still on screen (visible) but the page does not have focus.
 * On a phone that means another app is open next to or over the test: split screen,
 * a floating chat bubble or a pop-up window. Calls onForeign(ms) once per episode after
 * `graceMs` (3 s), so a notification shade flick or a tap on the browser menu does not count. Returns stop().
 */
export function watchForeignFocus(onForeign, { graceMs = 3000, pollMs = 500 } = {}) {
  if (!isTouchDevice()) return () => {};
  let since = 0;
  let reported = false;
  const poll = setInterval(() => {
    const visibleUnfocused = document.visibilityState === 'visible' && !document.hasFocus();
    if (!visibleUnfocused) {
      since = 0;
      reported = false;
      return;
    }
    if (!since) since = Date.now();
    if (!reported && Date.now() - since >= graceMs) {
      reported = true;
      onForeign(Date.now() - since);
    }
  }, pollMs);
  return () => clearInterval(poll);
}
