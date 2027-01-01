"use client";
import { useEffect, useRef, useState } from "react";
import { agent } from "@/lib/desktop";

export default function Desktop({ onWake, onSleep }: { onWake: () => void; onSleep: () => void }) {
  const [label, setLabel] = useState("Desktop agent disconnected");
  const seq = useRef<number | null>(null);
  const handlers = useRef({ onWake, onSleep });
  handlers.current = { onWake, onSleep };

  useEffect(() => {
    if (!localStorage.getItem("agent")) return;
    const timer = setInterval(async () => {
      try {
        const s = await agent("/status");
        setLabel(`Desktop connected · clap ${s.clap === "on" ? "listening" : "off"}${s.active ? " · active" : ""}`);
        if (seq.current !== null && s.seq !== seq.current) s.active ? handlers.current.onWake() : handlers.current.onSleep();
        seq.current = s.seq;
      } catch { setLabel("Desktop agent disconnected"); seq.current = null; }
    }, 700);
    return () => clearInterval(timer);
  }, []);

  return (
    <button onClick={() => {
      const code = prompt("Paste the pairing code shown by the desktop agent");
      if (code) { localStorage.setItem("agent", code.trim()); location.reload(); }
    }}>{label}</button>
  );
}
