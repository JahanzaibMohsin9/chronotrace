"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Crosshair,
  Eye,
  Layers,
  MapPin,
  RotateCcw,
  ScanEye,
} from "lucide-react";
import type {
  AnalysisReport,
  ForensicCase,
  KinematicProof,
  RayHitProof,
  Vec3,
} from "@/lib/types";
import {
  castSightlineLiveClient,
  interpolateKeyframes,
} from "@/lib/raycastClient";
import { formatCaseTime } from "@/lib/api";

interface SceneViewport3DProps {
  caseData: ForensicCase;
  report: AnalysisReport | null;
  currentTimeSec: number;
  povClaimId: string | null;
  onExitPov: () => void;
  xRayMode: boolean;
  onToggleXRay: () => void;
  highlightedKinematic: KinematicProof | null;
  pinMoveClaimId: string | null;
  onRepositionWitnessPin: (claimId: string, pos: Vec3) => void;
  onCancelPinMove: () => void;
}

interface ProjectedTag {
  id: string;
  label: string;
  x: number;
  y: number;
  kind: "building" | "landmark" | "impact";
  visible: boolean;
}

const ORBIT_FOV = 50;
const POV_FOV = 60;
const CAMERA_TWEEN_MS = 600;
const OBSTACLE_OPACITY = 0.94;
const OBSTACLE_OPACITY_XRAY = 0.14;
const OBSTACLE_OPACITY_XRAY_POV = 0.07;
/** Actors closer than this (horizontally) to the POV eye are hidden so the
 * witness's own body does not block the first-person view. */
const POV_SELF_HIDE_RADIUS_M = 1.5;
/** The POV sightline beam starts this far ahead of the eye. */
const POV_BEAM_START_M = 1.5;

const UP = new THREE.Vector3(0, 1, 0);

/**
 * GPU resources reused across frames. Anything listed in `keep` is never
 * disposed by `disposeObject3D`; everything else is.
 */
interface SharedFx {
  unitCylinder: THREE.CylinderGeometry;
  unitSphere: THREE.SphereGeometry;
  materials: Map<string, THREE.MeshBasicMaterial>;
  keep: Set<object>;
}

function createSharedFx(): SharedFx {
  const unitCylinder = new THREE.CylinderGeometry(1, 1, 1, 12, 1);
  const unitSphere = new THREE.SphereGeometry(1, 18, 18);
  return {
    unitCylinder,
    unitSphere,
    materials: new Map(),
    keep: new Set<object>([unitCylinder, unitSphere]),
  };
}

function basicMaterial(
  fx: SharedFx,
  color: string,
  opacity: number,
  depthTest = true
): THREE.MeshBasicMaterial {
  const key = `${color}|${opacity}|${depthTest}`;
  let mat = fx.materials.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthTest,
    });
    fx.materials.set(key, mat);
    fx.keep.add(mat);
  }
  return mat;
}

function disposeMaterial(mat: THREE.Material | THREE.Material[], keep: Set<object>) {
  for (const m of Array.isArray(mat) ? mat : [mat]) {
    if (!keep.has(m)) m.dispose();
  }
}

/** Dispose every geometry and material under `root` that is not shared. */
function disposeObject3D(root: THREE.Object3D, keep: Set<object>) {
  root.traverse((obj) => {
    const withGeo = obj as THREE.Mesh | THREE.Line;
    if (withGeo.geometry && !keep.has(withGeo.geometry)) {
      withGeo.geometry.dispose();
    }
    if (withGeo.material) disposeMaterial(withGeo.material, keep);
  });
}

function clearGroup(group: THREE.Group, keep: Set<object>) {
  for (const child of group.children) disposeObject3D(child, keep);
  group.clear();
}

function applyObstacleOpacity(meshes: THREE.Mesh[], opacity: number) {
  for (const mesh of meshes) {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.opacity = opacity;
    mat.depthWrite = opacity >= OBSTACLE_OPACITY;
    mat.needsUpdate = true;
  }
}

function createBeam(
  fx: SharedFx,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = Math.max(dir.length(), 0.001);
  const mesh = new THREE.Mesh(fx.unitCylinder, material);
  mesh.scale.set(radius, len, radius);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  return mesh;
}

function createBall(
  fx: SharedFx,
  pos: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const mesh = new THREE.Mesh(fx.unitSphere, material);
  mesh.scale.setScalar(radius);
  mesh.userData.baseScale = radius;
  mesh.position.copy(pos);
  return mesh;
}

interface CameraTween {
  start: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromQuat: THREE.Quaternion;
  toQuat: THREE.Quaternion;
  fromFov: number;
  toFov: number;
  onDone?: () => void;
}

