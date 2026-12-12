import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import React, { useEffect, useMemo, useState } from "react";
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import type { StylePreset } from "../../styles/presets";
import { paintScreen } from "./screenTexture";
import type { ShotPose } from "./shots";

RectAreaLightUniformsLib.init();

// One GLB load per page, shared by every frame and composition.
let gltfPromise: Promise<THREE.Group> | null = null;
const loadPhone = (url: string) => {
  if (!gltfPromise) {
    gltfPromise = new GLTFLoader().loadAsync(url).then((g) => g.scene);
  }
  return gltfPromise;
};

const usePhoneModel = () => {
  const [model, setModel] = useState<THREE.Group | null>(null);
  const [handle] = useState(() => delayRender("Loading phone.glb"));
  useEffect(() => {
    loadPhone(staticFile("models/phone.glb"))
      .then((scene) => {
        setModel(scene.clone(true));
        continueRender(handle);
      })
      .catch((err) => {
        console.error(err);
        continueRender(handle);
      });
  }, [handle]);
  return model;
};

const makeMaterials = (accent: string, screenTex: THREE.Texture) => {
  const acc = new THREE.Color(accent);
  return {
    Frame_Metal: new THREE.MeshPhysicalMaterial({ color: "#5a5a60", metalness: 1, roughness: 0.2, clearcoat: 0.3 }),
    Back_Glass: new THREE.MeshPhysicalMaterial({ color: "#050506", metalness: 0.1, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.04 }),
    Front_Glass: new THREE.MeshPhysicalMaterial({ color: "#000000", metalness: 0, roughness: 0.04, clearcoat: 1 }),
    Screen: new THREE.MeshPhysicalMaterial({ color: "#000000", roughness: 0.05, clearcoat: 1, emissive: new THREE.Color("#ffffff"), emissiveMap: screenTex, emissiveIntensity: 1.25 }),
    Camera_Island: new THREE.MeshPhysicalMaterial({ color: "#09090b", roughness: 0.14, clearcoat: 1 }),
    Lens_Ring: new THREE.MeshPhysicalMaterial({ color: "#9a9aa0", metalness: 1, roughness: 0.12 }),
    Lens_Glass: new THREE.MeshPhysicalMaterial({ color: "#000003", roughness: 0.02, clearcoat: 1, ior: 1.8, iridescence: 0.6, iridescenceIOR: 1.6 }),
    Accent: new THREE.MeshPhysicalMaterial({ color: acc, metalness: 0.6, roughness: 0.25, emissive: acc, emissiveIntensity: 0.9 }),
    Flash: new THREE.MeshPhysicalMaterial({ color: "#fff1d6", roughness: 0.3, emissive: new THREE.Color("#ffe8c2"), emissiveIntensity: 0.25 }),
  } as Record<string, THREE.Material>;
};

