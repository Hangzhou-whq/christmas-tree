import { useState, useMemo, useRef, useEffect, Suspense } from 'react';
import { Canvas, useFrame, extend } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  shaderMaterial,
  Float,
  Stars,
  Sparkles,
  Text
} from '@react-three/drei';
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { MathUtils } from 'three';
import * as random from 'maath/random';
import { GestureRecognizer, FilesetResolver, DrawingUtils } from "@mediapipe/tasks-vision";

const WORD_FONT =
  'https://cdn.jsdelivr.net/fontsource/fonts/playfair-display@latest/latin-700-normal.woff';

const HOLIDAY_WORDS = [
  'JOY', 'PEACE', 'HOPE', 'LOVE', 'DREAM', 'MAGIC', 'WONDER', 'GRACE',
  'MERRY', 'NOEL', 'CHEER', 'GLOW', 'WARMTH', 'SPARKLE', 'BELIEVE', 'HARMONY',
  'DELIGHT', 'SERENE', 'RADIANT', 'BLOOM', 'JINGLE', 'FESTIVE', 'BLISS', 'LIGHT',
  'TOGETHER', 'WISH', 'TWINKLE', 'COMFORT', 'KINDNESS', 'CELEBRATE', 'SNOWFALL', 'STARLIGHT',
];

const pseudoRandom = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

// --- 视觉配置 ---
const CONFIG = {
  colors: {
    emerald: '#004225', // 纯正祖母绿
    gold: '#FFD700',
    silver: '#ECEFF1',
    red: '#D32F2F',
    green: '#2E7D32',
    white: '#FFFFFF',   // 纯白色
    warmLight: '#FFD54F',
    lights: ['#FF0000', '#00FF00', '#0000FF', '#FFFF00'],
    warmGold: '#FFE8A8',
    burgundy: '#6B1428',
    champagne: '#D4C4A0',
    coolRim: '#6E8FAD',
    // 拍立得边框颜色池 (复古柔和色系)
    borders: ['#FFFAF0', '#F0E68C', '#E6E6FA', '#FFB6C1', '#98FB98', '#87CEFA', '#FFDAB9'],
    // 圣诞元素颜色
    giftColors: ['#D32F2F', '#FFD700', '#1976D2', '#2E7D32'],
    candyColors: ['#FF0000', '#FFFFFF']
  },
  counts: {
    foliage: 15000,
    wordOrnaments: 72,
    elements: 200,    // 圣诞元素数量
    lights: 1100,
    snowFar: 2200,
    snowMid: 700,
    snowNear: 180,
    starBursts: 14,
    luxuryOrnaments: 120
  },
  tree: { height: 29, radius: 11.8 },
};

// --- Shader Material (Foliage) ---
const FoliageMaterial = shaderMaterial(
  { uTime: 0, uColor: new THREE.Color(CONFIG.colors.emerald), uProgress: 0 },
  `uniform float uTime; uniform float uProgress; attribute vec3 aTargetPos; attribute float aRandom;
  varying vec2 vUv; varying float vMix;
  float cubicInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0; }
  void main() {
    vUv = uv;
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = (60.0 * (1.0 + aRandom)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
  }`,
  `uniform vec3 uColor; varying float vMix;
  void main() {
    float r = distance(gl_PointCoord, vec2(0.5)); if (r > 0.5) discard;
    vec3 finalColor = mix(uColor * 0.3, uColor * 1.2, vMix);
    gl_FragColor = vec4(finalColor, 1.0);
  }`
);
extend({ FoliageMaterial });

// --- Helper: Tree Shape ---
const treeRadiusAtU = (u: number) => CONFIG.tree.radius * (1 - u);
const treePointAt = (u: number, theta: number, radiusScale = 1) => {
  const r = treeRadiusAtU(u) * radiusScale;
  const y = u * CONFIG.tree.height - CONFIG.tree.height / 2;
  return new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta));
};

const getTreePosition = () => {
  const u = Math.random();
  const theta = Math.random() * Math.PI * 2;
  const r = treeRadiusAtU(u) * Math.sqrt(Math.random());
  const y = u * CONFIG.tree.height - CONFIG.tree.height / 2;
  return [r * Math.cos(theta), y, r * Math.sin(theta)];
};

