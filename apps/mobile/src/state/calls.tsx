import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { PermissionsAndroid, Platform, Vibration } from 'react-native';
import type { DmRole } from '@eldercare/shared';
import { useDm } from './dm';
import { useMobile } from './AppProvider';
import { CALL_PAGE } from '../lib/callPage';
import { IceCandidate, callsSupported, PeerConnection, SessionDescription, flipCamera as flipLocalCamera, getMedia } from '../lib/webrtc';

declare const process: { env: Record<string, string | undefined> };

export type CallPhase = 'idle' | 'calling' | 'incoming' | 'connecting' | 'active';
export interface CallPeer { id: string; name: string; role: DmRole }

interface CallValue {
  phase: CallPhase;
  peer: CallPeer | null;
  video: boolean;
  muted: boolean;
  cameraOff: boolean;
  localStream: any;
  remoteStream: any;
  /** Seconds since the call connected. */
  seconds: number;
  /** A short plain-language line about how the last call ended, or why one could not start. */
  notice: string;
  clearNotice: () => void;
  startCall: (peer: CallPeer, video: boolean) => Promise<void>;
  answer: () => Promise<void>;
  decline: () => void;
  hangUp: () => void;
  toggleMute: () => void;
  toggleCamera: () => void;
  flipCamera: () => void;
  /** 'native' = react-native-webrtc or the browser. 'webview' = Expo Go, where the call runs inside a WebView page. */
  engine: 'native' | 'webview';
  web: { html: string; setRef: (ref: any) => void; onMessage: (raw: string) => void };
}

const CallContext = createContext<CallValue | null>(null);

/** STUN finds a path between two phones; a TURN relay (set EXPO_PUBLIC_TURN_*) is needed on strict networks. */
function iceServers() {
  const servers: any[] = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
  const url = process.env.EXPO_PUBLIC_TURN_URL;
  if (url) servers.push({ urls: url, username: process.env.EXPO_PUBLIC_TURN_USER, credential: process.env.EXPO_PUBLIC_TURN_PASSWORD });
  return servers;
}