function easeInOutCubic(k: number): number {
  return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function createTruckGroup(
  w: number,
  h: number,
  d: number,
  colorHex: string
): THREE.Group {
  const group = new THREE.Group();
  // Cargo trailer box (rear 72% of length)
  const cargoW = w * 0.72;
  const cargoGeo = new THREE.BoxGeometry(cargoW, h * 0.84, d);
  const cargoMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.45,
    metalness: 0.2,
  });
  const cargo = new THREE.Mesh(cargoGeo, cargoMat);
  cargo.position.set(w * 0.14, h * 0.42 + h * 0.14, 0);
  cargo.castShadow = true;
  cargo.receiveShadow = true;
  group.add(cargo);

  // Subtle logistics stripe on side of truck
  const stripeGeo = new THREE.BoxGeometry(cargoW * 0.92, h * 0.12, d + 0.06);
  const stripeMat = new THREE.MeshBasicMaterial({ color: "#0ea5e9" });
  const stripe = new THREE.Mesh(stripeGeo, stripeMat);
  stripe.position.set(w * 0.14, h * 0.56, 0);
  group.add(stripe);

  // Cab (front 26% facing -X direction)
  const cabW = w * 0.25;
  const cabGeo = new THREE.BoxGeometry(cabW, h * 0.62, d * 0.94);
  const cabMat = new THREE.MeshStandardMaterial({
    color: "#94a3b8",
    roughness: 0.35,
    metalness: 0.35,
  });
  const cab = new THREE.Mesh(cabGeo, cabMat);
  cab.position.set(-w * 0.37, h * 0.31 + h * 0.14, 0);
  cab.castShadow = true;
  group.add(cab);

  // Windshield
  const windGeo = new THREE.BoxGeometry(0.15, h * 0.24, d * 0.82);
  const windMat = new THREE.MeshStandardMaterial({
    color: "#0f172a",
    roughness: 0.1,
    metalness: 0.8,
  });
  const wind = new THREE.Mesh(windGeo, windMat);
  wind.position.set(-w * 0.495, h * 0.52, 0);
  group.add(wind);

  // Glowing headlights
  const headMat = new THREE.MeshBasicMaterial({ color: "#fde047" });
  for (const sz of [-d * 0.32, d * 0.32]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.34), headMat);
    hl.position.set(-w * 0.5, h * 0.26, sz);
    group.add(hl);
  }

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 14);
  wheelGeo.rotateX(Math.PI / 2);
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#0f172a" });
  for (const wx of [-w * 0.34, w * 0.28]) {
    for (const wz of [-d * 0.48, d * 0.48]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(wx, 0.45, wz);
      group.add(wheel);
    }
  }

  return group;
}

function createSedanGroup(colorHex: string): THREE.Group {
  const group = new THREE.Group();
  const bodyGeo = new THREE.BoxGeometry(4.4, 0.82, 1.9);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.28,
    metalness: 0.65,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.position.set(0, 0.68, 0);
  body.castShadow = true;
  group.add(body);

  const cabinGeo = new THREE.BoxGeometry(2.3, 0.62, 1.68);
  const cabinMat = new THREE.MeshStandardMaterial({
    color: "#1e293b",
    roughness: 0.15,
    metalness: 0.8,
  });
  const cabin = new THREE.Mesh(cabinGeo, cabinMat);
  cabin.position.set(-0.2, 1.32, 0);
  group.add(cabin);

  // Headlights (+X) and tail lights (-X)
  const hlMat = new THREE.MeshBasicMaterial({ color: "#fef08a" });
  const tlMat = new THREE.MeshBasicMaterial({ color: "#ef4444" });
  for (const sz of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.32), hlMat);
    hl.position.set(2.22, 0.72, sz);
    group.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.34), tlMat);
    tl.position.set(-2.22, 0.72, sz);
    group.add(tl);
  }
  return group;
}

function createHumanActorGroup(colorHex: string, height: number): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.22,
    roughness: 0.35,
  });
  const torsoH = height * 0.68;
  const torso = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.36, torsoH, 16),
    mat
  );
  torso.position.y = torsoH / 2;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 16), mat);
  head.position.y = torsoH + 0.25;
  group.add(head);

  // Ground tactical beacon ring
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.82, 24),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  group.add(ring);

  return group;
}