const softSnowTexture = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const rad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rad.addColorStop(0, 'rgba(255,255,255,0.95)');
  rad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  rad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
})();

type SnowLayerProps = {
  count: number;
  spread: [number, number, number];
  size: [number, number];
  speed: number;
  opacity: number;
  depthWrite: boolean;
};

const LayeredSnow = () => {
  const layers: SnowLayerProps[] = useMemo(() => ([
    { count: CONFIG.counts.snowFar, spread: [120, 80, 100], size: [0.12, 0.35], speed: 0.35, opacity: 0.35, depthWrite: true },
    { count: CONFIG.counts.snowMid, spread: [90, 65, 70], size: [0.25, 0.65], speed: 0.55, opacity: 0.5, depthWrite: true },
    { count: CONFIG.counts.snowNear, spread: [55, 45, 35], size: [0.7, 1.6], speed: 0.85, opacity: 0.22, depthWrite: false },
  ]), []);

  return (
    <group>
      {layers.map((layer, idx) => (
        <SnowLayer key={idx} {...layer} />
      ))}
    </group>
  );
};

const SnowLayer = ({ count, spread, size, speed, opacity, depthWrite }: SnowLayerProps) => {
  const ref = useRef<THREE.Points>(null);
  const data = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * spread[0];
      positions[i * 3 + 1] = (Math.random() - 0.5) * spread[1];
      positions[i * 3 + 2] = (Math.random() - 0.5) * spread[2] - 20;
      phases[i] = Math.random() * Math.PI * 2;
    }
    return { positions, phases, pointSize: (size[0] + size[1]) * 0.55 };
  }, [count, size, spread]);

  useFrame((state, delta) => {
    if (!ref.current) return;
    const pos = ref.current.geometry.attributes.position as THREE.BufferAttribute;
    const t = state.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      let y = pos.getY(i) - delta * speed * (0.6 + (i % 7) * 0.06);
      let x = pos.getX(i) + Math.sin(t * 0.4 + data.phases[i]) * delta * 0.35;
      if (y < -spread[1] * 0.55) {
        y = spread[1] * 0.55;
        x = (Math.random() - 0.5) * spread[0];
      }
      pos.setX(i, x);
      pos.setY(i, y);
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        map={softSnowTexture}
        size={data.pointSize}
        sizeAttenuation
        transparent
        opacity={opacity}
        depthWrite={depthWrite}
        blending={THREE.AdditiveBlending}
        color="#f4f8ff"
        alphaTest={0.02}
      />
    </points>
  );
};

/** 行 0 = 字形顶部；从左到右读，避免幕墙灯牌镜像/倒置 */
const SKYLINE_FONT: Record<string, string[]> = {
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
};

const buildSkylineWordGrid = (word: string) => {
  const rows = 7;
  const cells: { row: number; col: number }[] = [];
  let colBase = 0;
  const gap = 2;
  for (const ch of word) {
    const glyph = SKYLINE_FONT[ch];
    if (!glyph) continue;
    const letterW = glyph[0].length;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < letterW; c++) {
        if (glyph[r][c] === '1') cells.push({ row: r, col: colBase + c });
      }
    }
    colBase += letterW + gap;
  }
  return { cells, cols: colBase - gap, rows };
};

