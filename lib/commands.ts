// Only these destinations can be opened, so speech can never send you to an unknown URL.
const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com", github: "https://github.com", google: "https://www.google.com",
  chatgpt: "https://chatgpt.com", gmail: "https://mail.google.com", linkedin: "https://www.linkedin.com",
  instagram: "https://www.instagram.com", whatsapp: "https://web.whatsapp.com", wikipedia: "https://www.wikipedia.org",
  "stack overflow": "https://stackoverflow.com", vercel: "https://vercel.com", spotify: "https://open.spotify.com",
  "python documentation": "https://docs.python.org/3/", "three.js documentation": "https://threejs.org/docs/",
};

export function findSite(input: string) {
  const t = input.toLowerCase().trim().replace(/[.!?]+$/, "");
  const m = t.match(/^(?:(?:hey|hydra)[, ]+)*(?:(?:can|could|would) you |please )?(?:open(?: up)?|launch|take me to|go to|visit) (.+?)(?: for me)?(?: please)?$/);
  if (!m) return null;
  const name = m[1].replace(/^(?:the )?(?:official )?/, "").replace(/ docs$/, " documentation").replace(/ ?\.com$/, "").replace("git hub", "github").replace("you tube", "youtube");
  return SITES[name] ? { name, url: SITES[name] } : null;
}

const SEARCH: Record<string, string> = {
  youtube: "https://www.youtube.com/results?search_query=", github: "https://github.com/search?q=",
  google: "https://www.google.com/search?q=", wikipedia: "https://en.wikipedia.org/w/index.php?search=",
  "stack overflow": "https://stackoverflow.com/search?q=",
};

// Builds a destination from the router's answer. Unknown sites become a Google search.
export function target(site = "", query = "") {
  const name = site.toLowerCase().trim();
  if (query) {
    if (SEARCH[name]) return { name: `${name} search for "${query}"`, url: SEARCH[name] + encodeURIComponent(query) };
    return { name: `Google search for "${name} ${query}"`, url: SEARCH.google + encodeURIComponent(`${name} ${query}`.trim()) };
  }
  if (SITES[name]) return { name, url: SITES[name] };
  return { name: `Google search for "${name}"`, url: SEARCH.google + encodeURIComponent(name) };
}
