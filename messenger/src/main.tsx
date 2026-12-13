import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { boot, openRoom } from './mx';
import { applySkin } from './skin';
import { applyBubble, applyTextSize, applyTheme } from './theme';
import { applyBackdrop, installTilt } from './backdrop';
import './styles.css';

applySkin();
applyTheme();
applyTextSize();
applyBubble();
applyBackdrop();
installTilt();

createRoot(document.getElementById('root')!).render(<App />);
// The app has drawn its first screen; the placeholder from index.html can go.
document.getElementById('boot')?.remove();
void boot();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  // The page forbids turning strings into script addresses. This one policy
  // lets exactly one address through: the app's own offline helper.
  try {
    // Relative to the page, so the app also works in a sub-folder, as on a
    // plain web host. Still only ever this one file, on this one origin.
    const SW = new URL('sw.js', document.baseURI).href;
    const tt = (window as any).trustedTypes;
    const url = tt
      ? tt
          .createPolicy('kimbo', {
            createScriptURL: (u: string) => {
              if (u !== SW || new URL(u).origin !== location.origin) throw new TypeError('blocked script address');
              return u;
            },
          })
          .createScriptURL(SW)
      : SW;
    void navigator.serviceWorker.register(url);
    // Tapped a notification while the app was closed: open that chat.
    navigator.serviceWorker.addEventListener('message', (e) => {
      const msg = e.data as { kimbo?: string; roomId?: string } | null;
      if (msg?.kimbo === 'open' && msg.roomId) openRoom(msg.roomId);
    });
  } catch (e) {
    // Without the helper the app still works, it just needs a connection to open.
    console.warn('offline helper not registered', e);
  }
}