const LiangSkylineSign = () => {
  const { cells, cols, rows } = useMemo(() => buildSkylineWordGrid('LIANG'), []);
  const cellW = 1.55;
  const cellH = 1.75;
  const width = cols * cellW;
  const height = rows * cellH;
  const centerY = 46;
  const z = -46;
  const topY = centerY + height / 2;

  return (
    <group>
      <mesh position={[0, centerY, z - 0.6]} renderOrder={1}>
        <boxGeometry args={[width + 6, height + 3.5, 3]} />
        <meshStandardMaterial color="#121018" roughness={0.92} metalness={0.08} />
      </mesh>
      {cells.map((cell, idx) => {
        const tint = pseudoRandom(idx + 7) > 0.22 ? '#ffe8c8' : '#fffaf0';
        const intensity = 1.35 + pseudoRandom(idx + 11) * 1;
        const x = (cell.col - (cols - 1) / 2) * cellW;
        const y = topY - cell.row * cellH - cellH * 0.5;
        return (
          <mesh key={idx} position={[x, y, z + 1.2]} renderOrder={20}>
            <boxGeometry args={[1.02, 1.22, 0.18]} />
            <meshStandardMaterial
              color={tint}
              emissive={tint}
              emissiveIntensity={intensity}
              toneMapped={false}
              roughness={0.3}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
};

const BuildingBlock = ({
  x, z, w, h, d, seed, detail,
}: { x: number; z: number; w: number; h: number; d: number; seed: number; detail: boolean }) => {
  const warmWin = ['#ffe9cc', '#ffd9a8', '#fff4e0', '#e8d4b8'];
  const cols = Math.max(2, Math.floor(w * 1.1));
  const rows = Math.max(3, Math.floor(h / 2.1));
  const bodyColor = pseudoRandom(seed) > 0.5 ? '#2a2630' : '#322c38';

  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        <meshStandardMaterial color={bodyColor} roughness={0.82} metalness={0.08} />
      </mesh>
      <mesh position={[0, h + 0.22, 0]}>
        <boxGeometry args={[w * 1.02, 0.35, d * 1.02]} />
        <meshStandardMaterial color="#3d3544" roughness={0.75} metalness={0.12} />
      </mesh>
      {detail && pseudoRandom(seed + 4) > 0.35 && (
        <mesh position={[0, h * 0.55, d / 2 + 0.14]}>
          <boxGeometry args={[w * 0.25, h * 0.7, 0.2]} />
          <meshStandardMaterial color="#4a5568" emissive="#b8cce0" emissiveIntensity={0.25} roughness={0.5} metalness={0.2} />
        </mesh>
      )}
      {detail &&
        Array.from({ length: rows * cols }, (_, idx) => {
          const row = Math.floor(idx / cols);
          const col = idx % cols;
          const id = seed * 1000 + idx;
          if (pseudoRandom(id) < 0.38) return null;
          const warm = warmWin[Math.floor(pseudoRandom(id + 1) * warmWin.length)];
          const warmBias = pseudoRandom(id + 2);
          const tint = warmBias > 0.78 ? '#c8ddf0' : warm;
          const intensity = 0.35 + pseudoRandom(id + 3) * 0.9;
          return (
            <mesh
              key={idx}
              position={[
                (col - (cols - 1) / 2) * (w / (cols + 0.5)),
                1.4 + row * (h / (rows + 1)),
                d / 2 + 0.08,
              ]}
            >
              <boxGeometry args={[0.38, 0.52, 0.12]} />
              <meshStandardMaterial color={tint} emissive={tint} emissiveIntensity={intensity} toneMapped={false} roughness={0.4} />
            </mesh>
          );
        })}
    </group>
  );
};

const NightCityscape = () => {
  const { front, back } = useMemo(() => {
    const frontSlots = [-38, -28, 28, 38];
    const front = frontSlots.map((x, i) => ({
      x,
      z: -34 - pseudoRandom(i) * 5,
      w: 5 + pseudoRandom(i + 1) * 3.5,
      h: 12 + pseudoRandom(i + 2) * 14,
      d: 6 + pseudoRandom(i + 3) * 3,
      seed: i + 1,
    }));
    const back = Array.from({ length: 6 }, (_, i) => ({
      x: (i - 2.5) * 16,
      z: -54 - pseudoRandom(i + 8) * 8,
      w: 6 + pseudoRandom(i + 9) * 4,
      h: 18 + pseudoRandom(i + 10) * 12,
      d: 8 + pseudoRandom(i + 11) * 3,
      seed: i + 20,
    }));
    return { front, back };
  }, []);

  return (
    <group position={[0, -17, 0]}>
      <LiangSkylineSign />
      {back.map((b, i) => (
        <BuildingBlock key={`b-${i}`} {...b} detail={false} />
      ))}
      {front.map((b, i) => (
        <BuildingBlock key={`f-${i}`} {...b} detail={pseudoRandom(i + 50) > 0.55} />
      ))}
      {[-28, -8, 12, 30].map((lx, i) => (
        <group key={lx} position={[lx, 0, -32 - (i % 2) * 4]}>
          <mesh position={[0, 2.2, 0]}>
            <cylinderGeometry args={[0.08, 0.12, 4.4, 8]} />
            <meshStandardMaterial color="#4a4038" metalness={0.5} roughness={0.45} />
          </mesh>
          <mesh position={[0, 4.6, 0]}>
            <sphereGeometry args={[0.35, 10, 10]} />
            <meshStandardMaterial color="#fff0d8" emissive="#ffddb0" emissiveIntensity={1.8} toneMapped={false} />
          </mesh>
          <pointLight position={[0, 4.5, 0.5]} color="#ffd8a8" intensity={12} distance={16} decay={2} />
        </group>
      ))}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -8]} receiveShadow>
        <planeGeometry args={[160, 70]} />
        <meshStandardMaterial color="#1a1412" roughness={0.95} metalness={0.05} />
      </mesh>
    </group>
  );
};

const SpiralNeonRibbon = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const coreRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloRef = useRef<THREE.MeshBasicMaterial>(null);
  const { coreGeo, haloGeo } = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    const turns = 5.5;
    const steps = 320;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const y = u * CONFIG.tree.height - CONFIG.tree.height / 2;
      const r = treeRadiusAtU(u) * 0.88;
      const theta = u * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(r * Math.cos(theta), y, r * Math.sin(theta)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return {
      coreGeo: new THREE.TubeGeometry(curve, 280, 0.05, 6, false),
      haloGeo: new THREE.TubeGeometry(curve, 280, 0.14, 6, false),
    };
  }, []);

  useFrame((_, delta) => {
    const target = state === 'FORMED' ? 1 : 0;
    const intensity = MathUtils.damp(coreRef.current?.emissiveIntensity ?? 0, target * 3.5, 3, delta);
    if (coreRef.current) coreRef.current.emissiveIntensity = intensity;
    if (haloRef.current) haloRef.current.opacity = intensity * 0.25;
  });

  return (
    <group>
      <mesh geometry={haloGeo}>
        <meshBasicMaterial ref={haloRef} color="#fff8f0" transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
      <mesh geometry={coreGeo}>
        <meshStandardMaterial
          ref={coreRef}
          color="#fffaf5"
          emissive="#fff5e8"
          emissiveIntensity={0}
          metalness={0.1}
          roughness={0.2}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
};

const StarBurstSprite = ({ scale = 1 }: { scale?: number }) => {
  const geo = useMemo(() => new THREE.PlaneGeometry(1, 0.12), []);
  return (
    <group scale={[scale, scale, scale]}>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} geometry={geo} rotation={[0, 0, (Math.PI / 4) * i]}>
          <meshBasicMaterial color="#fffdf5" transparent opacity={0.92} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
      <mesh>
        <circleGeometry args={[0.12, 16]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.85} blending={THREE.AdditiveBlending} toneMapped={false} />
      </mesh>
    </group>
  );
};

