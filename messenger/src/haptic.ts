// Taps you can feel. Android phones vibrate on request. iPhones do not offer
// that to web pages, but they tick when a switch is flipped, so a hidden switch
// is flipped instead; that works while a finger is tapping or lifting. Where
// neither exists, nothing happens.
const KEY = 'kimbo.haptic';
let lever: HTMLLabelElement | null = null;

export function hapticsOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setHaptics(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* stays on for this visit */
  }
  if (on) tick('strong');
}

/** Whether this device can give any felt feedback to a web page. */
export function hapticsPossible(): boolean {
  return typeof navigator.vibrate === 'function' || /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent));
}

export function tick(kind: 'light' | 'strong' = 'light'): void {
  if (!hapticsOn()) return;
  try {
    // Below about 20 ms many motors do not move at all.
    if (typeof navigator.vibrate === 'function' && navigator.vibrate(kind === 'strong' ? [26, 40, 26] : 22)) return;
    if (!lever) {
      lever = document.createElement('label');
      lever.setAttribute('aria-hidden', 'true');
      lever.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px;opacity:0;pointer-events:none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      lever.appendChild(input);
      document.body.appendChild(lever);
    }
    lever.click();
    if (kind === 'strong') setTimeout(() => lever?.click(), 90);
  } catch {
    /* no feedback on this device */
  }
}

// Controls that answer a tap with a tick, the way a phone's own apps do.
const FELT = '.tabbar button, .round-btn.send, .menu button, .menu-reactions button, .reactions button, .chip, .tour-nav button, .to-bottom, .bubble-more, .primary';

export function installHaptics(): void {
  document.addEventListener(
    'click',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest(FELT) : null;
      // Real switches tick by themselves on an iPhone; elsewhere they get the same tick here.
      if (el) tick();
      else if (e.target instanceof Element && e.target.closest('.toggle') && typeof navigator.vibrate === 'function') tick();
    },
    { capture: true, passive: true },
  );
}
