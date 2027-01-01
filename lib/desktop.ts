const URL_ = "http://127.0.0.1:8765";
export async function agent(path: string, body?: object) {
  const res = await fetch(URL_ + path, {
    method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { "x-hydra-token": localStorage.getItem("agent") || "" }, signal: AbortSignal.timeout(8000),
  });
  if (res.status === 403) throw new Error("Pairing code rejected.");
  const data = await res.json();
  if (!res.ok) throw new Error(data.message);
  return data;
}

const ALIASES: Record<string, string> = { "google chrome": "chrome", vscode: "vs code", "visual studio code": "vs code",
  explorer: "file explorer", "downloads folder": "downloads", "download folder": "downloads" };
export function findApp(input: string) {
  const m = input.toLowerCase().replace(/[.!?]+$/, "").match(/^(?:(?:hey|hydra)[, ]+)*(?:(?:can|could) you |please )?(?:open|launch|start)(?: up)? (?:the |my )?(.+?)(?: please)?$/);
  if (!m) return null;
  const name = ALIASES[m[1]] ?? m[1];
  return ["chrome", "vs code", "file explorer", "calculator", "spotify", "notepad", "downloads"].includes(name) ? name : null;
}
export const asksAboutScreen = (q: string) => /\b(on (my|the) screen|my screen|this (error|screen|window))\b/i.test(q);
