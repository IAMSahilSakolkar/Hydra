"use client";
import { useEffect, useRef, useState } from "react";

// Original music generated in the browser, so there are no licences or files.
const THEMES = {
  "Deep Space": { notes: [55, 82.4, 110.3], wave: "sawtooth", cutoff: 320, pulse: 0 },
  Intelligence: { notes: [110, 164.8, 220], wave: "triangle", cutoff: 900, pulse: 700 },
  Exploration: { notes: [65.4, 98, 130.8, 196.5, 246.9], wave: "sawtooth", cutoff: 700, pulse: 2600 },
} as const;
type Name = keyof typeof THEMES;

function play(ctx: AudioContext, out: AudioNode, name: Name) {
  const t = THEMES[name], bus = ctx.createGain(), low = ctx.createBiquadFilter();
  bus.gain.value = 0; bus.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
  low.frequency.value = t.cutoff; low.connect(bus).connect(out);
  const osc = (freq: number, type: OscillatorType, gain: number, to: AudioNode) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.value = gain; o.connect(g).connect(to); o.start();
    return o;
  };
  const nodes = t.notes.map((f, i) => osc(f, t.wave, 0.12 / (1 + i * 0.4), low));
  const depth = ctx.createGain(); depth.gain.value = t.cutoff * 0.6; depth.connect(low.frequency);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05; lfo.connect(depth); lfo.start();
  let step = 0;
  const timer = t.pulse ? setInterval(() => {
    if (ctx.state !== "running") return;
    const o = ctx.createOscillator(), g = ctx.createGain(), now = ctx.currentTime;
    o.frequency.value = t.notes[step++ % t.notes.length] * 4;
    g.gain.setValueAtTime(0.001, now); g.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + t.pulse / 700);
    o.connect(g).connect(bus); o.start(now); o.stop(now + t.pulse / 650);
  }, t.pulse) : undefined;
  return () => {
    clearInterval(timer); bus.gain.setTargetAtTime(0, ctx.currentTime, 0.5);
    [...nodes, lfo].forEach(o => o.stop(ctx.currentTime + 2));
  };
}

export default function Music({ status }: { status: string }) {
  const [on, setOn] = useState(true);
  const [theme, setTheme] = useState<Name>("Deep Space");
  const [volume, setVolume] = useState(0.4);
  const [unlocked, setUnlocked] = useState(false);
  const audio = useRef<{ ctx: AudioContext; master: GainNode } | null>(null);

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("music") || "{}");
      if (s.theme in THEMES) setTheme(s.theme);
      if (typeof s.volume === "number") setVolume(s.volume);
      if (s.on === false) setOn(false);
    } catch {}
    const unlock = () => setUnlocked(true); // browsers block sound until you interact
    addEventListener("pointerdown", unlock, { once: true }); addEventListener("keydown", unlock, { once: true });
    return () => { removeEventListener("pointerdown", unlock); removeEventListener("keydown", unlock); audio.current?.ctx.close(); audio.current = null; };
  }, []);

  useEffect(() => {
    if (!unlocked || !on) return;
    if (!audio.current) {
      const ctx = new AudioContext(), master = ctx.createGain();
      master.gain.value = 0; master.connect(ctx.destination); audio.current = { ctx, master };
    }
    audio.current.ctx.resume();
    return play(audio.current.ctx, audio.current.master, theme);
  }, [unlocked, on, theme]);

  useEffect(() => { // silent while listening, quiet while speaking
    const a = audio.current;
    const duck = status === "listening" ? 0 : status === "speaking" ? 0.12 : 1;
    a?.master.gain.setTargetAtTime(on ? volume * duck : 0, a.ctx.currentTime, status === "listening" ? 0.05 : 0.4);
  }, [status, volume, on, unlocked, theme]);

  const save = (next: object) => localStorage.setItem("music", JSON.stringify({ on, theme, volume, ...next }));
  return (
    <div className="flex items-center gap-2">
      <button onClick={() => { const v = !(on && unlocked); setOn(v); setUnlocked(true); save({ on: v }); }}>{on && unlocked ? "❚❚ Music" : "▶ Music"}</button>
      <select aria-label="Music theme" value={theme} className="bg-black" onChange={e => { setTheme(e.target.value as Name); setOn(true); save({ theme: e.target.value, on: true }); }}>
        {Object.keys(THEMES).map(n => <option key={n}>{n}</option>)}
      </select>
      <input aria-label="Music volume" type="range" min="0" max="1" step="0.05" value={volume} className="w-20" onChange={e => { setVolume(+e.target.value); save({ volume: +e.target.value }); }} />
    </div>
  );
}
