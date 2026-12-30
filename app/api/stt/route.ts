export const maxDuration = 60;
export async function POST(req: Request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return new Response("Add GEMINI_API_KEY to .env.local, then restart.", { status: 501 });
  const data = Buffer.from(await req.arrayBuffer()).toString("base64");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", signal: req.signal,
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [
      { text: "Transcribe the speech in this audio. Reply with only the words spoken. If there is no speech, reply with nothing." },
      { inlineData: { mimeType: "audio/wav", data } },
    ] }] }),
  });
  if (!res.ok) {
    console.error(await res.text());
    return new Response(res.status === 429 ? "Free limit reached. Try again later." : `Transcription failed (${res.status}).`, { status: 502 });
  }
  const parts = (await res.json()).candidates?.[0]?.content?.parts ?? [];
  return new Response(parts.map((p: { text?: string }) => p.text ?? "").join("").trim());
}
