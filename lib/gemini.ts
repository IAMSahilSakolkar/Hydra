// Retries busy models, then tries backups.
export async function gemini(action: string, body: object, signal?: AbortSignal) {
  const models = [...new Set([process.env.GEMINI_MODEL || "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-flash-latest"])];
  let last = new Response("No model available", { status: 503 });
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:${action}`, {
        method: "POST", signal,
        headers: { "x-goog-api-key": process.env.GEMINI_API_KEY!, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return res;
      last = res;
      console.error(model, res.status);
      if (![500, 503].includes(res.status)) break;
      await new Promise(r => setTimeout(r, 800));
    }
    if (![404, 429, 500, 503].includes(last.status)) break;
  }
  return last;
}
