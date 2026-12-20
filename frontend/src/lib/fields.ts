import * as T from "three";
import type { Camera, ForensicCase, KinematicProof } from "./types";
import { interpolateKeyframes } from "./raycastClient";
import { vector } from "./optics";
import type { buildWorld } from "./world";

export function direction(c: Camera, out = new T.Vector3()) {
  const pitch = (c.pitch * Math.PI) / 180,
    yaw = (c.yaw * Math.PI) / 180;
  return out.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  );
}
export function frustum(c: Camera) {
  const positions: number[] = [];
  const v = direction(c),
    a = vector(c.position),
    right = new T.Vector3().crossVectors(v, new T.Vector3(0, 1, 0)).normalize(),
    up = new T.Vector3().crossVectors(right, v);
  const angle = (c.fov * Math.PI) / 360;
  for (let i = 0; i <= 48; i++) {
    const theta = (i * Math.PI) / 24;
    const p = a
      .clone()
      .addScaledVector(v, c.range_m * Math.cos(angle))
      .addScaledVector(right, c.range_m * Math.sin(angle) * Math.cos(theta))
      .addScaledVector(up, c.range_m * Math.sin(angle) * Math.sin(theta));
    if (i > 0) positions.push(...p.toArray());
    if (i % 6 === 0) positions.push(...a.toArray(), ...p.toArray());
    if (i < 48) positions.push(...p.toArray());
  }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  const cone = new T.ConeGeometry(
    Math.sin(angle) * c.range_m,
    Math.cos(angle) * c.range_m,
    48,
    1,
    true,
  );
  cone.translate(0, (-Math.cos(angle) * c.range_m) / 2, 0);
  const surface = new T.Mesh(
    cone,
    new T.MeshBasicMaterial({
      color: 0x48bfff,
      transparent: true,
      opacity: 0.052,
      depthWrite: false,
      side: T.DoubleSide,
    }),
  );
  surface.position.copy(a);
  surface.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), v);
  const frame = new T.LineSegments(
    g,
    new T.LineBasicMaterial({
      color: 0x6acbff,
      transparent: true,
      opacity: 0.6,
    }),
  );
  frame.add(surface);
  return frame;
}

