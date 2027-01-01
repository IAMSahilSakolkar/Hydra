// Detects the end of speech from loudness, sampled every 100 ms.
export function voiceDetector() {
  let floor = 0.02, loud = 0, quiet = 0, ticks = 0, spoke = false;
  return (rms: number): "wait" | "done" | "none" => {
    ticks++;
    floor = Math.min(rms, floor * 1.01 + 0.0001); // follows the room noise
    const speaking = rms > Math.min(0.06, Math.max(0.012, floor * 3));
    loud = speaking ? loud + 1 : 0;
    quiet = speaking ? 0 : quiet + 1;
    if (loud >= 2) spoke = true;
    if (spoke && (quiet >= 15 || ticks >= 300)) return "done"; // 1.5 s pause or 30 s
    if (!spoke && ticks >= 80) return "none"; // nothing for 8 s
    return "wait";
  };
}
