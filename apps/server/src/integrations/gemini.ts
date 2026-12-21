/**
 * Google AI Studio (Gemini) for the chat assistant. Enabled only when GEMINI_API_KEY is set on the server.
 * The key never leaves the server. Every failure returns null so the built-in answers take over.
 */
const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 12;
const recent = new Map<string, number[]>();

export function geminiEnabled(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/** A small per-person limit, so one chat cannot run up the key's quota. */
function allowed(userId: string): boolean {
  const now = Date.now();
  const stamps = (recent.get(userId) ?? []).filter((at) => now - at < WINDOW_MS);
  if (stamps.length >= MAX_PER_WINDOW) {
    recent.set(userId, stamps);
    return false;
  }
  stamps.push(now);
  recent.set(userId, stamps);
  return true;
}

/** Tries the chosen model, then a second one, because a model can be briefly overloaded (503). */
export interface Turn { role: 'user' | 'model'; text: string }

async function callModel(model: string, system: string, turns: Turn[]): Promise<string | null> {
  try {
    const response = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: turns.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
        generationConfig: { temperature: 0.4, maxOutputTokens: 600 },
      }),
      signal: AbortSignal.timeout(7_000),
    });
    if (!response.ok) {
      console.warn(`Gemini (${model}) answered ${response.status}.`);
      return null;
    }
    const json = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
    const text = (json.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? '').join('').trim();
    return text || null;
  } catch (error) {
    console.warn(`Gemini (${model}) failed:`, error instanceof Error ? error.message : '');
    return null;
  }
}

/** One question, or a whole conversation (oldest first, ending with the user's turn). */
export async function askGemini(userId: string, system: string, prompt: string | Turn[]): Promise<string | null> {
  if (!geminiEnabled() || !allowed(userId)) return null;
  const models = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  for (const model of models) {
    const text = await callModel(model, system, typeof prompt === 'string' ? [{ role: 'user', text: prompt }] : prompt);
    if (text) return text;
  }
  return null;
}

export type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

/**
 * Asks Gemini to answer by calling one declared function, and returns the arguments it filled in.
 * Gemini only fills the form: nothing is sent or dispatched from here.
 */
export async function askGeminiFunction(
  userId: string,
  system: string,
  parts: Part[],
  declaration: { name: string; description: string; parameters: Record<string, unknown> },
): Promise<Record<string, any> | null> {
  if (!geminiEnabled() || !allowed(userId)) return null;
  const models = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  for (const model of models) {
    try {
      const response = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts }],
          tools: [{ functionDeclarations: [declaration] }],
          toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [declaration.name] } },
          generationConfig: { temperature: 0.1, maxOutputTokens: 800 },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        console.warn(`Gemini (${model}) answered ${response.status}.`);
        continue;
      }
      const json = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name: string; args?: Record<string, any> } }> } }> };
      const call = (json.candidates?.[0]?.content?.parts ?? []).find((part) => part.functionCall?.name === declaration.name)?.functionCall;
      if (call?.args) return call.args;
    } catch (error) {
      console.warn(`Gemini (${model}) failed:`, error instanceof Error ? error.message : '');
    }
  }
  return null;
}

export interface ToolDeclaration { name: string; description: string; parameters: Record<string, unknown> }
export interface Content { role: 'user' | 'model'; parts: Array<Record<string, any>> }

/**
 * One step of a tool-using conversation. Gemini either answers in text or asks for functions to be run.
 * The model's own content is returned untouched so it can be sent back (Gemini needs its thought signatures).
 */
export async function askGeminiTools(userId: string, system: string, contents: Content[], tools: ToolDeclaration[]): Promise<Content | null> {
  if (!geminiEnabled() || !allowed(userId)) return null;
  const models = [...new Set([process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest'])];
  for (const model of models) {
    try {
      const response = await fetch(`${BASE}/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          tools: [{ functionDeclarations: tools }],
          toolConfig: { functionCallingConfig: { mode: 'AUTO' } },
          generationConfig: { temperature: 0.2, maxOutputTokens: 900 },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) {
        console.warn(`Gemini (${model}) answered ${response.status}.`);
        continue;
      }
      const json = (await response.json()) as { candidates?: Array<{ content?: Content }> };
      const content = json.candidates?.[0]?.content;
      if (content?.parts?.length) return { role: 'model', parts: content.parts };
    } catch (error) {
      console.warn(`Gemini (${model}) failed:`, error instanceof Error ? error.message : '');
    }
  }
  return null;
}
