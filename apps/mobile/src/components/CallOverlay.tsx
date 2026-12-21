import { useEffect } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCall } from '../state/calls';
import { Avatar } from './ui';
import { DM_ROLE_LABEL } from './DmBits';
import { AudioSink, VideoView, canFlipCamera } from '../lib/webrtc';

/** Call screens are always dark: high contrast, and the camera picture is the only bright thing. */
const INK = '#0B1220';
const PANEL = '#1B2638';
const WHITE = '#FFFFFF';
const SOFT = '#C7D2E0';
const GREEN = '#17704f';
const RED = '#b0222f';

const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((part) => part[0]!.toUpperCase()).slice(0, 2).join('') || '?';
const clock = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;

/** A repeating soft ring in the browser. Phones use vibration instead (see state/calls.tsx). */
function useWebRing(active: boolean) {
  useEffect(() => {
    if (!active || Platform.OS !== 'web') return;
    const Context = (globalThis as any).AudioContext ?? (globalThis as any).webkitAudioContext;
    if (!Context) return;
    let context: any;
    try { context = new Context(); } catch { return; }
    const beep = () => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.15, context.currentTime + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.9);
      gain.connect(context.destination);
      for (const frequency of [440, 480]) {
        const tone = context.createOscillator();
        tone.frequency.value = frequency;
        tone.connect(gain);
        tone.start();
        tone.stop(context.currentTime + 1);
      }
    };
    void context.resume?.().catch?.(() => undefined);
    beep();
    const timer = setInterval(beep, 3000);
    return () => {
      clearInterval(timer);
      void context.close?.();
    };
  }, [active]);
}

function RoundButton({ icon, label, onPress, fill, size = 72, iconColor = WHITE }: { icon: keyof typeof MaterialIcons.glyphMap; label: string; onPress: () => void; fill: string; size?: number; iconColor?: string }) {
  return (
    <View style={styles.control}>
      <TouchableOpacity style={[styles.round, { width: size, height: size, borderRadius: size / 2, backgroundColor: fill }]} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} activeOpacity={0.75}>
        <MaterialIcons name={icon} size={size * 0.46} color={iconColor} />
      </TouchableOpacity>
      <Text style={styles.controlLabel}>{label}</Text>
    </View>
  );
}