const StarBurstLights = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const groupRef = useRef<THREE.Group>(null);
  const data = useMemo(() => {
    return Array.from({ length: CONFIG.counts.starBursts }, (_, i) => {
      const u = 0.18 + (i / CONFIG.counts.starBursts) * 0.72;
      const theta = (i / CONFIG.counts.starBursts) * Math.PI * 2 * 2.3;
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50);
      return {
        targetPos: treePointAt(u, theta, 0.98),
        chaosPos,
        currentPos: chaosPos.clone(),
        scale: 0.9 + (u * 0.6),
        spin: (Math.random() - 0.5) * 0.6,
      };
    });
  }, []);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const formed = state === 'FORMED';
    groupRef.current.children.forEach((child, i) => {
      const d = data[i];
      const target = formed ? d.targetPos : d.chaosPos;
      d.currentPos.lerp(target, delta * (formed ? 2.2 : 0.8));
      child.position.copy(d.currentPos);
      child.rotation.z += delta * d.spin;
      child.visible = formed || d.currentPos.distanceTo(d.chaosPos) > 2;
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((d, i) => (
        <group key={i}>
          <StarBurstSprite scale={d.scale} />
        </group>
      ))}
    </group>
  );
};

// --- Component: Foliage ---
const Foliage = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const materialRef = useRef<any>(null);
  const { positions, targetPositions, randoms } = useMemo(() => {
    const count = CONFIG.counts.foliage;
    const positions = new Float32Array(count * 3); const targetPositions = new Float32Array(count * 3); const randoms = new Float32Array(count);
    const spherePoints = random.inSphere(new Float32Array(count * 3), { radius: 32 }) as Float32Array;
    for (let i = 0; i < count; i++) {
      positions[i*3] = spherePoints[i*3]; positions[i*3+1] = spherePoints[i*3+1]; positions[i*3+2] = spherePoints[i*3+2];
      const [tx, ty, tz] = getTreePosition();
      targetPositions[i*3] = tx; targetPositions[i*3+1] = ty; targetPositions[i*3+2] = tz;
      randoms[i] = Math.random();
    }
    return { positions, targetPositions, randoms };
  }, []);
  useFrame((rootState, delta) => {
    if (materialRef.current) {
      materialRef.current.uTime = rootState.clock.elapsedTime;
      const targetProgress = state === 'FORMED' ? 1 : 0;
      materialRef.current.uProgress = MathUtils.damp(materialRef.current.uProgress, targetProgress, 1.5, delta);
    }
  });
  return (
    <points>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aTargetPos" args={[targetPositions, 3]} />
        <bufferAttribute attach="attributes-aRandom" args={[randoms, 1]} />
      </bufferGeometry>
      {/* @ts-ignore */}
      <foliageMaterial ref={materialRef} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
    </points>
  );
};

