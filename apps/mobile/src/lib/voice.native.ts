import { useCallback, useState } from 'react';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder } from 'expo-audio';

export interface VoiceResult { text?: string; audio?: { mime: string; data: string }; error?: string }

const toBase64 = async (uri: string): Promise<string> => {
  const blob = await (await fetch(uri)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onloadend = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(blob);
  });
};

/** Phone: records the voice and sends the audio to Gemini, which hears it and writes the list. Works in Expo Go. */
export function useVoiceInput() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [listening, setListening] = useState(false);

  const start = useCallback(async (): Promise<string | null> => {
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) return 'Allow the microphone in your phone settings to speak your list.';
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setListening(true);
      return null;
    } catch {
      return 'Could not start the microphone. Type your list instead.';
    }
  }, [recorder]);

  const stop = useCallback(async (): Promise<VoiceResult> => {
    try {
      await recorder.stop();
      setListening(false);
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      const uri = recorder.uri;
      if (!uri) return { error: 'Nothing was recorded. Try again.' };
      return { audio: { mime: 'audio/mp4', data: await toBase64(uri) } };
    } catch {
      setListening(false);
      return { error: 'Could not read the recording. Try again or type your list.' };
    }
  }, [recorder]);

  return { supported: true, listening, partial: '', start, stop };
}
