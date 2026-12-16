import React, { useEffect, useRef } from 'react';

interface C60OrbProps {
  inputAnalyser: AnalyserNode | null;
  outputAnalyser: AnalyserNode | null;
  isConnected: boolean;
  isStandby: boolean;
  isMuted: boolean;
  onClick: () => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface C60Face {
  indices: number[];
  isPentagon: boolean;
}

interface OrbitalParticle {
  theta: number;
  phi: number;
  radiusMul: number;
  speedTheta: number;
  speedPhi: number;
  size: number;
  hueShift: number;
  phase: number;
}

interface GimbalRing {
  radiusMul: number;
  tiltX: number;
  tiltZ: number;
  spinSpeed: number;
  segments: Array<{ start: number; span: number; width: number; bright: boolean }>;
  ticks: number;
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function orderPolygonVertices(center: Vec3, vertexIndices: number[], vertices: Vec3[]): number[] {
  const n = normalize(center);
  const up = Math.abs(n.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const t1 = normalize(cross(up, n));
  const t2 = normalize(cross(n, t1));

  return [...vertexIndices].sort((ia, ib) => {
    const va = vertices[ia];
    const vb = vertices[ib];
    const angA = Math.atan2(dot(va, t2), dot(va, t1));
    const angB = Math.atan2(dot(vb, t2), dot(vb, t1));
    return angA - angB;
  });
}

// Generate exact 60 vertices, 90 edges, and 32 faces (12 pentagons + 20 hexagons) of C60
function buildC60Geometry(): {
  vertices: Vec3[];
  edges: Array<[number, number]>;
  faces: C60Face[];
} {
  const phi = (1 + Math.sqrt(5)) / 2;
  const raw: Vec3[] = [];

  const addPermutations = (a: number, b: number, c: number) => {
    raw.push({ x: a, y: b, z: c });
    raw.push({ x: b, y: c, z: a });
    raw.push({ x: c, y: a, z: b });
  };

  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      addPermutations(0, s1 * 1, s2 * 3 * phi);
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      for (const s3 of [-1, 1]) {
        addPermutations(s1 * 1, s2 * (2 + phi), s3 * 2 * phi);
      }
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      for (const s3 of [-1, 1]) {
        addPermutations(s1 * phi, s2 * 2, s3 * (2 * phi + 1));
      }
    }
  }

  const vertices = raw.map(normalize);

