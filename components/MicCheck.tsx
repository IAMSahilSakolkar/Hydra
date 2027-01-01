"use client";
import { useEffect, useRef, useState } from "react";
import { micError, openMic, toWav } from "@/lib/audio";

export default function MicCheck({ onStart }: { onStart: () => void }) {
  const [open, setOpen] = useState(false);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [mic, setMic] = useState("");
  const [permission, setPermission] = useState("unknown");
  const [level, setLevel] = useState(0);
  const [result, setResult] = useState("");
  const busy = useRef(false);

  async function refresh() {
    const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput");
    setMics(list); setMic(localStorage.getItem("mic") || "");
    try { setPermission((await navigator.permissions.query({ name: "microphone" as PermissionName })).state); } catch {}
  }
  useEffect(() => {
    if (!open) return;
    refresh();
    navigator.mediaDevices.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refresh);
  }, [open]);

  async function test() {
    if (busy.current) return;
    busy.current = true; onStart(); setResult("Speak now for 4 seconds…");
    let stream: MediaStream | undefined, ctx: AudioContext | undefined;
    try {
      stream = await openMic(); await refresh();
      ctx = new AudioContext(); await ctx.resume();
      const a = ctx.createAnalyser(); ctx.createMediaStreamSource(stream).connect(a);
      const data = new Uint8Array(a.fftSize);
      const meter = setInterval(() => { a.getByteTimeDomainData(data); setLevel(Math.max(...data.map(v => Math.abs(v - 128))) / 128); }, 80);
      const rec = new MediaRecorder(stream), chunks: Blob[] = [];
      rec.ondataavailable = e => chunks.push(e.data);
      const done = new Promise(r => (rec.onstop = r));
      rec.start(); setTimeout(() => rec.stop(), 4000); await done;
      clearInterval(meter); setLevel(0);
      const wav = await toWav(new Blob(chunks));
      setResult("Audio received. Checking speech-to-text…");
      const res = await fetch("/api/stt", { method: "POST", body: wav });
      const text = await res.text();
      setResult(res.ok ? `Heard: "${text || "no words"}"` : text);
    } catch (e) {
      setResult((e as Error).name === "Error" ? (e as Error).message : micError(e));
    } finally {
      stream?.getTracks().forEach(t => t.stop()); ctx?.close(); busy.current = false;
    }
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)}>Mic check</button>
      {open && (
        <div className="absolute right-0 top-8 z-20 w-72 space-y-3 border border-neutral-700 bg-black p-3">
          <p>Detected: {mics.length} · Permission: {permission}</p>
          <select aria-label="Microphone" value={mic} className="w-full bg-black" onChange={e => { setMic(e.target.value); localStorage.setItem("mic", e.target.value); }}>
            <option value="">System default</option>
            {mics.filter(m => m.deviceId && m.deviceId !== "default").map((m, i) => <option key={m.deviceId} value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>)}
          </select>
          <button className="underline" onClick={test}>Test microphone</button>
          <div className="h-1 bg-neutral-800"><div className="h-1 bg-white" style={{ width: `${level * 100}%` }} /></div>
          <p role="status">{result}</p>
        </div>
      )}
    </div>
  );
}
