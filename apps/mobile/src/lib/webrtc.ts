import { createElement, useEffect, useRef } from 'react';

/** Web build: the browser already provides WebRTC. The native build uses lib/webrtc.native.ts. */
export const callsSupported = typeof RTCPeerConnection !== 'undefined';
export const PeerConnection: any = typeof RTCPeerConnection !== 'undefined' ? RTCPeerConnection : undefined;
export const IceCandidate: any = typeof RTCIceCandidate !== 'undefined' ? RTCIceCandidate : undefined;
export const SessionDescription: any = typeof RTCSessionDescription !== 'undefined' ? RTCSessionDescription : undefined;

export async function getMedia(video: boolean): Promise<any> {
  const devices = (globalThis as any).navigator?.mediaDevices;
  if (!devices?.getUserMedia) throw new Error('This browser cannot use the microphone here. Open the app over https or localhost.');
  return devices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: video ? { facingMode: 'user' } : false });
}

export function flipCamera(_stream: any): void {
  // Browsers pick the camera themselves; the flip button is hidden on web.
}
export const canFlipCamera = false;

/** Plays a MediaStream. Remote video fills its box; the local preview is mirrored and muted. */
export function VideoView({ stream, mirror, muted, style }: { stream: any; mirror?: boolean; muted?: boolean; style?: any }) {
  const ref = useRef<any>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream ?? null;
  }, [stream]);
  return createElement('video', {
    ref,
    autoPlay: true,
    playsInline: true,
    muted: Boolean(muted),
    style: { width: '100%', height: '100%', objectFit: 'cover', transform: mirror ? 'scaleX(-1)' : undefined, ...(style ?? {}) },
  });
}

/** Remote audio for voice calls, where no video element is on screen. */
export function AudioSink({ stream }: { stream: any }) {
  const ref = useRef<any>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream ?? null;
  }, [stream]);
  return createElement('audio', { ref, autoPlay: true });
}
