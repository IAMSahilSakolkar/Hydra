const LINES = ["What's on your mind today?", "Ready when you are.", "Let's build something good.", "Alright, what's the mission?",
  "Your next idea starts here.", "Systems online. What's next?", "What are we solving today?", "Let's get things moving.",
  "Curious about something?", "Where shall we begin?", "Tell me what you're working on.", "A good question is a fine start.",
  "What should we figure out?", "I'm listening.", "Got a bug, or a big idea?", "Pick a thread and we'll pull it.",
  "What's worth knowing today?", "Let's make some progress.", "Start anywhere. We'll sort it out.", "What's the plan?",
  "Something on your list?", "Let's look into it.", "Fresh session, fresh ideas.", "What would you like to explore?"];

export function nextGreeting() {
  const last = localStorage.getItem("greeting");
  const pool = LINES.filter(l => l !== last);
  const line = pool[Math.floor(Math.random() * pool.length)];
  localStorage.setItem("greeting", line);
  return line;
}
