"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import Markdown from "react-markdown";
import gfm from "remark-gfm";
import highlight from "rehype-highlight";
import Desktop from "@/components/Desktop";
import { agent, asksAboutScreen, findApp } from "@/lib/desktop";
import Music from "@/components/Music";
import MicCheck from "@/components/MicCheck";
import { micError, openMic, toWav } from "@/lib/audio";
import { findSite, target } from "@/lib/commands";
import { voiceDetector } from "@/lib/vad";
import { nextGreeting } from "@/lib/greetings";

const Atom = dynamic(() => import("@/components/Atom"), { ssr: false });
type Msg = { role: "user" | "assistant"; content: string; image?: string; prompt?: string };
type Status = "idle" | "listening" | "thinking" | "speaking" | "generating image";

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
  const [greeting, setGreeting] = useState("");
  useEffect(() => setGreeting(nextGreeting()), []);
  const turn = useRef(0);
  const box = useRef<HTMLElement>(null);
  const follow = useRef(true);
  useEffect(() => { setTimeout(() => { if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, 100); if (follow.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [messages]);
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
      const stream = await openMic();
      if (id !== turn.current) return stream.getTracks().forEach(t => t.stop());
      const source = audioContext().createMediaStreamSource(stream);
      const a = makeAnalyser(); source.connect(a); analyser.current = a;
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      const release = () => { source.disconnect(); stream.getTracks().forEach(t => t.stop()); analyser.current = null; };
      const detect = voiceDetector(), samples = new Uint8Array(a.fftSize);
      const limit = setInterval(() => {
        a.getByteTimeDomainData(samples);
        const state = detect(Math.sqrt(samples.reduce((n, v) => n + ((v - 128) / 128) ** 2, 0) / samples.length));
        if (state === "done") finish();
        if (state === "none") { stop(); setError("I didn't hear anything. Click Mic to try again."); }
      }, 100);
      function finish() { clearInterval(limit); if (rec.state !== "inactive") rec.stop(); }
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
      cleanup.current = () => { clearInterval(limit); rec.onstop = null; if (rec.state !== "inactive") rec.stop(); release(); };
      rec.start();
      setStatus("listening");
    } catch (e) { setError(micError(e)); setStatus("idle"); }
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
      u.onend = () => { if (id === turn.current) setStatus("idle"); };
      window.speechSynthesis.speak(u);
    } else throw new Error("Voice output failed.");
    setStatus("speaking");
  }

  function say(text: string, spoken: boolean) {
    if (!spoken || muted) return setStatus("idle");
    abort.current = new AbortController();
    speak(text, turn.current).catch(() => setStatus("idle"));
  }

  function openSite(site: { name: string; url: string }, q: string, spoken: boolean) {
    setError("");
    const tab = window.open(site.url, "_blank");
    if (tab) tab.opener = null;
    const note = tab ? `Opening ${site.name}.` : `Your browser blocked the new tab. Use the link for ${site.name}.`;
    setMessages([...messages, { role: "user", content: q }, { role: "assistant", content: `${note}\n\n[Open the page](${site.url})` }]);
    say(note, spoken);
  }

  async function desktop(q: string, app: string | null, spoken: boolean) {
    stop(); setError(""); setInput("");
    const id = turn.current, history: Msg[] = [...messages, { role: "user", content: q }];
    const show = (content: string) => setMessages([...history, { role: "assistant", content }]);
    setStatus("thinking"); show("Working on it…");
    let note: string;
    try {
      if (app) note = (await agent("/open", { app })).message;
      else if (!confirm("Capture your whole screen and send it to Google Gemini? Close anything private first.")) note = "Screen capture cancelled.";
      else {
        const { image } = await agent("/screen", {});
        const res = await fetch("/api/vision", { method: "POST", body: JSON.stringify({ image, question: q }) });
        note = await res.text();
      }
    } catch (e) {
      note = e instanceof TypeError ? "Desktop agent disconnected." : (e as Error).message;
    }
    if (id !== turn.current) return;
    show(note);
    say(note, spoken);
  }

  async function makeImage(prompt: string, history: Msg[], spoken: boolean) {
    const id = turn.current;
    setStatus("generating image");
    setMessages([...history, { role: "assistant", content: "Generating your image…" }]);
    const res = await fetch("/api/image", { method: "POST", body: JSON.stringify({ prompt }), signal: abort.current?.signal });
    if (id !== turn.current) return;
    if (!res.ok) {
      const why = await res.text();
      setMessages([...history, { role: "assistant", content: why }]);
      return setStatus("idle");
    }
    const { image } = await res.json();
    if (id !== turn.current) return;
    setMessages([...history, { role: "assistant", content: `Generated image: ${prompt}`, image, prompt }]);
    say("Here is your image.", spoken);
  }

  function variation(prompt: string) {
    stop(); setError(""); follow.current = true;
    abort.current = new AbortController();
    makeImage(prompt, [...messages, { role: "user", content: "Make another variation" }], false).catch(e => { setError(e.message); setStatus("idle"); });
  }

  async function ask(question: string, spoken = false) {
    const q = question.trim();
    if (!q) return;
    follow.current = true;
    const low = q.toLowerCase().replace(/[.!?]+$/, "");
    if (/^(stop|stop (speaking|talking)|be quiet)$/.test(low)) { stop(); return setInput(""); }
    if (/^(repeat( that)?|say that again)$/.test(low)) {
      const last = [...messages].reverse().find(m => m.role === "assistant" && m.content);
      if (last) {
        stop(); setInput(""); abort.current = new AbortController();
        return void speak(last.content, turn.current).catch(e => setError(e.message));
      }
    }
    const app = findApp(q), screen = asksAboutScreen(q);
    if (app || screen) return desktop(q, app, spoken);
    const site = findSite(q);
    if (site) { stop(); setInput(""); return openSite(site, q, spoken); }
    stop(); setError(""); setInput(""); setStatus("thinking");
    if (spoken && !muted) audioContext();
    const id = turn.current;
    const history: Msg[] = [...messages.filter(m => m.content), { role: "user", content: q }];
    setMessages([...history, { role: "assistant", content: "" }]);
    abort.current = new AbortController();
    try {
      const plan = await fetch("/api/route", { method: "POST", body: JSON.stringify({ messages: history.map(m => ({ role: m.role, content: m.content })) }), signal: abort.current.signal }).then(r => r.json());
      if (id !== turn.current) return;
      if (plan.tool === "image" && plan.prompt) return await makeImage(plan.prompt, history, spoken);
      if (plan.tool === "open" && (plan.site || plan.query)) return openSite(target(plan.site || "google", plan.query), q, spoken);
      const res = await fetch("/api/chat", { method: "POST", body: JSON.stringify({ messages: history.slice(-20).map(m => ({ role: m.role, content: m.content })) }), signal: abort.current.signal });
      if (!res.ok || !res.body) throw new Error((await res.text()) || "Request failed.");
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done || id !== turn.current) break;
        text += value;
        setMessages([...history, { role: "assistant", content: text }]);
      }
      if (id !== turn.current) return;
      if (spoken && !muted && text) await speak(text, id); else setStatus("idle");
    } catch (e) {
      if (id === turn.current) { setError((e as Error).message); setStatus("idle"); }
    }
  }

  return (
    <main className="relative h-dvh">
      <div className="absolute inset-0"><Atom audio={analyser} thinking={status === "thinking" || status === "generating image"} /></div>
      <header className="absolute top-0 z-10 flex w-full justify-between p-5 text-sm text-neutral-400">
        <span className="tracking-[0.4em] text-white">HYDRA</span>
        <div className="flex flex-wrap items-center justify-end gap-4">
          <Desktop onWake={() => { if (status === "idle") listen(); }} onSleep={stop} />
          <Music status={status} />
          <MicCheck onStart={stop} />
          <span role="status">● {status}</span>
        </div>
      </header>
      {messages.length > 0 && (
        <motion.section ref={box} onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-x-0 bottom-32 mx-auto max-h-[42dvh] max-w-2xl overflow-y-auto px-5 [scrollbar-width:none] [text-shadow:0_0_6px_#000,0_0_3px_#000]">
          {messages.map((m, i) => m.role === "user"
            ? <p key={i} className="mt-4 whitespace-pre-wrap text-neutral-500">{m.content}</p>
            : <div key={i} className="answer"><Markdown components={{ a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> }} remarkPlugins={[gfm]} rehypePlugins={[highlight]}>{m.content}</Markdown>
              {m.image && <figure>
                <img src={m.image} alt={m.prompt} className="w-full" />
                <figcaption className="mt-2 flex gap-4 text-sm underline">
                  <button onClick={() => variation(m.prompt!)}>Variation</button>
                  <a href={m.image} download="hydra.jpg">Download</a>
                </figcaption>
              </figure>}
            </div>)}
        </motion.section>
      )}
      <div className="absolute inset-x-0 bottom-10 mx-auto max-w-2xl px-5">
        {!messages.length && greeting && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 1.2 }} className="mb-3 text-center text-neutral-300">{greeting}</motion.p>}
        {error && <p role="alert" className="mb-2 text-sm text-red-400">{error}</p>}
        <form onSubmit={e => { e.preventDefault(); ask(input); }} className="flex items-center gap-4 border-b border-neutral-700 py-3 text-sm">
          <textarea value={input} rows={Math.min(5, input.split("\n").length)} onChange={e => setInput(e.target.value)}
            onKeyDown={e => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              if (!e.repeat) ask(input);
            }}
            placeholder="Ask Hydra anything" aria-label="Question" className="min-w-0 flex-1 resize-none bg-transparent text-base outline-none" />
          <button type="button" onClick={status === "idle" ? listen : status === "listening" ? () => recorder.current() : stop}>{status === "idle" ? "Mic" : status === "listening" ? "Done" : "Stop"}</button>
          <button type="button" onClick={() => { if (!muted && status === "speaking") stop(); setMuted(!muted); }}>{muted ? "Unmute" : "Mute"}</button>
          <button type="submit">Send</button>
        </form>
      </div>
      <footer className="absolute bottom-2 w-full text-center text-xs text-neutral-600">Personal Intelligence System — Sahil Sakolkar</footer>
    </main>
  );
}
