// Voice and video calls between two people.
//
// The call is set up through the chat (those messages are end-to-end encrypted
// like every other one), then sound and picture flow directly between the two
// devices, encrypted by the browser. If the server offers a relay and the
// setting says so, everything goes through that relay instead, so neither side
// learns the other's IP address.
import { ClientEvent, type MatrixClient } from 'matrix-js-sdk';
import { CallDirection, CallErrorCode, CallEvent, CallParty, CallState, CallType, type MatrixCall } from 'matrix-js-sdk/lib/webrtc/call';
import { CallEventHandlerEvent } from 'matrix-js-sdk/lib/webrtc/callEventHandler';
import { app, bump, dmPartner, notifyCall } from './mx';
import { updateVault, vault, type CallEntry } from './vault';

let active: MatrixCall | null = null;
let wantVideo = false;
let since = 0;
let clearTimer = 0;

export function callsSupported(): boolean {
  return typeof RTCPeerConnection !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

function phaseOf(call: MatrixCall): 'outgoing' | 'incoming' | 'connecting' | 'connected' | 'ended' {
  switch (call.state) {
    case CallState.Connected:
      return 'connected';
    case CallState.Ended:
      return 'ended';
    case CallState.Ringing:
      return 'incoming';
    case CallState.Connecting:
    case CallState.CreateAnswer:
      return 'connecting';
    default:
      return call.direction === CallDirection.Inbound ? 'connecting' : 'outgoing';
  }
}

function sync(): void {
  const call = active;
  if (!call) return;
  const phase = phaseOf(call);
  if (phase === 'connected' && !since) since = Date.now();
  if (phase !== 'incoming' && phase !== 'outgoing') tone(null);
  app.call = {
    roomId: call.roomId,
    video: call.direction === CallDirection.Inbound ? call.type === CallType.Video : wantVideo,
    phase,
    since,
    muted: call.isMicrophoneMuted(),
    cameraOff: call.isLocalVideoMuted(),
    local: call.localUsermediaStream,
    remote: call.remoteUsermediaStream,
    note: app.call?.note,
  };
  bump();
}

// ---- the list of calls ---------------------------------------------------------
// Kept only on this device, locked with everything else. The server sees that two
// people exchange messages, not that it was a call; this list stays out of its reach.

export const callLog = (): CallEntry[] => vault().calls ?? [];
export const missedCalls = (): number => callLog().filter((c) => c.missed && c.at > (vault().callsSeen ?? 0)).length;
export function markCallsSeen(): void {
  if (missedCalls() > 0) void updateVault({ callsSeen: Date.now() }).then(bump, () => {});
}
export async function clearCallLog(): Promise<void> {
  await updateVault({ calls: [], callsSeen: Date.now() });
  bump();
}
function logCall(call: MatrixCall, video: boolean, declined: boolean): void {
  const out = call.direction === CallDirection.Outbound;
  // After a restart the last call can pass by once more; it is already in the list.
  if (callLog().some((c) => c.id === call.callId)) return;
  const entry: CallEntry = { roomId: call.roomId, video, out, at: Date.now(), secs: since ? Math.round((Date.now() - since) / 1000) : 0, missed: !out && !since && !declined, id: call.callId };
  void updateVault({ calls: [entry, ...callLog()].slice(0, 100) }).then(bump, () => {});
}
let declined = false;

function finish(note: string): void {
  tone(null);
  const call = active;
  active = null;
  if (call) logCall(call, app.call?.video ?? false, declined || call.hangupReason === CallErrorCode.AnsweredElsewhere);
  declined = false;
  if (!app.call) return;
  app.call = { ...app.call, phase: 'ended', local: undefined, remote: undefined, note };
  bump();
  clearTimeout(clearTimer);
  clearTimer = window.setTimeout(() => {
    if (active === null) app.call = null;
    bump();
  }, 1400);
  void call;
}

function reasonText(call: MatrixCall, connected: boolean): string {
  if (connected) return 'Anruf beendet';
  switch (call.hangupReason) {
    case CallErrorCode.InviteTimeout:
      return 'Keine Antwort';
    case CallErrorCode.UserBusy:
      return 'Besetzt';
    case CallErrorCode.NoUserMedia:
      return 'Kein Zugriff auf Mikrofon oder Kamera';
    case CallErrorCode.IceFailed:
      return 'Keine Verbindung möglich';
    case CallErrorCode.AnsweredElsewhere:
      return 'Auf einem anderen Gerät angenommen';
    case CallErrorCode.UserHangup:
      return call.hangupParty === CallParty.Remote && call.direction === CallDirection.Outbound ? 'Abgelehnt' : 'Anruf beendet';
    default:
      return 'Anruf beendet';
  }
}

function attach(call: MatrixCall): void {
  active = call;
  since = 0;
  clearTimeout(clearTimer);
  call.on(CallEvent.State, () => active === call && sync());
  call.on(CallEvent.FeedsChanged, () => active === call && sync());
  call.on(CallEvent.Hangup, () => active === call && finish(reasonText(call, since > 0)));
  call.on(CallEvent.Error, (e) => {
    if (active !== call) return;
    console.warn('call failed', e);
    finish(e?.code === CallErrorCode.NoUserMedia ? 'Kein Zugriff auf Mikrofon oder Kamera' : 'Anruf fehlgeschlagen');
  });
}

/**
 * Through the relay only, when there is one and the setting asks for it. Kept
 * up to date at all times, because an incoming call takes the value the moment
 * it arrives.
 */
export function refreshCallRelay(): void {
  const client = app.client;
  if (client) client.forceTURN = vault().hideCallIp !== false && client.getTurnServers().length > 0;
}

export async function startCall(roomId: string, video: boolean): Promise<void> {
  const client = app.client;
  if (!client || active || app.call) return;
  const failed = (note: string): void => {
    app.call = { roomId, video, phase: 'ended', since: 0, muted: false, cameraOff: false, note };
    bump();
    clearTimer = window.setTimeout(() => ((app.call = null), bump()), 2200);
  };
  if (!callsSupported()) return failed('Dieser Browser kann keine Anrufe.');
  refreshCallRelay();
  const call = client.createCall(roomId);
  if (!call) return failed('Dieser Browser kann keine Anrufe.');
  wantVideo = video;
  attach(call);
  app.call = { roomId, video, phase: 'outgoing', since: 0, muted: false, cameraOff: false };
  bump();
  tone('ringback');
  try {
    await (video ? call.placeVideoCall() : call.placeVoiceCall());
  } catch (e) {
    console.warn('call could not start', e);
    if (active === call) finish('Kein Zugriff auf Mikrofon oder Kamera');
  }
}

export async function answerCall(): Promise<void> {
  const call = active;
  if (!call || call.state !== CallState.Ringing) return;
  tone(null);
  try {
    await call.answer(true, call.type === CallType.Video);
  } catch (e) {
    console.warn('call could not be answered', e);
    if (active === call) finish('Kein Zugriff auf Mikrofon oder Kamera');
  }
}

export function endCall(): void {
  const call = active;
  if (!call) {
    app.call = null;
    bump();
    return;
  }
  if (call.state === CallState.Ringing) {
    declined = true;
    call.reject();
  }
  else call.hangup(CallErrorCode.UserHangup, false);
}

export function setCallMuted(muted: boolean): void {
  void active?.setMicrophoneMuted(muted).then(sync);
}

export function setCallCamera(off: boolean): void {
  void active?.setLocalVideoMuted(off).then(sync);
}

/** Start listening for incoming calls. Called once per sign-in. */
export function installCalls(client: MatrixClient): void {
  refreshCallRelay();
  client.on(ClientEvent.TurnServers, refreshCallRelay);
  client.on(CallEventHandlerEvent.Incoming, (call) => {
    const room = client.getRoom(call.roomId);
    const from = room ? dmPartner(room) : null;
    // One call at a time, only from one-to-one chats, never from blocked people.
    if (active || app.call || !room || !from || client.getIgnoredUsers().includes(from)) {
      call.reject();
      return;
    }
    attach(call);
    sync();
    tone('ring');
    notifyCall(room.roomId);
  });
}

/** Hang up when the app is closed or locked, so the other side is not left waiting. */
export function dropCall(): void {
  if (active) endCall();
}

// ---- ringing ---------------------------------------------------------------

let audio: AudioContext | null = null;
let toneTimer = 0;

/** A soft ring for incoming calls, a quieter one while waiting for an answer. */
function tone(kind: 'ring' | 'ringback' | null): void {
  clearInterval(toneTimer);
  if (!kind) return;
  const play = (): void => {
    try {
      audio ??= new AudioContext();
      const ctx = audio;
      const beep = (at: number, freq: number): void => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, ctx.currentTime + at);
        gain.gain.linearRampToValueAtTime(kind === 'ring' ? 0.12 : 0.05, ctx.currentTime + at + 0.05);
        gain.gain.linearRampToValueAtTime(0, ctx.currentTime + at + 0.45);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + at);
        osc.stop(ctx.currentTime + at + 0.5);
      };
      beep(0, kind === 'ring' ? 660 : 440);
      beep(0.55, kind === 'ring' ? 880 : 440);
    } catch {
      /* no sound, the screen still shows the call */
    }
  };
  play();
  toneTimer = window.setInterval(play, 3000);
}
