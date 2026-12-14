// A short tap you can feel. Android phones vibrate on request. iPhones do not
// offer that to web pages, but they tick when a switch is flipped, so a hidden
// switch is flipped instead. Where neither exists, nothing happens.
let lever: HTMLLabelElement | null = null;

export function tick(): void {
  try {
    if (typeof navigator.vibrate === 'function' && navigator.vibrate(10)) return;
    if (!lever) {
      lever = document.createElement('label');
      lever.setAttribute('aria-hidden', 'true');
      lever.style.display = 'none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      lever.appendChild(input);
      document.head.appendChild(lever);
    }
    lever.click();
  } catch {
    /* no feedback on this device */
  }
}
