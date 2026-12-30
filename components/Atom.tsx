"use client";
import { Canvas, useFrame } from "@react-three/fiber";
import { EffectComposer, Bloom, ChromaticAberration } from "@react-three/postprocessing";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

type Audio = RefObject<AnalyserNode | null>;
type Level = { voice: number; high: number; peak: number };

// Each point is a damped spring anchored to its home position, pushed away from the cursor ray.
function makeBody(home: Float32Array, color: Float32Array, push: number) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(home.slice(), 3));
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  return { g, home, vel: new Float32Array(home.length), push };
}

function sphere() {
  const n = 18000, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
  const v = new THREE.Vector3(), col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    v.randomDirection().multiplyScalar(Math.random() < 0.8 ? 1.2 + Math.random() * 0.04 : Math.cbrt(Math.random()) * 1.15);
    col.setScalar(0.25 + Math.random() * 0.45);
    v.toArray(p, i * 3); col.toArray(c, i * 3);
  }
  return makeBody(p, c, 1);
}

function ring(rx: number, ry: number, tilt: number, spin: number) {
  const n = 500, p = new Float32Array(n * 3), c = new Float32Array(n * 3).fill(0.3);
  const e = new THREE.Euler(tilt, 0, spin), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    v.set(Math.cos(a) * rx, Math.sin(a) * ry, 0).applyEuler(e).toArray(p, i * 3);
  }
  return makeBody(p, c, 0.35);
}

function Scene({ audio, thinking }: { audio: Audio; thinking: boolean }) {
  const group = useRef<THREE.Group>(null!);
  const core = useMemo(sphere, []);
  const rings = useMemo(() => [ring(2.7, 1.0, 0.35, -0.7), ring(2.6, 0.95, -0.4, 0.55), ring(2.2, 1.5, 0.6, 1.35)], []);
  const lines = useMemo(() => rings.map(r => new THREE.LineLoop(r.g, new THREE.LineBasicMaterial({ vertexColors: true }))), [rings]);
  const bins = useMemo(() => new Uint8Array(512), []);
  const wave = useMemo(() => new Uint8Array(1024), []);
  const level = useRef<Level>({ voice: 0, high: 0, peak: 0.08 });
  const tmp = useMemo(() => ({ ray: new THREE.Ray(), inv: new THREE.Matrix4() }), []);
  const active = useRef(false);

  useEffect(() => {
    const on = () => (active.current = true), off = () => (active.current = false);
    const up = (e: PointerEvent) => e.pointerType !== "mouse" && off();
    addEventListener("pointermove", on); addEventListener("pointerdown", on);
    addEventListener("pointerup", up); document.addEventListener("pointerleave", off);
    return () => {
      removeEventListener("pointermove", on); removeEventListener("pointerdown", on);
      removeEventListener("pointerup", up); document.removeEventListener("pointerleave", off);
    };
  }, []);

  useFrame(({ raycaster, pointer, camera, clock, viewport }, delta) => {
    const dt = Math.min(delta, 1 / 30), t = clock.elapsedTime, L = level.current;
    let loud = 0, high = 0;
    const a = audio.current;
    if (a) {
      a.getByteFrequencyData(bins);
      // loudness of this instant, so each syllable and pause shows
      a.getByteTimeDomainData(wave);
      let sum = 0;
      for (let i = 0; i < wave.length; i++) sum += ((wave[i] - 128) / 128) ** 2;
      const rms = Math.sqrt(sum / wave.length);
      L.peak = Math.max(rms, L.peak * 0.995, 0.08);
      loud = rms < 0.012 ? 0 : (rms / L.peak) ** 1.6;
      for (let i = 40; i < 160; i++) high += bins[i] / (120 * 255);
    }
    L.voice += (loud - L.voice) * (1 - Math.exp(-dt * (loud > L.voice ? 40 : 14))); // quick rise, softer fall
    L.high += (high - L.high) * 0.5; // small and fast

    const g = group.current;
    g.rotation.y = Math.sin(t * 0.25) * 0.35;
    g.rotation.z += dt * (thinking ? 0.6 : 0.03);
    g.scale.setScalar(Math.min(1, viewport.width / 5.8) * (1 + Math.sin(t * 1.2) * 0.012 + L.voice * 0.22));
    g.updateMatrixWorld();
    raycaster.setFromCamera(pointer, camera);
    tmp.ray.copy(raycaster.ray).applyMatrix4(tmp.inv.copy(g.matrixWorld).invert());
    const o = tmp.ray.origin, d = tmp.ray.direction;
    const damp = Math.exp(-5 * dt), R = 0.75;

    [core, ...rings].forEach((body, b) => {
      const attr = body.g.attributes.position as THREE.BufferAttribute;
      const p = attr.array as Float32Array, h = body.home, v = body.vel;
      const swell = 1;
      for (let i = 0; i < p.length; i += 3) {
        const jitter = L.high * (b ? 0.12 : 0.35) * Math.sin(t * 38 + i);
        const k = swell + jitter * 0.3;
        let fx = (h[i] * k - p[i]) * 30, fy = (h[i + 1] * k - p[i + 1]) * 30, fz = (h[i + 2] * k - p[i + 2]) * 30;
        if (active.current) {
          const x = p[i] - o.x, y = p[i + 1] - o.y, z = p[i + 2] - o.z;
          const s = x * d.x + y * d.y + z * d.z;
          const nx = x - d.x * s, ny = y - d.y * s, nz = z - d.z * s;
          const dist = Math.hypot(nx, ny, nz);
          if (dist < R && dist > 1e-4) {
            const f = ((1 - dist / R) ** 2 * 60 * body.push) / dist;
            fx += nx * f; fy += ny * f; fz += nz * f;
          }
        }
        v[i] = (v[i] + fx * dt) * damp; v[i + 1] = (v[i + 1] + fy * dt) * damp; v[i + 2] = (v[i + 2] + fz * dt) * damp;
        p[i] += v[i] * dt; p[i + 1] += v[i + 1] * dt; p[i + 2] += v[i + 2] * dt;
      }
      attr.needsUpdate = true;
    });
  });

  return (
    <group ref={group}>
      <points geometry={core.g} frustumCulled={false}>
        <pointsMaterial size={0.018} vertexColors transparent opacity={0.85} depthWrite={false} blending={THREE.AdditiveBlending} />
      </points>
      {lines.map((l, i) => <primitive key={i} object={l} />)}
    </group>
  );
}

export default function Atom(props: { audio: Audio; thinking: boolean }) {
  return (
    <Canvas camera={{ position: [0, 0, 7], fov: 45 }} dpr={[1, 1.5]} eventSource={typeof document === "undefined" ? undefined : document.body} eventPrefix="client">
      <color attach="background" args={["#000"]} />
      <Scene {...props} />
      <EffectComposer>
        <Bloom intensity={0.7} luminanceThreshold={0.25} mipmapBlur />
        <ChromaticAberration offset={new THREE.Vector2(0.0025, 0.0012)} />
      </EffectComposer>
    </Canvas>
  );
}
