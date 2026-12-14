// The calls made and received on this device, and a quick way to ring someone.
import { useEffect } from 'react';
import { app, callLog, callsSupported, chatRooms, clearCallLog, dmPartner, markCallsSeen, mx, startCall, useApp } from '../mx';
import { Avatar, Icon } from './bits';
import { roomAvatar } from './ChatList';
import { openChat } from './App';
import { isLockedChat } from './Extras';

const length = (secs: number): string => (secs >= 3600 ? `${Math.floor(secs / 3600)} Std ${Math.floor((secs % 3600) / 60)} Min` : secs >= 60 ? `${Math.floor(secs / 60)} Min ${secs % 60} Sek` : `${secs} Sek`);

function when(ts: number): string {
  const d = new Date(ts);
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (days === 0) return time;
  if (days === 1) return `Gestern, ${time}`;
  if (days < 7) return `${d.toLocaleDateString('de-DE', { weekday: 'long' })}, ${time}`;
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function Calls() {
  useApp();
  useEffect(() => {
    // Looking at the list is what clears the red number.
    const t = setTimeout(markCallsSeen, 900);
    return () => clearTimeout(t);
  }, []);
  const can = callsSupported();
  const log = callLog().filter((c) => mx().getRoom(c.roomId) && !isLockedChat(c.roomId));
  const people = chatRooms().filter((r) => dmPartner(r) && !isLockedChat(r.roomId));
  const ring = (roomId: string, video: boolean) => void startCall(roomId, video);
  const buttons = (roomId: string, name: string) => (
    <span className="call-buttons">
      <button className="round-btn" disabled={!can || Boolean(app.call)} aria-label={`${name} anrufen`} onClick={() => ring(roomId, false)}><Icon.phone /></button>
      <button className="round-btn" disabled={!can || Boolean(app.call)} aria-label={`${name} per Video anrufen`} onClick={() => ring(roomId, true)}><Icon.video /></button>
    </span>
  );

  return (
    <div className="list-view calls-view">
      <header className="list-head glass">
        <div className="list-head-row">
          <h1>Anrufe</h1>
          {log.length > 0 && <button className="text-btn" onClick={() => void clearCallLog()}>Liste leeren</button>}
        </div>
      </header>
      <div className="list-scroll settings">
        {!can && <p className="hint">Dieser Browser kann keine Anrufe.</p>}
        {log.length > 0 && <h4 className="group-title">Letzte Anrufe</h4>}
        {log.map((c, i) => {
          const room = mx().getRoom(c.roomId)!;
          const av = roomAvatar(room);
          const what = c.missed ? 'Verpasst' : c.out ? (c.secs ? 'Ausgehend' : 'Nicht erreicht') : c.secs ? 'Eingehend' : 'Abgelehnt';
          return (
            <div key={`${c.at}-${i}`} className={`call-row ${c.missed ? 'missed' : ''}`}>
              <button className="call-who" onClick={() => openChat(c.roomId)} aria-label={`Chat mit ${room.name} öffnen`}>
                <Avatar id={av.id} name={room.name} mxc={av.mxc} size={46} />
                <span className="row-text">
                  <span className="row-title">{room.name}</span>
                  <span className="row-detail">
                    <i className={`call-way ${c.out ? 'out' : 'in'}`} aria-hidden="true">{c.out ? '↗' : '↙'}</i>
                    {what}{c.video ? ' · Video' : ''}{c.secs ? ` · ${length(c.secs)}` : ''} · {when(c.at)}
                  </span>
                </span>
              </button>
              {buttons(c.roomId, room.name)}
            </div>
          );
        })}
        <h4 className="group-title">Jemanden anrufen</h4>
        {people.length === 0 && <p className="hint">Sobald du einen Chat mit jemandem hast, kannst du die Person hier anrufen.</p>}
        {people.map((room) => {
          const av = roomAvatar(room);
          return (
            <div key={room.roomId} className="call-row">
              <button className="call-who" onClick={() => openChat(room.roomId)} aria-label={`Chat mit ${room.name} öffnen`}>
                <Avatar id={av.id} name={room.name} mxc={av.mxc} size={46} />
                <span className="row-text"><span className="row-title">{room.name}</span></span>
              </button>
              {buttons(room.roomId, room.name)}
            </div>
          );
        })}
        <p className="hint">Anrufe laufen ganz über Kimbo, verschlüsselt von Gerät zu Gerät, ohne Telefonnummer. Diese Liste liegt nur auf diesem Gerät.</p>
      </div>
    </div>
  );
}
