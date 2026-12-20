import * as T from "three";
import { castSightlineLiveClient, interpolateKeyframes } from "./raycastClient";
import type { ForensicCase, RayHitProof, KinematicProof, Vec3 } from "./types";
export const vector = (v: Vec3) => new T.Vector3(v.x, v.y, v.z);
export const clear = "#4affc1",
  blocked = "#ff525e";
const up = new T.Vector3(0, 1, 0);
const hitPosition = new T.Vector3(),
  relative = new T.Vector3(),
  normal = new T.Vector3(),
  edge = new T.Vector3(),
  aim = new T.Vector3();
export function ray(c: ForensicCase, p: RayHitProof, glare: T.Texture) {
  const group = new T.Group(),
    line = new T.Group();
  const a = vector(p.origin),
    b = vector(p.target);
  const path = new T.CylinderGeometry(1, 1, 1, 8);
  const layers = [0.091, 0.18, 0.36].map((r, i) => {
    const m = new T.Mesh(
      path,
      new T.MeshBasicMaterial({
        transparent: true,
        opacity: [1, 0.26, 0.09][i],
        depthWrite: false,
        blending: i === 0 ? T.NormalBlending : T.AdditiveBlending,
      }),
    );
    m.scale.set(r, 1, r);
    line.add(m);
    return m;
  });
  const marker = new T.Mesh(
    new T.RingGeometry(0.28, 0.43, 36),
    new T.MeshBasicMaterial({
      color: blocked,
      side: T.DoubleSide,
      transparent: true,
      depthWrite: false,
    }),
  );
  const eye = new T.Mesh(new T.SphereGeometry(0.23), new T.MeshBasicMaterial());
  const target = new T.Mesh(
    new T.OctahedronGeometry(0.36),
    new T.MeshBasicMaterial({ color: "#fff5be", wireframe: true }),
  );
  target.position.copy(b);
  eye.position.copy(a);
  function flash() {
    const s = new T.Sprite(
      new T.SpriteMaterial({
        map: glare,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    s.scale.setScalar(3.3);
    return s;
  }
  const pulse = flash(),
    hit = flash();
  line.add(pulse);
  group.add(line, marker, hit, eye, target);
  group.traverse((o) => (o.renderOrder = 10));
  marker.material.color.multiplyScalar(3);
  const claim = c.claims.find((q) => q.id === p.claim_id);
  const actor = claim?.observer_id;
  const temp = new T.Vector3();
  function update(t: number, phase: number) {
    const live = castSightlineLiveClient(
      a,
      b,
      c.obstacles,
      c.dynamic_occluders,
      t,
    );
    const end = live.hitPoint ? hitPosition.copy(live.hitPoint) : b,
      color = live.hitPoint ? blocked : clear;
    const length = a.distanceTo(end),
      dir = temp.subVectors(end, a).normalize();
    for (const m of layers) {
      m.material.color.set(color).multiplyScalar(2.9);
      m.position.lerpVectors(a, end, 0.5);
      m.scale.y = length;
      m.quaternion.setFromUnitVectors(up, dir);
    }
    eye.material.color.set(color);
    pulse.material.color.set(color);
    pulse.position.lerpVectors(a, end, phase % 1);
    marker.visible = hit.visible = !!live.hitPoint;
    if (live.hitPoint) {
      const obs = c.obstacles.find((o) => o.name === live.occluderName);
      const dyn = c.dynamic_occluders.find((o) => o.name === live.occluderName);
      const k = dyn && interpolateKeyframes(dyn.keyframes, t);
      const size = obs?.size ?? dyn!.size,
        center = obs?.center ?? k!,
        yaw = k?.yaw ?? 0;
      const local = relative
        .set(
          end.x - center.x,
          end.y - (obs?.base_y ?? k!.y) - size.height / 2,
          end.z - center.z,
        )
        .applyAxisAngle(up, yaw);
      const x = Math.abs(local.x / size.width),
        y = Math.abs(local.y / size.height),
        z = Math.abs(local.z / size.depth);
      const i = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
      normal
        .set(0, 0, 0)
        .setComponent(i, Math.sign(local.getComponent(i)))
        .applyAxisAngle(up, -yaw);
      if (
        obs?.footprint?.length &&
        Math.abs(local.y) < size.height / 2 - 0.001
      ) {
        let min = Infinity;
        const points = obs.footprint;
        points.forEach((a, i) => {
          const b = points[(i + 1) % points.length],
            v = edge.set(b.z - a.z, 0, a.x - b.x);
          if (!v.lengthSq()) return;
          v.normalize();
          const dist = Math.abs(v.x * (end.x - a.x) + v.z * (end.z - a.z));
          if (dist < min) {
            min = dist;
            normal.copy(v).multiplyScalar(v.dot(dir) > 0 ? -1 : 1);
          }
        });
      }
      marker.position.copy(end).addScaledVector(normal, 0.09);
      marker.lookAt(aim.copy(marker.position).add(normal));
      hit.material.color.set(color).multiplyScalar(3);
      hit.position.copy(marker.position);
      hit.scale.setScalar(3 + Math.sin(phase * 6.28));
    }
    return live;
  }
  return { group, actor, eye, line, a, b, p, update };
}

export function ribbon(k: KinematicProof) {
  const group = new T.Group(),
    way = k.navigable_path;
  if (k.navigable_distance_m >= 9999) return group;
  const strip = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shape = new T.ConeGeometry(0.65, 1.3, 3)
    .rotateX(Math.PI / 2)
    .scale(1, 0.05, 1);
  const mat = new T.MeshBasicMaterial({
    color: 0xffb236,
    transparent: true,
    opacity: 0.8,
    side: T.DoubleSide,
  });
  const white = new T.MeshBasicMaterial({ color: 0xfff4cc });
  for (let i = 1; i < way.length; i++) {
    const a = way[i - 1],
      b = way[i],
      dx = b.x - a.x,
      dz = b.z - a.z,
      len = Math.hypot(dx, dz);
    const m = new T.Mesh(strip, mat);
    m.position.set((a.x + b.x) / 2, 0.14, (a.z + b.z) / 2);
    m.scale.set(0.75, 1, len);
    m.rotation.y = Math.atan2(dx, dz);
    group.add(m);
    for (let j = 2; j < len; j += 4) {
      const head = new T.Mesh(shape, white);
      head.position.set(a.x + (j * dx) / len, 0.2, a.z + (j * dz) / len);
      head.rotation.y = m.rotation.y;
      group.add(head);
    }
  }
  return group;
}
