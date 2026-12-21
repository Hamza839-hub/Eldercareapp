import { useCallback, useRef, useState } from 'react';

export interface VoiceResult { text?: string; audio?: { mime: string; data: string }; error?: string }

/**
 * Web: the browser's own speech recognition turns speech into text (Chrome, Edge, Safari).
 * Phones use lib/voice.native.ts, which records audio and lets Gemini transcribe it.
 */
export function useVoiceInput() {
  const g = globalThis as any;
  const Recognition = g.SpeechRecognition ?? g.webkitSpeechRecognition;
  const supported = Boolean(Recognition);
  const [listening, setListening] = useState(false);
  const [partial, setPartial] = useState('');
  const recognition = useRef<any>(null);
  const finalText = useRef('');
  const finish = useRef<((result: VoiceResult) => void) | null>(null);

  const start = useCallback(async (): Promise<string | null> => {
    if (!Recognition) return 'Speaking is not available in this browser. Type your list instead.';
    finalText.current = '';
    setPartial('');
    const next = new Recognition();
    next.lang = g.navigator?.language || 'en-US';
    next.interimResults = true;
    next.continuous = true;
    next.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0].transcript as string;
        if (event.results[i].isFinal) finalText.current += `${piece} `;
        else interim += piece;
      }
      setPartial(`${finalText.current}${interim}`.trim());
    };
    next.onerror = (event: any) => {
      const denied = event?.error === 'not-allowed' || event?.error === 'service-not-allowed';
      finish.current?.({ error: denied ? 'Allow the microphone to speak your list.' : undefined });
      finish.current = null;
    };
    next.onend = () => {
      setListening(false);
      finish.current?.({ text: finalText.current.trim() });
      finish.current = null;
    };
    recognition.current = next;
    try {
      next.start();
      setListening(true);
      return null;
    } catch {
      return 'Could not start the microphone.';
    }
  }, [Recognition, g.navigator?.language]);

  const stop = useCallback((): Promise<VoiceResult> => new Promise((resolve) => {
    if (!recognition.current) return resolve({ text: finalText.current.trim() });
    finish.current = resolve;
    try { recognition.current.stop(); } catch { resolve({ text: finalText.current.trim() }); }
  }), []);

  return { supported, listening, partial, start, stop };
}