  const edges: Array<[number, number]> = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = Math.hypot(
        vertices[i].x - vertices[j].x,
        vertices[i].y - vertices[j].y,
        vertices[i].z - vertices[j].z
      );
      if (d < 0.43) {
        edges.push([i, j]);
      }
    }
  }

  // 12 Pentagon centers (icosahedron vertices)
  const pentCenters: Vec3[] = [];
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      pentCenters.push(normalize({ x: 0, y: s1, z: s2 * phi }));
      pentCenters.push(normalize({ x: s1, y: s2 * phi, z: 0 }));
      pentCenters.push(normalize({ x: s2 * phi, y: 0, z: s1 }));
    }
  }

  // 20 Hexagon centers (dodecahedron vertices)
  const hexCenters: Vec3[] = [];
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      for (const s3 of [-1, 1]) {
        hexCenters.push(normalize({ x: s1, y: s2, z: s3 }));
      }
    }
  }
  for (const s1 of [-1, 1]) {
    for (const s2 of [-1, 1]) {
      hexCenters.push(normalize({ x: 0, y: s1 / phi, z: s2 * phi }));
      hexCenters.push(normalize({ x: s1 / phi, y: s2 * phi, z: 0 }));
      hexCenters.push(normalize({ x: s2 * phi, y: 0, z: s1 / phi }));
    }
  }

  const faces: C60Face[] = [];

  for (const center of pentCenters) {
    const nearest = vertices
      .map((v, idx) => ({ idx, dist: Math.hypot(v.x - center.x, v.y - center.y, v.z - center.z) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 5)
      .map((x) => x.idx);
    faces.push({
      indices: orderPolygonVertices(center, nearest, vertices),
      isPentagon: true,
    });
  }

  for (const center of hexCenters) {
    const nearest = vertices
      .map((v, idx) => ({ idx, dist: Math.hypot(v.x - center.x, v.y - center.y, v.z - center.z) }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 6)
      .map((x) => x.idx);
    faces.push({
      indices: orderPolygonVertices(center, nearest, vertices),
      isPentagon: false,
    });
  }

  return { vertices, edges, faces };
}

function buildOrbitalParticles(count: number): OrbitalParticle[] {
  const list: OrbitalParticle[] = [];
  for (let i = 0; i < count; i++) {
    // Golden-angle distribution for uniform spherical shell coverage
    const u = (i + 0.5) / count;
    const phi = Math.acos(1 - 2 * u);
    const theta = (i * 2.39996323) % (Math.PI * 2);
    const layer = i % 3;
    list.push({
      theta,
      phi,
      radiusMul: layer === 0 ? 0.56 + (i % 7) * 0.04 : layer === 1 ? 0.88 + (i % 5) * 0.03 : 1.12 + (i % 6) * 0.035,
      speedTheta: (layer === 0 ? 0.45 : layer === 1 ? -0.28 : 0.22) * (0.8 + (i % 5) * 0.12),
      speedPhi: Math.sin(i * 1.7) * 0.08,
      size: layer === 0 ? 1.5 + (i % 3) * 0.5 : 1.1 + (i % 4) * 0.45,
      hueShift: i % 4,
      phase: i * 0.47,
    });
  }
  return list;
}

const C60 = buildC60Geometry();
const PARTICLES = buildOrbitalParticles(210);

const GIMBAL_RINGS: GimbalRing[] = [
  {
    radiusMul: 1.26,
    tiltX: 1.08,
    tiltZ: 0.38,
    spinSpeed: 0.45,
    ticks: 36,
    segments: [
      { start: 0.15, span: 1.45, width: 2.0, bright: true },
      { start: 2.1, span: 1.1, width: 1.3, bright: false },
      { start: 3.65, span: 1.65, width: 2.0, bright: true },
    ],
  },
  {
    radiusMul: 1.4,
    tiltX: -0.92,
    tiltZ: -0.52,
    spinSpeed: -0.34,
    ticks: 48,
    segments: [
      { start: 0.0, span: 1.85, width: 1.6, bright: false },
      { start: 2.4, span: 1.5, width: 2.1, bright: true },
      { start: 4.4, span: 1.3, width: 1.2, bright: false },
    ],
  },
  {
    radiusMul: 1.54,
    tiltX: 0.42,
    tiltZ: 1.18,
    spinSpeed: 0.22,
    ticks: 60,
    segments: [
      { start: 0.4, span: 1.2, width: 1.2, bright: false },
      { start: 2.0, span: 2.1, width: 1.7, bright: true },
      { start: 4.5, span: 1.35, width: 1.2, bright: false },
    ],
  },
];

function rotatePoint(x: number, y: number, z: number, rx: number, ry: number, rz: number): Vec3 {
  // Rotate Z
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);
  const x1 = x * cz - y * sz;
  const y1 = x * sz + y * cz;
  const z1 = z;

  // Rotate Y
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const x2 = x1 * cy - z1 * sy;
  const z2 = z1 * cy + x1 * sy;
  const y2 = y1;

  // Rotate X
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const y3 = y2 * cx - z2 * sx;
  const z3 = z2 * cx + y2 * sx;

  return { x: x2, y: y3, z: z3 };
}

export const C60Orb: React.FC<C60OrbProps> = ({
  inputAnalyser,
  outputAnalyser,
  isConnected,
  isStandby,
  isMuted,
  onClick,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ inputAnalyser, outputAnalyser, isConnected, isStandby, isMuted });
  stateRef.current = { inputAnalyser, outputAnalyser, isConnected, isStandby, isMuted };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const inBins = new Uint8Array(64);
    const outBins = new Uint8Array(64);

    let rotY = 0;
    let rotX = 0.34;
    let time = 0;
    let smoothedEnergy = 0;
    let smoothedOut = 0;
    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 460;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      ctx.clearRect(0, 0, size, size);

      const {
        inputAnalyser: inAn,
        outputAnalyser: outAn,
        isConnected: connected,
        isStandby: standby,
        isMuted: muted,
      } = stateRef.current;

      let inLevel = 0;
      let outLevel = 0;

      if (inAn && !muted && !standby) {
        inAn.getByteFrequencyData(inBins);
        inLevel = inBins.reduce((a, b) => a + b, 0) / (inBins.length * 255);
      }
      if (outAn && !standby) {
        outAn.getByteFrequencyData(outBins);
        outLevel = outBins.reduce((a, b) => a + b, 0) / (outBins.length * 255);
      }

      const rawEnergy = Math.max(inLevel * 0.95, outLevel * 1.45);
      smoothedEnergy = smoothedEnergy * 0.8 + rawEnergy * 0.2;
      smoothedOut = smoothedOut * 0.8 + outLevel * 0.2;

      if (!prefersReduced) {
        const spinSpeed = standby ? 0.14 : connected ? 0.36 + smoothedEnergy * 0.95 : 0.22;
        rotY += dt * spinSpeed;
        rotX += dt * (spinSpeed * 0.42);
        time += dt * (standby ? 0.5 : 1 + smoothedEnergy * 1.4);
      }

      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = standby ? 92 : 108 + smoothedEnergy * 20;
      const perspective = 480;

      // 1) Deep Electric-Blue Volumetric Nebula + Holographic Core Glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      const outerAuraRadius = baseRadius * 2.05;
      const outerAura = ctx.createRadialGradient(cx, cy, 4, cx, cy, outerAuraRadius);
      const auraAlpha = standby ? 0.16 : connected ? 0.36 + smoothedEnergy * 0.34 : 0.24;
      outerAura.addColorStop(0, `rgba(186, 230, 253, ${Math.min(0.95, auraAlpha * 1.2)})`);
      outerAura.addColorStop(0.18, `rgba(56, 189, 248, ${auraAlpha})`);
      outerAura.addColorStop(0.45, `rgba(37, 99, 235, ${auraAlpha * 0.58})`);
      outerAura.addColorStop(0.75, `rgba(29, 78, 216, ${auraAlpha * 0.2})`);
      outerAura.addColorStop(1, 'rgba(4, 8, 18, 0)');
      ctx.fillStyle = outerAura;
      ctx.beginPath();
      ctx.arc(cx, cy, outerAuraRadius, 0, Math.PI * 2);
      ctx.fill();

      // Inner Arc-Reactor / Living Plasma Core Sphere
      const innerCoreR = (standby ? 26 : 36 + smoothedEnergy * 26) * (1 + Math.sin(time * 2.8) * 0.05);
      const innerCore = ctx.createRadialGradient(cx, cy, 0, cx, cy, innerCoreR);
      const coreStrength = standby ? 0.35 : 0.72 + smoothedEnergy * 0.28;
      innerCore.addColorStop(0, `rgba(240, 249, 255, ${coreStrength})`);
      innerCore.addColorStop(0.32, `rgba(125, 211, 252, ${coreStrength * 0.85})`);
      innerCore.addColorStop(0.68, `rgba(14, 165, 233, ${coreStrength * 0.42})`);
      innerCore.addColorStop(1, 'rgba(14, 165, 233, 0)');
      ctx.fillStyle = innerCore;
      ctx.beginPath();
      ctx.arc(cx, cy, innerCoreR, 0, Math.PI * 2);
      ctx.fill();

      // 2) Inner Swirling Plasma Ribbon Waves (gives living holographic energy feel inside the C60 cage)
      for (let w = 0; w < 3; w++) {
        const wavePts = 44;
        const wTiltX = w * 1.05 + time * 0.35;
        const wTiltZ = w * 0.85 - time * 0.28;
        ctx.beginPath();
        for (let k = 0; k <= wavePts; k++) {
          const ang = (k / wavePts) * Math.PI * 2;
          const binVal = (outOutOrIn(outBins, inBins, outLevel, inLevel, k) / 255) * (standby ? 0.05 : 0.35);
          const rWave = baseRadius * (0.42 + w * 0.1 + Math.sin(ang * 4 + time * 3 + w) * (0.04 + binVal * 0.16));
          const p3 = rotatePoint(
            Math.cos(ang) * rWave,
            Math.sin(ang) * rWave,
            Math.sin(ang * 2 + time * 2) * rWave * 0.25,
            wTiltX,
            rotY * 0.7,
            wTiltZ
          );
          const sc = perspective / (perspective - p3.z);
          const sx = cx + p3.x * sc;
          const sy = cy + p3.y * sc;
          if (k === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
        ctx.strokeStyle =
          w === 0
            ? `rgba(186, 230, 253, ${standby ? 0.14 : 0.36 + smoothedEnergy * 0.32})`
            : `rgba(56, 189, 248, ${standby ? 0.1 : 0.24 + smoothedEnergy * 0.26})`;
        ctx.lineWidth = w === 0 ? 1.8 : 1.15;
        ctx.stroke();
      }

      // 3) 3D Tilted Gyroscopic HUD Gimbal Rings (like the spinning JARVIS video orb, in electric blue)
      for (let rIdx = 0; rIdx < GIMBAL_RINGS.length; rIdx++) {
        const ring = GIMBAL_RINGS[rIdx];
        const ringR = baseRadius * ring.radiusMul * (1 + smoothedEnergy * 0.05);
        const spin = time * ring.spinSpeed;
        const rx = ring.tiltX + Math.sin(time * 0.35 + rIdx) * 0.12;
        const ry = rotY * (rIdx % 2 === 0 ? 0.35 : -0.3) + spin * 0.25;
        const rz = ring.tiltZ;

        // Tick ring markers
        const tickAlpha = standby ? 0.12 : 0.26 + smoothedEnergy * 0.25;
        ctx.strokeStyle = `rgba(56, 189, 248, ${tickAlpha})`;
        ctx.lineWidth = 1;
        for (let t = 0; t < ring.ticks; t++) {
          const a = (t / ring.ticks) * Math.PI * 2 + spin;
          const innerM = t % 4 === 0 ? 0.955 : 0.978;
          const pA = rotatePoint(Math.cos(a) * ringR * innerM, Math.sin(a) * ringR * innerM, 0, rx, ry, rz);
          const pB = rotatePoint(Math.cos(a) * ringR, Math.sin(a) * ringR, 0, rx, ry, rz);
          const sA = perspective / (perspective - pA.z);
          const sB = perspective / (perspective - pB.z);
          ctx.beginPath();
          ctx.moveTo(cx + pA.x * sA, cy + pA.y * sA);
          ctx.lineTo(cx + pB.x * sB, cy + pB.y * sB);
          ctx.stroke();
        }

        // Segmented glowing arcs
        for (const seg of ring.segments) {
          const steps = 26;
          ctx.beginPath();
          for (let s = 0; s <= steps; s++) {
            const a = seg.start + spin + (s / steps) * seg.span;
            const p = rotatePoint(Math.cos(a) * ringR, Math.sin(a) * ringR, 0, rx, ry, rz);
            const sc = perspective / (perspective - p.z);
            const sx = cx + p.x * sc;
            const sy = cy + p.y * sc;
            if (s === 0) ctx.moveTo(sx, sy);
            else ctx.lineTo(sx, sy);
          }
          const segAlpha = standby
            ? 0.14
            : seg.bright
            ? 0.5 + smoothedEnergy * 0.42
            : 0.24 + smoothedEnergy * 0.25;
          ctx.strokeStyle = seg.bright
            ? `rgba(125, 211, 252, ${Math.min(1, segAlpha)})`
            : `rgba(14, 165, 233, ${Math.min(1, segAlpha)})`;
          ctx.lineWidth = seg.width;
          ctx.stroke();
        }

        // Orbiting energy node on each gimbal ring
        const beaconAngle = spin * 1.6 + rIdx * 2.1;
        const bp = rotatePoint(Math.cos(beaconAngle) * ringR, Math.sin(beaconAngle) * ringR, 0, rx, ry, rz);
        const bScale = perspective / (perspective - bp.z);
        const bx = cx + bp.x * bScale;
        const by = cy + bp.y * bScale;
        const bGlow = ctx.createRadialGradient(bx, by, 0, bx, by, 8);
        bGlow.addColorStop(0, `rgba(224, 242, 254, ${standby ? 0.35 : 0.9})`);
        bGlow.addColorStop(0.5, `rgba(56, 189, 248, ${standby ? 0.15 : 0.45})`);
        bGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = bGlow;
        ctx.beginPath();
        ctx.arc(bx, by, 8, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4) Swirling 3D Holographic Particle Field
      for (let i = 0; i < PARTICLES.length; i++) {
        const pt = PARTICLES[i];
        const th = pt.theta + time * pt.speedTheta;
        const ph = pt.phi + Math.sin(time * 0.8 + pt.phase) * 0.12;
        const bin = outOutOrIn(outBins, inBins, outLevel, inLevel, i) / 255;
        const pr = baseRadius * pt.radiusMul * (1 + (standby ? 0 : bin * 0.18));

        const px = pr * Math.sin(ph) * Math.cos(th);
        const py = pr * Math.cos(ph);
        const pz = pr * Math.sin(ph) * Math.sin(th);

        const rotated = rotatePoint(px, py, pz, rotX * 0.4, rotY * 0.5, 0);
        const sc = perspective / (perspective - rotated.z);
        const sx = cx + rotated.x * sc;
        const sy = cy + rotated.y * sc;
        const depthNorm = Math.max(0, Math.min(1, (rotated.z / (baseRadius * 1.4) + 1) / 2));

        const pAlpha = (standby ? 0.16 : 0.28 + smoothedEnergy * 0.38) * (0.35 + depthNorm * 0.65);
        ctx.fillStyle =
          pt.hueShift === 0
            ? `rgba(224, 242, 254, ${pAlpha})`
            : pt.hueShift === 1
            ? `rgba(125, 211, 252, ${pAlpha})`
            : pt.hueShift === 2
            ? `rgba(56, 189, 248, ${pAlpha})`
            : `rgba(59, 130, 246, ${pAlpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, pt.size * sc * (0.75 + depthNorm * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }

      // 5) Project Exact 60-Vertex C60 Buckminsterfullerene Lattice
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);

      const projected = C60.vertices.map((v, idx) => {
        const freqBin = outOutOrIn(outBins, inBins, outLevel, inLevel, idx) / 255;
        const radialScale = baseRadius * (1 + (standby ? 0 : freqBin * 0.15));

        const x1 = v.x * cosY - v.z * sinY;
        const z1 = v.z * cosY + v.x * sinY;
        const y2 = v.y * cosX - z1 * sinX;
        const z2 = z1 * cosX + v.y * sinX;

        const wx = x1 * radialScale;
        const wy = y2 * radialScale;
        const wz = z2 * radialScale;

        const scale = perspective / (perspective - wz);
        return {
          sx: cx + wx * scale,
          sy: cy + wy * scale,
          z: wz,
          depthNorm: (wz / radialScale + 1) / 2,
          freqBin,
        };
      });

      // 5a) Shimmering Translucent Blue Holographic C60 Faces (Pentagons & Hexagons)
      const sortedFaces = C60.faces
        .map((face) => {
          let sumZ = 0;
          let sumDepth = 0;
          for (const idx of face.indices) {
            sumZ += projected[idx].z;
            sumDepth += projected[idx].depthNorm;
          }
          return {
            face,
            avgZ: sumZ / face.indices.length,
            avgDepth: sumDepth / face.indices.length,
          };
        })
        .sort((a, b) => a.avgZ - b.avgZ);

      for (const item of sortedFaces) {
        if (item.avgDepth < 0.42) continue;
        const pts = item.face.indices.map((i) => projected[i]);
        ctx.beginPath();
        ctx.moveTo(pts[0].sx, pts[0].sy);
        for (let k = 1; k < pts.length; k++) {
          ctx.lineTo(pts[k].sx, pts[k].sy);
        }
        ctx.closePath();

        // Fresnel edge boost: faces near rim catch brighter holographic blue sheen
        const rimBoost = 1 - Math.abs(item.avgDepth - 0.68);
        const faceAlpha = standby
          ? 0.025
          : (item.face.isPentagon ? 0.08 : 0.045) * (0.6 + rimBoost * 0.9 + smoothedEnergy * 0.85);
        ctx.fillStyle = item.face.isPentagon
          ? `rgba(56, 189, 248, ${Math.min(0.24, faceAlpha)})`
          : `rgba(37, 99, 235, ${Math.min(0.18, faceAlpha)})`;
        ctx.fill();
      }

      // 5b) Dual-Pass Additive Bloom C60 Covalent Bonds (90 edges)
      const sortedEdges = C60.edges
        .map(([i, j]) => ({
          i,
          j,
          avgZ: (projected[i].z + projected[j].z) / 2,
          avgDepth: (projected[i].depthNorm + projected[j].depthNorm) / 2,
        }))
        .sort((a, b) => a.avgZ - b.avgZ);

      ctx.lineCap = 'round';
      for (const edge of sortedEdges) {
        const p1 = projected[edge.i];
        const p2 = projected[edge.j];

        // Soft electric-blue outer glow halo around front edges
        if (!standby && edge.avgDepth > 0.45) {
          ctx.strokeStyle = `rgba(37, 99, 235, ${0.14 + edge.avgDepth * (0.28 + smoothedEnergy * 0.2)})`;
          ctx.lineWidth = 4.2 + smoothedEnergy * 1.5;
          ctx.beginPath();
          ctx.moveTo(p1.sx, p1.sy);
          ctx.lineTo(p2.sx, p2.sy);
          ctx.stroke();
        }

        // Crisp luminous cyan-blue core bond
        const coreAlpha = standby
          ? 0.14 + edge.avgDepth * 0.25
          : 0.2 + edge.avgDepth * (0.72 + smoothedEnergy * 0.16);
        ctx.strokeStyle =
          edge.avgDepth > 0.65
            ? `rgba(186, 230, 253, ${Math.min(1, coreAlpha)})`
            : edge.avgDepth > 0.4
            ? `rgba(56, 189, 248, ${Math.min(1, coreAlpha)})`
            : `rgba(29, 78, 216, ${Math.min(1, coreAlpha)})`;
        ctx.lineWidth = edge.avgDepth > 0.6 ? 1.9 : 1.05;
        ctx.beginPath();
        ctx.moveTo(p1.sx, p1.sy);
        ctx.lineTo(p2.sx, p2.sy);
        ctx.stroke();
      }

      // 5c) 60 Glowing Carbon Nodes with Radial Halo
      const sortedVerts = [...projected].sort((a, b) => a.z - b.z);
      for (const v of sortedVerts) {
        const nodeR = 1.5 + v.depthNorm * (1.8 + smoothedEnergy * 1.4);
        const haloR = nodeR * (v.depthNorm > 0.6 ? 3.8 : 2.3);
        const nodeAlpha = standby ? 0.24 + v.depthNorm * 0.35 : 0.3 + v.depthNorm * 0.7;

        if (!standby && v.depthNorm > 0.48) {
          const vGlow = ctx.createRadialGradient(v.sx, v.sy, 0, v.sx, v.sy, haloR);
          vGlow.addColorStop(0, `rgba(224, 242, 254, ${Math.min(1, nodeAlpha)})`);
          vGlow.addColorStop(0.45, `rgba(56, 189, 248, ${nodeAlpha * 0.55})`);
          vGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.fillStyle = vGlow;
          ctx.beginPath();
          ctx.arc(v.sx, v.sy, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle =
          v.depthNorm > 0.68
            ? `rgba(240, 249, 255, ${nodeAlpha})`
            : `rgba(56, 189, 248, ${nodeAlpha})`;
        ctx.beginPath();
        ctx.arc(v.sx, v.sy, nodeR, 0, Math.PI * 2);
        ctx.fill();
      }

      // 6) Outer Calibrated JARVIS Horizon Ring
      const horizonR = baseRadius * 1.72;
      ctx.strokeStyle = standby ? 'rgba(56, 189, 248, 0.1)' : `rgba(56, 189, 248, ${0.22 + smoothedOut * 0.22})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 8]);
      ctx.beginPath();
      ctx.arc(cx, cy, horizonR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.restore();

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="JARVIS C60 Voice Core"
      className="relative group focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-full cursor-pointer select-none"
    >
      <canvas
        ref={canvasRef}
        className="w-[290px] h-[290px] sm:w-[360px] sm:h-[360px] lg:w-[400px] lg:h-[400px] transition-transform duration-300 group-hover:scale-[1.015]"
      />
    </button>
  );
};

function outOutOrIn(
  outBins: Uint8Array,
  inBins: Uint8Array,
  outLevel: number,
  inLevel: number,
  idx: number
): number {
  return outLevel > inLevel ? outBins[idx % 48] : inBins[idx % 48];
}
