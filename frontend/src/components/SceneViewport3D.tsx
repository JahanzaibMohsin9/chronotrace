"use client";

import React, { useEffect, useRef, useState } from "react";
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

function createCylinderBetween(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  material: THREE.Material
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = Math.max(dir.length(), 0.001);
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.clone().normalize()
  );
  return mesh;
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
  });
  stateRef.current = {
    caseData,
    report,
    currentTimeSec,
    povClaimId,
    xRayMode,
    highlightedKinematic,
    pinMoveClaimId,
  };

  // Helper to reset camera to optimal overview angle for active case
  const resetOrbitCamera = () => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const span =
      stateRef.current.caseData.category === "outdoor_street" ? 72 : 46;
    cam.position.set(-span * 0.65, span * 0.68, span * 0.82);
    ctrl.target.set(0, 2, 0);
    ctrl.enabled = true;
    ctrl.update();
  };

  // 1. Initialize WebGLRenderer, Scene, Camera, Lighting, Animation Loop
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#050811");
    scene.fog = new THREE.FogExp2("#050811", 0.0042);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      50,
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
      const { pinMoveClaimId: moveId } = stateRef.current;
      if (!moveId || !groundMeshRef.current || !cameraRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, cameraRef.current);
      const hits = raycaster.intersectObject(groundMeshRef.current);
      if (hits.length > 0) {
        const pt = hits[0].point;
        onRepositionWitnessPin(moveId, {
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

      if (controlsRef.current && controlsRef.current.enabled) {
        controlsRef.current.update();
      }

      // Pulse crimson impact rings
      const scale = 1.0 + 0.25 * Math.sin(elapsed * 5.2);
      for (const m of pulseMeshesRef.current) {
        m.scale.set(scale, scale, scale);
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
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Rebuild Static 3D Scene Geometry when caseData changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Remove previous case world group
    const existing = scene.getObjectByName("CASE_WORLD");
    if (existing) scene.remove(existing);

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
        opacity: 0.95,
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

    resetOrbitCamera();
  }, [caseData]);

  // 3. Apply X-Ray Wireframe Mode dynamically without rebuilding scene
  useEffect(() => {
    for (const mesh of obstacleMeshesRef.current) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.opacity = xRayMode ? 0.14 : 0.94;
      mat.depthWrite = !xRayMode;
      mat.needsUpdate = true;
    }
  }, [xRayMode, caseData]);

  // 4. Update Animated Positions, 60fps Live Raycast Lasers, Navigable Paths, and Witness Eye POV Camera
  useEffect(() => {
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

    // Rebuild Optical Sightline Lasers at currentTimeSec (live dynamic flipping!)
    const raysGroup = raysGroupRef.current;
    pulseMeshesRef.current = [];
    let activePovHud: typeof livePovInfo = null;

    if (raysGroup) {
      while (raysGroup.children.length > 0) {
        raysGroup.remove(raysGroup.children[0]);
      }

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
        const vOrigin = new THREE.Vector3(origin.x, origin.y, origin.z);
        const vTarget = new THREE.Vector3(target.x, target.y, target.z);

        // Draw observer eye sphere beacon
        const eyeMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 14, 14),
          new THREE.MeshBasicMaterial({
            color: liveRes.status === "CLEAR" ? "#10b981" : "#ef4444",
          })
        );
        eyeMesh.position.copy(vOrigin);
        raysGroup.add(eyeMesh);

        if (liveRes.status === "CLEAR" || !liveRes.hitPoint) {
          const beamMat = new THREE.MeshBasicMaterial({
            color: "#10b981",
            transparent: true,
            opacity: isPov ? 0.95 : 0.78,
          });
          raysGroup.add(
            createCylinderBetween(
              vOrigin,
              vTarget,
              isPov ? 0.1 : 0.08,
              beamMat
            )
          );
        } else {
          const vHit = new THREE.Vector3(
            liveRes.hitPoint.x,
            liveRes.hitPoint.y,
            liveRes.hitPoint.z
          );
          // Blazing crimson laser from eye -> exact 3D impact point
          const hitBeamMat = new THREE.MeshBasicMaterial({
            color: "#ef4444",
            transparent: true,
            opacity: 0.96,
          });
          raysGroup.add(
            createCylinderBetween(
              vOrigin,
              vHit,
              isPov ? 0.12 : 0.1,
              hitBeamMat
            )
          );

          // Glowing pulsing 3D impact burst sphere on wall / delivery truck!
          const impactSphere = new THREE.Mesh(
            new THREE.SphereGeometry(0.55, 18, 18),
            new THREE.MeshBasicMaterial({
              color: "#ff2a4b",
              transparent: true,
              opacity: 0.92,
            })
          );
          impactSphere.position.copy(vHit);
          raysGroup.add(impactSphere);
          pulseMeshesRef.current.push(impactSphere);

          // Faint dashed occluded continuation line behind the wall (visible in X-Ray mode!)
          const ghostGeo = new THREE.BufferGeometry().setFromPoints([
            vHit,
            vTarget,
          ]);
          const ghostLine = new THREE.Line(
            ghostGeo,
            new THREE.LineDashedMaterial({
              color: "#f87171",
              dashSize: 0.9,
              gapSize: 0.65,
              transparent: true,
              opacity: xRayMode ? 0.85 : 0.32,
            })
          );
          ghostLine.computeLineDistances();
          raysGroup.add(ghostLine);
        }

        // If Witness Eye POV is active on this claim, snap camera directly to witness eye!
        if (isPov && cameraRef.current && controlsRef.current) {
          controlsRef.current.enabled = false;
          // Offset camera 0.25m behind exact eye so we see the laser shooting straight ahead
          const dir = new THREE.Vector3().subVectors(vTarget, vOrigin).normalize();
          cameraRef.current.position
            .copy(vOrigin)
            .addScaledVector(dir, -0.35);
          cameraRef.current.lookAt(vTarget);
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

    if (!povClaimId && controlsRef.current && !controlsRef.current.enabled) {
      resetOrbitCamera();
    }
    setLivePovInfo(activePovHud);

    // Draw 3D Navigable A* Shortest-Path Ribbon vs Straight-Line Euclidean Shortcut!
    const routesGroup = routesGroupRef.current;
    if (routesGroup) {
      while (routesGroup.children.length > 0) {
        routesGroup.remove(routesGroup.children[0]);
      }

      const kinList: KinematicProof[] = highlightedKinematic
        ? [highlightedKinematic]
        : report?.kinematic_contradictions || [];

      for (const kp of kinList) {
        if (kp.navigable_path.length < 2) continue;

        // 1. Glowing Amber Navigable A* Path Ribbon around buildings/walls
        const navMat = new THREE.MeshBasicMaterial({
          color: "#f59e0b",
          transparent: true,
          opacity: 0.92,
        });
        for (let i = 0; i < kp.navigable_path.length - 1; i++) {
          const a = kp.navigable_path[i];
          const b = kp.navigable_path[i + 1];
          const pA = new THREE.Vector3(a.x, 0.35, a.z);
          const pB = new THREE.Vector3(b.x, 0.35, b.z);
          routesGroup.add(createCylinderBetween(pA, pB, 0.22, navMat));

          const joint = new THREE.Mesh(
            new THREE.SphereGeometry(0.28, 12, 12),
            navMat
          );
          joint.position.copy(pA);
          routesGroup.add(joint);
        }

        // 2. Faint red-dashed "impossible Euclidean straight line through walls" comparison
        const first = kp.navigable_path[0];
        const last = kp.navigable_path[kp.navigable_path.length - 1];
        const euclidGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(first.x, 0.65, first.z),
          new THREE.Vector3(last.x, 0.65, last.z),
        ]);
        const euclidLine = new THREE.Line(
          euclidGeo,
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
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium backdrop-blur-md transition ${
            xRayMode
              ? "border-cyan-400 bg-cyan-500/20 text-cyan-200 shadow-[0_0_15px_rgba(34,211,238,0.25)]"
              : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-slate-500"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          {xRayMode ? "X-Ray Wireframe: ON" : "X-Ray Wireframe"}
        </button>

        {!povClaimId && (
          <button
            onClick={resetOrbitCamera}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 backdrop-blur-md transition hover:border-slate-500"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Camera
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
          <span className="text-slate-400">SCENE CLOCK</span>
          <span className="font-bold text-cyan-300">
            {formatCaseTime(caseData.epoch_label, currentTimeSec)}
          </span>
          <span className="text-[10px] text-slate-500">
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