// --- 英文词饰（替代拍立得照片）---
const WordOrnaments = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.wordOrnaments;
  const groupRef = useRef<THREE.Group>(null);
  const plaqueGeo = useMemo(() => new THREE.PlaneGeometry(1.35, 0.48), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map((_, i) => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 65, (Math.random() - 0.5) * 65, (Math.random() - 0.5) * 65);
      const u = 0.12 + Math.random() * 0.82;
      const theta = Math.random() * Math.PI * 2;
      const targetPos = treePointAt(u, theta, 0.96);
      const isBig = Math.random() < 0.14;
      const scale = isBig ? 1.55 : 0.72 + Math.random() * 0.45;
      const weight = 0.85 + Math.random() * 1.1;
      const word = HOLIDAY_WORDS[i % HOLIDAY_WORDS.length];
      const rotationSpeed = {
        x: (Math.random() - 0.5) * 0.8,
        y: (Math.random() - 0.5) * 0.8,
        z: (Math.random() - 0.5) * 0.8,
      };
      return {
        word,
        chaosPos,
        targetPos,
        scale,
        weight,
        currentPos: chaosPos.clone(),
        chaosRotation: new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI),
        rotationSpeed,
        wobbleOffset: Math.random() * 10,
        wobbleSpeed: 0.45 + Math.random() * 0.5,
        glow: 0.25 + Math.random() * 0.35,
      };
    });
  }, [count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;

    groupRef.current.children.forEach((group, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * (isFormed ? 0.85 * objData.weight : 0.45));
      group.position.copy(objData.currentPos);

      if (isFormed) {
        const targetLookPos = new THREE.Vector3(group.position.x * 2, group.position.y + 0.4, group.position.z * 2);
        group.lookAt(targetLookPos);
        group.rotation.x += Math.sin(time * objData.wobbleSpeed + objData.wobbleOffset) * 0.035;
        group.rotation.z += Math.cos(time * objData.wobbleSpeed * 0.85 + objData.wobbleOffset) * 0.035;
      } else {
        group.rotation.x += delta * objData.rotationSpeed.x;
        group.rotation.y += delta * objData.rotationSpeed.y;
        group.rotation.z += delta * objData.rotationSpeed.z;
      }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => (
        <group key={i} scale={[obj.scale, obj.scale, obj.scale]} rotation={state === 'CHAOS' ? obj.chaosRotation : [0, 0, 0]}>
          <mesh geometry={plaqueGeo} position={[0, 0, -0.03]}>
            <meshStandardMaterial
              color="#2c2218"
              emissive={CONFIG.colors.warmGold}
              emissiveIntensity={obj.glow}
              metalness={0.55}
              roughness={0.35}
            />
          </mesh>
          <Text
            font={WORD_FONT}
            fontSize={0.22}
            color="#fff9ee"
            anchorX="center"
            anchorY="middle"
            outlineWidth={0.012}
            outlineColor="#6b4e18"
            letterSpacing={0.04}
            maxWidth={1.25}
          >
            {obj.word}
          </Text>
        </group>
      ))}
    </group>
  );
};

