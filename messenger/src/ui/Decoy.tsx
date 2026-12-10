// The harmless space. It is built from the same pieces as the real app, so
// from the outside there is nothing to tell apart: same name plate, same list,
// same bubbles, same composer. What it shows is stored on this device only and
// never reaches a server; from in here there is no way into the real account.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clock, dayLabel } from '../shared';
import { lockNow } from '../mx';
import { decoy, updateDecoy, type DecoyChat } from '../decoy';
import { Avatar, Icon, Row, Sheet } from './bits';
import { nextTheme, currentTheme } from '../theme';

const listTime = (ts: number): string => (dayLabel(ts) === 'Heute' ? clock(ts) : dayLabel(ts));

export function DecoyApp() {
  const [, force] = useState(0);
  const redraw = () => force((n) => n + 1);
  const [tab, setTab] = useState<'chats' | 'settings'>('chats');
  const [openId, setOpenId] = useState<string | null>(null);
  const data = decoy();
  const chat = data.chats.find((c) => c.id === openId) ?? null;

  const addChat = async (name: string) => {
    const id = `d${Date.now().toString(36)}`;
    await updateDecoy({ ...data, chats: [...data.chats, { id, name, messages: [] }] });
    setOpenId(id);
    redraw();
  };

  const send = async (text: string) => {
    if (!chat) return;
    const next = {
      ...data,
      chats: data.chats.map((c) => (c.id === chat.id ? { ...c, messages: [...c.messages, { mine: true, text, at: Date.now() }] } : c)),
    };
    await updateDecoy(next);
    redraw();
  };

  return (
    <div className={`shell ${chat ? 'has-chat' : ''}`}>
      <aside className="pane-list">
        {tab === 'chats' ? <DecoyList data={data} openId={openId} onOpen={setOpenId} onAdd={(n) => void addChat(n)} /> : <DecoySettings name={data.name} />}
        <nav className="tabbar glass">
          <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}><Icon.chats /><span>Chats</span></button>
          <button className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}><Icon.settings /><span>Einstellungen</span></button>
        </nav>
      </aside>
      <main className="pane-chat">
        {chat ? <DecoyChatView chat={chat} onBack={() => setOpenId(null)} onSend={send} /> : <div className="empty-chat"><p>Wähle einen Chat aus.</p></div>}
      </main>
    </div>
  );
}

