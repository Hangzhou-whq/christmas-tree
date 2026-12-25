import { useState, useMemo, useRef, useEffect, Suspense, useCallback, type CSSProperties } from 'react';
import { Canvas, useFrame, extend, useThree } from '@react-three/fiber';
import {
  OrbitControls,
  PerspectiveCamera,
  shaderMaterial,
  Float,
  Stars,
  Sparkles,
  Text,
  Billboard,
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
    lavender: '#D4A5F5',
    lilac: '#C8A2E8',
    softPink: '#F0B8E8',
    mistWhite: '#F5F0FF',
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
    luxuryOrnaments: 120,
    galaxySpiral: 144000,
    airSnowflakes: 56,
  },
  tree: { height: 29, radius: 11.8 },
};

// --- Shader Material (Foliage) ---
const FoliageMaterial = shaderMaterial(
  {
    uTime: 0,
    uColor: new THREE.Color(CONFIG.colors.emerald),
    uAccentColor: new THREE.Color(CONFIG.colors.lilac),
    uProgress: 0,
  },
  `uniform float uTime; uniform float uProgress; attribute vec3 aTargetPos; attribute float aRandom;
  varying vec2 vUv; varying float vMix; varying float vRand;
  float cubicInOut(float t) { return t < 0.5 ? 4.0 * t * t * t : 0.5 * pow(2.0 * t - 2.0, 3.0) + 1.0; }
  void main() {
    vUv = uv;
    vec3 noise = vec3(sin(uTime * 1.5 + position.x), cos(uTime + position.y), sin(uTime * 1.5 + position.z)) * 0.15;
    float t = cubicInOut(uProgress);
    vec3 finalPos = mix(position, aTargetPos + noise, t);
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    gl_PointSize = (110.0 * (1.0 + aRandom)) / -mvPosition.z;
    gl_Position = projectionMatrix * mvPosition;
    vMix = t;
    vRand = aRandom;
  }`,
  `uniform vec3 uColor; uniform vec3 uAccentColor; varying float vMix; varying float vRand;
  void main() {
    float r = distance(gl_PointCoord, vec2(0.5)); if (r > 0.5) discard;
    float soft = 1.0 - smoothstep(0.15, 0.5, r);
    vec3 body = mix(uColor * 0.55, mix(uColor, uAccentColor, 0.55) * 1.55, vMix);
    float tw = 0.78 + 0.22 * sin(vRand * 31.0 + vMix * 8.0);
    gl_FragColor = vec4(body * tw, soft);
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

const TREE_GROUP_Y = -7.5;
const TREE_BASE_LOCAL_Y = -CONFIG.tree.height / 2;
/** 与 NightCityscape 地面同高（world -17） */
const GROUND_PLANE_LOCAL_Y = -17 - TREE_GROUP_Y;

const triColorStardustSprite = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const rad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rad.addColorStop(0, 'rgba(255, 232, 210, 0.72)');
  rad.addColorStop(0.28, 'rgba(230, 190, 235, 0.42)');
  rad.addColorStop(0.55, 'rgba(245, 170, 210, 0.22)');
  rad.addColorStop(1, 'rgba(90, 50, 70, 0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
})();

const STARDUST_PURPLE = ['#e8d4ff', '#d4b5f0', '#c8a8e8', '#b08ad8', '#9a72c8', '#8a62b8', '#ccb0e8'];
const STARDUST_GOLD = ['#fff0d8', '#f5e6c8', '#e8d4a8', '#dfc68a', '#f0dfa8', '#ffecc8'];
const STARDUST_PINK = ['#fad8ec', '#f5c6e0', '#f0b8d8', '#e8a8c8', '#ddb0c8', '#f8dce8'];

const pickStardustColor = (seed: number) => {
  const purple = STARDUST_PURPLE.map((h) => new THREE.Color(h));
  const gold = STARDUST_GOLD.map((h) => new THREE.Color(h));
  const pink = STARDUST_PINK.map((h) => new THREE.Color(h));
  const roll = pseudoRandom(seed);

  const pick = (arr: THREE.Color[], s: number) => arr[Math.floor(pseudoRandom(s) * arr.length)];

  let base: THREE.Color;
  if (roll < 0.4) {
    base = pick(purple, seed + 10);
  } else if (roll < 0.75) {
    base = pick(gold, seed + 11);
  } else {
    base = pick(pink, seed + 12);
  }

  if (pseudoRandom(seed + 16) > 0.72) {
    const other =
      roll < 0.4 ? pick(pseudoRandom(seed + 17) > 0.5 ? gold : pink, seed + 18)
        : roll < 0.75 ? pick(pseudoRandom(seed + 17) > 0.5 ? purple : pink, seed + 18)
          : pick(pseudoRandom(seed + 17) > 0.5 ? purple : gold, seed + 18);
    base = base.clone().lerp(other, 0.18 + pseudoRandom(seed + 19) * 0.28);
  }
  return base;
};

type StardustSeed = {
  arm: number;
  radius: number;
  radius0: number;
  perp: number;
  perpAmp: number;
  yJitter: number;
  phase: number;
  drift: number;
  lift: number;
  fusion: number;
  baseR: number;
  baseG: number;
  baseB: number;
};

const GALAXY_ARMS = 4;
const GALAXY_MAX_R = 54;
const GALAXY_PITCH = 0.36;
const GALAXY_SPIN = 0.07;
const ARM_WIDTH_SCALE = [1.08, 0.86, 1.18, 0.94];
const ARM_START_R = 4.2;

/** 外围柔和消散，无硬圆边 */
const galaxyRimFade = (radius: number) => {
  const t = radius / GALAXY_MAX_R;
  return Math.exp(-t * t * 0.92) * (1 - Math.pow(MathUtils.clamp((t - 0.72) / 0.34, 0, 1), 1.35));
};

/** 近中心宽、向外收窄 */
const armHalfWidth = (arm: number, radius: number, mode: 'core' | 'flow' | 'veil' | 'dust') => {
  const t = MathUtils.clamp((radius - ARM_START_R) / (GALAXY_MAX_R - ARM_START_R), 0, 1);
  const taper = Math.pow(1 - t, 1.25);
  const base = 1.1 + taper * 8.6;
  const modeMul = mode === 'dust' ? 1.35 : mode === 'veil' ? 1.55 : mode === 'core' ? 0.7 : 1;
  return base * ARM_WIDTH_SCALE[arm] * modeMul;
};

/** 对数螺旋：角度随半径弯曲，不是同心圆 */
const spiralTheta = (arm: number, radius: number) => {
  const r = Math.max(radius, 1.4);
  return (arm / GALAXY_ARMS) * Math.PI * 2 + Math.log(r / 1.4) / GALAXY_PITCH;
};

const galaxyPoint = (arm: number, radius: number, perp: number, spin: number) => {
  const theta = spiralTheta(arm, radius) + spin;
  const nx = -Math.sin(theta);
  const nz = Math.cos(theta);
  return {
    x: Math.cos(theta) * radius + nx * perp,
    z: Math.sin(theta) * radius + nz * perp,
  };
};

/** 以螺旋中心线为骨架，向两侧随机扩散成粒子云 */
const sampleGalaxySeed = (seed: number, mode: 'core' | 'flow' | 'veil' | 'dust') => {
  const arm = Math.floor(pseudoRandom(seed) * GALAXY_ARMS);
  const radialBias = mode === 'dust' ? 1.15 : mode === 'core' ? 1.55 : 1.35;
  const t = Math.pow(pseudoRandom(seed + 1), radialBias);
  const radius = ARM_START_R + t * (GALAXY_MAX_R - ARM_START_R);
  const halfW = armHalfWidth(arm, radius, mode);
  const stray = pseudoRandom(seed + 6) > (mode === 'veil' || mode === 'dust' ? 0.78 : 0.9);
  const tail = Math.pow(pseudoRandom(seed + 2), stray ? 0.35 : 0.62);
  const sign = pseudoRandom(seed + 3) > 0.5 ? 1 : -1;
  const jitter = (pseudoRandom(seed + 4) - 0.5) * halfW * 0.35;
  const perp = sign * tail * halfW * (stray ? 2.4 : 1) + jitter;
  const along = (pseudoRandom(seed + 5) - 0.5) * (0.8 + (1 - t) * 2.4);
  const r = Math.max(ARM_START_R * 0.7, radius + along);
  const { x, z } = galaxyPoint(arm, r, perp, 0);
  return { arm, radius: r, perp, perpAmp: 0.35 + pseudoRandom(seed + 7) * 0.9, x, z };
};

/** 树底紫金粉螺旋星系：多旋臂、无硬边界，与树干自然融合 */
const TreeBaseGalaxySpiral = ({ state }: { state: 'CHAOS' | 'FORMED' }) => {
  const pointsRef = useRef<THREE.Points>(null);
  const fineRef = useRef<THREE.Points>(null);
  const veilRef = useRef<THREE.Points>(null);
  const dustRef = useRef<THREE.Points>(null);
  const matRef = useRef<THREE.PointsMaterial>(null);
  const fineMatRef = useRef<THREE.PointsMaterial>(null);
  const veilMatRef = useRef<THREE.PointsMaterial>(null);
  const dustMatRef = useRef<THREE.PointsMaterial>(null);
  const progress = useRef(0);
  const count = CONFIG.counts.galaxySpiral;
  const mainCount = Math.floor(count * 0.06);
  const fineCount = Math.floor(count * 0.36);
  const veilCount = Math.floor(count * 0.28);
  const dustCount = count - mainCount - fineCount - veilCount;
  const baseY = GROUND_PLANE_LOCAL_Y + 0.07;

  const particlePack = useMemo(() => {
    const build = (total: number, seedOff: number, mode: 'core' | 'flow' | 'veil' | 'dust') => {
      const seeds: StardustSeed[] = [];
      const positions = new Float32Array(total * 3);
      const colors = new Float32Array(total * 3);
      let ptr = 0;

      const pushXZ = (
        sample: ReturnType<typeof sampleGalaxySeed>,
        yJ: number,
        seed: number,
        density = 1,
        force = false,
      ) => {
        if (ptr >= total) return;
        const { x, z } = sample;
        const radius = Math.hypot(x, z);
        const fade = galaxyRimFade(radius) * density;
        const minFade = mode === 'dust' ? 0.03 : mode === 'veil' ? 0.04 : 0.05;
        if (!force && fade < minFade) return;

        const coreGlow = Math.exp(-((radius / 11) ** 2)) * 0.35;
        const armFade = 0.42 + (1 - MathUtils.clamp(radius / GALAXY_MAX_R, 0, 1)) * 0.5;
        const pick = pickStardustColor(seed);
        const bright = mode === 'core' || pseudoRandom(seed + 9) > 0.92;
        const gain = Math.max(0.12, armFade * fade) * (bright ? 1.18 : 1);
        const gr = pick.r * gain;
        const gg = pick.g * gain;
        const gb = pick.b * gain;

        seeds.push({
          arm: sample.arm,
          radius: sample.radius,
          radius0: sample.radius,
          perp: sample.perp,
          perpAmp: sample.perpAmp,
          yJitter: yJ,
          phase: pseudoRandom(seed + 1) * Math.PI * 2,
          drift: 0.03 + pseudoRandom(seed + 2) * 0.07,
          lift: pseudoRandom(seed + 3) * 4.2,
          fusion: coreGlow,
          baseR: gr,
          baseG: gg,
          baseB: gb,
        });
        positions[ptr * 3] = x;
        positions[ptr * 3 + 1] = baseY + yJ + coreGlow * 0.25;
        positions[ptr * 3 + 2] = z;
        colors[ptr * 3] = gr;
        colors[ptr * 3 + 1] = gg;
        colors[ptr * 3 + 2] = gb;
        ptr += 1;
      };

      let attempts = 0;
      const maxAttempts = total * 14;
      while (ptr < total && attempts < maxAttempts) {
        const seed = attempts + seedOff;
        attempts += 1;
        const sample = sampleGalaxySeed(seed, mode);
        const yJ = (pseudoRandom(seed + 15) - 0.5) * (mode === 'dust' ? 0.18 : 0.32);
        pushXZ(sample, yJ, seed, mode === 'dust' ? 1.35 : mode === 'veil' ? 1.15 : 1.05);
      }
      for (let i = ptr; i < total; i++) {
        const seed = i + seedOff + 88000;
        const sample = sampleGalaxySeed(seed, mode);
        const yJ = (pseudoRandom(seed + 2) - 0.5) * 0.28;
        pushXZ(sample, yJ, seed, 1.8, true);
      }

      const n = ptr;
      return {
        seeds,
        positions: new Float32Array(positions.subarray(0, n * 3)),
        colors: new Float32Array(colors.subarray(0, n * 3)),
      };
    };

    return {
      main: build(mainCount, 0, 'core'),
      fine: build(fineCount, 7000, 'flow'),
      veil: build(veilCount, 14000, 'veil'),
      dust: build(dustCount, 21000, 'dust'),
    };
  }, [mainCount, fineCount, veilCount, dustCount, baseY]);

  const tickLayer = (
    points: THREE.Points | null,
    seeds: StardustSeed[],
    colors: THREE.BufferAttribute | undefined,
    time: number,
    delta: number,
    p: number,
    liftScale: number,
  ) => {
    if (!points || p < 0.01 || seeds.length === 0) return;
    const pos = points.geometry.attributes.position as THREE.BufferAttribute;
    const n = Math.min(seeds.length, pos.count);
    for (let i = 0; i < n; i++) {
      const s = seeds[i];
      s.lift += delta * s.drift * liftScale * p;
      if (s.lift > 7) s.lift -= 7;
      const spin = time * GALAXY_SPIN * p;
      const rise = s.lift + Math.sin(time * 0.7 + s.phase) * 0.22;
      const y =
        baseY +
        s.yJitter +
        rise * (0.28 + s.fusion * 0.4) +
        s.fusion * Math.sin(time * 0.4 + s.phase) * 0.4;
      s.radius += delta * s.drift * 1.15 * liftScale * p;
      if (s.radius > GALAXY_MAX_R) s.radius = ARM_START_R + (s.radius0 - ARM_START_R) * 0.25;
      const diffuse = s.perp + Math.sin(time * 0.33 + s.phase) * s.perpAmp;
      const pt = galaxyPoint(s.arm, s.radius, diffuse, spin);
      pos.setXYZ(i, pt.x, y, pt.z);
      if (colors) {
        const tw = 0.56 + 0.44 * Math.sin(time * 1.85 + s.phase * 1.5);
        colors.setXYZ(i, s.baseR * tw, s.baseG * tw, s.baseB * tw);
      }
    }
    pos.needsUpdate = true;
    if (colors) colors.needsUpdate = true;
  };

  useFrame((rootState, delta) => {
    const target = state === 'FORMED' ? 1 : 0.72;
    progress.current = MathUtils.damp(progress.current, target, 2.2, delta);
    const p = progress.current;
    const time = rootState.clock.elapsedTime;

    tickLayer(
      pointsRef.current,
      particlePack.main.seeds,
      pointsRef.current?.geometry.attributes.color as THREE.BufferAttribute | undefined,
      time,
      delta,
      p,
      0.9,
    );
    tickLayer(
      fineRef.current,
      particlePack.fine.seeds,
      fineRef.current?.geometry.attributes.color as THREE.BufferAttribute | undefined,
      time,
      delta,
      p,
      1,
    );
    tickLayer(
      veilRef.current,
      particlePack.veil.seeds,
      veilRef.current?.geometry.attributes.color as THREE.BufferAttribute | undefined,
      time,
      delta,
      p,
      1.05,
    );
    tickLayer(
      dustRef.current,
      particlePack.dust.seeds,
      dustRef.current?.geometry.attributes.color as THREE.BufferAttribute | undefined,
      time,
      delta,
      p,
      1.12,
    );

    const flick = 0.94 + 0.06 * Math.sin(time * 0.75);
    if (matRef.current) {
      matRef.current.opacity = p * 0.506 * flick;
      matRef.current.size = (0.52 + p * 0.15) * (0.92 + 0.08 * Math.sin(time * 0.45));
    }
    if (fineMatRef.current) {
      fineMatRef.current.opacity = p * 0.396 * flick;
      fineMatRef.current.size = (0.44 + p * 0.12) * (0.9 + 0.1 * Math.sin(time * 0.55 + 1));
    }
    if (veilMatRef.current) {
      veilMatRef.current.opacity = p * 0.286 * flick;
      veilMatRef.current.size = (0.35 + p * 0.09) * (0.88 + 0.12 * Math.sin(time * 0.4 + 2));
    }
    if (dustMatRef.current) {
      dustMatRef.current.opacity = p * 0.264 * flick;
      dustMatRef.current.size = (0.24 + p * 0.07) * (0.86 + 0.14 * Math.sin(time * 0.62 + 3));
    }
  });

  return (
    <group renderOrder={8}>
      <pointLight
        position={[0, baseY + 1.4, 0]}
        color="#f0d0c8"
        intensity={state === 'FORMED' ? 7 : 4}
        distance={16}
        decay={2}
      />
      <points ref={dustRef} renderOrder={6}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particlePack.dust.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[particlePack.dust.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={dustMatRef}
          map={triColorStardustSprite}
          vertexColors
          size={0.3}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          alphaTest={0.06}
        />
      </points>
      <points ref={veilRef} renderOrder={7}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particlePack.veil.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[particlePack.veil.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={veilMatRef}
          map={triColorStardustSprite}
          vertexColors
          size={0.4}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          alphaTest={0.05}
        />
      </points>
      <points ref={fineRef} renderOrder={8}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particlePack.fine.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[particlePack.fine.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={fineMatRef}
          map={triColorStardustSprite}
          vertexColors
          size={0.62}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          alphaTest={0.05}
        />
      </points>
      <points ref={pointsRef} renderOrder={9}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particlePack.main.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[particlePack.main.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          ref={matRef}
          map={triColorStardustSprite}
          vertexColors
          size={0.7}
          sizeAttenuation
          transparent
          opacity={0}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          alphaTest={0.04}
        />
      </points>
    </group>
  );
};

const snowflakeGlyphTexture = (() => {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  g.clearRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  const drawArm = () => {
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -46);
    g.moveTo(0, -28);
    g.lineTo(-10, -36);
    g.moveTo(0, -28);
    g.lineTo(10, -36);
    g.moveTo(0, -40);
    g.lineTo(-7, -46);
    g.moveTo(0, -40);
    g.lineTo(7, -46);
    g.stroke();
  };
  g.strokeStyle = 'rgba(210, 232, 255, 0.95)';
  g.lineWidth = 2.6;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.rotate((i * Math.PI) / 3);
    drawArm();
    g.restore();
  }
  g.fillStyle = 'rgba(255, 255, 255, 0.85)';
  g.beginPath();
  g.arc(0, 0, 4, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
})();

/** 空中散落的大雪花（纸片精灵） */
const FloatingSnowflakes = () => {
  const groupRef = useRef<THREE.Group>(null);
  const count = CONFIG.counts.airSnowflakes;

  const flakes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: (pseudoRandom(i + 201) - 0.5) * 95,
        y: pseudoRandom(i + 202) * 48 - 6,
        z: (pseudoRandom(i + 203) - 0.5) * 88 - 12,
        scale: 0.55 + pseudoRandom(i + 204) * 1.45,
        speed: 0.3 + pseudoRandom(i + 205) * 0.75,
        sway: 0.25 + pseudoRandom(i + 206) * 0.65,
        phase: pseudoRandom(i + 207) * Math.PI * 2,
        spin: (pseudoRandom(i + 208) - 0.5) * 1.1,
        opacity: 0.35 + pseudoRandom(i + 209) * 0.5,
      })),
    [count],
  );

  useFrame((rootState, delta) => {
    if (!groupRef.current) return;
    const t = rootState.clock.elapsedTime;
    groupRef.current.children.forEach((child, i) => {
      const f = flakes[i];
      child.position.y -= delta * f.speed;
      child.position.x += Math.sin(t * 0.55 + f.phase) * delta * f.sway;
      child.position.z += Math.cos(t * 0.42 + f.phase * 1.3) * delta * f.sway * 0.35;
      child.rotation.z += delta * f.spin;
      if (child.position.y < -24) {
        child.position.y = 28 + pseudoRandom(i + 310) * 14;
        child.position.x = (pseudoRandom(i + 311) - 0.5) * 95;
        child.position.z = (pseudoRandom(i + 312) - 0.5) * 88 - 12;
      }
    });
  });

  return (
    <group ref={groupRef}>
      {flakes.map((f, i) => (
        <Billboard key={i} position={[f.x, f.y, f.z]}>
          <mesh scale={f.scale}>
            <planeGeometry args={[1.1, 1.1]} />
            <meshBasicMaterial
              map={snowflakeGlyphTexture}
              transparent
              opacity={f.opacity}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
              color="#e8f4ff"
            />
          </mesh>
        </Billboard>
      ))}
    </group>
  );
};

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
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
};

const DEFAULT_SKYLINE_WORD = 'LIANG';
const MAX_SKYLINE_WORD_LEN = 14;
const SKYLINE_LETTER_GAP = 2;

const GITHUB_PAGES_REPO_SLUG = 'christmas-tree';

const stripSiteBaseFromPath = (pathname: string) => {
  let path = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const baseFromVite = import.meta.env.BASE_URL.replace(/^\/+|\/+$/g, '');
  const bases = new Set<string>();
  if (baseFromVite) bases.add(baseFromVite);
  bases.add(GITHUB_PAGES_REPO_SLUG);

  for (const base of bases) {
    if (path === base || path.startsWith(`${base}/`)) {
      path = path.slice(base.length).replace(/^\/+/, '');
      break;
    }
  }
  return path;
};

const skylineWordFromPathname = (pathname: string) => {
  const path = stripSiteBaseFromPath(pathname);
  const segment = path.split('/').filter(Boolean)[0] ?? '';
  if (!segment || /^index\.html$/i.test(segment)) return DEFAULT_SKYLINE_WORD;

  let letters = '';
  try {
    letters = decodeURIComponent(segment).replace(/[^a-zA-Z]/g, '');
  } catch {
    letters = segment.replace(/[^a-zA-Z]/g, '');
  }
  if (!letters) return DEFAULT_SKYLINE_WORD;

  const word = letters.toUpperCase().slice(0, MAX_SKYLINE_WORD_LEN);
  if (word === 'CHRISTMASTREE') return DEFAULT_SKYLINE_WORD;
  return word;
};

const useSkylineSignWord = () => {
  const [word, setWord] = useState(() => skylineWordFromPathname(window.location.pathname));

  useEffect(() => {
    const sync = () => setWord(skylineWordFromPathname(window.location.pathname));
    const onPop = () => sync();
    window.addEventListener('popstate', onPop);

    const { pushState, replaceState } = history;
    const wrap =
      (fn: typeof history.pushState) =>
      (...args: Parameters<typeof history.pushState>) => {
        fn.apply(history, args);
        sync();
      };
    history.pushState = wrap(pushState);
    history.replaceState = wrap(replaceState);

    return () => {
      window.removeEventListener('popstate', onPop);
      history.pushState = pushState;
      history.replaceState = replaceState;
    };
  }, []);

  return word;
};

const buildSkylineWordGrid = (word: string) => {
  const rows = 7;
  const cells: { row: number; col: number }[] = [];
  let colBase = 0;
  const gap = SKYLINE_LETTER_GAP;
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
  return { cells, cols: Math.max(colBase - gap, 1), rows };
};

const heartColBaseForWord = (word: string) => {
  const iIndex = word.indexOf('I');
  if (iIndex < 0) return null;
  let colBase = 0;
  for (let i = 0; i < iIndex; i++) {
    const glyph = SKYLINE_FONT[word[i]];
    if (!glyph) continue;
    colBase += glyph[0].length + SKYLINE_LETTER_GAP;
  }
  const iGlyph = SKYLINE_FONT.I;
  const heartW = HEART_GLYPH[0].length;
  return colBase + Math.floor((iGlyph[0].length - heartW) / 2);
};

/** I 上方的点阵爱心 */
const HEART_GLYPH = ['01010', '11111', '11111', '01110', '00100'];

const LiangSkylineSign = () => {
  const word = useSkylineSignWord();
  const { cells, cols, rows } = useMemo(() => buildSkylineWordGrid(word), [word]);
  const heartCells = useMemo(() => {
    const offset = heartColBaseForWord(word);
    if (offset == null) return [];
    const heartW = HEART_GLYPH[0].length;
    const list: { row: number; col: number }[] = [];
    HEART_GLYPH.forEach((line, r) => {
      for (let c = 0; c < heartW; c++) {
        if (line[c] === '1') list.push({ row: r - HEART_GLYPH.length - 1, col: offset + c });
      }
    });
    return list;
  }, [word]);
  const cellW = 1.55;
  const cellH = 1.75;
  const width = cols * cellW;
  const height = rows * cellH;
  const centerY = 42;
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
        const intensity = 1.08 + pseudoRandom(idx + 11) * 0.8;
        const x = (cell.col - (cols - 1) / 2) * cellW;
        const y = topY - cell.row * cellH - cellH * 0.5;
        return (
          <mesh key={`${word}-${idx}`} position={[x, y, z + 1.2]} renderOrder={20}>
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
      {heartCells.map((cell, idx) => {
        const x = (cell.col - (cols - 1) / 2) * cellW;
        const y = topY - cell.row * cellH - cellH * 0.5;
        return (
          <mesh key={`heart-${idx}`} position={[x, y, z + 1.2]} renderOrder={21}>
            <boxGeometry args={[1.02, 1.22, 0.18]} />
            <meshStandardMaterial
              color="#ffd0dc"
              emissive="#ff8fb0"
              emissiveIntensity={1.55}
              toneMapped={false}
              roughness={0.28}
              depthWrite={false}
            />
          </mesh>
        );
      })}
    </group>
  );
};

const NightCityscape = () => {
  return (
    <group position={[0, -17, 0]}>
      <LiangSkylineSign />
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
  const pointsRef = useRef<THREE.Points>(null);
  const matRef = useRef<THREE.PointsMaterial>(null);
  const progress = useRef(0);
  const count = 4200;

  const data = useMemo(() => {
    const positions = new Float32Array(count * 3);
    const chaos = new Float32Array(count * 3);
    const target = new Float32Array(count * 3);
    const turns = 5.5;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const y = u * CONFIG.tree.height - CONFIG.tree.height / 2;
      const r = treeRadiusAtU(u) * 0.88;
      const theta = u * turns * Math.PI * 2;
      const jitter = (pseudoRandom(i + 3) - 0.5) * 0.22;
      const radial = (pseudoRandom(i + 7) - 0.5) * 0.18;
      target[i * 3] = Math.cos(theta) * (r + radial) + Math.sin(theta) * jitter;
      target[i * 3 + 1] = y + (pseudoRandom(i + 11) - 0.5) * 0.16;
      target[i * 3 + 2] = Math.sin(theta) * (r + radial) - Math.cos(theta) * jitter;
      chaos[i * 3] = (pseudoRandom(i + 21) - 0.5) * 62;
      chaos[i * 3 + 1] = (pseudoRandom(i + 22) - 0.5) * 62;
      chaos[i * 3 + 2] = (pseudoRandom(i + 23) - 0.5) * 62;
      positions[i * 3] = chaos[i * 3];
      positions[i * 3 + 1] = chaos[i * 3 + 1];
      positions[i * 3 + 2] = chaos[i * 3 + 2];
    }
    return { positions, chaos, target };
  }, []);

  useFrame((rootState, delta) => {
    const formed = state === 'FORMED' ? 1 : 0;
    progress.current = MathUtils.damp(progress.current, formed, 1.8, delta);
    const p = progress.current;
    if (matRef.current) {
      matRef.current.opacity = 0.18 + p * 0.72;
      matRef.current.size = 0.28 + p * 0.22;
    }
    if (!pointsRef.current) return;
    const pos = pointsRef.current.geometry.attributes.position as THREE.BufferAttribute;
    const time = rootState.clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const tx = data.chaos[i * 3] + (data.target[i * 3] - data.chaos[i * 3]) * p;
      const ty = data.chaos[i * 3 + 1] + (data.target[i * 3 + 1] - data.chaos[i * 3 + 1]) * p;
      const tz = data.chaos[i * 3 + 2] + (data.target[i * 3 + 2] - data.chaos[i * 3 + 2]) * p;
      const shimmer = p * Math.sin(time * 2.2 + i * 0.07) * 0.03;
      pos.setXYZ(i, tx, ty + shimmer, tz);
    }
    pos.needsUpdate = true;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        ref={matRef}
        map={softSnowTexture}
        color="#f4ecff"
        size={0.32}
        sizeAttenuation
        transparent
        opacity={0.2}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
        alphaTest={0.02}
      />
    </points>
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
      const intensity = isFormed ? (1.44 + flick * 4.4) * objData.tier * base : 0;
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
    emissiveIntensity: 1.76,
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
        <pointLight color={CONFIG.colors.warmGold} intensity={state === 'FORMED' ? 64 : 0} distance={28} decay={2} />
      </Float>
      <mesh position={[0, 0, -0.4]} scale={3.2}>
        <sphereGeometry args={[0.35, 12, 12]} />
        <meshStandardMaterial ref={glowRef} color="#fff8e0" emissive="#ffe8a0" emissiveIntensity={1.6} transparent opacity={0.16} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
};

/** 0 = 近，1 = 滚轮拉远；给后期与雾效做联动 */
const viewZoomRef = { current: 0 };

const TREE_LOOK_AT = new THREE.Vector3(0, 2, 0);

const ZoomViewCompensation = () => {
  const { camera, gl, scene, invalidate } = useThree();
  const ambRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const lastZ = useRef(0);

  useFrame(() => {
    const dist = camera.position.distanceTo(TREE_LOOK_AT);
    const z = MathUtils.smoothstep(dist, 50, 118);
    if (Math.abs(z - lastZ.current) > 0.012) {
      lastZ.current = z;
      invalidate();
    }
    viewZoomRef.current = z;

    gl.toneMappingExposure = MathUtils.lerp(0.98, 1.28, z);
    const fog = scene.fog as THREE.Fog | null;
    if (fog) {
      fog.near = MathUtils.lerp(58, 92, z);
      fog.far = MathUtils.lerp(165, 295, z);
    }
    if (ambRef.current) ambRef.current.intensity = 0.22 + z * 0.2;
    if (hemiRef.current) hemiRef.current.intensity = 0.38 + z * 0.26;
  });

  return (
    <>
      <ambientLight ref={ambRef} intensity={0.22} color="#0c1420" />
      <hemisphereLight ref={hemiRef} color="#c8dae8" groundColor="#1a100e" intensity={0.38} />
    </>
  );
};

/** 窗口变小或滚轮拉远时补偿暗角 / Bloom */
const AdaptivePostFX = () => {
  const { size } = useThree();
  const minDim = Math.min(size.width, size.height);
  const small = Math.min(1, Math.max(0, (minDim - 380) / 880));
  const zoom = viewZoomRef.current;
  const vignetteDark = 0.22 + small * 0.12 - zoom * 0.04;
  const bloomIntensity = 1.88 - small * 0.12 + zoom * 0.36;
  const bloomRadius = 0.5 + (1 - small) * 0.05 + zoom * 0.06;
  const bloomThreshold = Math.max(0.36, 0.42 - zoom * 0.05);

  return (
    <EffectComposer>
      <Bloom
        luminanceThreshold={bloomThreshold}
        luminanceSmoothing={0.2}
        intensity={bloomIntensity}
        radius={bloomRadius}
        mipmapBlur
      />
      <Vignette eskil={false} offset={0.14} darkness={Math.max(0.12, vignetteDark)} />
    </EffectComposer>
  );
};

// --- Main Scene Experience ---
const Experience = ({ sceneState }: { sceneState: 'CHAOS' | 'FORMED' }) => {
  return (
    <>
      <PerspectiveCamera makeDefault position={[0, 11, 72]} fov={42} />
      <OrbitControls
        enablePan={false}
        enableZoom
        target={[0, 4, 0]}
        minDistance={48}
        maxDistance={118}
        autoRotate={sceneState === 'FORMED'}
        autoRotateSpeed={0.3}
        maxPolarAngle={Math.PI / 2.05}
        rotateSpeed={0.55}
      />

      <color attach="background" args={['#02040a']} />
      <fog attach="fog" args={['#03050c', 58, 170]} />
      <Stars radius={120} depth={60} count={2800} factor={3.5} saturation={0} fade speed={0.35} />

      <ZoomViewCompensation />
      <directionalLight position={[-25, 22, -35]} intensity={0.224} color="#a8bdd4" />
      <pointLight position={[8, 18, 24]} intensity={96} color={CONFIG.colors.warmLight} />
      <pointLight position={[-18, 8, 16]} intensity={44} color={CONFIG.colors.warmGold} />
      <pointLight position={[0, -8, 20]} intensity={14.4} color="#4a6080" />

      <NightCityscape />
      <LayeredSnow />
      <FloatingSnowflakes />
      <group position={[0, TREE_GROUP_Y, 0]}>
        <Foliage state={sceneState} />
        <TreeBaseGalaxySpiral state={sceneState} />
        <Suspense fallback={null}>
          <SpiralNeonRibbon state={sceneState} />
          <StarStringLights state={sceneState} />
          <StarBurstLights state={sceneState} />
          <LuxuryOrnaments state={sceneState} />
          <WordOrnaments state={sceneState} />
          <TopStar state={sceneState} />
        </Suspense>
        <Sparkles count={320} scale={42} size={5} speed={0.25} opacity={0.28} color={CONFIG.colors.warmGold} />
        <Sparkles count={680} scale={44} size={3.2} speed={0.18} opacity={0.32} color={CONFIG.colors.lavender} />
      </group>

      <AdaptivePostFX />
    </>
  );
};

// --- 打开页面即请求摄像头（与手势模型下载并行，减少授权延迟）---
let sharedCameraStreamPromise: Promise<MediaStream> | null = null;

const requestCameraStream = () => {
  if (!sharedCameraStreamPromise && navigator.mediaDevices?.getUserMedia) {
    sharedCameraStreamPromise = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
  }
  return sharedCameraStreamPromise;
};

/** 在 main 入口调用，尽早弹出系统摄像头授权 */
export const prewarmCameraOnLoad = () => {
  requestCameraStream();
};

const GESTURE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const fetchArrayBufferWithProgress = async (url: string, onRatio: (ratio: number) => void) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`模型下载失败 (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || total <= 0) {
    const buf = await res.arrayBuffer();
    onRatio(1);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onRatio(Math.min(1, loaded / total));
  }
  const merged = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onRatio(1);
  return merged.buffer;
};