// --- 装饰球 + 金属圆环 ---
const LuxuryOrnaments = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.luxuryOrnaments;
  const groupRef = useRef<THREE.Group>(null);

  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(0.5, 24, 24), []);
  const torusGeometry = useMemo(() => new THREE.TorusGeometry(0.58, 0.075, 12, 28), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 55, (Math.random() - 0.5) * 55, (Math.random() - 0.5) * 55);
      const u = 0.12 + Math.random() * 0.82;
      const theta = Math.random() * Math.PI * 2;
      const targetPos = treePointAt(u, theta, 0.94);
      const type = Math.random();
      let variant: 'matte' | 'burgundy' | 'ring';
      if (type < 0.38) variant = 'matte';
      else if (type < 0.72) variant = 'burgundy';
      else variant = 'ring';
      const scale = variant === 'ring' ? 0.75 + Math.random() * 0.45 : 0.45 + Math.random() * 0.35;
      const rotationSpeed = { x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 1.2, z: (Math.random() - 0.5) * 1.2 };
      return {
        variant,
        chaosPos,
        targetPos,
        scale,
        currentPos: chaosPos.clone(),
        chaosRotation: new THREE.Euler(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI),
        rotationSpeed,
        glow: Math.random() > 0.55,
      };
    });
  }, [count]);

  useFrame((_, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    groupRef.current.children.forEach((child, i) => {
      const mesh = child as THREE.Mesh;
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * (isFormed ? 1.6 : 0.55));
      mesh.position.copy(objData.currentPos);
      mesh.rotation.x += delta * objData.rotationSpeed.x;
      mesh.rotation.y += delta * objData.rotationSpeed.y;
      mesh.rotation.z += delta * objData.rotationSpeed.z;
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((obj, i) => {
        const geometry = obj.variant === 'ring' ? torusGeometry : sphereGeometry;
        const matProps =
          obj.variant === 'matte'
            ? { color: '#f3ece4', roughness: 0.88, metalness: 0.05, emissive: '#fff5e8', emissiveIntensity: obj.glow ? 0.35 : 0.08 }
            : obj.variant === 'burgundy'
              ? { color: CONFIG.colors.burgundy, roughness: 0.18, metalness: 0.55, emissive: '#4a0818', emissiveIntensity: obj.glow ? 0.5 : 0.15 }
              : { color: CONFIG.colors.champagne, roughness: 0.22, metalness: 0.92, emissive: CONFIG.colors.warmGold, emissiveIntensity: 0.45 };
        return (
          <mesh key={i} scale={[obj.scale, obj.scale, obj.scale]} geometry={geometry} rotation={obj.chaosRotation}>
            <meshStandardMaterial {...matProps} />
          </mesh>
        );
      })}
    </group>
  );
};