function DecoyList({ data, openId, onOpen, onAdd }: { data: ReturnType<typeof decoy>; openId: string | null; onOpen: (id: string) => void; onAdd: (name: string) => void }) {
  const [query, setQuery] = useState('');
  const [theme, setTheme] = useState(currentTheme());
  const [adding, setAdding] = useState(false);
  const chats = data.chats.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="list-view">
      <header className="list-head glass">
        <div className="shield-pill">
          <button aria-label="Sicherheit: Ende-zu-Ende verschlüsselt">
            <span className="shield-dot" />
            <Icon.shield />
            <b>Ende-zu-Ende</b><i>AES-256</i>
          </button>
          <button className="theme-btn" onClick={() => setTheme(nextTheme())} aria-label={`Farbe wechseln, jetzt ${theme.label}`}>
            <span className="theme-swatch" />{theme.label}
          </button>
        </div>
        <div className="list-head-row">
          <h1>Chats</h1>
          <span className="head-actions">
            <button className="round-btn tinted" aria-label="Neue Gruppe"><Icon.group /></button>
            <button className="round-btn tinted" onClick={() => setAdding(true)} aria-label="Neuer Chat"><Icon.compose /></button>
          </span>
        </div>
        <label className="search">
          <Icon.search />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Suchen" aria-label="Chats durchsuchen" />
        </label>
      </header>
      <div className="list-scroll">
        {!query && (
          <div className="lobby" aria-label="Lobby">
            <span className="lobby-card me">
              <span className="lobby-avatar">
                <Avatar id={data.name} name={data.name} size={56} />
                <i className="lobby-badge"><Icon.plus /></i>
              </span>
              <span className="lobby-name">Du</span>
              <span className="lobby-text">Aktivität setzen</span>
            </span>
            {data.chats.slice(0, 4).map((c) => (
              <button key={c.id} className="lobby-card" onClick={() => onOpen(c.id)}>
                <span className="lobby-avatar"><Avatar id={c.id + c.name} name={c.name} size={56} /></span>
                <span className="lobby-name">{c.name.split(' ')[0]}</span>
                <span className="lobby-text"> </span>
              </button>
            ))}
          </div>
        )}
        {chats.length === 0 ? (
          <div className="list-empty"><p>Kein Chat gefunden.</p></div>
        ) : (
          chats.map((c) => {
            const last = c.messages[c.messages.length - 1];
            return (
              <button key={c.id} className={`chat-row ${openId === c.id ? 'active' : ''}`} onClick={() => onOpen(c.id)}>
                <Avatar id={c.id + c.name} name={c.name} size={52} />
                <span className="chat-row-main">
                  <span className="chat-row-top">
                    <span className="chat-row-name">{c.name}</span>
                    {last && <span className="chat-row-time">{listTime(last.at)}</span>}
                  </span>
                  <span className="chat-row-bottom">
                    <span className="chat-row-preview">{last?.text ?? ''}</span>
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
      {adding && <NewDecoyChat onClose={() => setAdding(false)} onAdd={(n) => { setAdding(false); onAdd(n); }} />}
    </div>
  );
}

function NewDecoyChat({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string) => void }) {
  const [name, setName] = useState('');
  return (
    <Sheet title="Neuer Chat" onClose={onClose}>
      <label className="search">
        <Icon.search />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name oder Benutzername" autoFocus />
      </label>
      <div className="group">
        {name.trim() && (
          <button className="person-row" onClick={() => onAdd(name.trim())}>
            <Avatar id={name} name={name} size={44} />
            <span className="row-text"><span className="row-title">{name.trim()}</span></span>
          </button>
        )}
        {!name.trim() && <p className="hint">Gib den Namen einer Person ein, die schon Mitglied ist.</p>}
      </div>
    </Sheet>
  );
}

function DecoyChatView({ chat, onBack, onSend }: { chat: DecoyChat; onBack: () => void; onSend: (text: string) => void }) {
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.messages.length, chat.id]);

  let lastDay = '';
  return (
    <div className="chat">
      <header className="chat-head glass">
        <button className="round-btn back" onClick={onBack} aria-label="Zurück"><Icon.back /></button>
        <button className="chat-head-main">
          <Avatar id={chat.id + chat.name} name={chat.name} size={38} />
          <span className="chat-head-text"><span className="chat-head-name">{chat.name}</span></span>
        </button>
      </header>
      <div className="messages" ref={scroller}>
        {chat.messages.map((m, i) => {
          const day = dayLabel(m.at);
          const head = day !== lastDay;
          lastDay = day;
          const prev = chat.messages[i - 1];
          const next = chat.messages[i + 1];
          return (
            <div key={i}>
              {head && <div className="day">{day}</div>}
              <div className={`msg ${m.mine ? 'mine' : 'theirs'} ${!prev || prev.mine !== m.mine || head ? 'first' : ''} ${!next || next.mine !== m.mine ? 'last' : ''}`}>
                <div className="msg-col">
                  <div className="bubble">
                    <span className="text">{m.text}</span>
                    <span className="meta"><span>{clock(m.at)}</span></span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <footer className="composer glass">
        <div className="composer-row">
          <button className="round-btn" aria-label="Datei anhängen"><Icon.plus /></button>
          <textarea
            rows={1}
            value={text}
            placeholder="Nachricht"
            aria-label="Nachricht"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (text.trim()) {
                  onSend(text.trim());
                  setText('');
                }
              }
            }}
          />
          {text.trim() ? (
            <button className="round-btn send" aria-label="Senden" onClick={() => { onSend(text.trim()); setText(''); }}><Icon.send /></button>
          ) : (
            <button className="round-btn" aria-label="Sprachnachricht aufnehmen"><Icon.mic /></button>
          )}
        </div>
      </footer>
    </div>
  );
}

/** Enough settings to look lived-in. The switches are for show and stay local. */
function DecoySettings({ name }: { name: string }) {
  const [online, setOnline] = useState(true);
  const [receipts, setReceipts] = useState(true);
  useEffect(() => void 0, []);
  return (
    <div className="list-view">
      <header className="list-head glass"><div className="list-head-row"><h1>Einstellungen</h1></div></header>
      <div className="list-scroll settings">
        <div className="profile-head">
          <span className="avatar-edit"><Avatar id={name} name={name} size={104} /></span>
          <h3>{name}</h3>
        </div>
        <h4 className="group-title">Privatsphäre</h4>
        <div className="group">
          <Row title="Online-Status zeigen" right={<Toggle on={online} onChange={setOnline} label="Online-Status zeigen" />} />
          <Row title="Lesebestätigungen" right={<Toggle on={receipts} onChange={setReceipts} label="Lesebestätigungen" />} />
        </div>
        <h4 className="group-title">Schutz auf diesem Gerät</h4>
        <div className="group">
          <Row title="App-Sperre" detail="Aktiv. Ohne Code ist auf diesem Gerät nichts lesbar." />
          <Row title="Jetzt sperren" onClick={lockNow} />
        </div>
        <p className="version">Version 0.2 · Prototyp</p>
      </div>
    </div>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)}><i /></button>
  );
}
