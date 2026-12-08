// The call screen: ringing, talking, hanging up. Shown above everything else.
import { useEffect, useRef, useState } from 'react';
import { answerCall, endCall, mx, setCallCamera, setCallMuted } from '../mx';
import type { CallInfo } from '../shared';
import { Avatar, Icon } from './bits';
import { roomAvatar } from './ChatList';

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Plays a stream. Sound and picture come as a live stream, not as a file. */
function Stream({ stream, muted, className }: { stream?: MediaStream; muted?: boolean; className: string }) {
  const el = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (el.current && el.current.srcObject !== (stream ?? null)) el.current.srcObject = stream ?? null;
  }, [stream]);
  return <video ref={el} className={className} autoPlay playsInline muted={muted} />;
}

export function CallScreen({ call }: { call: CallInfo }) {
  const [, tick] = useState(0);
  const room = mx().getRoom(call.roomId);
  const av = room ? roomAvatar(room) : { id: call.roomId, mxc: undefined };
  const name = room?.name ?? '';

  useEffect(() => {
    if (call.phase !== 'connected') return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [call.phase]);

  const status =
    call.phase === 'incoming' ? (call.video ? 'Videoanruf …' : 'Anruf …')
    : call.phase === 'outgoing' ? 'Klingelt …'
    : call.phase === 'connecting' ? 'Verbindet …'
    : call.phase === 'ended' ? call.note ?? 'Anruf beendet'
    : mmss(Date.now() - call.since);
  const live = call.phase === 'connected';
  const picture = call.video && live && Boolean(call.remote);

  return (
    <div className={`call ${picture ? 'with-video' : ''}`} role="dialog" aria-label={call.video ? 'Videoanruf' : 'Anruf'}>
      {/* The remote stream always plays, so a voice call has sound too. */}
      <Stream stream={call.remote} className={picture ? 'call-remote' : 'call-audio'} />
      {call.video && call.local && call.phase !== 'ended' && !call.cameraOff && <Stream stream={call.local} muted className="call-local" />}
      <div className="call-top">
        <span className="call-kind"><Icon.lock /> {call.video ? 'Videoanruf' : 'Sprachanruf'} · verschlüsselt</span>
        {!picture && <Avatar id={av.id} name={name} mxc={av.mxc} size={132} />}
        <h2>{name}</h2>
        <p aria-live="polite">{status}</p>
      </div>
      {call.phase === 'incoming' ? (
        <div className="call-actions">
          <button className="end" onClick={endCall}><i><Icon.hangup /></i><span>Ablehnen</span></button>
          <button className="accept" onClick={() => void answerCall()}><i>{call.video ? <Icon.video /> : <Icon.phone />}</i><span>Annehmen</span></button>
        </div>
      ) : call.phase === 'ended' ? (
        <div className="call-actions" />
      ) : (
        <div className="call-actions">
          <button className={call.muted ? 'on' : ''} aria-pressed={call.muted} onClick={() => setCallMuted(!call.muted)}><i><Icon.mic /></i><span>Stumm</span></button>
          <button className="end" onClick={endCall}><i><Icon.hangup /></i><span>Auflegen</span></button>
          {call.video && <button className={call.cameraOff ? 'on' : ''} aria-pressed={call.cameraOff} onClick={() => setCallCamera(!call.cameraOff)}><i><Icon.video /></i><span>Kamera aus</span></button>}
        </div>
      )}
    </div>
  );
}