// --- 树身满天星暖金灯串 ---
const StarStringLights = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const count = CONFIG.counts.lights;
  const groupRef = useRef<THREE.Group>(null);
  const geometry = useMemo(() => new THREE.SphereGeometry(0.35, 6, 6), []);

  const data = useMemo(() => {
    return new Array(count).fill(0).map(() => {
      const chaosPos = new THREE.Vector3((Math.random() - 0.5) * 65, (Math.random() - 0.5) * 65, (Math.random() - 0.5) * 65);
      const u = Math.random();
      const theta = Math.random() * Math.PI * 2;
      const targetPos = treePointAt(u, theta, 0.82 + Math.random() * 0.12);
      const tier = u < 0.35 ? 0.85 : u < 0.7 ? 1 : 1.15;
      const speed = 1.2 + Math.random() * 2.8;
      return { chaosPos, targetPos, tier, speed, currentPos: chaosPos.clone(), timeOffset: Math.random() * 100, seed: Math.random() };
    });
  }, [count]);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    const isFormed = state === 'FORMED';
    const time = stateObj.clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const objData = data[i];
      const target = isFormed ? objData.targetPos : objData.chaosPos;
      objData.currentPos.lerp(target, delta * (isFormed ? 2.4 : 0.6));
      const mesh = child as THREE.Mesh;
      mesh.position.copy(objData.currentPos);
      const flick = (Math.sin(time * objData.speed + objData.timeOffset) + 1) * 0.5;
      const base = 0.35 + objData.seed * 0.45;
      const intensity = isFormed ? (1.8 + flick * 5.5) * objData.tier * base : 0;
      mesh.scale.setScalar(0.05 + objData.tier * 0.03 + flick * 0.02);
      if (mesh.material) {
        (mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = intensity;
      }
    });
  });

  return (
    <group ref={groupRef}>
      {data.map((_, i) => (
        <mesh key={i} geometry={geometry}>
          <meshStandardMaterial
            color={CONFIG.colors.warmGold}
            emissive={CONFIG.colors.warmGold}
            emissiveIntensity={0}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
};

// --- 树顶立体八角发光星 ---
const TopStar = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const groupRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.MeshStandardMaterial>(null);

  const starShape = useMemo(() => {
    const shape = new THREE.Shape();
    const outerRadius = 2.15;
    const innerRadius = 0.95;
    const points = 8;
    for (let i = 0; i < points * 2; i++) {
      const radius = i % 2 === 0 ? outerRadius : innerRadius;
      const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
      if (i === 0) shape.moveTo(radius * Math.cos(angle), radius * Math.sin(angle));
      else shape.lineTo(radius * Math.cos(angle), radius * Math.sin(angle));
    }
    shape.closePath();
    return shape;
  }, []);

  const starGeometry = useMemo(() => new THREE.ExtrudeGeometry(starShape, {
    depth: 0.55,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.1,
    bevelSegments: 4,
  }), [starShape]);

  const goldMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: '#fff4cc',
    emissive: CONFIG.colors.warmGold,
    emissiveIntensity: 2.2,
    roughness: 0.12,
    metalness: 0.85,
    toneMapped: false,
  }), []);

  useFrame((stateObj, delta) => {
    if (!groupRef.current) return;
    groupRef.current.rotation.y += delta * 0.45;
    const targetScale = state === 'FORMED' ? 1 : 0;
    groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), delta * 3);
    if (glowRef.current) {
      const pulse = 2 + Math.sin(stateObj.clock.elapsedTime * 2.4) * 0.8;
      glowRef.current.emissiveIntensity = pulse * targetScale;
    }
  });

  return (
    <group ref={groupRef} position={[0, CONFIG.tree.height / 2 + 2.2, 0]}>
      <Float speed={1.8} rotationIntensity={0.15} floatIntensity={0.18}>
        <mesh geometry={starGeometry} material={goldMaterial} />
        <group scale={2.6}>
          <StarBurstSprite scale={1.2} />
        </group>
        <pointLight color={CONFIG.colors.warmGold} intensity={state === 'FORMED' ? 80 : 0} distance={28} decay={2} />
      </Float>
      <mesh position={[0, 0, -0.4]} scale={3.2}>
        <sphereGeometry args={[0.35, 12, 12]} />
        <meshStandardMaterial ref={glowRef} color="#fff8e0" emissive="#ffe8a0" emissiveIntensity={2} transparent opacity={0.2} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
};

// --- Main Scene Experience ---
const Experience = ({ sceneState }: { sceneState: 'CHAOS' | 'FORMED' }) => {
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 10, 58]} fov={46} />
      <OrbitControls
        enablePan={false}
        enableZoom
        minDistance={34}
        maxDistance={125}
        autoRotate={sceneState === 'FORMED'}
        autoRotateSpeed={0.3}
        maxPolarAngle={Math.PI / 1.7}
        rotateSpeed={0.55}
      />

      <color attach="background" args={['#02040a']} />
      <fog attach="fog" args={['#03050c', 62, 145]} />
      <Stars radius={120} depth={60} count={2800} factor={3.5} saturation={0} fade speed={0.35} />

      <ambientLight intensity={0.22} color="#0c1420" />
      <hemisphereLight color="#c8dae8" groundColor="#1a100e" intensity={0.38} />
      <directionalLight position={[-25, 22, -35]} intensity={0.28} color="#a8bdd4" />
      <pointLight position={[8, 18, 24]} intensity={120} color={CONFIG.colors.warmLight} />
      <pointLight position={[-18, 8, 16]} intensity={55} color={CONFIG.colors.warmGold} />
      <pointLight position={[0, -8, 20]} intensity={18} color="#4a6080" />

      <NightCityscape />
      <LayeredSnow />
      <group position={[0, -7.5, 0]}>
        <Foliage state={sceneState} />
        <Suspense fallback={null}>
          <SpiralNeonRibbon state={sceneState} />
          <StarStringLights state={sceneState} />
          <StarBurstLights state={sceneState} />
          <LuxuryOrnaments state={sceneState} />
          <WordOrnaments state={sceneState} />
          <TopStar state={sceneState} />
        </Suspense>
        <Sparkles count={320} scale={42} size={5} speed={0.25} opacity={0.28} color={CONFIG.colors.warmGold} />
      </group>

      <EffectComposer>
        <Bloom luminanceThreshold={0.35} luminanceSmoothing={0.22} intensity={2.35} radius={0.62} mipmapBlur />
        <Vignette eskil={false} offset={0.12} darkness={0.95} />
      </EffectComposer>
    </>
  );
};

