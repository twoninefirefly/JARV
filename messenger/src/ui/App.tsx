import { useEffect, useState } from 'react';
import { Calls } from './Calls';
import { Welcome } from './Welcome';
import { vault } from '../vault';
import { app, bump, missedCalls, chatRooms, isArchived, isMarkedUnread, me, mx, openDirectChat, toUserId, useApp } from '../mx';
import { Auth, RecoveryEnter, RecoverySetup, RecoveryShow } from './Auth';
import { ChatList } from './ChatList';
import { ChatView } from './ChatView';
import { Settings } from './Settings';
import { Avatar, Icon } from './bits';
import { CallScreen } from './Call';
import { DecoyApp } from './Decoy';
import { Locked, Offline, Splash } from './Security';
import { skinIcon } from '../skin';
import { relockChats } from './Extras';
import { runLater } from './More';

export function openChat(roomId: string): void {
  if (app.openRoomId === roomId) return;
  // A locked chat asks for the code every time it is opened anew.
  relockChats();
  // One history entry per open chat, so the phone's back gesture closes it.
  try {
    if (app.openRoomId) history.replaceState({ chat: roomId }, '');
    else history.pushState({ chat: roomId }, '');
  } catch {
    // Where the browser history is off limits, the back button in the chat still works.
  }
  app.openRoomId = roomId;
  bump();
}

export function closeChat(): void {
  if (history.state?.chat) history.back();
  else {
    app.openRoomId = null;
    bump();
  }
}

export function App() {
  useApp();
  const [tab, setTab] = useState<'chats' | 'calls' | 'settings' | 'du'>('chats');
  const missed = missedCalls();

  useEffect(() => {
    const onPop = () => {
      app.openRoomId = null;
      bump();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A scanned contact link opens that chat once, then disappears from the address.
  useEffect(() => {
    if (app.phase !== 'ready') return;
    const who = new URLSearchParams(location.search).get('kontakt');
    if (!who) return;
    try {
      const url = new URL(location.href);
      url.searchParams.delete('kontakt');
      history.replaceState(history.state, '', url.toString());
    } catch {
      /* no history: the address simply stays */
    }
    void openDirectChat(toUserId(who)).then(openChat, () => {});
  }, [app.phase]);

  // Signing in or unlocking always lands on the chats, never on the tab that was last open.
  useEffect(() => {
    if (app.phase !== 'ready') {
      setTab('chats');
      relockChats();
    }
  }, [app.phase]);

  // Messages written for later go out when their time has come.
  useEffect(() => {
    if (app.phase !== 'ready') return;
    void runLater();
    const t = setInterval(() => void runLater(), 15_000);
    return () => clearInterval(t);
  }, [app.phase]);

  // The name plate stays for a second, like a door that opens unhurriedly.
  const [intro, setIntro] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setIntro(false), 1000);
    return () => clearTimeout(t);
  }, []);
  if (intro || app.phase === 'loading') return <Splash waiting={!intro} />;

  switch (app.phase) {
    case 'locked':
      return <Locked />;
    case 'offline':
      return <Offline />;
    case 'auth':
      return <Auth />;
    case 'recovery-show':
      return <RecoveryShow />;
    case 'recovery-setup':
      return <RecoverySetup />;
    case 'recovery-enter':
      return <RecoveryEnter />;
    case 'decoy':
      return <DecoyApp />;
  }

  const room = app.openRoomId ? mx().getRoom(app.openRoomId) : null;
  const self = mx().getUser(me());
  const unread = chatRooms().filter((r) => !isArchived(r)).reduce((n, r) => n + (r.getUnreadNotificationCount() || (isMarkedUnread(r) ? 1 : 0)), 0);
  return (
    <div className={`shell ${room ? 'has-chat' : ''}`}>
      {vault().welcomed === false && <Welcome />}
      <aside className="pane-list">
        {tab === 'chats' ? <ChatList /> : tab === 'calls' ? <Calls /> : <Settings key={tab} part={tab === 'du' ? 'du' : 'app'} />}
        <nav className="tabbar glass">
          <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}>
            <span className="tab-icon"><Icon.chats />{unread > 0 && <i className="tab-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</i>}</span>
            <span>Chats</span>
          </button>
          <button className={tab === 'calls' ? 'on' : ''} onClick={() => setTab('calls')}>
            <span className="tab-icon"><Icon.phone />{missed > 0 && <i className="tab-badge" aria-hidden="true">{missed}</i>}</span>
            <span>Anrufe</span>
          </button>
          <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}><Icon.settings /><span>Einstellungen</span></button>
          {/* The person's own corner, marked by their picture rather than a symbol. */}
          <button className={tab === 'du' ? 'on' : ''} onClick={() => setTab('du')}>
            <span className="tab-me" aria-hidden="true"><Avatar id={me()} name={self?.displayName ?? me()} mxc={self?.avatarUrl} size={24} /></span>
            <span>Du</span>
          </button>
        </nav>
      </aside>
      <main className="pane-chat">
        {room ? (
          <ChatView key={room.roomId} room={room} />
        ) : (
          <div className="empty-chat">
            <img src={skinIcon()} alt="" />
            <p>Wähle einen Chat aus oder beginne einen neuen.</p>
          </div>
        )}
      </main>
      {app.call && <CallScreen call={app.call} />}
    </div>
  );
}