const newCallId = () => `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const ENDED_TEXT: Record<string, string> = {
  declined: 'declined the call.',
  missed: 'did not answer.',
  canceled: 'canceled the call.',
  ended: 'ended the call.',
  dropped: 'lost the connection.',
};
const BLOCKED_TEXT: Record<string, string> = {
  offline: 'is offline right now. Send a message instead, or try again later.',
  busy: 'is on another call. Try again in a few minutes.',
  'busy-self': 'You are already on a call.',
  'not-allowed': 'cannot be called. They are not on your care team.',
  invalid: 'could not be reached. Try again.',
};

/** Two-person voice and video calls over WebRTC. The /dm socket carries the ringing and the connection handshake. */
export function CallProvider({ children }: { children: ReactNode }) {
  const { user } = useMobile();
  const { subscribe, emit } = useDm();
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [peer, setPeer] = useState<CallPeer | null>(null);
  const [video, setVideo] = useState(false);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [localStream, setLocal] = useState<any>(null);
  const [remoteStream, setRemote] = useState<any>(null);
  const [seconds, setSeconds] = useState(0);
  const [notice, setNotice] = useState('');

  const callId = useRef('');
  const phaseRef = useRef<CallPhase>('idle');
  const peerRef = useRef<CallPeer | null>(null);
  const pc = useRef<any>(null);
  const local = useRef<any>(null);
  const pendingIce = useRef<any[]>([]);
  const hasRemoteDescription = useRef(false);
  // Expo Go has no native WebRTC module, so a WebView runs the call there.
  const engine: 'native' | 'webview' = Platform.OS !== 'web' && !callsSupported ? 'webview' : 'native';
  const webRef = useRef<any>(null);
  const webReady = useRef(false);
  const webQueue = useRef<string[]>([]);
  const toPage = useCallback((message: Record<string, unknown>) => {
    const raw = JSON.stringify(message);
    if (webReady.current && webRef.current) webRef.current.postMessage(raw);
    else webQueue.current.push(raw);
  }, []);

  const setPhaseBoth = (next: CallPhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

  /** Releases the camera, microphone and connection, and returns to idle. */
  const cleanup = useCallback((message = '') => {
    try { pc.current?.close(); } catch { /* already closed */ }
    pc.current = null;
    local.current?.getTracks?.().forEach((track: any) => track.stop());
    local.current = null;
    pendingIce.current = [];
    hasRemoteDescription.current = false;
    webReady.current = false;
    webQueue.current = [];
    callId.current = '';
    peerRef.current = null;
    Vibration.cancel();
    setLocal(null);
    setRemote(null);
    setPeer(null);
    setMuted(false);
    setCameraOff(false);
    setSeconds(0);
    setPhaseBoth('idle');
    if (message) setNotice(message);
  }, []);

  const ended = useCallback((reason: string) => {
    const name = peerRef.current?.name.split(' ')[0] ?? 'They';
    cleanup(phaseRef.current === 'incoming' ? (reason === 'answered-elsewhere' ? '' : `Missed call from ${name}.`) : `${name} ${ENDED_TEXT[reason] ?? 'ended the call.'}`);
  }, [cleanup]);

  const makeConnection = useCallback(() => {
    const connection = new PeerConnection({ iceServers: iceServers() });
    connection.onicecandidate = (event: any) => {
      if (event.candidate) emit('call:signal', { callId: callId.current, data: { candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate } });
    };
    connection.ontrack = (event: any) => {
      const stream = event.streams?.[0];
      if (stream) setRemote(stream);
    };
    connection.onconnectionstatechange = () => {
      const state = connection.connectionState;
      if (state === 'connected') setPhaseBoth('active');
      if (state === 'failed') {
        emit('call:end', { callId: callId.current });
        cleanup('The call could not connect. Check both phones have internet and try again.');
      }
    };
    local.current?.getTracks().forEach((track: any) => connection.addTrack(track, local.current));
    pc.current = connection;
    return connection;
  }, [emit, cleanup]);

  const flushIce = async () => {
    const queued = pendingIce.current;
    pendingIce.current = [];
    for (const candidate of queued) await pc.current?.addIceCandidate(new IceCandidate(candidate)).catch(() => undefined);
  };

  const openMedia = async (withVideo: boolean): Promise<boolean> => {
    if (engine === 'webview') {
      // The page opens the devices itself; on Android the app must hold the permissions first.
      if (Platform.OS === 'android') {
        const wanted = [PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, ...(withVideo ? [PermissionsAndroid.PERMISSIONS.CAMERA] : [])];
        const result = await PermissionsAndroid.requestMultiple(wanted).catch(() => ({} as Record<string, string>));
        if (wanted.some((name) => result[name] !== PermissionsAndroid.RESULTS.GRANTED)) {
          setNotice('Allow the microphone (and camera for video) for this app in your phone settings to make calls.');
          return false;
        }
      }
      return true;
    }
    try {
      const stream = await getMedia(withVideo);
      local.current = stream;
      setLocal(stream);
      return true;
    } catch (error) {
      const denied = error instanceof Error && /denied|permission|notallowed/i.test(`${error.name} ${error.message}`);
      setNotice(denied ? 'Allow the microphone (and camera for video) in your settings to make calls.' : error instanceof Error && error.message ? error.message : 'Could not start the microphone or camera.');
      return false;
    }
  };

  const startCall = useCallback(async (target: CallPeer, withVideo: boolean) => {
    if (phaseRef.current !== 'idle') return;
    setNotice('');
    const first = target.name.split(' ')[0];
    peerRef.current = target;
    setPeer(target);
    setVideo(withVideo);
    setCameraOff(false);
    setPhaseBoth('calling');
    if (!(await openMedia(withVideo))) return cleanup();
    callId.current = newCallId();
    const id = callId.current;
    const sent = emit('call:invite', { to: target.id, callId: id, video: withVideo }, (result: { ok: boolean; reason?: string }) => {
      if (callId.current !== id) return;
      if (result?.ok) return;
      const reason = result?.reason ?? 'invalid';
      cleanup(reason === 'busy-self' ? BLOCKED_TEXT[reason]! : `${first} ${BLOCKED_TEXT[reason] ?? BLOCKED_TEXT.invalid}`);
    });
    if (!sent) cleanup('You are offline. Reconnect to the internet and try again.');
  }, [emit, cleanup]);

  const answer = useCallback(async () => {
    if (phaseRef.current !== 'incoming') return;
    setPhaseBoth('connecting');
    Vibration.cancel();
    if (!(await openMedia(video))) {
      emit('call:decline', { callId: callId.current });
      return cleanup();
    }
    if (engine === 'webview') toPage({ cmd: 'start', caller: false, video, ice: iceServers() });
    else makeConnection();
    emit('call:accept', { callId: callId.current });
  }, [video, emit, cleanup, makeConnection, engine, toPage]);

  const decline = useCallback(() => {
    emit('call:decline', { callId: callId.current });
    cleanup();
  }, [emit, cleanup]);

  const hangUp = useCallback(() => {
    emit('call:end', { callId: callId.current });
    cleanup();
  }, [emit, cleanup]);

  useEffect(() => {
    if (!user?.id) return;
    return subscribe(async (event, payload) => {
      if (event === 'call:incoming') {
        if (phaseRef.current !== 'idle') return; // The server already refuses a second call; this guards a stale event.
        callId.current = payload.callId;
        peerRef.current = payload.from;
        setPeer(payload.from);
        setVideo(Boolean(payload.video));
        setNotice('');
        setPhaseBoth('incoming');
        if (Platform.OS !== 'web') Vibration.vibrate([0, 700, 900], true);
        return;
      }
      if (payload?.callId !== callId.current) return;
      if (event === 'call:accepted') {
        // The other person picked up: build the connection and send the offer.
        setPhaseBoth('connecting');
        if (engine === 'webview') return toPage({ cmd: 'start', caller: true, video, ice: iceServers() });
        const connection = makeConnection();
        const offer = await connection.createOffer({});
        await connection.setLocalDescription(offer);
        emit('call:signal', { callId: callId.current, data: { sdp: connection.localDescription } });
      } else if (event === 'call:signal') {
        const data = payload.data ?? {};
        if (engine === 'webview') return toPage({ cmd: 'signal', data });
        const connection = pc.current;
        if (data.sdp && connection) {
          await connection.setRemoteDescription(new SessionDescription(data.sdp));
          hasRemoteDescription.current = true;
          await flushIce();
          if (data.sdp.type === 'offer') {
            const reply = await connection.createAnswer();
            await connection.setLocalDescription(reply);
            emit('call:signal', { callId: callId.current, data: { sdp: connection.localDescription } });
          }
        } else if (data.candidate) {
          if (connection && hasRemoteDescription.current) await connection.addIceCandidate(new IceCandidate(data.candidate)).catch(() => undefined);
          else pendingIce.current.push(data.candidate);
        }
      } else if (event === 'call:ended') {
        ended(payload.reason);
      }
    });
  }, [user?.id, subscribe, emit, makeConnection, ended, engine, toPage, video]);

  // Signing out mid-call must release the camera and microphone.
  useEffect(() => {
    if (!user?.id && phaseRef.current !== 'idle') cleanup();
  }, [user?.id, cleanup]);

  useEffect(() => {
    if (phase !== 'active') return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [phase]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((track: any) => { track.enabled = !next; });
    if (engine === 'webview') toPage({ cmd: 'audio', on: !next });
    setMuted(next);
  }, [muted, engine, toPage]);
  const toggleCamera = useCallback(() => {
    const next = !cameraOff;
    local.current?.getVideoTracks().forEach((track: any) => { track.enabled = !next; });
    if (engine === 'webview') toPage({ cmd: 'video', on: !next });
    setCameraOff(next);
  }, [cameraOff, engine, toPage]);
  const flipCamera = useCallback(() => flipLocalCamera(local.current), []);
  const web = useMemo(() => ({
    html: CALL_PAGE,
    setRef: (ref: any) => { webRef.current = ref; },
    onMessage: (raw: string) => {
      let message: any;
      try { message = JSON.parse(raw); } catch { return; }
      if (message.t === 'ready') {
        webReady.current = true;
        const queued = webQueue.current;
        webQueue.current = [];
        queued.forEach((item) => webRef.current?.postMessage(item));
      } else if (message.t === 'signal') emit('call:signal', { callId: callId.current, data: message.data });
      else if (message.t === 'connected') setPhaseBoth('active');
      else if (message.t === 'failed') {
        emit('call:end', { callId: callId.current });
        cleanup('The call could not connect. Check both phones have internet and try again.');
      } else if (message.t === 'error') {
        emit('call:end', { callId: callId.current });
        cleanup(String(message.message ?? 'Could not start the call.'));
      }
    },
  }), [emit, cleanup]);
  const clearNotice = useCallback(() => setNotice(''), []);

  const value = useMemo<CallValue>(
    () => ({ phase, peer, video, muted, cameraOff, localStream, remoteStream, seconds, notice, clearNotice, startCall, answer, decline, hangUp, toggleMute, toggleCamera, flipCamera, engine, web }),
    [phase, peer, video, muted, cameraOff, localStream, remoteStream, seconds, notice, clearNotice, startCall, answer, decline, hangUp, toggleMute, toggleCamera, flipCamera, engine, web],
  );
  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall(): CallValue {
  const value = useContext(CallContext);
  if (!value) throw new Error('useCall must be used inside CallProvider');
  return value;
}