// --- Gesture Controller ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const GestureController = ({ onGesture, onStatus, debugMode }: any) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let gestureRecognizer: GestureRecognizer;
    let requestRef: number;

    const setup = async () => {
      onStatus("DOWNLOADING AI...");
      try {
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
        gestureRecognizer = await GestureRecognizer.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 1
        });
        onStatus("REQUESTING CAMERA...");
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play();
            onStatus("AI READY: SHOW HAND");
            predictWebcam();
          }
        } else {
            onStatus("ERROR: CAMERA PERMISSION DENIED");
        }
      } catch (err: any) {
        onStatus(`ERROR: ${err.message || 'MODEL FAILED'}`);
      }
    };

    const predictWebcam = () => {
      if (gestureRecognizer && videoRef.current && canvasRef.current) {
        if (videoRef.current.videoWidth > 0) {
            const results = gestureRecognizer.recognizeForVideo(videoRef.current, Date.now());
            const ctx = canvasRef.current.getContext("2d");
            if (ctx && debugMode) {
                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
                canvasRef.current.width = videoRef.current.videoWidth; canvasRef.current.height = videoRef.current.videoHeight;
                if (results.landmarks) for (const landmarks of results.landmarks) {
                        const drawingUtils = new DrawingUtils(ctx);
                        drawingUtils.drawConnectors(landmarks, GestureRecognizer.HAND_CONNECTIONS, { color: "#FFD700", lineWidth: 2 });
                        drawingUtils.drawLandmarks(landmarks, { color: "#FF0000", lineWidth: 1 });
                }
            } else if (ctx && !debugMode) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

            if (results.gestures.length > 0) {
              const name = results.gestures[0][0].categoryName;
              const score = results.gestures[0][0].score;
              if (score > 0.4) {
                if (name === "Open_Palm") onGesture("CHAOS");
                if (name === "Closed_Fist") onGesture("FORMED");
                if (debugMode) onStatus(`DETECTED: ${name}`);
              }
            } else if (debugMode) {
              onStatus(results.landmarks.length > 0 ? "AI READY: 握拳/张开" : "AI READY: NO HAND");
            }
        }
        requestRef = requestAnimationFrame(predictWebcam);
      }
    };
    setup();
    return () => cancelAnimationFrame(requestRef);
  }, [onGesture, onStatus, debugMode]);

  return (
    <>
      <video ref={videoRef} style={{ opacity: debugMode ? 0.6 : 0, position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', zIndex: debugMode ? 100 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} playsInline muted autoPlay />
      <canvas ref={canvasRef} style={{ position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', height: debugMode ? 'auto' : '1px', zIndex: debugMode ? 101 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} />
    </>
  );
};

// --- App Entry ---
export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<'CHAOS' | 'FORMED'>('CHAOS');
  const [, setAiStatus] = useState("");

  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#000', position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas dpr={[1, 2]} gl={{ toneMapping: THREE.ReinhardToneMapping }} shadows>
            <Experience sceneState={sceneState} />
        </Canvas>
      </div>
      <GestureController onGesture={setSceneState} onStatus={setAiStatus} debugMode={false} />

      <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 10 }}>
        <button onClick={() => setSceneState(s => s === 'CHAOS' ? 'FORMED' : 'CHAOS')} style={{ padding: '12px 30px', backgroundColor: 'rgba(0,0,0,0.5)', border: '1px solid rgba(255, 215, 0, 0.5)', color: '#FFD700', fontFamily: 'serif', fontSize: '14px', fontWeight: 'bold', letterSpacing: '3px', textTransform: 'uppercase', cursor: 'pointer', backdropFilter: 'blur(4px)' }}>
           {sceneState === 'CHAOS' ? 'Assemble Tree' : 'Disperse'}
        </button>
      </div>
    </div>
  );
}