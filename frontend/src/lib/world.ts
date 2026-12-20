import type { Facades } from "./facades";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ForensicCase, Obstacle, Actor, DynamicOccluder } from "./types";
import { interpolateKeyframes } from "./raycastClient";
import { focusBounds } from "./framing";

export function disposeTree(root: T.Object3D) {
  const materials = new Set<T.Material>(),
    geometry = new Set<T.BufferGeometry>(),
    textures = new Set<T.Texture>();
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Sprite) {
      if (!(o instanceof T.Sprite)) geometry.add(o.geometry);
      for (const m of [o.material].flat()) {
        materials.add(m);
        for (const texture of [
          m.map,
          m.normalMap,
          m.roughnessMap,
          m.bumpMap,
          m.envMap,
        ])
          if (texture && !texture.userData.facade) textures.add(texture);
      }
    }
    if (o instanceof T.Light) o.dispose();
  });
  for (const item of [...materials, ...geometry, ...textures]) item.dispose();
  root.clear();
}

function noise() {
  let state = 7931;
  return () => (state = (state * 16807) % 2147483647) / 2147483647;
}
function paint(n: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = c.height = n;
  draw(c.getContext("2d")!);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
export function halo() {
  return paint(128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [t, a] of [
      [0, 1],
      [0.1, 0.75],
      [0.28, 0.23],
      [0.6, 0.055],
      [1, 0],
    ])
      g.addColorStop(t, "rgba(255,255,255," + a + ")");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

// Bake small architectural details into one vertex-colour batch per rigid body.
class Batch {
  parts: T.BufferGeometry[] = [];
  add(
    shape: T.BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    roll = 0,
  ) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    if (g !== shape) shape.dispose();
    g.deleteAttribute("uv");
    g.scale(w, h, d).rotateZ(roll).translate(x, y, z);
    const colors = new Float32Array(g.attributes.position.count * 3),
      tint = new T.Color(color);
    for (let i = 0; i < colors.length; i += 3) tint.toArray(colors, i);
    g.setAttribute("color", new T.BufferAttribute(colors, 3));
    this.parts.push(g);
  }
  box(
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    this.add(new T.BoxGeometry(), color, x, y, z, w, h, d);
  }
  finish(parent: T.Object3D, glow = false) {
    if (!this.parts.length) return;
    const material = glow
      ? new T.MeshBasicMaterial({
          vertexColors: true,
          color: new T.Color(1.55, 1.55, 1.55),
        })
      : new T.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.49,
          metalness: 0.22,
        });
    const mesh = new T.Mesh(mergeGeometries(this.parts), material);
    this.parts.forEach((g) => g.dispose());
    this.parts = [];
    parent.add(mesh);
    mesh.castShadow = mesh.receiveShadow = !glow;
    return mesh;
  }
}