export default function SceneViewport3D({
  caseData,
  report,
  currentTimeSec,
  povClaimId,
  onExitPov,
  xRayMode,
  onToggleXRay,
  highlightedKinematic,
  pinMoveClaimId,
  onRepositionWitnessPin,
  onCancelPinMove,
}: SceneViewport3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const obstacleMeshesRef = useRef<THREE.Mesh[]>([]);
  const dynamicGroupsRef = useRef<Map<string, THREE.Group>>(new Map());
  const actorGroupsRef = useRef<Map<string, THREE.Group>>(new Map());
  const raysGroupRef = useRef<THREE.Group | null>(null);
  const routesGroupRef = useRef<THREE.Group | null>(null);
  const groundMeshRef = useRef<THREE.Mesh | null>(null);
  const pulseMeshesRef = useRef<THREE.Mesh[]>([]);
  const fxRef = useRef<SharedFx | null>(null);
  const tweenRef = useRef<CameraTween | null>(null);
  /** Identifies the sightline the POV camera is currently aimed along. */
  const povKeyRef = useRef<string | null>(null);

  const [tags, setTags] = useState<ProjectedTag[]>([]);
  const [livePovInfo, setLivePovInfo] = useState<{
    sourceName: string;
    observerName: string;
    targetName: string;
    eyeY: number;
    status: string;
    occluderName: string | null;
    hitDistanceM: number | null;
  } | null>(null);

  const stateRef = useRef({
    caseData,
    report,
    currentTimeSec,
    povClaimId,
    xRayMode,
    highlightedKinematic,
    pinMoveClaimId,
    onRepositionWitnessPin,
  });
  // Keep the latest props available to the long-lived render loop and DOM
  // listeners without re-creating the WebGL context.
  useLayoutEffect(() => {
    stateRef.current = {
      caseData,
      report,
      currentTimeSec,
      povClaimId,
      xRayMode,
      highlightedKinematic,
      pinMoveClaimId,
      onRepositionWitnessPin,
    };
  });

  // Move the camera to a pose, easing unless instant or reduced motion.
  const startCameraTween = (
    toPos: THREE.Vector3,
    lookAt: THREE.Vector3,
    toFov: number,
    onDone?: () => void,
    instant = false
  ) => {
    const cam = cameraRef.current;
    if (!cam) return;
    const toQuat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().lookAt(toPos, lookAt, cam.up)
    );
    if (instant || prefersReducedMotion()) {
      tweenRef.current = null;
      cam.position.copy(toPos);
      cam.quaternion.copy(toQuat);
      cam.fov = toFov;
      cam.updateProjectionMatrix();
      onDone?.();
      return;
    }
    tweenRef.current = {
      start: performance.now(),
      duration: CAMERA_TWEEN_MS,
      fromPos: cam.position.clone(),
      toPos: toPos.clone(),
      fromQuat: cam.quaternion.clone(),
      toQuat,
      fromFov: cam.fov,
      toFov,
      onDone,
    };
  };

  // Return to the overview angle for the active case.
  const resetOrbitCamera = (animated: boolean) => {
    const ctrl = controlsRef.current;
    if (!cameraRef.current || !ctrl) return;
    const span =
      stateRef.current.caseData.category === "outdoor_street" ? 72 : 46;
    const toPos = new THREE.Vector3(-span * 0.65, span * 0.68, span * 0.82);
    const target = new THREE.Vector3(0, 2, 0);
    ctrl.enabled = false;
    startCameraTween(
      toPos,
      target,
      ORBIT_FOV,
      () => {
        ctrl.target.copy(target);
        ctrl.enabled = true;
        ctrl.update();
      },
      !animated
    );
  };

  // 1. Initialize WebGLRenderer, Scene, Camera, Lighting, Animation Loop
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050811");
    scene.fog = new THREE.FogExp2("#050811", 0.0042);
    sceneRef.current = scene;

    const fx = createSharedFx();
    fxRef.current = fx;

    const camera = new THREE.PerspectiveCamera(
      ORBIT_FOV,
      Math.max(el.clientWidth, 1) / Math.max(el.clientHeight, 1),
      0.15,
      500
    );
    camera.position.set(-48, 52, 62);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.innerHTML = "";
    el.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.minDistance = 8;
    controls.maxDistance = 175;
    controls.target.set(0, 2, 0);
    controlsRef.current = controls;

    // Dramatic Forensic Lighting
    const hemi = new THREE.HemisphereLight("#bae6fd", "#0f172a", 0.85);
    scene.add(hemi);

    const dir = new THREE.DirectionalLight("#f8fafc", 1.25);
    dir.position.set(45, 75, 38);
    dir.castShadow = true;
    dir.shadow.mapSize.set(2048, 2048);
    dir.shadow.camera.left = -75;
    dir.shadow.camera.right = 75;
    dir.shadow.camera.top = 75;
    dir.shadow.camera.bottom = -75;
    scene.add(dir);

    const rim = new THREE.DirectionalLight("#38bdf8", 0.45);
    rim.position.set(-50, 28, -45);
    scene.add(rim);

    // Click-to-reposition Witness Pin raycasting on ground plane
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (ev: MouseEvent) => {
      const { pinMoveClaimId: moveId, onRepositionWitnessPin: onMove } =
        stateRef.current;
      if (!moveId || !groundMeshRef.current || !cameraRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, cameraRef.current);
      const hits = raycaster.intersectObject(groundMeshRef.current);
      if (hits.length > 0) {
        const pt = hits[0].point;
        onMove(moveId, {
          x: Number(pt.x.toFixed(2)),
          y: 1.65,
          z: Number(pt.z.toFixed(2)),
        });
      }
    };
    renderer.domElement.addEventListener("pointerdown", onPointerDown);

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (!el || !rendererRef.current || !cameraRef.current) return;
      const w = Math.max(el.clientWidth, 1);
      const h = Math.max(el.clientHeight, 1);
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    });
    ro.observe(el);

    // 60fps animation loop + 2D HUD tag projection (throttled ~15fps for snappy React perf)
    let animId = 0;
    let frameCount = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      animId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();

      const tween = tweenRef.current;
      if (tween) {
        const k = Math.min(1, (performance.now() - tween.start) / tween.duration);
        const e = easeInOutCubic(k);
        camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
        camera.quaternion.slerpQuaternions(tween.fromQuat, tween.toQuat, e);
        camera.fov = tween.fromFov + (tween.toFov - tween.fromFov) * e;
        camera.updateProjectionMatrix();
        if (k >= 1) {
          tweenRef.current = null;
          tween.onDone?.();
        }
      } else if (controlsRef.current && controlsRef.current.enabled) {
        controlsRef.current.update();
      }

      // Pulse impact markers around their base size
      const pulse = prefersReducedMotion()
        ? 1
        : 1.0 + 0.25 * Math.sin(elapsed * 5.2);
      for (const m of pulseMeshesRef.current) {
        m.scale.setScalar((m.userData.baseScale ?? 1) * pulse);
      }

      renderer.render(scene, camera);

      frameCount++;
      if (frameCount % 4 === 0 && el.clientWidth > 0 && el.clientHeight > 0) {
        const curCase = stateRef.current.caseData;
        const projTags: ProjectedTag[] = [];
        const tmp = new THREE.Vector3();
        const w = el.clientWidth;
        const h = el.clientHeight;

        const projectVec = (
          id: string,
          label: string,
          pos: Vec3,
          kind: "building" | "landmark" | "impact"
        ) => {
          tmp.set(pos.x, pos.y, pos.z);
          tmp.project(camera);
          const inFront = tmp.z > -1 && tmp.z < 1;
          const sx = (tmp.x * 0.5 + 0.5) * w;
          const sy = (-tmp.y * 0.5 + 0.5) * h;
          const visible =
            inFront && sx > 24 && sx < w - 24 && sy > 24 && sy < h - 24;
          projTags.push({ id, label, x: sx, y: sy, kind, visible });
        };

        for (const obs of curCase.obstacles) {
          if (obs.kind === "building" || obs.kind === "partition" || obs.kind === "hedge") {
            projectVec(
              obs.id,
              obs.name,
              {
                x: obs.center.x,
                y: obs.base_y + obs.size.height + 1.1,
                z: obs.center.z,
              },
              "building"
            );
          }
        }
        for (const lm of curCase.landmarks) {
          projectVec(
            lm.id,
            lm.name,
            {
              x: lm.position.x,
              y: lm.position.y + lm.eye_height + 1.2,
              z: lm.position.z,
            },
            "landmark"
          );
        }
        setTags(projTags);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      controls.dispose();
      disposeObject3D(scene, new Set());
      for (const res of fx.keep) (res as { dispose: () => void }).dispose();
      fxRef.current = null;
      renderer.dispose();
    };
  }, []);

  // 2. Rebuild Static 3D Scene Geometry when caseData changes
  useEffect(() => {
    const scene = sceneRef.current;
    const fx = fxRef.current;
    if (!scene || !fx) return;

    // Remove and free the previous case world
    const existing = scene.getObjectByName("CASE_WORLD");
    if (existing) {
      scene.remove(existing);
      disposeObject3D(existing, fx.keep);
    }
    pulseMeshesRef.current = [];
    povKeyRef.current = null;

    const world = new THREE.Group();
    world.name = "CASE_WORLD";
    scene.add(world);

    obstacleMeshesRef.current = [];
    dynamicGroupsRef.current.clear();
    actorGroupsRef.current.clear();

    const width = caseData.bounds.max_x - caseData.bounds.min_x;
    const depth = caseData.bounds.max_z - caseData.bounds.min_z;
    const cx = (caseData.bounds.min_x + caseData.bounds.max_x) / 2;
    const cz = (caseData.bounds.min_z + caseData.bounds.max_z) / 2;

    // Ground plane
    const groundGeo = new THREE.PlaneGeometry(width + 24, depth + 24);
    const groundMat = new THREE.MeshStandardMaterial({
      color: caseData.category === "indoor_floorplan" ? "#111827" : "#0b1120",
      roughness: 0.92,
      metalness: 0.05,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, 0, cz);
    ground.receiveShadow = true;
    world.add(ground);
    groundMeshRef.current = ground;

    // Tactical measurement grid
    const grid = new THREE.GridHelper(
      Math.max(width, depth) + 20,
      Math.round((Math.max(width, depth) + 20) / 4),
      "#1e3a5f",
      "#0f1e33"
    );
    grid.position.set(cx, 0.02, cz);
    world.add(grid);

    // Outdoor Road Corridors (Harbor St + 4th Ave)
    if (caseData.category === "outdoor_street") {
      const roadMat = new THREE.MeshStandardMaterial({
        color: "#151c2c",
        roughness: 0.88,
      });
      // Main East-West Harbor St (z = -6 to +12)
      const ewRoad = new THREE.Mesh(
        new THREE.PlaneGeometry(width + 10, 18),
        roadMat
      );
      ewRoad.rotation.x = -Math.PI / 2;
      ewRoad.position.set(cx, 0.03, 2.5);
      ewRoad.receiveShadow = true;
      world.add(ewRoad);

      // Dashed amber road centerlines
      const dashMat = new THREE.MeshBasicMaterial({ color: "#ca8a04" });
      for (let rx = -52; rx <= 52; rx += 6.5) {
        const dash = new THREE.Mesh(
          new THREE.PlaneGeometry(3.2, 0.22),
          dashMat
        );
        dash.rotation.x = -Math.PI / 2;
        dash.position.set(rx, 0.045, 2.5);
        world.add(dash);
      }

      // Crosswalk white stripes at Harbor & 4th South Crosswalk (-12, 10.5)
      const cwMat = new THREE.MeshBasicMaterial({ color: "#e2e8f0" });
      for (let i = -3; i <= 3; i++) {
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 3.2), cwMat);
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(-12 + i * 1.25, 0.05, 10.5);
        world.add(bar);
      }
    }

    // Static Obstacles (Buildings, Walls, Partitions, Hedges)
    for (const obs of caseData.obstacles) {
      const geo = new THREE.BoxGeometry(
        obs.size.width,
        obs.size.height,
        obs.size.depth
      );
      const mat = new THREE.MeshStandardMaterial({
        color: obs.color,
        roughness: obs.kind === "hedge" ? 0.9 : 0.65,
        metalness: obs.kind === "building" ? 0.25 : 0.1,
        transparent: true,
        opacity: OBSTACLE_OPACITY,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        obs.center.x,
        obs.base_y + obs.size.height / 2,
        obs.center.z
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      world.add(mesh);
      obstacleMeshesRef.current.push(mesh);

      // Crisp neon architectural edge wireframe
      const edges = new THREE.EdgesGeometry(geo);
      const lineMat = new THREE.LineBasicMaterial({
        color:
          obs.kind === "hedge"
            ? "#4ade80"
            : obs.id === "BLDG_WAREHOUSE" || obs.kind === "partition"
            ? "#f87171"
            : "#38bdf8",
        transparent: true,
        opacity: 0.45,
      });
      const wire = new THREE.LineSegments(edges, lineMat);
      mesh.add(wire);
    }

    // Landmark Ground Beacons
    for (const lm of caseData.landmarks) {
      const lmGroup = new THREE.Group();
      lmGroup.position.set(lm.position.x, lm.position.y, lm.position.z);

      const disc = new THREE.Mesh(
        new THREE.RingGeometry(lm.radius * 0.72, lm.radius, 28),
        new THREE.MeshBasicMaterial({
          color: "#38bdf8",
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.35,
        })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.07;
      lmGroup.add(disc);

      // If elevated landmark (e.g. 2nd-floor balcony), draw glowing balcony platform!
      if (lm.position.y > 0.5) {
        const plat = new THREE.Mesh(
          new THREE.BoxGeometry(4.2, 0.28, 2.2),
          new THREE.MeshStandardMaterial({
            color: "#38bdf8",
            emissive: "#0284c7",
            emissiveIntensity: 0.4,
          })
        );
        plat.position.y = -0.14;
        lmGroup.add(plat);
      }

      world.add(lmGroup);
    }

    // Dynamic Moving Occluders (e.g. 3.6m Delivery Box Truck)
    for (const dyn of caseData.dynamic_occluders) {
      const grp = createTruckGroup(
        dyn.size.width,
        dyn.size.height,
        dyn.size.depth,
        dyn.color
      );
      world.add(grp);
      dynamicGroupsRef.current.set(dyn.id, grp);
    }

    // Actors (Silver Sedan + Witnesses / Suspects)
    for (const actor of caseData.actors) {
      const grp =
        actor.role === "vehicle"
          ? createSedanGroup(actor.color)
          : createHumanActorGroup(actor.color, actor.height);
      world.add(grp);
      actorGroupsRef.current.set(actor.id, grp);
    }

    // Dynamic Rays & Navigable Routes Subgroups
    const raysGroup = new THREE.Group();
    raysGroup.name = "RAYS_GROUP";
    world.add(raysGroup);
    raysGroupRef.current = raysGroup;

    const routesGroup = new THREE.Group();
    routesGroup.name = "ROUTES_GROUP";
    world.add(routesGroup);
    routesGroupRef.current = routesGroup;

    resetOrbitCamera(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuild only when the case changes
  }, [caseData]);

  // 3. Apply X-ray transparency without rebuilding the scene
  useEffect(() => {
    applyObstacleOpacity(
      obstacleMeshesRef.current,
      !xRayMode
        ? OBSTACLE_OPACITY
        : povClaimId
        ? OBSTACLE_OPACITY_XRAY_POV
        : OBSTACLE_OPACITY_XRAY
    );
  }, [xRayMode, povClaimId, caseData]);

  // 4. Per-frame scene state: moving objects, live sightlines, routes and the
  //    first-person witness camera.
  useEffect(() => {
    const fx = fxRef.current;
    if (!fx) return;

    // Move dynamic occluders
    for (const dyn of caseData.dynamic_occluders) {
      const grp = dynamicGroupsRef.current.get(dyn.id);
      const kf = interpolateKeyframes(dyn.keyframes, currentTimeSec);
      if (grp && kf) {
        grp.position.set(kf.x, kf.y, kf.z);
        grp.rotation.y = kf.yaw;
      }
    }

    // Move actors
    for (const actor of caseData.actors) {
      const grp = actorGroupsRef.current.get(actor.id);
      const kf = interpolateKeyframes(actor.keyframes, currentTimeSec);
      if (grp && kf) {
        grp.position.set(kf.x, kf.y, kf.z);
        grp.rotation.y = kf.yaw;
      }
    }

    // Rebuild sightlines for the current time. Meshes share geometry and
    // materials, so only per-frame line geometry needs freeing.
    const raysGroup = raysGroupRef.current;
    pulseMeshesRef.current = [];
    let activePovHud: typeof livePovInfo = null;
    let povEye: THREE.Vector3 | null = null;

    if (raysGroup) {
      clearGroup(raysGroup, fx.keep);

      const lmMap = new Map(caseData.landmarks.map((l) => [l.id, l]));
      const actorMap = new Map(caseData.actors.map((a) => [a.id, a]));

      for (const claim of caseData.claims) {
        if (!claim.enabled || claim.claim_type !== "observation") continue;
        const obsLm = claim.observer_landmark_id
          ? lmMap.get(claim.observer_landmark_id)
          : undefined;
        const tgtLm = lmMap.get(claim.landmark_id);
        const tgtActor = actorMap.get(claim.actor_id);
        if (!obsLm || !tgtLm) continue;

        const origin: Vec3 = claim.observer_pos_override
          ? { ...claim.observer_pos_override }
          : {
              x: obsLm.position.x,
              y: obsLm.position.y + obsLm.eye_height,
              z: obsLm.position.z,
            };
        const targetHeight = tgtActor ? tgtActor.height * 0.65 : 1.2;
        const target: Vec3 = claim.target_pos_override
          ? { ...claim.target_pos_override }
          : {
              x: tgtLm.position.x,
              y: tgtLm.position.y + targetHeight,
              z: tgtLm.position.z,
            };

        const liveRes = castSightlineLiveClient(
          origin,
          target,
          caseData.obstacles,
          caseData.dynamic_occluders,
          currentTimeSec
        );

        const isPov = povClaimId === claim.id;
        const isClear = liveRes.status === "CLEAR" || !liveRes.hitPoint;
        const vOrigin = new THREE.Vector3(origin.x, origin.y, origin.z);
        const vTarget = new THREE.Vector3(target.x, target.y, target.z);
        const dir = new THREE.Vector3().subVectors(vTarget, vOrigin).normalize();
        // In POV the camera sits at the eye, so start the beam ahead of it
        // and skip the eye marker; otherwise they fill the whole frame.
        const beamStart = isPov
          ? vOrigin.clone().addScaledVector(dir, POV_BEAM_START_M)
          : vOrigin;

        if (!isPov) {
          raysGroup.add(
            createBall(
              fx,
              vOrigin,
              0.32,
              basicMaterial(fx, isClear ? "#10b981" : "#ef4444", 1)
            )
          );
        }

        if (isClear || !liveRes.hitPoint) {
          raysGroup.add(
            createBeam(
              fx,
              beamStart,
              vTarget,
              isPov ? 0.03 : 0.08,
              basicMaterial(fx, "#10b981", isPov ? 0.95 : 0.78)
            )
          );
        } else {
          const vHit = new THREE.Vector3(
            liveRes.hitPoint.x,
            liveRes.hitPoint.y,
            liveRes.hitPoint.z
          );
          raysGroup.add(
            createBeam(
              fx,
              beamStart,
              vHit,
              isPov ? 0.03 : 0.1,
              basicMaterial(fx, "#ef4444", 0.96)
            )
          );

          // Pulsing impact marker on the occluding surface
          // In POV the target lies directly behind the impact point, so make
          // the marker see-through in X-ray or it hides the target.
          const impact = createBall(
            fx,
            vHit,
            isPov ? 0.35 : 0.55,
            basicMaterial(fx, "#ff2a4b", isPov && xRayMode ? 0.3 : 0.92)
          );
          raysGroup.add(impact);
          pulseMeshesRef.current.push(impact);

          // Dashed continuation behind the occluder
          const ghostLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([vHit, vTarget]),
            new THREE.LineDashedMaterial({
              color: "#f87171",
              dashSize: 0.9,
              gapSize: 0.65,
              transparent: true,
              opacity: xRayMode ? 0.9 : 0.32,
              depthTest: !xRayMode,
            })
          );
          ghostLine.computeLineDistances();
          raysGroup.add(ghostLine);

          // In X-ray, make the hidden segment and target unmistakable
          if (xRayMode) {
            raysGroup.add(
              createBeam(
                fx,
                vHit,
                vTarget,
                isPov ? 0.025 : 0.05,
                basicMaterial(fx, "#f87171", 0.45, false)
              )
            );
            const targetMarker = createBall(
              fx,
              vTarget,
              isPov ? 0.7 : 0.6,
              basicMaterial(fx, "#fbbf24", 0.85, false)
            );
            targetMarker.renderOrder = 10;
            raysGroup.add(targetMarker);
          }
        }

        if (isPov) {
          povEye = vOrigin;
          const key = `${claim.id}|${vOrigin.toArray().join(",")}|${vTarget
            .toArray()
            .join(",")}`;
          if (povKeyRef.current !== key && controlsRef.current) {
            povKeyRef.current = key;
            controlsRef.current.enabled = false;
            startCameraTween(vOrigin, vTarget, POV_FOV);
          }
          activePovHud = {
            sourceName: claim.source_name,
            observerName: obsLm.name,
            targetName: `${tgtActor?.name ?? claim.actor_id} @ ${tgtLm.name}`,
            eyeY: origin.y,
            status: liveRes.status,
            occluderName: liveRes.occluderName,
            hitDistanceM: liveRes.hitDistanceM,
          };
        }
      }
    }

    // Hide the witness's own body while looking through their eyes
    for (const grp of actorGroupsRef.current.values()) {
      grp.visible =
        !povEye ||
        Math.hypot(grp.position.x - povEye.x, grp.position.z - povEye.z) >
          POV_SELF_HIDE_RADIUS_M;
    }

    if (!povEye && povKeyRef.current !== null) {
      povKeyRef.current = null;
      resetOrbitCamera(true);
    }
    setLivePovInfo(activePovHud);

    // Navigable route vs. straight-line distance
    const routesGroup = routesGroupRef.current;
    if (routesGroup) {
      clearGroup(routesGroup, fx.keep);

      const kinList: KinematicProof[] = highlightedKinematic
        ? [highlightedKinematic]
        : report?.kinematic_contradictions || [];
      const navMat = basicMaterial(fx, "#f59e0b", 0.92);

      for (const kp of kinList) {
        if (kp.navigable_path.length < 2) continue;

        for (let i = 0; i < kp.navigable_path.length - 1; i++) {
          const a = kp.navigable_path[i];
          const b = kp.navigable_path[i + 1];
          const pA = new THREE.Vector3(a.x, 0.35, a.z);
          const pB = new THREE.Vector3(b.x, 0.35, b.z);
          routesGroup.add(createBeam(fx, pA, pB, 0.22, navMat));
          routesGroup.add(createBall(fx, pA, 0.28, navMat));
        }

        const first = kp.navigable_path[0];
        const last = kp.navigable_path[kp.navigable_path.length - 1];
        const euclidLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(first.x, 0.65, first.z),
            new THREE.Vector3(last.x, 0.65, last.z),
          ]),
          new THREE.LineDashedMaterial({
            color: "#fb7185",
            dashSize: 1.2,
            gapSize: 0.9,
            transparent: true,
            opacity: 0.5,
          })
        );
        euclidLine.computeLineDistances();
        routesGroup.add(euclidLine);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- camera helpers read refs only
  }, [caseData, report, currentTimeSec, povClaimId, xRayMode, highlightedKinematic]);

  const activeProofForPov: RayHitProof | undefined = report?.optical_proofs.find(
    (p) => p.claim_id === povClaimId
  );

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-800/90 bg-[#050811]">
      {/* WebGL Mount */}
      <div
        ref={containerRef}
        className={`h-full w-full ${
          pinMoveClaimId ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"
        }`}
      />

      {/* Floating Crisp 2D Projected 3D Labels (Hidden in Witness Eye POV for clean tactical view) */}
      {!povClaimId && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          {tags.map(
            (tag) =>
              tag.visible && (
                <div
                  key={tag.id}
                  style={{
                    transform: `translate(-50%, -50%) translate(${tag.x}px, ${tag.y}px)`,
                  }}
                  className={`absolute left-0 top-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium tracking-wide shadow ${
                    tag.kind === "building"
                      ? "border border-slate-700/70 bg-slate-950/75 text-slate-300"
                      : "border border-cyan-500/40 bg-cyan-950/80 text-cyan-200"
                  }`}
                >
                  {tag.label}
                </div>
              )
          )}
        </div>
      )}

      {/* Top-Left Viewport Control Strip */}
      <div className="absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
        <button
          onClick={onToggleXRay}
          aria-label="Toggle X-ray"
          aria-pressed={xRayMode}
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition ${
            xRayMode
              ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_15px_rgba(34,211,238,0.25)]"
              : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden />
          <span className="hidden sm:inline">
            {xRayMode ? "X-Ray Wireframe: ON" : "X-Ray Wireframe"}
          </span>
        </button>

        {!povClaimId && (
          <button
            onClick={() => resetOrbitCamera(true)}
            aria-label="Reset camera"
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 backdrop-blur-md transition hover:border-slate-500"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden />
            <span className="hidden sm:inline">Reset Camera</span>
          </button>
        )}

        {povClaimId && (
          <button
            onClick={onExitPov}
            className="flex items-center gap-1.5 rounded-lg border border-rose-400/70 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 backdrop-blur-md transition hover:bg-rose-500/35"
          >
            <Eye className="h-3.5 w-3.5" />
            Exit Witness Eye POV
          </button>
        )}
      </div>

      {/* Live Digital Forensic Clock HUD (Top-Right) */}
      <div className="pointer-events-none absolute right-3 top-3 z-20 rounded-lg border border-slate-700/80 bg-slate-950/85 px-3 py-1.5 font-mono text-xs backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-cyan-400" />
          <span className="hidden text-slate-400 sm:inline">SCENE CLOCK</span>
          <span className="font-bold text-cyan-300">
            {formatCaseTime(caseData.epoch_label, currentTimeSec)}
          </span>
          <span className="hidden text-[10px] text-slate-500 md:inline">
            (T+{Math.round(currentTimeSec)}s)
          </span>
        </div>
      </div>

      {/* Pin Repositioning Interactive Banner */}
      {pinMoveClaimId && (
        <div className="absolute left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-amber-400/80 bg-amber-950/90 px-4 py-2 text-xs text-amber-100 shadow-xl backdrop-blur-md">
          <MapPin className="h-4 w-4 animate-bounce text-amber-300" />
          <span>
            <strong>Move Witness Pin Mode:</strong> Click anywhere on the 3D
            ground to relocate witness and re-run 3D raycast + Z3 solver live!
          </span>
          <button
            onClick={onCancelPinMove}
            className="rounded border border-amber-400/50 px-2 py-0.5 text-[11px] hover:bg-amber-800/60"
          >
            Cancel
          </button>
        </div>
      )}

      {/* First-Person WITNESS EYE POV Tactical Reticle HUD */}
      {povClaimId && livePovInfo && (
        <>
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div
              className={`flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed ${
                livePovInfo.status === "CLEAR"
                  ? "border-emerald-400/70"
                  : "border-rose-500/85"
              }`}
            >
              <Crosshair
                className={`h-7 w-7 ${
                  livePovInfo.status === "CLEAR"
                    ? "text-emerald-400"
                    : "text-rose-500"
                }`}
              />
            </div>
          </div>

          <div className="absolute bottom-4 left-4 right-4 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700/90 bg-slate-950/90 px-4 py-3 text-xs backdrop-blur-md">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-cyan-300">
                <ScanEye className="h-4 w-4" />
                FIRST-PERSON WITNESS EYE POV · EYE ELEVATION{" "}
                {livePovInfo.eyeY.toFixed(2)}m
              </div>
              <div className="text-sm font-semibold text-slate-100">
                {livePovInfo.sourceName} ({livePovInfo.observerName}) →{" "}
                {livePovInfo.targetName}
              </div>
              {activeProofForPov && (
                <div className="text-[11px] text-slate-400">
                  &ldquo;{activeProofForPov.verbatim_quote}&rdquo;
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div
                className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-bold ${
                  livePovInfo.status === "CLEAR"
                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                    : "border-rose-500/70 bg-rose-500/20 text-rose-200"
                }`}
              >
                {livePovInfo.status === "CLEAR"
                  ? "SIGHTLINE CLEAR AT CURRENT T"
                  : `OCCLUDED AT ${livePovInfo.hitDistanceM?.toFixed(1)}m BY ${
                      livePovInfo.occluderName
                    }`}
              </div>
              <button
                onClick={onToggleXRay}
                className="rounded-lg border border-cyan-400/70 bg-cyan-500/20 px-3 py-1.5 font-semibold text-cyan-200 hover:bg-cyan-500/30"
              >
                {xRayMode ? "Solid Walls" : "Reveal Behind Wall (X-Ray)"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Legend Pill (Bottom-Left in Orbit Mode) */}
      {!povClaimId && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-950/80 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur-md">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-emerald-500" />
            Clear 3D Sightline
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-rose-500" />
            Occluded Ray Impact
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-amber-500" />
            A* Navigable Route
          </span>
          <span className="text-slate-500">Drag to orbit · Scroll to zoom</span>
        </div>
      )}
    </div>
  );
}
