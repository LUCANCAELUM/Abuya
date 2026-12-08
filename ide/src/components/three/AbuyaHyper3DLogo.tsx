import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import {
  createAbuyaLogoRig,
  FINISH_PALETTES,
  type AbuyaLogoFinish,
  type AbuyaLogoRig,
  type AbuyaTelemetryStatus,
} from "./abuyaLogoGeometry";

export type CameraPreset = "hero" | "top" | "profile" | "core";

export interface AbuyaHyper3DLogoProps {
  finish?: AbuyaLogoFinish;
  explode?: number; // 0..1
  autoRotate?: boolean;
  telemetryStatus?: AbuyaTelemetryStatus;
  complexity?: number; // e.g., AST / token count
  cameraPreset?: CameraPreset;
  resetNonce?: number;
  showPlinth?: boolean;
  interactive?: boolean;
  paused?: boolean;
  compact?: boolean;
  badge?: boolean;
  className?: string;
}

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  hero: { pos: [3.2, 2.05, 4.35], target: [0, 0.02, 0] },
  top: { pos: [0.01, 5.1, 0.65], target: [0, 0, 0] },
  profile: { pos: [4.85, 0.45, 0.25], target: [0, 0, 0] },
  core: { pos: [1.35, 0.55, 2.15], target: [0, 0.08, 0] },
};

// Module-scope reusable math objects — zero per-frame allocations
const _dummy = new THREE.Object3D();
const _orbitVec = new THREE.Vector3();
const _orbitEuler = new THREE.Euler();
const _targetCoreColor = new THREE.Color();
const _targetTrimColor = new THREE.Color();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();

function detectSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  try {
    const probeCanvas = document.createElement("canvas");
    const gl =
      (probeCanvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) as WebGL2RenderingContext | null) ??
      (probeCanvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) as WebGLRenderingContext | null);
    if (!gl) {
      return { supported: false, isSoftwareGl: true };
    }
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? "") : "";
    const isSoftwareGl = /swiftshader|llvmpipe|softpipe|software/i.test(rendererStr);
    const lose = gl.getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export const AbuyaHyper3DLogo: React.FC<AbuyaHyper3DLogoProps> = ({
  finish = "obsidian-teal",
  explode = 0,
  autoRotate = true,
  telemetryStatus = "idle",
  complexity = 24,
  cameraPreset = "hero",
  resetNonce = 0,
  showPlinth = true,
  interactive = true,
  paused = false,
  compact = false,
  badge = false,
  className = "",
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const livePropsRef = useRef({
    finish,
    explode,
    autoRotate,
    telemetryStatus,
    complexity,
    paused,
  });
  livePropsRef.current = { finish, explode, autoRotate, telemetryStatus, complexity, paused };

  const cameraGoalRef = useRef<{ active: boolean; preset: CameraPreset }>({
    active: false,
    preset: cameraPreset,
  });

  const rigRef = useRef<AbuyaLogoRig | null>(null);
  const currentFinishRef = useRef<AbuyaLogoFinish>(finish);

  useEffect(() => {
    cameraGoalRef.current = { active: true, preset: cameraPreset };
  }, [cameraPreset, resetNonce]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = detectSoftwareWebGL();
    if (!supported) {
      setWebglFailed(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: isSoftwareGl ? "low-power" : "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const initW = Math.max(24, container.clientWidth || (badge ? 32 : 360));
    const initH = Math.max(24, container.clientHeight || (badge ? 32 : 240));

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(initW, initH);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    if (!isSoftwareGl) {
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Procedural Studio Environment (RoomEnvironment via PMREM — zero external HDRI fetches)
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(badge ? 34 : compact ? 38 : 35, initW / initH, 0.1, 60);
    const initialCam = CAMERA_PRESETS[cameraPreset];
    if (badge) {
      camera.position.set(2.05, 1.25, 2.95);
    } else {
      camera.position.set(...initialCam.pos);
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.enableZoom = interactive;
    controls.enableRotate = interactive;
    controls.minDistance = 2.0;
    controls.maxDistance = 8.5;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minPolarAngle = Math.PI * 0.12;
    controls.target.set(...initialCam.target);
    controls.update();

    const onControlStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener("start", onControlStart);

    // 3-Point Warm Key + Cool Rim + Studio Softboxes
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0b0f17, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.4);
    keyLight.position.set(4.5, 6.2, 4.8);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 16;
      keyLight.shadow.camera.left = -2.6;
      keyLight.shadow.camera.right = 2.6;
      keyLight.shadow.camera.top = 2.6;
      keyLight.shadow.camera.bottom = -2.6;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.55);
    rimLight.position.set(-4.8, 3.1, -4.4);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0x14b8a6, 0.85);
    fillLight.position.set(0, -3.2, 3.6);
    scene.add(fillLight);

    const rectLights: THREE.RectAreaLight[] = [];
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const topStrip = new THREE.RectAreaLight(0xe0f2fe, 2.8, 4.2, 0.75);
      topStrip.position.set(0, 4.1, 1.2);
      topStrip.lookAt(0, 0, 0);
      scene.add(topStrip);

      const sideStrip = new THREE.RectAreaLight(0x99f6e4, 2.0, 0.75, 3.4);
      sideStrip.position.set(-3.8, 0.6, 2.1);
      sideStrip.lookAt(0, 0, 0);
      scene.add(sideStrip);
      rectLights.push(topStrip, sideStrip);
    }

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const rig = createAbuyaLogoRig({
      finish: livePropsRef.current.finish,
      isSoftwareGl,
      maxAnisotropy,
      showPlinth,
    });
    rigRef.current = rig;
    currentFinishRef.current = livePropsRef.current.finish;
    scene.add(rig.root);

    // ResizeObserver for crisp viewport sizing
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(24, Math.floor(entry.contentRect.width));
        const h = Math.max(24, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let disposed = false;
    let rafId = 0;
    let timeoutId: number | null = null;
    let lastTime = performance.now();
    let elapsed = 0;
    let dampedExplode = livePropsRef.current.explode;
    let dampedSpinRate = 1;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext();
      if ("fenceSync" in gl && typeof (gl as WebGL2RenderingContext).fenceSync === "function") {
        const gl2 = gl as WebGL2RenderingContext;
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl2.flush();
          const poll = () => {
            if (disposed) {
              gl2.deleteSync(sync);
              return;
            }
            const status = gl2.clientWaitSync(sync, 0, 0);
            if (status === gl2.TIMEOUT_EXPIRED) {
              timeoutId = window.setTimeout(poll, 16);
            } else {
              gl2.deleteSync(sync);
              timeoutId = window.setTimeout(cb, 22);
            }
          };
          timeoutId = window.setTimeout(poll, 16);
          return;
        }
      }
      timeoutId = window.setTimeout(cb, 32);
    };

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const {
        finish: activeFinish,
        explode: targetExplode,
        autoRotate: spinEnabled,
        telemetryStatus: status,
        complexity: compVal,
        paused: isPaused,
      } = livePropsRef.current;

      if (isPaused) {
        if (isSoftwareGl) {
          timeoutId = window.setTimeout(tick, 180);
        } else {
          rafId = requestAnimationFrame(tick);
        }
        return;
      }

      // Live palette morph when finish changes
      const pal = FINISH_PALETTES[activeFinish];
      if (currentFinishRef.current !== activeFinish) {
        currentFinishRef.current = activeFinish;
        rig.materials.frame.color.setHex(pal.frameColor);
        rig.materials.frame.emissive.setHex(pal.frameEmissive);
        rig.materials.outerRing.color.setHex(pal.outerRingColor);
        rig.materials.outerRing.emissive.setHex(pal.outerRingColor);
        rig.materials.innerRing.color.setHex(pal.innerRingColor);
        rig.materials.innerRing.emissive.setHex(pal.innerRingColor);
        rig.materials.conduit.color.setHex(pal.conduitColor);
        rig.materials.conduit.emissive.setHex(pal.conduitColor);
        rig.materials.plinthTrim.color.setHex(pal.plinthRingColor);
        rig.materials.plinthTrim.emissive.setHex(pal.plinthRingColor);
      }

      // Telemetry-driven core emissive color & spin energy
      let goalSpin = spinEnabled ? 1.0 : 0.08;
      let targetEmissiveIntensity = 2.0;
      if (status === "error") {
        _targetCoreColor.setHex(0xef4444);
        _targetTrimColor.setHex(0xf97316);
        targetEmissiveIntensity = 3.2;
        goalSpin = spinEnabled ? 0.55 : 0.05;
      } else if (status === "compiling") {
        _targetCoreColor.setHex(0x38bdf8);
        _targetTrimColor.setHex(0x2dd4bf);
        targetEmissiveIntensity = 3.6;
        goalSpin = spinEnabled ? 2.4 : 0.4;
      } else if (status === "ok") {
        _targetCoreColor.setHex(pal.coreEmissive);
        _targetTrimColor.setHex(pal.trimColor);
        targetEmissiveIntensity = 2.4;
      } else {
        _targetCoreColor.setHex(pal.coreEmissive);
        _targetTrimColor.setHex(pal.trimColor);
        targetEmissiveIntensity = 1.9;
      }

      const complexityFactor = Math.min(2.2, 0.8 + Math.log2(Math.max(2, compVal)) * 0.14);
      dampedSpinRate = THREE.MathUtils.damp(dampedSpinRate, goalSpin * complexityFactor, 4.5, dt);
      elapsed += dt * dampedSpinRate;

      // Color damping
      rig.materials.innerPrism.emissive.lerp(_targetCoreColor, 1 - Math.exp(-6 * dt));
      rig.materials.innerPrism.emissiveIntensity = THREE.MathUtils.damp(
        rig.materials.innerPrism.emissiveIntensity,
        targetEmissiveIntensity + Math.sin(elapsed * 2.8) * 0.35,
        6,
        dt,
      );
      rig.materials.outerCrystal.emissive.lerp(_targetCoreColor, 1 - Math.exp(-6 * dt));
      rig.materials.trim.emissive.lerp(_targetTrimColor, 1 - Math.exp(-5 * dt));
      rig.coreLight.color.lerp(_targetCoreColor, 1 - Math.exp(-6 * dt));
      rig.coreLight.intensity = rig.materials.innerPrism.emissiveIntensity * 1.05;

      // Exploded view damping
      dampedExplode = THREE.MathUtils.damp(dampedExplode, targetExplode, 6.5, dt);
      rig.leftWing.position.set(-dampedExplode * 0.68, -dampedExplode * 0.12, dampedExplode * 0.22);
      rig.rightWing.position.set(dampedExplode * 0.68, -dampedExplode * 0.12, dampedExplode * 0.22);
      rig.apexCrown.position.set(0, dampedExplode * 0.56, 0);
      rig.crossBridge.position.set(0, -dampedExplode * 0.28, -dampedExplode * 0.42);
      rig.coreGroup.scale.setScalar(1 + dampedExplode * 0.22);

      // Kinetic sculptural animation
      rig.root.position.y = Math.sin(elapsed * 1.15) * 0.045;
      if (spinEnabled) {
        rig.frameGroup.rotation.y = Math.sin(elapsed * 0.42) * 0.24;
      }

      rig.outerCrystal.rotation.y = elapsed * 0.65;
      rig.outerCrystal.rotation.x = Math.sin(elapsed * 0.5) * 0.18;
      rig.innerPrism.rotation.y = -elapsed * 1.4;
      rig.innerPrism.rotation.z = elapsed * 0.9;

      rig.outerRingGroup.rotation.z = elapsed * 0.32;
      rig.outerRingGroup.rotation.x = 0.42 + Math.sin(elapsed * 0.35) * 0.08 + dampedExplode * 0.35;
      rig.outerRingGroup.scale.setScalar(1 + dampedExplode * 0.26);

      rig.innerRingGroup.rotation.z = -elapsed * 0.55;
      rig.innerRingGroup.rotation.y = 0.38 + elapsed * 0.24;
      rig.innerRingGroup.scale.setScalar(1 + dampedExplode * 0.14);

      rig.conduitGroup.rotation.y = elapsed * 0.48;
      rig.conduitGroup.scale.setScalar(1 + dampedExplode * 0.2);

      // Update 56 InstancedMesh Register Motes cleanly (no allocations)
      const moteSpread = 1 + dampedExplode * 0.42;
      for (let i = 0; i < rig.moteOrbits.length; i++) {
        const orb = rig.moteOrbits[i];
        const angle = orb.phase + elapsed * orb.speed;
        _orbitVec.set(
          Math.cos(angle) * orb.radius * moteSpread,
          Math.sin(angle * 2) * orb.yAmp,
          Math.sin(angle) * orb.radius * moteSpread,
        );
        _orbitEuler.set(orb.tiltX, 0, orb.tiltZ);
        _orbitVec.applyEuler(_orbitEuler);

        _dummy.position.copy(_orbitVec);
        _dummy.rotation.set(angle, angle * 0.7, 0);
        _dummy.scale.setScalar(orb.scale);
        _dummy.updateMatrix();
        rig.motesMesh.setMatrixAt(i, _dummy.matrix);
      }
      rig.motesMesh.instanceMatrix.needsUpdate = true;

      // Camera preset damping (yields immediately when OrbitControls starts dragging)
      if (cameraGoalRef.current.active) {
        const presetCfg = CAMERA_PRESETS[cameraGoalRef.current.preset];
        _camGoalPos.set(...presetCfg.pos);
        _camGoalTarget.set(...presetCfg.target);

        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 5.5, dt);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 5.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 5.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 5.5, dt);

        if (camera.position.distanceTo(_camGoalPos) < 0.015) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      timeoutId = window.setTimeout(tick, 16);
    } else {
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      controls.removeEventListener("start", onControlStart);
      controls.dispose();
      resizeObserver.disconnect();

      for (const rl of rectLights) scene.remove(rl);
      for (const g of rig.disposables.geometries) g.dispose();
      for (const m of rig.disposables.materials) m.dispose();
      for (const t of rig.disposables.textures) t.dispose();
      rig.motesMesh.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      rigRef.current = null;
    };
  }, [badge, compact, interactive, showPlinth]);

  if (webglFailed) {
    const pal = FINISH_PALETTES[finish];
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-2 select-none ${className}`}
        style={{ background: "radial-gradient(circle at 50% 45%, rgba(20,184,166,0.16), transparent 68%)" }}
      >
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
          <circle cx="32" cy="32" r="28" stroke={pal.accentHex} strokeWidth="1.5" strokeDasharray="4 4" />
          <path d="M16 48L32 14L48 48M22 37H42" stroke={pal.accentHex} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="32,23 38,32 32,41 26,32" fill={pal.accentHex} fillOpacity="0.45" />
        </svg>
        <span className="text-[11px] font-mono-code text-[var(--text-muted)]">Abuya Emblem</span>
      </div>
    );
  }

  return <div ref={mountRef} className={`w-full h-full relative ${className}`} />;
};
