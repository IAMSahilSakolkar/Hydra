// Opens the chosen microphone and falls back to the system default if it has gone.
export async function openMic() {
  const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const id = localStorage.getItem("mic");
  if (id) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: { ...base, deviceId: { exact: id } } }); }
    catch (e) { if ((e as Error).name === "NotAllowedError") throw e; }
  }
  return navigator.mediaDevices.getUserMedia({ audio: base });
}

export function micError(e: unknown) {
  const name = (e as Error).name;
  if (name === "NotAllowedError") return "Microphone permission is blocked. Allow it in the browser and in Windows privacy settings.";
  if (name === "NotFoundError") return "No microphone found. Check Windows sound input settings.";
  if (name === "NotReadableError") return "The microphone is busy or disabled. Close other apps using it.";
  return "Microphone unavailable.";
}

// 16 kHz mono WAV for transcription. Throws if the recording is silent.
export async function toWav(blob: Blob) {
  const ctx = new AudioContext();
  const input = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(input.duration * 16000), 16000);
  const src = off.createBufferSource(); src.buffer = input; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  if (!pcm.some(v => Math.abs(v) > 0.02)) throw new Error("I only heard silence. Choose another microphone under Mic check.");
  const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (at: number, t: string) => [...t].forEach((c, k) => view.setUint8(at + k, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + pcm.length * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, "data"); view.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, k) => view.setInt16(44 + k * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([view], { type: "audio/wav" });
}