type BootReporter = (progress: number, label: string) => void;

// --- Gesture Controller ---
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const GestureController = ({ onGesture, onStatus, onBootProgress, onBootDone, onBootError, debugMode }: any) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let gestureRecognizer: GestureRecognizer;
    let requestRef: number;
    let active = true;

    const report: BootReporter = (progress, label) => {
      onBootProgress?.(progress, label);
      onStatus(label);
    };

    const setup = async () => {
      report(6, '正在请求摄像头…');
      const streamPromise = requestCameraStream();
      if (!streamPromise) {
        const msg = '设备不支持摄像头';
        onBootError?.(msg);
        onStatus(`ERROR: ${msg}`);
        return;
      }

      try {
        report(14, '正在加载手势运行库…');
        const visionPromise = FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm',
        );
        const modelBufferPromise = fetchArrayBufferWithProgress(GESTURE_MODEL_URL, (ratio) => {
          report(22 + ratio * 58, '正在下载手势模型…');
        });
        const recognizerPromise = (async () => {
          const vision = await visionPromise;
          report(84, '正在初始化 AI…');
          const modelBuffer = await modelBufferPromise;
          return GestureRecognizer.createFromOptions(vision, {
            baseOptions: {
              modelAssetBuffer: new Uint8Array(modelBuffer),
              delegate: 'GPU',
            },
            runningMode: 'VIDEO',
            numHands: 1,
          });
        })();

        const [stream, recognizer] = await Promise.all([streamPromise, recognizerPromise]);
        if (!active) return;
        gestureRecognizer = recognizer;

        if (videoRef.current) {
          report(96, '正在连接摄像头…');
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          report(100, '准备就绪');
          onStatus('AI READY: SHOW HAND');
          onBootDone?.();
          predictWebcam();
        }
      } catch (err: unknown) {
        if (!active) return;
        const message = err instanceof Error ? err.message : 'MODEL OR CAMERA FAILED';
        onBootError?.(message);
        onStatus(`ERROR: ${message}`);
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
    return () => {
      active = false;
      cancelAnimationFrame(requestRef);
    };
  }, [onGesture, onStatus, onBootProgress, onBootDone, onBootError, debugMode]);

  return (
    <>
      <video ref={videoRef} style={{ opacity: debugMode ? 0.6 : 0, position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', zIndex: debugMode ? 100 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} playsInline muted autoPlay />
      <canvas ref={canvasRef} style={{ position: 'fixed', top: 0, right: 0, width: debugMode ? '320px' : '1px', height: debugMode ? 'auto' : '1px', zIndex: debugMode ? 101 : -1, pointerEvents: 'none', transform: 'scaleX(-1)' }} />
    </>
  );
};

// --- App Entry ---
const uiBtn: CSSProperties = {
  padding: '10px 16px',
  backgroundColor: 'rgba(0,0,0,0.55)',
  border: '1px solid #d4af37',
  borderRadius: 4,
  color: '#FFD700',
  fontFamily: 'serif',
  fontSize: '13px',
  fontWeight: 'bold',
  letterSpacing: '1px',
  cursor: 'pointer',
  backdropFilter: 'blur(4px)',
  outline: 'none',
  boxSizing: 'border-box',
  WebkitTapHighlightColor: 'transparent',
};

export default function GrandTreeApp() {
  const [sceneState, setSceneState] = useState<'CHAOS' | 'FORMED'>('CHAOS');
  const [, setAiStatus] = useState("");
  const [booting, setBooting] = useState(true);
  const [bootProgress, setBootProgress] = useState(0);
  const [bootLabel, setBootLabel] = useState('正在启动…');
  const [bootError, setBootError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const handleBootProgress = useCallback((progress: number, label: string) => {
    setBootProgress((p) => Math.max(p, Math.round(progress)));
    setBootLabel(label);
  }, []);
  const handleBootDone = useCallback(() => setBooting(false), []);
  const handleBootError = useCallback((message: string) => {
    setBootError(message);
    setBootLabel('加载失败');
  }, []);

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    const el = rootRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen();
  };

  return (
    <div ref={rootRef} className="grand-tree-app" style={{ width: '100vw', height: '100vh', backgroundColor: '#000', position: 'relative', overflow: 'hidden' }}>
      <div style={{ width: '100%', height: '100%', position: 'absolute', top: 0, left: 0, zIndex: 1 }}>
        <Canvas
          dpr={[1, 2]}
          gl={{ toneMapping: THREE.ReinhardToneMapping, toneMappingExposure: 0.98 }}
          shadows
        >
            <Experience sceneState={sceneState} />
        </Canvas>
      </div>
      <GestureController
        onGesture={setSceneState}
        onStatus={setAiStatus}
        onBootProgress={handleBootProgress}
        onBootDone={handleBootDone}
        onBootError={handleBootError}
        debugMode={false}
      />

      {booting && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 25,
            display: 'grid',
            placeItems: 'center',
            background: 'rgba(2, 4, 10, 0.88)',
            backdropFilter: 'blur(6px)',
            pointerEvents: 'none',
          }}
        >
          <div style={{ width: 'min(320px, 82vw)', textAlign: 'center' }}>
            <div style={{ color: '#ffd700', fontFamily: 'serif', fontSize: 15, letterSpacing: 0.5, marginBottom: 14 }}>
              {bootError ?? bootLabel}
            </div>
            <div
              style={{
                height: 7,
                borderRadius: 4,
                border: '1px solid #d4af37',
                background: 'rgba(255, 215, 0, 0.1)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${bootError ? 100 : bootProgress}%`,
                  height: '100%',
                  background: bootError
                    ? 'linear-gradient(90deg, #8b2c2c, #c44)'
                    : 'linear-gradient(90deg, #b8942e, #ffd700)',
                  transition: 'width 0.35s ease',
                }}
              />
            </div>
            {!bootError && (
              <div style={{ marginTop: 10, color: 'rgba(255, 215, 0, 0.65)', fontSize: 12 }}>{bootProgress}%</div>
            )}
          </div>
        </div>
      )}

      <div style={{ position: 'absolute', top: '20px', right: '20px', zIndex: 10 }}>
        <button
          type="button"
          onClick={toggleFullscreen}
          style={{ ...uiBtn, width: 36, height: 36, padding: 0, display: 'grid', placeItems: 'center' }}
          title={fullscreen ? '退出全屏' : '全屏'}
          aria-label={fullscreen ? '退出全屏' : '全屏'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            {fullscreen ? (
              <>
                <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" stroke="#FFD700" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </>
            ) : (
              <>
                <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" stroke="#FFD700" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
          </svg>
        </button>
      </div>

      <div style={{ position: 'absolute', bottom: '30px', right: '40px', zIndex: 10 }}>
        <button
          type="button"
          onClick={() => setSceneState(s => (s === 'CHAOS' ? 'FORMED' : 'CHAOS'))}
          style={{ ...uiBtn, width: 36, height: 36, padding: 0, display: 'grid', placeItems: 'center' }}
          title={sceneState === 'CHAOS' ? '聚合圣诞树' : '散开'}
          aria-label={sceneState === 'CHAOS' ? '聚合圣诞树' : '散开'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            {sceneState === 'CHAOS' ? (
              <>
                <path d="M8 1.5 4.2 7.2h7.6L8 1.5Z" stroke="#FFD700" strokeWidth="1.35" strokeLinejoin="round" />
                <path d="M8 5.2 5.1 9.4h5.8L8 5.2Z" stroke="#FFD700" strokeWidth="1.35" strokeLinejoin="round" />
                <path d="M7 9.8h2v3.2H7V9.8Z" fill="#FFD700" />
              </>
            ) : (
              <>
                <circle cx="8" cy="8" r="1.15" fill="#FFD700" />
                <path d="M8 8 4 4M8 8 12 4M8 8 13.5 8M8 8 4 12M8 8 12 12" stroke="#FFD700" strokeWidth="1.35" strokeLinecap="round" />
              </>
            )}
          </svg>
        </button>
      </div>
    </div>
  );
}