const PhoneRig: React.FC<{ pose: ShotPose; style: StylePreset; brand: string; product?: string; offset: [number, number]; fit: number; model: THREE.Group }> = ({
  pose,
  style,
  brand,
  product,
  offset,
  fit,
  model,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const { camera, gl, scene } = useThree();

  const canvas = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 1480;
    return c;
  }, []);
  const screenTex = useMemo(() => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.flipY = false; // glTF UV convention
    tex.anisotropy = 8;
    return tex;
  }, [canvas]);
  const materials = useMemo(() => makeMaterials(style.palette.accent, screenTex), [style.palette.accent, screenTex]);

  // Environment reflections: neutral studio, kept dim for the black-void look.
  useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.22;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.05;
  }, [gl, scene]);

  useMemo(() => {
    if (!model) return;
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const name = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.name?.replace(/\.\d+$/, "");
      if (name && materials[name]) mesh.material = materials[name];
    });
  }, [model, materials]);

  // Repaint the screen for this frame.
  const ctx = canvas.getContext("2d");
  if (ctx) {
    paintScreen(ctx, canvas.width, canvas.height, {
      frame,
      fps,
      brand,
      product,
      accent: style.palette.accent,
      font: `"${style.fonts.body}", sans-serif`,
      on: pose.screen,
    });
    screenTex.needsUpdate = true;
  }
  (materials.Screen as THREE.MeshPhysicalMaterial).emissiveIntensity = 1.3 * pose.screen;

  // Camera for this frame (deterministic, no useFrame).
  const cam = camera as THREE.PerspectiveCamera;
  // Dolly along the view axis by `fit`, then truck by `offset` (format framing).
  const tx = pose.camTarget[0] + offset[0];
  const ty = pose.camTarget[1] + offset[1];
  const tz = pose.camTarget[2];
  cam.position.set(
    tx + (pose.camPos[0] - pose.camTarget[0]) * fit,
    ty + (pose.camPos[1] - pose.camTarget[1]) * fit,
    tz + (pose.camPos[2] - pose.camTarget[2]) * fit,
  );
  cam.fov = pose.fov;
  cam.near = 0.05;
  cam.far = 50;
  cam.updateProjectionMatrix();
  cam.lookAt(tx, ty, tz);

  const accent = style.palette.accent;
  return (
    <>
      <ambientLight intensity={0.02} />
      {/* Red key, left */}
      <rectAreaLight position={[-2.6, 0.6, 1.6]} width={2.2} height={2.6} color={accent} intensity={14 * pose.light.key} onUpdate={(l) => l.lookAt(0, 0, 0)} />
      {/* White strip, right: the long specular line on glass and frame */}
      <rectAreaLight position={[2.1, 0.3, 1.8]} width={0.22} height={3.4} color="#ffffff" intensity={22 * pose.light.strip} onUpdate={(l) => l.lookAt(0, 0, 0)} />
      {/* Red rim from behind */}
      <rectAreaLight position={[0.6, 1.4, -2.4]} width={3} height={2} color={accent} intensity={26 * pose.light.rim} onUpdate={(l) => l.lookAt(0, 0, 0)} />
      {/* Rim from behind-left for the back view */}
      <rectAreaLight position={[-1.8, -0.4, -2.2]} width={0.3} height={3} color="#ffffff" intensity={8 * pose.light.rim} onUpdate={(l) => l.lookAt(0, 0, 0)} />
      {/* Moving light sweep (the scanning beam) */}
      <rectAreaLight position={[pose.light.sweepX, 0.2, 2.4]} width={0.18} height={4} color="#ffffff" intensity={60 * pose.light.sweep} onUpdate={(l) => l.lookAt(pose.light.sweepX * 0.4, 0, 0)} />
      {model ? (
        <group position={[pose.phonePos[0], pose.phonePos[1], pose.phonePos[2]]} rotation={pose.phoneRot}>
          {/* glTF is Y-up with the phone lying flat: stand it up, screen facing +Z */}
          <group rotation={[Math.PI / 2, 0, 0]}>
            <primitive object={model} />
          </group>
        </group>
      ) : null}
    </>
  );
};

export const Scene3D: React.FC<{
  pose: ShotPose;
  style: StylePreset;
  brand: string;
  product?: string;
  offset?: [number, number];
  fit?: number;
  zoom?: number;
}> = ({ pose, style, brand, product, offset = [0, 0], fit = 1, zoom = 1 }) => {
  const { width, height } = useVideoConfig();
  // Load outside the R3F tree: delayRender must be registered before Remotion
  // takes the screenshot, and R3F mounts its children asynchronously.
  const model = usePhoneModel();
  if (!model) return null;
  return (
    <ThreeCanvas
      width={width}
      height={height}
      gl={{ antialias: true, preserveDrawingBuffer: true, alpha: true }}
      camera={{ fov: 30, position: [0, 0, 4.4] }}
      style={{ position: "absolute", inset: 0, filter: pose.focusBlur > 0.05 ? `blur(${pose.focusBlur * (width / 1080)}px)` : undefined, scale: String(zoom) }}
    >
      <PhoneRig pose={pose} style={style} brand={brand} product={product} offset={offset} fit={fit} model={model} />
    </ThreeCanvas>
  );
};
