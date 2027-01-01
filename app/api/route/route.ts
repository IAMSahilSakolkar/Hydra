import { gemini } from "@/lib/gemini";
export const maxDuration = 30;
// Decides which tool a typed or spoken request needs.
const RULES = `Classify the LAST user message, using earlier turns for context. Return JSON.
tool "image": the user wants a picture created, changed, varied or regenerated. Set "prompt" to a complete standalone image description that includes relevant details from earlier images.
tool "open": the user wants a website opened or searched on that website. Set "site" to a lowercase name such as youtube, github, google, wikipedia or stack overflow, and "query" to the search words if any. Follow-ups such as "now search for X" refer to the last opened site. For official documentation or an unlisted site, use site "google" with a suitable query.
tool "chat": everything else, including questions, news, code and summaries. Also use chat if unsure.`;

export async function POST(req: Request) {
  const chat = Response.json({ tool: "chat" });
  const key = process.env.GEMINI_API_KEY;
  if (!key) return chat;
  const { messages } = await req.json();
  try {
    const res = await gemini("generateContent", {
        systemInstruction: { parts: [{ text: RULES }] },
        contents: [{ parts: [{ text: JSON.stringify(messages.slice(-8).map((m: { role: string; content: string }) => ({ role: m.role, content: m.content.slice(0, 500) }))) }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: { type: "OBJECT", required: ["tool"], properties: { tool: { type: "STRING", enum: ["chat", "open", "image"] }, site: { type: "STRING" }, query: { type: "STRING" }, prompt: { type: "STRING" } } },
        },
      }, AbortSignal.any([req.signal, AbortSignal.timeout(8000)]));
    if (!res.ok) { console.error(await res.text()); return chat; }
    return Response.json(JSON.parse((await res.json()).candidates[0].content.parts[0].text));
  } catch (e) { console.error(e); return chat; }
}
