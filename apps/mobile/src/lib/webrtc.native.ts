import { createElement } from 'react';

/**
 * Phone build. react-native-webrtc is a native module: it exists in a development build but not in Expo Go.
 * It is loaded inside a try so Expo Go still opens the app; calls then explain why they are unavailable.
 */
let webrtc: any = null;
try {
  webrtc = require('react-native-webrtc');
} catch {
  webrtc = null;
}

export const callsSupported = Boolean(webrtc?.RTCPeerConnection);
export const PeerConnection: any = webrtc?.RTCPeerConnection;
export const IceCandidate: any = webrtc?.RTCIceCandidate;
export const SessionDescription: any = webrtc?.RTCSessionDescription;

export async function getMedia(video: boolean): Promise<any> {
  return webrtc.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user' } : false });
}

export function flipCamera(stream: any): void {
  stream?.getVideoTracks?.()[0]?._switchCamera?.();
}
export const canFlipCamera = callsSupported;

export function VideoView({ stream, mirror, style }: { stream: any; mirror?: boolean; muted?: boolean; style?: any }) {
  if (!stream || !webrtc?.RTCView) return null;
  return createElement(webrtc.RTCView, { streamURL: stream.toURL(), objectFit: 'cover', mirror: Boolean(mirror), style: [{ flex: 1 }, style] });
}

/** Native plays remote audio on its own. */
export function AudioSink(_props: { stream: any }) {
  return null;
}
