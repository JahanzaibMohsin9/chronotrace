"use client";
import type { Views } from "@/lib/exhibit";
import { direction, frustum, reachability, viewshed } from "@/lib/fields";
import { useImperativeHandle, useEffect, useRef, useState } from "react";
import {
  Focus,
  ScanLine,
  Eye,
  Tags,
  Maximize2,
  Orbit,
  Map as MapIcon,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Radar,
} from "lucide-react";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Facades } from "@/lib/facades";
import { buildWorld, disposeTree } from "@/lib/world";
import { ray, ribbon, blocked, clear } from "@/lib/optics";
import { castSightlineLiveClient } from "@/lib/raycastClient";
import { focusBounds } from "@/lib/framing";
import type {
  AnalysisReport,
  ForensicCase,
  KinematicProof,
  Vec3,
} from "@/lib/types";

interface Props {
  captureRef: React.Ref<() => Views>;
  tourFocus?: string;
  tour: number | null;
  caseData: ForensicCase;
  report: AnalysisReport | null;
  currentTimeSec: number;
  povClaimId: string | null;
  onExitPov: () => void;
  onView: (id: string) => void;
  xRayMode: boolean;
  onToggleXRay: () => void;
  highlightedKinematic: KinematicProof | null;
  pinMoveClaimId: string | null;
  onRepositionWitnessPin: (id: string, p: Vec3) => void;
  onCancelPinMove: () => void;
}
const empty: NonNullable<Props["report"]>["optical_proofs"] = [];
function makeEngine(
  host: HTMLDivElement,
  tags: HTMLDivElement,
  pip: HTMLButtonElement,
) {
  const renderer = new T.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  const canvas = renderer.domElement;
  host.prepend(canvas);
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  let shadowTime = NaN;
  let shadowView: string | null = null;
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(43, 1, 0.08, 5000),
    eye = new T.PerspectiveCamera(54, 1, 0.08, 5000);
  const pmrem = new T.PMREMGenerator(renderer),
    room = new RoomEnvironment(),
    env = pmrem.fromScene(room);
  room.dispose();
  scene.environment = env.texture;
  const facades = new Facades();
  const composer = new EffectComposer(renderer);
  const bloom = new UnrealBloomPass(new T.Vector2(1, 1), 0.34, 0.45, 0.82);
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  scene.background = new T.Color("#0a1523");
  scene.fog = new T.FogExp2(0x13243e, 0.0042);
  const controls = new OrbitControls(cam, canvas);
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.minDistance = 3;
  controls.enableDamping = true;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let width = 0,
    height = 0,
    raf = 0,
    low = false,
    previousX = false;
  let model: ReturnType<typeof buildWorld> | undefined;
  let field: ReturnType<typeof viewshed> | undefined,
    reach: ReturnType<typeof reachability> | undefined;
  let data: ForensicCase,
    proofs = empty,
    kin: KinematicProof | null = null;
  let rays: (ReturnType<typeof ray> & { label: HTMLDivElement })[] = [];
  const overlay = new T.Group(),
    route = new T.Group();
  scene.add(overlay, route);
  let lastView = "",
    lastReset = -1;
  const from = new T.Vector3(),
    to = new T.Vector3(),
    aim = new T.Vector3(),
    oldAim = new T.Vector3();
  let start = -Infinity;
  const labels: { node: HTMLDivElement; pos: T.Vector3; below: boolean }[] = [];
  const projection = new T.Vector3();
  function tag(text: string, pos: T.Vector3, color: string, below = false) {
    const node = document.createElement("div");
    node.className = "pin";
    node.textContent = text;
    node.style.setProperty("--accent", color);
    tags.append(node);
    labels.push({ node, pos, below });
    return node;
  }
  function release() {
    if (field) {
      scene.remove(field.group);
      disposeTree(field.group);
      field = undefined;
    }
    reach = undefined;
    if (model) {
      scene.remove(model.world);
      model.dispose();
    }
    disposeTree(overlay);
    disposeTree(route);
    tags.replaceChildren();
    labels.length = 0;
  }
  type Frame = Props & {
    focus: string;
    labelsOn: boolean;
    top: boolean;
    reset: number;
    eco: boolean;
    shed: boolean;
  };
  let state: Frame;
  function sync(s: Frame) {
    state = s;
    const c = s.caseData;
    if (
      !model ||
      data.obstacles !== c.obstacles ||
      data.actors !== c.actors ||
      data.dynamic_occluders !== c.dynamic_occluders
    ) {
      release();
      model = buildWorld(c, facades);
      scene.environmentIntensity =
        c.category === "indoor_floorplan"
          ? 0.67
          : c.claims.some((q) => q.night)
            ? 0.43
            : 0.55;
      scene.fog = new T.FogExp2(
        0x13243e,
        Math.min(
          0.0042,
          0.46 /
            Math.max(
              c.bounds.max_x - c.bounds.min_x,
              c.bounds.max_z - c.bounds.min_z,
            ),
        ),
      );
      scene.add(model.world);
      previousX = false;
      shadowTime = NaN;
      lastView = "";
      lastReset = -1;
      proofs = empty;
      kin = null;
    }
    data = c;
    if (proofs !== (s.report?.optical_proofs ?? empty)) {
      shadowTime = NaN;
      proofs = s.report?.optical_proofs ?? empty;
      disposeTree(overlay);
      labels.length = 0;
      tags.replaceChildren();
      rays = proofs.map((p) => {
        const r = ray(c, p, model!.glare);
        overlay.add(r.group);
        const camera = c.claims.find((q) => q.id === p.claim_id)?.camera;
        if (camera) r.line.add(frustum(camera));
        return { ...r, label: tag(p.source_name, r.a, clear) };
      });
      for (const a of c.actors)
        if (!rays.some((r) => r.actor === a.id))
          tag(
            a.name.split(" (")[0],
            model.bodies.get(a.id)!.root.position,
            a.role === "vehicle" ? "#d1eaff" : "#ffb95c",
            a.role === "vehicle",
          );
    }
    if (kin !== s.highlightedKinematic) {
      kin = s.highlightedKinematic;
      disposeTree(route);
      reach = undefined;
      if (kin) {
        route.add(ribbon(kin));
        reach = reachability(kin, Math.max(1, c.bounds.grid_step));
        route.add(reach.mesh);
      }
    }
  }
  function resize() {
    if (!state) return;
    width = host.clientWidth;
    height = host.clientHeight;
    low = state.eco || width < 760;
    renderer.setPixelRatio(low ? 0.82 : Math.min(devicePixelRatio, 1.5));
    renderer.setSize(width, height);
    composer.setPixelRatio(low ? 1 : renderer.getPixelRatio());
    composer.setSize(low ? 1 : width, low ? 1 : height);
    renderer.shadowMap.enabled = !low;
    shadowTime = NaN;
    cam.aspect = width / height;
    if (width < 600)
      cam.setViewOffset(width, height, 0, height * 0.12, width, height);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    lastReset = -1;
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  function pick(e: MouseEvent) {
    if (!state.pinMoveClaimId || !model) return;
    const rect = canvas.getBoundingClientRect(),
      caster = new T.Raycaster();
    caster.setFromCamera(
      new T.Vector2(
        ((e.clientX - rect.left) / width) * 2 - 1,
        1 - ((e.clientY - rect.top) / height) * 2,
      ),
      cam,
    );
    const point = caster.intersectObject(model.floor)[0]?.point;
    if (point)
      state.onRepositionWitnessPin(state.pinMoveClaimId, {
        x: point.x,
        z: point.z,
        y: 1.65,
      });
  }
  canvas.addEventListener("click", pick);
  const look = new T.Euler(0, 0, 0, "YXZ"),
    lastEye = new T.Vector3(),
    lastTarget = new T.Vector3(),
    sensorAxis = new T.Vector3(),
    tourPosition = new T.Vector3(),
    tourAim = new T.Vector3();
  let yaw = 0,
    pitch = 0,
    drag = -1,
    x = 0,
    y = 0,
    lastYaw = 0,
    lastPitch = 0,
    lastAct = -1;
  function down(e: PointerEvent) {
    if (!state.povClaimId || state.tour !== null) return;
    drag = e.pointerId;
    x = e.clientX;
    y = e.clientY;
    canvas.setPointerCapture(drag);
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== drag) return;
    yaw = T.MathUtils.clamp(yaw - (e.clientX - x) * 0.18, -35, 35);
    pitch = T.MathUtils.clamp(pitch - (e.clientY - y) * 0.18, -20, 20);
    x = e.clientX;
    y = e.clientY;
  }
  function end() {
    drag = -1;
  }
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("lostpointercapture", end);
  function moveBodies(world: ReturnType<typeof buildWorld>, t: number) {
    for (const [id, body] of world.bodies) {
      body.move(t);
      const camera = data.claims.find(
        (q) => q.observer_id === id && q.camera,
      )?.camera;
      if (camera) {
        body.root.position.copy(camera.position);
        direction(camera, sensorAxis);
        if (body.pole) {
          const h = camera.position.y - 0.14;
          body.pole.scale.y = h;
          body.pole.position
            .copy(body.root.position)
            .addScaledVector(sensorAxis, -0.55);
          body.pole.position.y = h / 2;
        }
        body.root.lookAt(sensorAxis.add(body.root.position));
      }
    }
  }
  let prevSample = -1;
  function draw(now: number) {
    raf = requestAnimationFrame(draw);
    if (!state || !model || document.hidden) return;
    if (!width || low !== (state.eco || width < 760)) resize();
    if (!width || !height) return;
    const { currentTimeSec: t, povClaimId, xRayMode, focus, top } = state;
    if (
      previousX !== xRayMode ||
      t !== shadowTime ||
      shadowView !== povClaimId
    ) {
      shadowView = povClaimId;
      renderer.shadowMap.needsUpdate = true;
      shadowTime = t;
    }
    if (previousX !== xRayMode) {
      model.xray(xRayMode);
      previousX = xRayMode;
    }
    const pov = rays.find((r) => r.p.claim_id === povClaimId);
    const feed = pov ?? rays.find((r) => r.p.claim_id === focus);
    const sensor = data.claims.find((q) => q.id === feed?.p.claim_id)?.camera;
    if (state.shed && !kin && feed && !field) {
      field = viewshed(renderer, data, model);
      scene.add(field.group);
    }
    if (field) {
      field.group.visible = !!feed && state.shed && !kin;
      if (feed && state.shed) field.update(t, feed.a, sensor);
    }
    reach?.update(
      t,
      reduce ? 0 : (state.tour ?? now / 1000),
      state.tour !== null,
    );
    const view = pov?.p.claim_id ?? (top ? "top" : "orbit");
    const b = focusBounds(data);
    const act =
      state.tour === null
        ? -1
        : state.tour < 7
          ? 0
          : state.tour < 14
            ? 1
            : state.tour < 26
              ? 2
              : 3;
    if (
      view !== lastView ||
      lastReset !== state.reset ||
      act !== lastAct ||
      (pov &&
        (!lastEye.equals(pov.a) ||
          !lastTarget.equals(pov.b) ||
          lastYaw !== (sensor?.yaw ?? 0) ||
          lastPitch !== (sensor?.pitch ?? 0)))
    ) {
      lastAct = act;
      yaw = pitch = 0;
      end();
      canvas.style.cursor = pov && act === -1 ? "grab" : "";
      if (pov) {
        lastEye.copy(pov.a);
        lastTarget.copy(pov.b);
        lastYaw = sensor?.yaw ?? 0;
        lastPitch = sensor?.pitch ?? 0;
      }
      start = reduce || lastReset === -1 ? now - 601 : now;
      lastView = view;
      lastReset = state.reset;
      from.copy(cam.position);
      oldAim.copy(controls.target);
      if (pov) {
        to.copy(pov.a);
        aim.copy(pov.b);
        if (sensor) aim.copy(to).add(direction(sensor));
      } else {
        aim.set((b.max_x + b.min_x) / 2, 1, (b.max_z + b.min_z) / 2);
        const fit = Math.max(
          (b.max_x - b.min_x) / cam.aspect,
          b.max_z - b.min_z,
          ...data.obstacles.map((o) => o.size.height * 1.6),
        );
        const dir = top
          ? new T.Vector3(0, 1, 0.0001)
          : new T.Vector3(-0.46, 1.19, 1);
        to.copy(aim).addScaledVector(
          dir.normalize(),
          (fit / (2 * Math.tan((43 * Math.PI) / 360))) *
            (top ? 1.03 : data.attribution ? 1.25 : 1.04),
        );
        controls.maxDistance = fit * 2.7;
      }
    }
    if (width < 600) {
      if (pov && cam.view?.enabled) cam.clearViewOffset();
      else if (!pov && !cam.view?.enabled)
        cam.setViewOffset(width, height, 0, height * 0.12, width, height);
    }
    const desiredFov = pov ? (sensor?.fov ?? 54) : 43;
    if (cam.fov !== desiredFov) {
      cam.fov = desiredFov;
      cam.updateProjectionMatrix();
    }
    const u = Math.min(1, (now - start) / 600);
    if (u < 1 || !controls.enabled || start !== -Infinity || pov) {
      const e = u * u * (3 - 2 * u);
      cam.position.lerpVectors(from, to, e);
      controls.target.lerpVectors(oldAim, aim, e);
      cam.lookAt(controls.target);
      if (u === 1) start = -Infinity;
    }
    if (pov && (yaw || pitch)) {
      look.setFromQuaternion(cam.quaternion, "YXZ");
      look.y += T.MathUtils.degToRad(yaw);
      look.x += T.MathUtils.degToRad(pitch);
      cam.quaternion.setFromEuler(look);
    }
    controls.enabled = state.tour === null && !pov && u === 1;
    if (controls.enabled) controls.update();
    if (state.tour !== null) {
      const s = state.tour;
      const span = Math.max(
        (b.max_x - b.min_x) / cam.aspect,
        b.max_z - b.min_z,
      );
      const mx = (b.min_x + b.max_x) / 2,
        mz = (b.min_z + b.max_z) / 2;
      tourAim.set(mx, 0, mz);
      if (act === 1 && pov) {
        tourPosition.copy(to);
        tourAim.copy(aim);
      } else if (act === 2 && feed) {
        tourAim.lerpVectors(feed.a, feed.b, 0.5);
        const distance = Math.max(
          12,
          feed.a.distanceTo(feed.b) / Math.min(1, cam.aspect),
        );
        tourPosition
          .set(-0.75 + (s - 14) * 0.04, 0.91, 0.62)
          .multiplyScalar(distance)
          .add(tourAim);
      } else if (act === 3) {
        tourPosition.set(mx - 0.14 * span, 1.28 * span, mz + 0.69 * span);
      } else {
        const angle = (reduce ? 0 : s * 0.13) - 0.86;
        tourPosition.set(
          mx + Math.sin(angle) * span,
          span * (1.03 - 0.04 * Math.min(7, s)),
          mz + Math.cos(angle) * span * 0.9,
        );
      }
      const e = reduce
        ? 1
        : T.MathUtils.smoothstep(s - [0, 7, 14, 26][act], 0, 1.55);
      cam.position.lerpVectors(from, tourPosition, e);
      controls.target.lerpVectors(oldAim, tourAim, e);
      cam.lookAt(controls.target);
    }
    moveBodies(model, t);
    for (const r of rays) {
      const result = r.update(
        t,
        reduce ? 0.5 : state.tour !== null ? state.tour * 0.62 : now * 0.00062,
      );
      r.label.style.setProperty("--accent", result.hitPoint ? blocked : clear);
      r.group.visible = !kin && (!pov || r === pov);
      r.line.visible = r.eye.visible = !pov;
      const actor = r.actor && model.bodies.get(r.actor);
      if (
        actor &&
        data.claims.find((q) => q.id === r.p.claim_id)?.observer_pos_override
      )
        actor.root.position.set(r.a.x, r.a.y - 1.65, r.a.z);
    }
    function hideSelf(id?: string) {
      for (const [key, body] of model!.bodies) body.root.visible = key !== id;
    }
    hideSelf(pov?.actor ?? undefined);
    renderer.setViewport(0, 0, width, height);
    if (low) renderer.render(scene, cam);
    else composer.render();
    if (feed && !pov && !kin && pip.offsetWidth) {
      const {
        offsetLeft: x,
        offsetTop: y,
        clientWidth: w,
        clientHeight: h,
      } = pip;
      eye.position.copy(feed.a);
      eye.lookAt(sensor ? direction(sensor, sensorAxis).add(feed.a) : feed.b);
      eye.aspect = w / h;
      eye.fov = sensor?.fov ?? 54;
      eye.updateProjectionMatrix();
      hideSelf(feed.actor ?? undefined);
      for (const r of rays) {
        r.group.visible = r === feed;
        r.line.visible = r.eye.visible = false;
      }
      renderer.setScissorTest(true);
      renderer.setScissor(x, height - y - h, w, h);
      renderer.setViewport(x, height - y - h, w, h);
      const restore = field?.group.visible;
      if (field) field.group.visible = false;
      renderer.render(scene, eye);
      if (field) field.group.visible = !!restore;
      renderer.setScissorTest(false);
    }
    if (Math.floor(now / 500) !== prevSample) {
      prevSample = Math.floor(now / 500);
      canvas.dataset.resources = JSON.stringify(renderer.info.memory);
    }
    tags.hidden = !!pov || !state.labelsOn;
    if (!tags.hidden) {
      const used: number[][] = [];
      const pipTop = pip.offsetTop - 38,
        pipRight = pip.offsetLeft + pip.offsetWidth;
      const inspector = host.parentElement?.querySelector(".right");
      const limit =
        inspector instanceof HTMLElement && inspector.offsetWidth
          ? inspector.offsetLeft
          : width;
      for (const { pos, node, below } of labels) {
        const v = projection.copy(pos);
        v.y += 2.4;
        v.project(cam);
        const x = Math.round(((v.x + 1) * width) / 2),
          y = Math.round(((1 - v.y) * height) / 2);
        node.hidden = true;
        if (
          v.z > 1 ||
          v.z < -1 ||
          x < 66 ||
          x > width - 66 ||
          y < 40 ||
          y > height - 52
        )
          continue;
        for (const offset of below ? [62, 92, -50] : [0, -30, -60, 30]) {
          const py = y + offset;
          if (
            (pip.offsetWidth && x < pipRight + 65 && py > pipTop) ||
            x > limit - 62 ||
            py < 34 ||
            py > height - 46 ||
            used.some(
              ([a, b]) => Math.abs(x - a) < 135 && Math.abs(py - b) < 30,
            )
          )
            continue;
          node.hidden = false;
          node.style.transform =
            "translate(" + x + "px," + py + "px) translate(-50%,-100%)";
          used.push([x, py]);
          break;
        }
      }
    }
  }
  raf = requestAnimationFrame(draw);
  function capture() {
    const views: Views = [];
    if (!model || !state) return views;
    const shot = cam.clone();
    shot.clearViewOffset();
    shot.fov = 43;
    shot.updateProjectionMatrix();
    const b = data.bounds;
    const span = Math.max(
      (b.max_x - b.min_x) / shot.aspect,
      b.max_z - b.min_z,
      ...data.obstacles.map((o) => o.size.height * 1.4),
    );
    const t = state.currentTimeSec;
    const mx = (b.min_x + b.max_x) / 2,
      mz = (b.min_z + b.max_z) / 2;
    const current = model;
    function record(title: string, time: number) {
      renderer.setViewport(0, 0, width, height);
      renderer.shadowMap.needsUpdate = true;
      shadowTime = NaN;
      renderer.render(scene, shot);
      views.push({ title, time, image: canvas.toDataURL("image/jpeg", 0.91) });
    }
    function prepare(time: number, pov?: (typeof rays)[number]) {
      moveBodies(current, time);
      for (const [id, body] of current.bodies)
        body.root.visible = id !== pov?.actor;
      for (const r of rays) {
        r.group.visible = !pov || pov === r;
        r.eye.visible = r.line.visible = !pov;
        r.update(time, 0.5);
        if (
          r.actor &&
          data.claims.find((q) => q.id === r.p.claim_id)?.observer_pos_override
        )
          current.bodies
            .get(r.actor)
            ?.root.position.set(r.a.x, r.a.y - 1.65, r.a.z);
      }
    }
    try {
      route.visible = false;
      if (field) field.group.visible = false;
      prepare(t);
      model.xray(false);
      shot.position.set(mx, span * 1.42, mz + 0.01);
      shot.lookAt(mx, 0, mz);
      record("Plan", t);
      shot.position.set(mx - 0.46 * span, span, mz + span);
      shot.lookAt(mx, 1, mz);
      model.xray(true);
      record("X-ray", t);
      model.xray(false);
      const r = rays.find((r) => r.p.claim_id === state.focus) ?? rays[0];
      if (r) {
        if (!field) {
          field = viewshed(renderer, data, model);
          scene.add(field.group);
        }
        field.group.visible = true;
        field.update(
          t,
          r.a,
          data.claims.find((q) => q.id === r.p.claim_id)?.camera,
        );
        record("Viewshed · " + r.p.source_name, t);
        field.group.visible = false;
      }
      for (const k of state.report?.kinematic_contradictions ?? []) {
        const mid = (k.t1_interval[0] + k.t2_interval[1]) / 2;
        const layer = new T.Group(),
          iso = reachability(k, Math.max(1, b.grid_step));
        layer.add(ribbon(k), iso.mesh);
        const previous = route.children.slice();
        for (const child of previous) route.remove(child);
        route.add(layer);
        route.visible = true;
        overlay.visible = false;
        try {
          prepare(mid);
          iso.update(mid);
          shot.position.set(mx - span * 0.1, span * 1.48, mz + span * 0.28);
          shot.lookAt(mx, 0, mz);
          record(
            "Kinematic Route & Space-Time Reachability · " + k.actor_name,
            mid,
          );
        } finally {
          route.remove(layer);
          disposeTree(layer);
          for (const child of previous) route.add(child);
          route.visible = false;
          overlay.visible = true;
        }
      }
      for (const v of rays) {
        if (
          v.p.status === "CLEAR" &&
          v.p.plausible &&
          !state.report?.maxsat.minimal_correction_set.includes(v.p.claim_id)
        )
          continue;
        const sensor = data.claims.find((q) => q.id === v.p.claim_id)?.camera;
        prepare(v.p.t_eval_sec, v);
        shot.fov = sensor?.fov ?? 54;
        shot.updateProjectionMatrix();
        shot.position.copy(v.a);
        shot.lookAt(sensor ? v.a.clone().add(direction(sensor)) : v.b);
        record("Eye view · " + v.p.source_name, v.p.t_eval_sec);
      }
    } finally {
      route.visible = true;
      model.xray(previousX);
      prepare(t);
    }
    return views;
  }
  return {
    sync,
    capture,
    dispose() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener("click", pick);
      controls.dispose();
      release();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("lostpointercapture", end);
      for (const pass of composer.passes) pass.dispose();
      composer.dispose();
      facades.dispose();
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

export default function SceneViewport3D(props: Props) {
  const host = useRef<HTMLDivElement>(null),
    tags = useRef<HTMLDivElement>(null),
    pip = useRef<HTMLButtonElement>(null);
  const engine = useRef<ReturnType<typeof makeEngine> | null>(null);
  useImperativeHandle(
    props.captureRef,
    () => () => engine.current?.capture() ?? [],
    [],
  );
  const [shed, setShed] = useState(false);
  const [index, setIndex] = useState<number | null>(null),
    [labelsOn, setLabels] = useState(true),
    [top, setTop] = useState(false),
    [reset, setReset] = useState(0),
    [eco, setEco] = useState(false);
  const { caseData: c, report, currentTimeSec: t } = props;
  const pov = report?.optical_proofs.some(
    (p) => p.claim_id === props.povClaimId,
  )
    ? props.povClaimId
    : null;
  const proofs = report?.optical_proofs ?? empty;
  const preferred = proofs.findIndex(
    (p) => c.claims.find((q) => q.id === p.claim_id)?.camera,
  );
  const active =
    proofs.find((p) => p.claim_id === (pov ?? props.tourFocus)) ??
    proofs[(index ?? Math.max(0, preferred)) % proofs.length];
  const showField =
    props.tour === null
      ? shed
      : props.tour >= 14 && props.tour < 26 && !!active;
  const focus = active?.claim_id ?? "";
  const live =
    active &&
    castSightlineLiveClient(
      active.origin,
      active.target,
      c.obstacles,
      c.dynamic_occluders,
      t,
    );
  useEffect(() => {
    const instance = makeEngine(host.current!, tags.current!, pip.current!);
    engine.current = instance;
    return () => instance.dispose();
  }, []);
  useEffect(() => {
    engine.current?.sync({
      ...props,
      focus,
      labelsOn: labelsOn && props.tour === null,
      top: top || !!props.highlightedKinematic,
      reset,
      eco,
      shed: showField,
    });
  });
  function home(plan = false) {
    props.onExitPov();
    setTop(plan);
    setReset((n) => n + 1);
  }
  return (
    <div className="stage" ref={host}>
      {(props.highlightedKinematic || showField) && (
        <div className="key glass">
          {props.highlightedKinematic ? (
            <>
              <span className="text-accent">From A</span> ·{" "}
              <span className="bad">To B</span> ·{" "}
              <span className="good">Overlap</span> · Grid estimate{" "}
              {props.tour !== null && " · Height = spare seconds"}
            </>
          ) : (
            <>
              <span className="good">Visible</span> ·{" "}
              <span className="bad">Blind</span> · {active?.source_name}
            </>
          )}
        </div>
      )}
      <div className="tags" ref={tags} />
      <button
        ref={pip}
        className="monitor"
        disabled={props.tour !== null}
        aria-label="Enter witness view"
        hidden={!active || !!pov || !!props.highlightedKinematic}
        onClick={() => props.onView(focus)}
      >
        <Maximize2 size={15} />
      </button>
      {active && live && !props.highlightedKinematic && (
        <div className={pov ? "feed pov" : "feed"}>
          <div>
            <Eye size={15} />
            <span className="truncate" title={active.source_name}>
              {active.source_name.replace(/^(.+) Traffic CCTV$/, "CCTV · $1")}
            </span>
            {!pov && props.tour === null && proofs.length > 1 && (
              <>
                <button
                  title="Previous witness"
                  onClick={() =>
                    setIndex(
                      (proofs.indexOf(active) + proofs.length - 1) %
                        proofs.length,
                    )
                  }
                >
                  <ChevronLeft />
                </button>
                <button
                  title="Next witness"
                  onClick={() =>
                    setIndex((proofs.indexOf(active) + 1) % proofs.length)
                  }
                >
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <div>
            <b className={!active.in_frame || live.hitPoint ? "bad" : "good"}>
              {!active.in_frame
                ? "OUT OF VIEW"
                : live.hitPoint
                  ? "OCCLUDED"
                  : "CLEAR"}
            </b>{" "}
            {active.origin.y.toFixed(2)} m eye ·{" "}
            {(live.hitDistanceM ?? active.ray_length_m).toFixed(1)} m
          </div>
        </div>
      )}
      <div className="tools glass" hidden={props.tour !== null}>
        {pov ? (
          <>
            <button
              title="Drag to look around"
              onClick={() => setReset((n) => n + 1)}
            >
              <Focus /> Reset Look
            </button>
            <button onClick={() => home()}>
              <Orbit /> Exit POV
            </button>
          </>
        ) : (
          <>
            <button title="Reset orbit" onClick={() => home()}>
              <Focus />
            </button>
            <button
              title="Plan view"
              aria-pressed={top}
              onClick={() => home(!top)}
            >
              <MapIcon />
            </button>
          </>
        )}
        <button
          title="X-ray"
          aria-pressed={props.xRayMode}
          onClick={props.onToggleXRay}
        >
          <ScanLine />
          X-ray
        </button>
        {active && (
          <button
            title="Viewshed"
            aria-pressed={shed}
            onClick={() => setShed(!shed)}
          >
            <Radar />
          </button>
        )}
        <button
          title="Labels"
          aria-pressed={labelsOn}
          onClick={() => setLabels(!labelsOn)}
        >
          <Tags />
        </button>
        <button
          title="Lower resolution"
          aria-pressed={eco}
          onClick={() => setEco(!eco)}
        >
          <Gauge />
        </button>
      </div>
      {props.pinMoveClaimId && (
        <button className="notice glass" onClick={props.onCancelPinMove}>
          Select ground · {props.pinMoveClaimId} · Cancel
        </button>
      )}
    </div>
  );
}
