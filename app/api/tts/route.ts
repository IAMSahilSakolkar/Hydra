export const maxDuration = 60;
// Gemini returns raw 24 kHz 16-bit mono audio, so add a WAV header for the browser.
function wav(pcm: Buffer) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(48000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Any failure returns 501, so the page falls back to the browser voice.
export async function POST(req: Request) {
  const key = process.env.GEMINI_API_KEY;
  const fallback = () => new Response("Voice unavailable", { status: 501 });
  if (!key) return fallback();
  const { text } = await req.json();
  const model = process.env.GEMINI_TTS_MODEL || "gemini-3.1-flash-tts-preview";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", signal: req.signal,
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: String(text).slice(0, 4000) }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } },
    }),
  });
  if (!res.ok) { console.error(await res.text()); return fallback(); }
  const data = (await res.json()).candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  return data ? new Response(new Uint8Array(wav(Buffer.from(data, "base64"))), { headers: { "content-type": "audio/wav" } }) : fallback();
}