/** Full-screen incoming, calling and in-call views, plus a short notice after a call ends or fails. */
export function CallOverlay() {
  const call = useCall();
  const insets = useSafeAreaInsets();
  const { phase, peer } = call;
  useWebRing(phase === 'incoming' || phase === 'calling');

  useEffect(() => {
    if (!call.notice) return;
    const timer = setTimeout(call.clearNotice, 8000);
    return () => clearTimeout(timer);
  }, [call.notice, call.clearNotice]);

  const notice = call.notice && phase === 'idle' ? (
    <View style={[styles.notice, { top: insets.top + 8 }]} accessibilityRole="alert">
      <Text style={styles.noticeText}>{call.notice}</Text>
      <TouchableOpacity onPress={call.clearNotice} style={styles.noticeClose} accessibilityRole="button" accessibilityLabel="Dismiss">
        <MaterialIcons name="close" size={22} color={WHITE} />
      </TouchableOpacity>
    </View>
  ) : null;

  if (phase === 'idle' || !peer) return notice;

  const first = peer.name.split(' ')[0];
  const inWebView = call.engine === 'webview';
  const showVideo = call.video && phase === 'active' && (inWebView || call.remoteStream);
  const kind = call.video ? 'video call' : 'voice call';
  const status =
    phase === 'incoming' ? `Incoming ${kind}` :
    phase === 'calling' ? `Calling ${first}…` :
    phase === 'connecting' ? 'Connecting…' :
    clock(call.seconds);

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={phase === 'incoming' ? call.decline : call.hangUp}>
      <View style={[styles.fill, { paddingTop: insets.top + 16, paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
        {inWebView ? (
          <WebView
            ref={call.web.setRef}
            style={showVideo ? StyleSheet.absoluteFill : styles.hiddenWeb}
            originWhitelist={['*']}
            source={{ html: call.web.html, baseUrl: 'https://eldercare.app' }}
            onMessage={(event) => call.web.onMessage(event.nativeEvent.data)}
            javaScriptEnabled
            mediaPlaybackRequiresUserAction={false}
            allowsInlineMediaPlayback
            mediaCapturePermissionGrantType="grant"
            allowsFullscreenVideo={false}
            bounces={false}
            scrollEnabled={false}
          />
        ) : showVideo ? <View style={StyleSheet.absoluteFill}><VideoView stream={call.remoteStream} /></View> : null}
        {!call.video && call.remoteStream ? <AudioSink stream={call.remoteStream} /> : null}

        <View style={[styles.top, showVideo && styles.topOnVideo]}>
          {!showVideo ? <Avatar initials={initialsOf(peer.name)} size={140} color="#0F766E" /> : null}
          <Text style={styles.name} numberOfLines={2} accessibilityRole="header">{peer.name}</Text>
          <Text style={styles.role}>{DM_ROLE_LABEL[peer.role]}</Text>
          <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
        </View>

        {call.video && call.localStream && phase !== 'incoming' ? (
          <View style={[styles.pip, { top: insets.top + 12 }]} accessibilityLabel="Your camera">
            {call.cameraOff ? <View style={styles.pipOff}><MaterialIcons name="videocam-off" size={30} color={SOFT} /></View> : <VideoView stream={call.localStream} mirror muted />}
          </View>
        ) : null}

        <View style={styles.spacer} />

        {phase === 'incoming' ? (
          <View style={styles.row}>
            <RoundButton icon="call-end" label="Decline" onPress={call.decline} fill={RED} size={88} />
            <RoundButton icon={call.video ? 'videocam' : 'call'} label="Answer" onPress={() => void call.answer()} fill={GREEN} size={88} />
          </View>
        ) : (
          <View style={styles.row}>
            <RoundButton icon={call.muted ? 'mic-off' : 'mic'} label={call.muted ? 'Unmute' : 'Mute'} onPress={call.toggleMute} fill={call.muted ? WHITE : PANEL} iconColor={call.muted ? INK : WHITE} />
            {call.video ? <RoundButton icon={call.cameraOff ? 'videocam-off' : 'videocam'} label={call.cameraOff ? 'Camera on' : 'Camera off'} onPress={call.toggleCamera} fill={call.cameraOff ? WHITE : PANEL} iconColor={call.cameraOff ? INK : WHITE} /> : null}
            {call.video && canFlipCamera && call.engine === 'native' ? <RoundButton icon="flip-camera-android" label="Flip" onPress={call.flipCamera} fill={PANEL} /> : null}
            <RoundButton icon="call-end" label={phase === 'calling' ? 'Cancel' : 'End call'} onPress={call.hangUp} fill={RED} />
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: INK, paddingHorizontal: 20 },
  top: { alignItems: 'center', gap: 8, marginTop: 40 },
  topOnVideo: { alignSelf: 'flex-start', alignItems: 'flex-start', marginTop: 0, backgroundColor: 'rgba(11,18,32,0.72)', borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14 },
  name: { fontSize: 30, fontWeight: '800', color: WHITE, textAlign: 'center', marginTop: 12 },
  role: { fontSize: 18, color: SOFT },
  status: { fontSize: 22, fontWeight: '700', color: WHITE, marginTop: 4, fontVariant: ['tabular-nums'] },
  spacer: { flex: 1 },
  hiddenWeb: { position: 'absolute', width: 2, height: 2, opacity: 0.01 },
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start', gap: 28, flexWrap: 'wrap' },
  control: { alignItems: 'center', gap: 8, minWidth: 84 },
  round: { alignItems: 'center', justifyContent: 'center' },
  controlLabel: { fontSize: 16, fontWeight: '700', color: WHITE },
  pip: { position: 'absolute', right: 16, width: 112, height: 150, borderRadius: 16, overflow: 'hidden', backgroundColor: PANEL, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
  pipOff: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  notice: { position: 'absolute', left: 12, right: 12, zIndex: 50, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: INK, borderRadius: 14, paddingVertical: 10, paddingLeft: 16, paddingRight: 6, borderWidth: 1, borderColor: '#3A4A63' },
  noticeText: { flex: 1, fontSize: 16, lineHeight: 22, color: WHITE, fontWeight: '600' },
  noticeClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
