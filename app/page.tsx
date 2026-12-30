"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import highlight from "rehype-highlight";

const Atom = dynamic(() => import("@/components/Atom"), { ssr: false });
type Msg = { role: "user" | "assistant"; content: string };
type Status = "idle" | "listening" | "thinking" | "speaking";

// Decides when to close the mic, from the loudness (RMS) of each 50 ms slice.
function createEndpointer() {
  let floor = 0.01, loud = 0, quiet = 0, total = 0, heard = false;
  return (rms: number): "wait" | "end" | "nothing" => {
    total += 50;
    floor = rms < floor ? rms : floor + (rms - floor) * 0.005; // background noise
    if (rms > Math.min(0.08, Math.max(0.015, floor * 3))) {
      loud += 50; quiet = 0;
      if (loud >= 150) heard = true; // ignore single clicks and bumps
    } else { loud = 0; quiet += 50; }
    if (heard && quiet >= 1500) return "end";
    if (!heard && total >= 8000) return "nothing";
    return "wait";
  };
}

export default function Home() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const analyser = useRef<AnalyserNode | null>(null);
  const ctx = useRef<AudioContext | null>(null);
  const cleanup = useRef<() => void>(() => {});
  const abort = useRef<AbortController | null>(null);
  const turn = useRef(0);
  const box = useRef<HTMLElement>(null);
  const follow = useRef(true);
  useEffect(() => { if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages]);
  const recorder = useRef<() => void>(() => {});

  function stop() {
    turn.current++;
    abort.current?.abort();
    cleanup.current(); cleanup.current = () => {};
    analyser.current = null;
    window.speechSynthesis?.cancel();
    setStatus("idle");
  }
  useEffect(() => () => { stop(); ctx.current?.close(); ctx.current = null; }, []);

  function audioContext() {
    ctx.current ??= new AudioContext();
    ctx.current.resume();
    return ctx.current;
  }
  function makeAnalyser() {
    const a = audioContext().createAnalyser();
    a.fftSize = 1024; a.smoothingTimeConstant = 0.3;
    return a;
  }

  async function listen() {
    stop(); setError("");
    const id = turn.current;
    try {
      const audio = audioContext(); // start it during the click, or some browsers keep it paused
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (id !== turn.current) return stream.getTracks().forEach(t => t.stop());
      const source = audioContext().createMediaStreamSource(stream);
      const a = makeAnalyser(); source.connect(a); analyser.current = a;
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      let watch: ReturnType<typeof setInterval> | undefined;
      const release = () => { clearInterval(watch); source.disconnect(); stream.getTracks().forEach(t => t.stop()); analyser.current = null; };
      const limit = setTimeout(() => finish(), 60000);
      function finish() { clearTimeout(limit); if (rec.state !== "inactive") rec.stop(); }
      recorder.current = finish;
      rec.ondataavailable = e => chunks.push(e.data);
      rec.onstop = async () => {
        release(); setStatus("thinking");
        abort.current = new AbortController();
        try {
          const res = await fetch("/api/stt", { method: "POST", body: await toWav(new Blob(chunks)), signal: abort.current.signal });
          const text = await res.text();
          if (id !== turn.current) return;
          if (!res.ok) throw new Error(text);
          if (!text) throw new Error("I didn't catch that. Try again.");
          ask(text, true);
        } catch (e) {
          if (id === turn.current) { setError((e as Error).message); setStatus("idle"); }
        }
      };
      cleanup.current = () => { clearTimeout(limit); rec.onstop = null; if (rec.state !== "inactive") rec.stop(); release(); };
      rec.start();
      setStatus("listening");
      const samples = new Float32Array(a.fftSize);
      const check = createEndpointer();
      watch = setInterval(() => {
        if (audio.state !== "running") return; // no readings, so leave it to the Done button
        a.getFloatTimeDomainData(samples);
        const result = check(Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length));
        if (result === "end") finish();
        if (result === "nothing") { stop(); setError("I didn't hear anything. Click Mic to try again."); }
      }, 50);
    } catch { setError("Microphone unavailable or permission denied."); }
  }

  // Convert the recording to 16 kHz mono WAV, a format Gemini accepts
  async function toWav(blob: Blob) {
    const input = await audioContext().decodeAudioData(await blob.arrayBuffer());
    const off = new OfflineAudioContext(1, Math.ceil(input.duration * 16000), 16000);
    const src = off.createBufferSource(); src.buffer = input; src.connect(off.destination); src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const text = (at: number, t: string) => [...t].forEach((c, k) => view.setUint8(at + k, c.charCodeAt(0)));
    text(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); text(8, "WAVEfmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    text(36, "data"); view.setUint32(40, pcm.length * 2, true);
    pcm.forEach((v, k) => view.setInt16(44 + k * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
    return new Blob([view], { type: "audio/wav" });
  }

  async function speak(text: string, id: number) {
    // Speak only the start of the answer, never the source list
    const body = text.split("**Sources**")[0].replace(/```[\s\S]*?```/g, " Code is shown on screen. ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+|\[\d+\]/g, "").replace(/[*#`>|_]/g, "").trim();
    const clean = (body.match(/[^.!?\n]+([.!?]+(?=\s|$)|\n|$)/g) ?? [body]).map(x => x.trim()).filter(Boolean).slice(0, 3).join(" ").slice(0, 500);
    if (!clean) return setStatus("idle");
    const res = await fetch("/api/tts", { method: "POST", body: JSON.stringify({ text: clean }), signal: abort.current?.signal });
    if (id !== turn.current) return;
    if (res.ok) {
      const data = await audioContext().decodeAudioData(await res.arrayBuffer());
      if (id !== turn.current) return;
      const source = audioContext().createBufferSource(); source.buffer = data;
      const a = makeAnalyser(); source.connect(a); a.connect(audioContext().destination);
      analyser.current = a;
      source.onended = () => id === turn.current && stop();
      cleanup.current = () => { source.onended = null; source.stop(); a.disconnect(); };
      source.start();
    } else if (res.status === 501 && window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(clean);
      u.onend = u.onerror = () => { if (id === turn.current) setStatus("idle"); };
      window.speechSynthesis.speak(u);
    } else throw new Error("Voice output failed.");
    setStatus("speaking");
  }

  async function ask(question: string, spoken = false) {
    const q = question.trim();
    if (!q) return;
    follow.current = true;
    stop(); setError(""); setInput(""); setStatus("thinking");
    if (spoken && !muted) audioContext();
    const id = turn.current;
    const history: Msg[] = [...messages.filter(m => m.content), { role: "user", content: q }];
    setMessages([...history, { role: "assistant", content: "" }]);
    abort.current = new AbortController();
    let text = "";
    try {
      const res = await fetch("/api/chat", { method: "POST", body: JSON.stringify({ messages: history.slice(-20) }), signal: abort.current.signal });
      if (!res.ok || !res.body) throw new Error((await res.text()) || "Request failed.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done || id !== turn.current) break;
        text += value;
        setMessages([...history, { role: "assistant", content: text }]);
      }
      if (id !== turn.current) return;
      if (spoken && !muted && text) await speak(text, id); else setStatus("idle");
    } catch (e) {
      if (id !== turn.current) return;
      setError((e as Error).message); setStatus("idle");
      // Nothing came back: put the message back in the box so it isn't lost
      if (!text) { setMessages(messages); setInput(draft => draft || q); }
    }
  }

  return (
    <main className="relative h-dvh">
      <div className="absolute inset-0"><Atom audio={analyser} thinking={status === "thinking"} /></div>
      <header className="absolute top-0 flex w-full justify-between p-5 text-sm text-neutral-400">
        <span className="tracking-[0.4em] text-white">HYDRA</span>
        <span role="status">● {status}</span>
      </header>
      {messages.length > 0 && (
        <motion.section ref={box} onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-x-0 bottom-24 mx-auto max-h-[42dvh] max-w-2xl overflow-y-auto px-5 [scrollbar-width:none] [text-shadow:0_0_6px_#000,0_0_3px_#000]">
          {messages.map((m, i) => m.role === "user"
            ? <p key={i} className="mt-4 whitespace-pre-wrap text-neutral-500">{m.content}</p>
            : <div key={i} className="answer"><Markdown remarkPlugins={[gfm]} rehypePlugins={[highlight]}>{m.content}</Markdown></div>)}
        </motion.section>
      )}
      <div className="absolute inset-x-0 bottom-5 mx-auto max-w-2xl px-5">
        {error && <p role="alert" className="mb-2 text-sm text-red-400">{error}</p>}
        <form onSubmit={e => { e.preventDefault(); if (status !== "thinking") ask(input); }} className="flex items-center gap-4 border-b border-neutral-700 py-3 text-sm">
          <textarea value={input} onChange={e => setInput(e.target.value)} placeholder="Ask Hydra anything" aria-label="Question"
            rows={Math.min(5, input.split("\n").length)}
            onKeyDown={e => {
              // Enter sends; Shift+Enter keeps the normal new line
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!e.repeat) e.currentTarget.form?.requestSubmit();
            }}
            className="min-w-0 flex-1 resize-none bg-transparent text-base outline-none" />
          <button type="button" onClick={status === "idle" ? listen : status === "listening" ? () => recorder.current() : stop}>{status === "idle" ? "Mic" : status === "listening" ? "Done" : "Stop"}</button>
          <button type="button" onClick={() => { if (!muted && status === "speaking") stop(); setMuted(!muted); }}>{muted ? "Unmute" : "Mute"}</button>
          <button type="submit">Send</button>
        </form>
      </div>
    </main>
  );
}