// Test the same open segment and yaw convention as the CPU raycaster at each surface fragment.
export function viewshed(
  renderer: T.WebGLRenderer,
  c: ForensicCase,
  model: ReturnType<typeof buildWorld>,
) {
  const group = new T.Group();
  const boxes = c.obstacles.filter(
    (o) => o.blocks_sight && !o.footprint?.length,
  );
  // Cache first-surface range from the eye for dense polygon imports.
  const polygons = new T.Scene();
  const range = new T.WebGLCubeRenderTarget(512, { type: T.HalfFloatType });
  const cube = new T.CubeCamera(0.01, 1500, range);
  const depth = new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexShader:
      "varying vec3 q;void main(){vec4 v=modelViewMatrix*vec4(position,1.);q=v.xyz;gl_Position=projectionMatrix*v;}",
    fragmentShader:
      "varying vec3 q;void main(){gl_FragColor=vec4(length(q),0.,0.,1.);}",
  });
  c.obstacles.forEach((o, i) => {
    if (!o.blocks_sight || !o.footprint?.length) return;
    const mesh = new T.Mesh(model.shells[i].geometry, depth);
    mesh.position.copy(model.shells[i].position);
    polygons.add(mesh);
  });
  polygons.background = new T.Color(1800, 0, 0);
  let baked = false;
  const centers = boxes.map(
    (o) =>
      new T.Vector4(o.center.x, o.base_y + o.size.height / 2, o.center.z, 0),
  );
  const sizes = [...boxes, ...c.dynamic_occluders].map((o) =>
    new T.Vector3(o.size.width, o.size.height, o.size.depth).multiplyScalar(
      0.5,
    ),
  );
  c.dynamic_occluders.forEach(() => centers.push(new T.Vector4()));
  const origin = new T.Vector3(),
    axis = new T.Vector3(),
    limits = new T.Vector2();
  const n = Math.max(1, centers.length);
  if (!centers.length) {
    centers.push(new T.Vector4(1e6, 0, 0, 0));
    sizes.push(new T.Vector3());
  }
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: {
      ranges: { value: range.texture },
      origin: { value: origin },
      axis: { value: axis },
      limits: { value: limits },
      sizes: { value: sizes },
      centers: { value: centers },
    },
    vertexShader:
      "varying vec3 p;void main(){p=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}",
    fragmentShader: `varying vec3 p;
 uniform highp samplerCube ranges;
 uniform vec3 origin,axis,sizes[${n}];
 uniform vec2 limits;
 uniform vec4 centers[${n}];
 void main(){
 vec3 ray=p-origin;
 bool blind=length(ray)>limits.y||dot(normalize(ray),axis)<limits.x;
 for(int i=0;i<${n};i++){
 vec4 b=centers[i];
 vec3 s=origin-b.xyz,d=ray;
 float cs=cos(b.w),sn=sin(b.w);
 mat2 rot=mat2(cs,-sn,sn,cs);s.xz=rot*s.xz;d.xz=rot*d.xz;
 vec3 inv=1./mix(d,vec3(.0000001),lessThan(abs(d),vec3(.0000001)));
 vec3 a=(-sizes[i]-s)*inv,f=(sizes[i]-s)*inv;
 vec3 lo=min(a,f),hi=max(a,f);
 float enter=max(max(lo.x,lo.y),lo.z),leave=min(min(hi.x,hi.y),hi.z);
 float t=enter>=.001?enter:leave;
 if(enter<=leave&&t>=.001&&t<=.999){blind=true;break;}
 }
 ${polygons.children.length ? "if(textureCube(ranges,ray).r < length(ray)*.998-.06)blind=true;" : ""}
 gl_FragColor=blind?vec4(.62,.025,.06,.34):vec4(.01,.5,.28,.30);
 }`,
  });
  material.addEventListener("dispose", () => {
    depth.dispose();
    range.dispose();
  });
  for (const surface of [model.floor, ...model.shells]) {
    const mesh = new T.Mesh(surface.geometry.clone(), material);
    mesh.position.copy(surface.position);
    mesh.rotation.copy(surface.rotation);
    mesh.renderOrder = 1;
    group.add(mesh);
  }
  return {
    group,
    update(t: number, a: T.Vector3, camera?: Camera | null) {
      if (polygons.children.length && (!baked || !origin.equals(a))) {
        cube.position.copy(a);
        cube.update(renderer, polygons);
        baked = true;
      }
      origin.copy(a);
      limits.set(-1, 1e6);
      if (camera) {
        limits.set(Math.cos((camera.fov * Math.PI) / 360), camera.range_m);
        direction(camera, axis);
      }
      c.dynamic_occluders.forEach((o, i) => {
        const k = interpolateKeyframes(o.keyframes, t);
        if (k)
          centers[boxes.length + i].set(
            k.x,
            k.y + o.size.height / 2,
            k.z,
            k.yaw,
          );
      });
    },
  };
}
export function reachability(k: KinematicProof, step: number) {
  const g = new T.InstancedBufferGeometry();
  const plane = new T.PlaneGeometry(step * 0.966, step * 0.966).rotateX(
    -Math.PI / 2,
  );
  g.index = plane.index;
  g.setAttribute("position", plane.getAttribute("position"));
  plane.dispose();
  g.setAttribute(
    "cell",
    new T.InstancedBufferAttribute(new Float32Array(k.reach.flat()), 4),
  );
  g.instanceCount = k.reach.length;
  const budget = new T.Vector2(),
    pulse = { value: 0 };
  const mesh = new T.Mesh(
    g,
    new T.ShaderMaterial({
      uniforms: { budget: { value: budget }, pulse },
      transparent: true,
      depthWrite: false,
      vertexShader: `attribute vec4 cell;uniform vec2 budget;varying vec2 delta;varying vec2 uvCell;
 void main(){
 delta=budget-cell.zw;
 bool meet=delta.x>=0.0 && delta.y>=0.0;
 uvCell=position.xz;
 vec3 p=position*(meet?2.5:1.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(p+vec3(cell.x,meet?.32:.09,cell.y),1.);}`,
      fragmentShader: `varying vec2 delta;varying vec2 uvCell;uniform float pulse;
 void main(){
 if(delta.x>=0.0 && delta.y>=0.0){
 vec4 tint=vec4(0.18,1.0,0.68,0.82);
 // Convert the display swatch for the linear HDR target before bloom.
 tint.rgb=pow(tint.rgb,vec3(2.2))*(.9+.12*sin(pulse));
 if(length(uvCell)>${(step * 0.48).toFixed(4)})discard;
 if(length(uvCell)>${(step * 0.38).toFixed(4)})tint=vec4(1.18,.56,.015,.94);
 gl_FragColor=tint;
 }else if(delta.x>=0.)gl_FragColor=vec4(.008,.41,.78,.62);
 else if(delta.y>=0.)gl_FragColor=vec4(.82,.04,.16,.6);
 else discard;
 }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  // Vertical extent is surplus travel time at the current slice. A gap
  // between the two envelopes means no common cell at this instant.
  const columns = new T.InstancedBufferGeometry();
  const box = new T.BoxGeometry(step * 0.72, 1, step * 0.72).translate(
    0,
    0.5,
    0,
  );
  columns.index = box.index;
  columns.setAttribute("position", box.getAttribute("position"));
  columns.setAttribute("cell", g.getAttribute("cell"));
  columns.instanceCount = g.instanceCount;
  box.dispose();
  const prism = new T.Mesh(
    columns,
    new T.ShaderMaterial({
      uniforms: {
        budget: { value: budget },
        speed: { value: Math.max(0.1, k.max_speed_mps) },
      },
      depthWrite: false,
      transparent: true,
      vertexShader: `attribute vec4 cell; uniform vec2 budget;uniform float speed;varying vec4 tint;
    void main(){
      vec2 dt=(budget-cell.zw)/speed;
      float h=max(0.,max(dt.x,dt.y));
      vec3 p=position;
      p.y*=h;
      tint=vec4(dt.x>dt.y?vec3(.02,.57,.98):vec3(.91,.07,.21),h>0.?.035+.1*position.y:0.);
      gl_Position=projectionMatrix*modelViewMatrix*vec4(p+vec3(cell.x,.1,cell.y),1.);
    }`,
      fragmentShader: "varying vec4 tint;void main(){gl_FragColor=tint;}",
    }),
  );
  prism.frustumCulled = false;
  prism.visible = false;
  prism.renderOrder = 6;
  mesh.add(prism);
  return {
    mesh,
    update(t: number, seconds = 0, showPrism = false) {
      prism.visible = showPrism;
      pulse.value = seconds * 3;
      budget.set(
        t < k.t1_interval[0] ? -1e6 : (t - k.t1_interval[0]) * k.max_speed_mps,
        t > k.t2_interval[1] ? -1e6 : (k.t2_interval[1] - t) * k.max_speed_mps,
      );
    },
  };
}
