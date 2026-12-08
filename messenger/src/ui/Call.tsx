// The call screen. Calls themselves are not built yet: the real app says so,
// the click-through preview plays one through.
import { useEffect, useState } from 'react';
import { CALLS } from '../mx';
import { Avatar, Icon } from './bits';

type Props = { id: string; name: string; mxc?: string | null; video: boolean; onClose: () => void };

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function CallScreen({ id, name, mxc, video, onClose }: Props) {
  const simulated = CALLS === 'simulated';
  const [seconds, setSeconds] = useState(-3);
  const [muted, setMuted] = useState(false);
  const [loud, setLoud] = useState(video);

  useEffect(() => {
    if (!simulated) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [simulated]);

  const status = !simulated ? 'Anrufe folgen in einer späteren Version.' : seconds < 0 ? 'Klingelt …' : mmss(seconds);
  return (
    <div className="call" role="dialog" aria-label={video ? 'Videoanruf' : 'Anruf'}>
      <div className="call-top">
        <span className="call-kind"><Icon.lock /> {video ? 'Videoanruf' : 'Sprachanruf'} · verschlüsselt</span>
        <Avatar id={id} name={name} mxc={mxc} size={132} />
        <h2>{name}</h2>
        <p aria-live="polite">{status}</p>
      </div>
      {simulated ? (
        <div className="call-actions">
          <button className={muted ? 'on' : ''} aria-pressed={muted} onClick={() => setMuted(!muted)}><i><Icon.mic /></i><span>Stumm</span></button>
          <button className="end" onClick={onClose} aria-label="Auflegen"><i><Icon.hangup /></i><span>Auflegen</span></button>
          <button className={loud ? 'on' : ''} aria-pressed={loud} onClick={() => setLoud(!loud)}><i><Icon.speaker /></i><span>Lautsprecher</span></button>
        </div>
      ) : (
        <div className="call-actions">
          <button className="end" onClick={onClose}><i><Icon.close /></i><span>Schließen</span></button>
        </div>
      )}
    </div>
  );
}