let grain: HTMLCanvasElement | undefined;
function noiseTile() {
  if (grain) return grain;
  grain = document.createElement("canvas");
  grain.width = grain.height = 128;
  const ctx = grain.getContext("2d")!,
    pixels = ctx.createImageData(128, 128),
    rand = noise();
  for (let i = 0; i < pixels.data.length; i += 4) {
    const value = rand() > 0.5 ? 255 : 0;
    pixels.data.fill(value, i, i + 3);
    pixels.data[i + 3] = rand() * 13;
  }
  ctx.putImageData(pixels, 0, 0);
  return grain;
}
function ground(
  c: ForensicCase,
  world: T.Group,
  props: Batch,
  light: Batch,
  glare: T.Texture,
) {
  const b = c.bounds,
    w = b.max_x - b.min_x,
    d = b.max_z - b.min_z,
    mx = b.min_x + w / 2,
    mz = b.min_z + d / 2;
  const park = c.category === "consistent_control",
    inside = c.category === "indoor_floorplan";
  const rand = noise();
  const map = paint(2048, (ctx) => {
    ctx.scale(2048 / w, 2048 / d);
    ctx.translate(-b.min_x, -b.min_z);
    function rect(
      color: string,
      x: number,
      z: number,
      width: number,
      depth: number,
    ) {
      ctx.fillStyle = color;
      ctx.fillRect(x - width / 2, z - depth / 2, width, depth);
    }
    function pool(x: number, z: number, r: number, color: string) {
      const gradient = ctx.createRadialGradient(x, z, 0, x, z, r);
      gradient.addColorStop(0, color);
      gradient.addColorStop(1, "transparent");
      ctx.fillStyle = gradient;
      ctx.fillRect(x - r, z - r, r * 2, r * 2);
    }
    function lamp(x: number, z: number, side: number) {
      props.box("#4a596b", x, 2.8, z, 0.15, 5.6, 0.15);
      props.box("#74859a", x, 5.65, z + side, 0.12, 0.14, 2.1);
      light.box("#fff0cb", x, 5.55, z + 2 * side, 0.48, 0.13, 1.25);
      const bulb = new T.Sprite(
        new T.SpriteMaterial({
          map: glare,
          color: "#ffcc87",
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      );
      bulb.position.set(x, 5.5, z + side * 2);
      bulb.scale.setScalar(6);
      world.add(bulb);
      pool(x, z + 3 * side, 10, "#ffb866bb");
    }
    const mapped = !!c.attribution;
    rect(
      park ? "#2d584e" : inside ? "#677383" : mapped ? "#2b3646" : "#505e70",
      mx,
      mz,
      w,
      d,
    );
    // On wide imported maps a 2 m grid line is thinner than one texel and shimmers.
    if (!park && !mapped) {
      for (let x = b.min_x; x < b.max_x; x += 2)
        rect("#263649", x, mz, 0.034, d);
      for (let z = b.min_z; z < b.max_z; z += 2)
        rect("#263649", mx, z, w, 0.034);
    }
    if (c.id === "harbor-street-hit-and-run") {
      for (const [pad, col] of [
        [0.4, "#a8afb3"],
        [0.18, "#172235"],
        [0, "#303d50"],
      ] as const) {
        rect(col, mx, 2, w, 19.6 + pad * 2);
        rect(col, 18.5, mz, 11 + pad * 2, d);
        rect(col, mx, -34, w, 6 + pad * 2);
      }
      for (const z of [-7.25, 11.25])
        for (const [x, width] of [
          [-23, 70],
          [41.5, 33],
        ])
          rect("#ccd3d4", x, z, width, 0.12);
      for (const z of [-0.65, -0.36]) rect("#e5ad5e", -23, z, 69, 0.13);
      for (let x = b.min_x; x < b.max_x; x += 5)
        if (x < 10 || x > 26)
          for (const z of [5.6, -4]) rect("#bdc7cc", x, z, 2.7, 0.14);
      for (let z = b.min_z; z < b.max_z; z += 5)
        if (z < -9 || z > 13) rect("#eab05e", 18.5, z, 0.16, 3);
      for (const x of [-12, 10, 27])
        for (let z = -6.6; z < 11; z += 1.25) rect("#c6cfd0", x, z, 3.8, 0.62);
      for (const z of [-10, 14])
        for (let x = 14; x <= 23; x += 1.2) rect("#bcc6ce", x, z, 0.62, 3);
      for (const x of [-48, -27, -3, 24, 45]) {
        lamp(x, 12.4, -1);
        lamp(x, -8.45, 1);
      }
      for (const x of [12, 25])
        for (const z of [12.5, -9]) {
          props.box("#28374a", x, 2, z, 0.19, 4, 0.19);
          props.box("#162030", x, 4, z, 0.6, 1.6, 0.62);
          light.box(
            z < 0 ? "#ff5643" : "#57ffee",
            x,
            z < 0 ? 4.46 : 3.54,
            z,
            0.38,
            0.32,
            0.65,
          );
        }
      ctx.fillStyle = "#acb9c980";
      ctx.textAlign = "center";
      ctx.font = "bold 1.45px Arial";
      ctx.fillText("H A R B O R   S T", -37, 8.5);
      ctx.save();
      ctx.translate(16, -20);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText("4 T H   A V E", 0, 0);
      ctx.restore();
    } else if (park) {
      for (let i = 0; i < 350; i++)
        pool(
          rand() * w + b.min_x,
          rand() * d + b.min_z,
          rand() * 5,
          "#91bc671f",
        );
      for (const z of [14, -14]) rect("#9b9985", 0, z, w, 4);
      for (const x of [-12, 12]) rect("#918e7c", x, 0, 3, d);
      for (let i = 0; i < 54; i++) {
        const x = (i % 2 ? 1 : -1) * (15 + rand() * 17),
          z = (rand() - 0.5) * 44;
        if (Math.abs(Math.abs(z) - 14) < 3 || (z < -8 && x < 0)) continue;
        pool(x, z, 4, "#04101cdd");
        props.box("#56443c", x, 1.6, z, 0.33, 3.2, 0.33);
        for (let j = 0; j < 5; j++)
          props.add(
            new T.DodecahedronGeometry(1),
            ["#417764", "#60945e", "#38716a"][j % 3],
            x + rand() * 2 - 1,
            3 + rand() * 2,
            z + rand() * 2 - 1,
            1.65,
            1.9,
            1.65,
          );
      }
      for (const x of [-9, 9]) {
        lamp(x, 17, -1);
        lamp(x, -17, 1);
        props.box("#975e34", x, 0.5, 16, 3, 0.17, 0.65);
        for (const dx of [-1, 1])
          props.box("#273541", x + dx, 0.24, 16, 0.2, 0.5, 0.55);
      }
    } else if (inside) {
      for (const x of [-20, -6, 6, 20])
        for (const z of [-16, -6, 5, 16]) pool(x, z, 7, "#ffdda48f");
      if (c.id === "meridian-gallery-vault")
        for (const side of [-1, 1]) {
          for (let z = -16; z < 20; z += 8) {
            const x = 27.35 * side;
            props.box("#392f2a", x, 2, z, 0.18, 2.7, 4.3);
            light.box("#e7d1a8", x - side * 0.1, 2, z, 0.05, 2.4, 4);
            for (let j = 0; j < 6; j++)
              props.box(
                ["#da5934", "#16455f", "#d89435"][j % 3],
                x - side * 0.15,
                2,
                z + j * 0.58 - 1.45,
                0.06,
                rand() * 1.65 + 0.3,
                0.52,
              );
            props.box("#dae4ef", side * 19, 0.62, z, 2, 1.24, 2);
            props.add(
              new T.TorusKnotGeometry(0.7, 0.18, 48, 6),
              "#ce9148",
              side * 19,
              2.4,
              z,
              1,
              1,
              1,
            );
          }
        }
    }
    for (const road of c.roads) {
      ctx.lineJoin = "round";
      ctx.beginPath();
      road.forEach((p) => ctx.lineTo(p.x, p.z));
      ctx.strokeStyle = "#222d3e";
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = "#adb8b0";
      ctx.lineWidth = 0.16;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const o of c.obstacles) {
      if (o.footprint?.length) continue;
      ctx.save();
      ctx.shadowBlur = 46;
      ctx.shadowColor = "#020913";
      ctx.shadowOffsetX = 16;
      ctx.shadowOffsetY = 12;
      rect("#152333", o.center.x, o.center.z, o.size.width, o.size.depth);
      ctx.restore();
    }
    ctx.resetTransform();
    ctx.fillStyle = ctx.createPattern(noiseTile(), "repeat")!;
    ctx.fillRect(0, 0, 2048, 2048);
  });
  const floor = new T.Mesh(
    new T.PlaneGeometry(w, d),
    new T.MeshStandardMaterial({ map, roughness: 0.76 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(mx, 0, mz);
  floor.receiveShadow = true;
  world.add(floor);
  return floor;
}

const MAPPED_TINTS = [
  "#8d939b", // concrete
  "#a8977f", // sandstone
  "#8a6a5c", // brick
  "#627793", // blue glass
  "#a0a8b1", // limestone
  "#6d7783", // slate
];

function structure(
  o: Obstacle,
  world: T.Group,
  props: Batch,
  lights: Batch,
  rand: () => number,
  facades: Facades,
) {
  const { width: w, height: h, depth: d } = o.size,
    { x, z } = o.center,
    y = o.base_y + h;
  if (o.footprint?.length) {
    const shape = new T.Shape(o.footprint.map((p) => new T.Vector2(p.x, -p.z)));
    const geo = new T.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: false,
    }).rotateX(-Math.PI / 2);
    // Imported buildings get one of several real facade tones, picked from
    // the seeded generator so a scene always looks the same.
    const mat = facades.material(
      geo,
      "stone",
      MAPPED_TINTS[Math.floor(rand() * MAPPED_TINTS.length)],
    );
    mat.onBeforeCompile = (s) => {
      s.vertexShader =
        "varying vec3 vLocal; varying float facing;\n" +
        s.vertexShader.replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvLocal=position;facing=normal.y;",
        );
      s.fragmentShader =
        "varying vec3 vLocal; varying float facing;\n" +
        s.fragmentShader.replace(
          "#include <color_fragment>",
          `#include <color_fragment>
 if(abs(facing)<.1){
 // Window grid, antialiased with screen-space derivatives. Once a window
 // shrinks to about two pixels, it fades to the average facade tone instead of
 // flickering.
 vec2 cell=vec2((vLocal.x+vLocal.z)*.48,vLocal.y/3.35);
 vec2 f=fract(cell),px=fwidth(cell);
 float pane=smoothstep(.32-px.x,.32+px.x,f.x)*smoothstep(.38-px.y,.38+px.y,f.y);
 float detail=1.-smoothstep(.22,.5,max(px.x,px.y));
 float code=dot(floor(cell),vec2(17.31,8.73));
 vec3 base=diffuseColor.rgb;
 vec3 glass=fract(sin(code)*843.95)>.82?vec3(.86,.5,.24):base*.39;
 diffuseColor.rgb=mix(base*.76,mix(base,glass,pane),detail);
 }`,
        );
    };
    const m = new T.Mesh(geo, mat);
    m.position.y = o.base_y;
    m.castShadow = m.receiveShadow = true;
    world.add(m);
    return m;
  }
  const tower = o.kind === "building",
    garage = o.id === "BLDG_GARAGE";
  const geo = new T.BoxGeometry(w, h, d);
  const finish =
    o.id === "BLDG_WAREHOUSE"
      ? "brick"
      : o.id === "PART_MARBLE"
        ? "marble"
        : "stone";
  const mesh = new T.Mesh(
    geo,
    o.kind === "hedge"
      ? new T.MeshStandardMaterial({ color: "#578548" })
      : facades.material(
          geo,
          finish,
          finish === "stone" && tower ? o.color : "#ffffff",
        ),
  );
  mesh.position.set(x, y - h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  world.add(mesh);
  const trim = "#7b8ca1";
  props.box(trim, x, y + 0.035, z, w + 0.16, 0.07, d + 0.16);
  if (!tower) return mesh;
  props.box("#344359", x, y + 0.09, z, w - 0.6, 0.05, d - 0.6);
  for (let i = 0; i < 3; i++) {
    const a = x + (rand() - 0.5) * w * 0.65,
      b = z + (rand() - 0.5) * d * 0.6;
    props.box("#202f42", a, y + 0.21, b, 2.7, 0.3, 1.9);
    props.box(trim, a, y + 0.48, b, 2.45, 0.4, 1.65);
    for (let j = -4; j < 5; j++)
      props.box("#314256", a + j * 0.24, y + 0.69, b, 0.15, 0.03, 1.3);
  }
  const floors = Math.max(1, Math.round(h / 3.35));
  for (let f = 0; f < floors; f++) {
    const level = o.base_y + (f * h) / floors;
    props.box(trim, x, level + 0.17, z, w + 0.16, 0.24, d + 0.16);
    if (f === 0 && finish === "brick") continue;
    for (const axis of [0, 1])
      for (const side of [-1, 1]) {
        const length = axis ? d : w,
          count = Math.max(1, Math.floor(length / 2.6));
        for (let i = 0; i < count; i++) {
          const offset = length * ((i + 0.5) / count - 0.5),
            pw = (length / count) * (garage ? 0.95 : 0.71);
          function panel(
            batch: Batch,
            color: string,
            depth: number,
            width: number,
            height: number,
            dy: number,
          ) {
            batch.box(
              color,
              x + (axis ? side * (w / 2 + depth) : offset),
              level + dy,
              z + (axis ? offset : side * (d / 2 + depth)),
              axis ? 0.045 : width,
              height,
              axis ? width : 0.045,
            );
          }
          panel(props, "#101d2e", 0.022, pw + 0.24, 2.25, 1.65);
          const lit = rand() > (garage ? 0.91 : 0.58);
          panel(
            lit ? lights : props,
            lit
              ? ["#e9ac65", "#ffe2ad", "#9cd1e7", "#ba8461"][
                  Math.floor(rand() * 4)
                ]
              : "#182b41",
            0.055,
            pw,
            1.91,
            1.65,
          );
          panel(props, "#172535", 0.085, pw, 0.1, 2);
          panel(props, "#263547", 0.09, 0.09, 2, 1.65);
          panel(props, trim, 0.12, pw + 0.25, 0.13, 0.61);
        }
      }
  }
  if (o.id === "BLDG_LOFTS") props.box(trim, -4, 3.91, 13.3, 5, 0.18, 1.7);
  return mesh;
}

function body(a: Actor | DynamicOccluder, sensor: boolean) {
  const root = new T.Group(),
    part = new Batch(),
    lit = new Batch(),
    limbs: T.Group[] = [];
  if (sensor) {
    // The camera origin is the front of the lens. Local positive Z faces the target.
    part.box("#ced8e2", 0, 0, -0.44, 0.48, 0.42, 0.76);
    part.box("#738aa1", 0, 0.24, -0.38, 0.54, 0.07, 0.94);
    part.box("#20324a", 0, 0, -0.07, 0.38, 0.34, 0.08);
    part.add(
      new T.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2),
      "#0a1521",
      0,
      0,
      -0.04,
      0.135,
      0.135,
      0.08,
    );
    lit.box("#56ffbd", 0.14, -0.12, -0.02, 0.045, 0.045, 0.03);
  } else if ("kind" in a || a.role === "vehicle") {
    const truck = "kind" in a;
    if (truck) {
      root.scale.set(
        a.size.width / 10.5,
        a.size.height / 3.6,
        a.size.depth / 2.8,
      );
      part.box("#202c38", 0, 0.67, 0, 10.45, 0.52, 2.68);
      part.box(a.color, 1.05, 2.13, 0, 8.4, 2.94, 2.8);
      part.box("#b6c5d5", -4.22, 1.51, 0, 2.04, 2.28, 2.62);
      part.box("#162433", -4.51, 2.01, 0, 1.5, 0.88, 2.65);
      for (const s of [-1, 1]) {
        if (a.kind === "bus") {
          part.box("#142736", 1.05, 2.36, s * 1.4, 8.32, 1.26, 0.035);
          for (let j = -2; j < 5; j++)
            part.box("#7191a8", j, 2.36, s * 1.43, 0.065, 1.28, 0.035);
          continue;
        }
        part.box("#125486", 1.05, 1.45, s * 1.4, 8.4, 0.39, 0.018);
        for (let j = -3; j < 5; j++)
          part.box("#99acc2", j + 0.4, 2.41, s * 1.4, 0.046, 1.84, 0.02);
        lit.box("#ffb84c", 1, 1.13, s * 1.4, 8, 0.065, 0.03);
      }
    } else {
      part.box(a.color, 0, 0.57, 0, 4.65, 0.69, 1.94);
      part.box("#233346", 0, 0.38, 0, 4.7, 0.14, 1.97);
      part.box("#182c41", -0.12, 1.12, 0, 2.5, 0.64, 1.72);
      part.box(a.color, -0.12, 1.46, 0, 2.1, 0.16, 1.76);
      for (const s of [-1, 1]) {
        part.add(
          new T.BoxGeometry(),
          a.color,
          s * 1.29 - 0.12,
          1.16,
          0,
          0.14,
          0.8,
          1.8,
          s * 0.68,
        );
        part.box(a.color, -0.14, 1.13, 0.86 * s, 0.11, 0.66, 0.08);
      }
    }
    for (const s of [-1, 1]) {
      for (const j of truck ? [-4.14, 2.84, 4.13] : [-1.46, 1.46]) {
        const r = truck ? 0.52 : 0.37,
          z = s * (truck ? 1.24 : 0.86);
        for (const hub of [false, true])
          part.add(
            new T.CylinderGeometry(1, 1, 1, 18).rotateX(Math.PI / 2),
            hub ? "#8496ad" : "#101522",
            j,
            r,
            z + (hub ? 0.146 * s : 0),
            r * (hub ? 0.55 : 1),
            r * (hub ? 0.55 : 1),
            hub ? 0.04 : 0.29,
          );
      }
      lit.box(
        "#fff8d9",
        truck ? -5.26 : 2.34,
        0.72,
        s * (truck ? 1 : 0.68),
        0.09,
        0.19,
        0.49,
      );
      lit.box(
        "#ff462b",
        truck ? 5.26 : -2.34,
        0.7,
        s * (truck ? 1 : 0.68),
        0.09,
        0.21,
        0.48,
      );
    }
  } else if (a.id === "LATCH") {
    part.box("#8997aa", 0, 0.82, 0, 0.16, 1.64, 0.18);
    part.box("#303947", 0, 1.45, 0, 0.32, 0.38, 0.28);
    lit.box("#ffb950", 0, 1.52, 0.15, 0.16, 0.04, 0.03);
  } else {
    root.scale.setScalar(a.height / 1.8);
    part.add(
      new T.SphereGeometry(0.155, 12, 10),
      "#dfb096",
      0,
      1.62,
      0,
      0.88,
      1.08,
      0.91,
    );
    part.add(
      new T.SphereGeometry(0.152, 12, 8),
      "#302f38",
      0,
      1.69,
      -0.025,
      0.98,
      0.81,
      1,
    );
    part.add(
      new T.CylinderGeometry(0.244, 0.185, 0.63, 10),
      a.color,
      0,
      1.16,
      0,
      1,
      1,
      0.72,
    );
    for (const side of [-1, 1])
      for (const arm of [false, true]) {
        const group = new T.Group(),
          piece = new Batch();
        group.position.set(side * (arm ? 0.246 : 0.11), arm ? 1.38 : 0.88, 0);
        piece.add(
          new T.CapsuleGeometry(arm ? 0.076 : 0.094, arm ? 0.46 : 0.63, 4, 8),
          arm ? a.color : "#27394c",
          0,
          arm ? -0.245 : -0.395,
          0,
          1,
          1,
          1,
        );
        piece.box(
          arm ? "#ddab8d" : "#141f2c",
          0,
          arm ? -0.55 : -0.82,
          arm ? 0 : 0.06,
          0.14,
          0.12,
          arm ? 0.13 : 0.28,
        );
        piece.finish(group);
        root.add(group);
        limbs.push(group);
      }
  }
  const painted = part.finish(root);
  if (
    painted &&
    "role" in a &&
    a.role === "vehicle" &&
    painted.material instanceof T.MeshStandardMaterial
  ) {
    painted.material.metalness = 0.42;
    painted.material.roughness = 0.29;
  }
  lit.finish(root, true);
  const pole = sensor
    ? new T.Mesh(
        new T.CylinderGeometry(0.07, 0.11, 1, 10),
        new T.MeshStandardMaterial({
          color: 0x7d90a1,
          metalness: 0.65,
          roughness: 0.38,
        }),
      )
    : null;
  return {
    root,
    pole,
    move(t: number) {
      const p = interpolateKeyframes(a.keyframes, t);
      if (!p) return;
      root.position.set(p.x, p.y, p.z);
      root.rotation.y = -p.yaw;
      if (limbs.length) {
        const q = interpolateKeyframes(a.keyframes, t + 0.1)!;
        const speed = Math.hypot(q.x - p.x, q.z - p.z) * 10;
        if (speed) root.rotation.y = Math.atan2(q.x - p.x, q.z - p.z);
        limbs.forEach(
          (l, i) =>
            (l.rotation.x =
              Math.sin(t * 6) *
              Math.min(0.54, speed * 0.7) *
              [1, -1, -1, 1][i]),
        );
      }
    },
  };
}

export function buildWorld(c: ForensicCase, facades: Facades) {
  const world = new T.Group(),
    props = new Batch(),
    lights = new Batch(),
    rand = noise(),
    glare = halo();
  const floor = ground(c, world, props, lights, glare);
  const shells = c.obstacles.map((o) =>
    structure(o, world, props, lights, rand, facades),
  );
  const details = [props.finish(world), lights.finish(world, true)];
  const bodies = new Map(
    [...c.actors, ...c.dynamic_occluders].map((a) => {
      const b = body(
        a,
        c.claims.some((q) => q.camera && q.observer_id === a.id),
      );
      world.add(b.root);
      if (b.pole) world.add(b.pole);
      return [a.id, b];
    }),
  );
  const night = c.claims.some((q) => q.night);
  const sun = new T.DirectionalLight(0xffefdb, night ? 1.43 : 2.05);
  // Fit the shadow camera to what is built, not the whole imported map square.
  const b = focusBounds(c),
    span = Math.max(b.max_x - b.min_x, b.max_z - b.min_z);
  const height = Math.max(
      0,
      ...c.obstacles.map((o) => o.size.height + o.base_y),
    ),
    radius = Math.hypot(span, span, height) * 0.51;
  sun.target.position.set(
    (b.max_x + b.min_x) / 2,
    height / 2,
    (b.max_z + b.min_z) / 2,
  );
  world.add(sun.target);
  sun.position
    .set(-35, 60, 35)
    .setLength(radius * 2)
    .add(sun.target.position);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -radius,
    right: radius,
    top: radius,
    bottom: -radius,
    far: radius * 3.1,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.065;
  const rim = new T.DirectionalLight(0x84caff, night ? 1.35 : 1.9);
  rim.position.set(5, 4, -9);
  world.add(
    sun,
    rim,
    new T.HemisphereLight(0xb6d9ff, 0x8f9fbd, night ? 0.88 : 1.25),
  );
  const ghost = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    vertexShader:
      "varying vec3 n,v; void main(){vec4 p=modelViewMatrix*vec4(position,1.);v=-p.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*p;}",
    fragmentShader:
      "varying vec3 n,v;void main(){float f=pow(1.-abs(dot(normalize(n),normalize(v))),2.);gl_FragColor=vec4(.22,.76+.54*f,1.+f,.055+.35*f+.06*step(.65,fract(gl_FragCoord.y*.25)));}",
  });
  const original = new Map<T.Mesh, T.Material | T.Material[]>();
  const edges = new T.Group(),
    wire = new T.LineBasicMaterial({
      color: 0x53c9ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
  for (const m of shells) {
    const line = new T.LineSegments(new T.EdgesGeometry(m.geometry), wire);
    line.position.copy(m.position);
    edges.add(line);
  }
  world.add(edges);
  edges.visible = false;
  for (const o of [
    ...shells,
    ...c.dynamic_occluders.map((a) => bodies.get(a.id)!.root),
  ])
    o.traverse((m) => {
      if (m instanceof T.Mesh) original.set(m, m.material);
    });
  function xray(on: boolean) {
    edges.visible = on;
    for (const [m, mat] of original) {
      m.material = on ? ghost : mat;
      m.renderOrder = on ? 2 : 0;
      m.castShadow = !on;
    }
    details.forEach((m) => {
      if (m) m.visible = !on;
    });
  }
  return {
    world,
    floor,
    shells,
    bodies,
    glare,
    xray,
    dispose() {
      xray(false);
      ghost.dispose();
      glare.dispose();
      disposeTree(world);
    },
  };
}
