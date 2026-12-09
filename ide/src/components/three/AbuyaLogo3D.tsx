import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

interface AbuyaLogo3DProps {
  size?: number;
  variant?: "header" | "showcase";
  onClick?: () => void;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext | null): boolean {
  if (!gl) return true;
  try {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
    return /swiftshader|llvmpipe|software/i.test(renderer);
  } catch {
    return false;
  }
}

function LogoSvgFallback({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-label="Abuya Studio 3D Emblem"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="abyLogoGrad" x1="12" y1="8" x2="52" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2DD4BF" />
          <stop offset="55%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#0EA5E9" />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="28" stroke="#1F242D" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="23" stroke="#2DD4BF" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="4 4" />
      <path d="M32 10L50 50H42L32 27L22 50H14L32 10Z" fill="url(#abyLogoGrad)" />
      <path d="M23 36H41" stroke="#0EA5E9" strokeWidth="2.5" strokeLinecap="round" />
      <polygon points="32,29 36,36 32,43 28,36" fill="#E0F2FE" />
    </svg>
  );
}

export const AbuyaLogo3D: React.FC<AbuyaLogo3DProps> = ({
  size = 30,
  variant = "header",
  onClick,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setContextLost(true);
      return;
    }

    const gl = renderer.getContext();
    const isSoftwareGl = detectSoftwareGl(gl);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1.5 : 2));
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    host.appendChild(canvas);

    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    canvas.addEventListener("webglcontextlost", onLost);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    camera.position.set(0, 0.25, 4.3);

    const keyLight = new THREE.DirectionalLight(0x7dd3fc, 2.0);
    keyLight.position.set(3, 4, 5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.8);
    rimLight.position.set(-4, -2, 3);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // Metallic Teal-Sky A-Chevron Extruded Prism
    const chevronShape = new THREE.Shape();
    chevronShape.moveTo(0, 1.05);
    chevronShape.lineTo(0.88, -0.88);
    chevronShape.lineTo(0.54, -0.88);
    chevronShape.lineTo(0, 0.34);
    chevronShape.lineTo(-0.54, -0.88);
    chevronShape.lineTo(-0.88, -0.88);
    chevronShape.closePath();

    const chevronGeo = new THREE.ExtrudeGeometry(chevronShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 2,
    });
    chevronGeo.center();

    const chevronMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0d9488,
      emissiveIntensity: 0.32,
      metalness: 0.85,
      roughness: 0.2,
    });
    const chevronMesh = new THREE.Mesh(chevronGeo, chevronMat);
    rootGroup.add(chevronMesh);

    // Horizontal Crossbar & End Nodes
    const barGeo = new THREE.CylinderGeometry(0.045, 0.045, 1.15, 12);
    barGeo.rotateZ(Math.PI / 2);
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x14b8a6,
      emissiveIntensity: 0.45,
      metalness: 0.7,
      roughness: 0.22,
    });
    const barMesh = new THREE.Mesh(barGeo, barMat);
    barMesh.position.set(0, -0.18, 0.04);
    rootGroup.add(barMesh);

    // Center Floating Diamond Core
    const coreGeo = new THREE.OctahedronGeometry(0.22, 0);
    coreGeo.scale(0.82, 1.35, 0.72);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.85,
      metalness: 0.4,
      roughness: 0.12,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.position.set(0, -0.18, 0.12);
    rootGroup.add(coreMesh);

    // Concentric Orbital HUD Rings
    const outerRingGeo = new THREE.TorusGeometry(1.36, 0.025, 10, 48);
    const outerRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.65,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    scene.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(1.16, 0.018, 8, 40, Math.PI * 1.45);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.8,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    scene.add(innerRing);

    let rafId = 0;
    let timerId = 0;
    let disposed = false;
    const start = performance.now();

    const tick = () => {
      if (disposed || !renderer) return;
      const elapsed = (performance.now() - start) / 1000;
      const swayAmp = variant === "showcase" ? 0.55 : 0.36;
      rootGroup.rotation.y = Math.sin(elapsed * 1.15) * swayAmp;
      rootGroup.rotation.x = Math.cos(elapsed * 0.85) * 0.1;
      coreMesh.rotation.y = elapsed * 1.9;
      coreMesh.position.y = -0.18 + Math.sin(elapsed * 2.2) * 0.035;
      outerRing.rotation.z = elapsed * 0.35;
      outerRing.rotation.x = Math.sin(elapsed * 0.5) * 0.25;
      innerRing.rotation.z = -elapsed * 0.55;
      innerRing.rotation.y = Math.cos(elapsed * 0.6) * 0.28;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        timerId = window.setTimeout(() => {
          if (!disposed) rafId = window.requestAnimationFrame(tick);
        }, 42);
      } else {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      canvas.removeEventListener("webglcontextlost", onLost);
      chevronGeo.dispose();
      chevronMat.dispose();
      barGeo.dispose();
      barMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      envTarget.dispose();
      pmrem.dispose();
      renderer?.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
    };
  }, [size, variant]);

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={variant === "header" ? "abuya-logo-3d" : "abuya-logo-3d-showcase"}
      title="Abuya Studio 3D Emblem — Click to inspect"
      className="relative inline-flex shrink-0 items-center justify-center rounded-md border border-[#1F242D] bg-[#0A0D12] transition hover:border-[#2DD4BF]/60 focus:outline-none"
      style={{ width: size, height: size }}
    >
      {contextLost ? (
        <LogoSvgFallback size={size - 2} />
      ) : (
        <div ref={hostRef} style={{ width: size, height: size }} />
      )}
    </button>
  );
};
