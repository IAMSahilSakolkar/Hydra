export const maxDuration = 60;
export async function POST(req: Request) {
  const id = process.env.CLOUDFLARE_ACCOUNT_ID, token = process.env.CLOUDFLARE_API_TOKEN;
  if (!id || !token) return new Response("To generate images, add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to .env.local and restart.", { status: 501 });
  const { prompt } = await req.json();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${id}/ai/run/@cf/black-forest-labs/flux-1-schnell`, {
    method: "POST", signal: AbortSignal.any([req.signal, AbortSignal.timeout(50000)]),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ prompt: String(prompt).slice(0, 2048), steps: 4, seed: Math.floor(Math.random() * 1e9) }),
  });
  if (!res.ok) {
    console.error(await res.text());
    return new Response(res.status === 429 ? "Today's free image limit is used up." : `Image generation failed (${res.status}).`, { status: 502 });
  }
  const image = (await res.json()).result?.image;
  return image ? Response.json({ image: `data:image/jpeg;base64,${image}` }) : new Response("No image was returned.", { status: 502 });
}
