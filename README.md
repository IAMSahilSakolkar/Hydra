# Hydra
1. `npm install`
2. Copy `.env.example` to `.env.local` and paste your keys.
3. `npm run dev`, then open http://localhost:3000

- `GEMINI_API_KEY` (https://aistudio.google.com/apikey): answers and voice.
- `TAVILY_API_KEY` (https://app.tavily.com, optional): web search.
- On Vercel, add the same variables under Settings > Environment Variables, then redeploy.
- The API routes have no login or rate limit. Protect the site before sharing it.
