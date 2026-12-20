import * as T from "three";

type Finish = "brick" | "stone" | "marble";
function tile(kind: Finish) {
  const n = 256,
    tau = 2 * Math.PI;
  let seed = 982;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const panels = Array.from({ length: 64 }, random);
  const layers = Array.from({ length: 3 }, () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d")!;
    return { canvas, ctx, pixels: ctx.createImageData(n, n) };
  });
  const brick = kind === "brick",
    marble = kind === "marble";
  const w = brick ? 64 : 128,
    h = brick ? 16 : 64;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = 4 * (x + n * y),
        row = Math.floor(y / h),
        u = (x + (brick ? (row % 2) * 32 : 0)) % n;
      const seam = u % w < 2 || y % h < (brick ? 1 : 2);
      const grit = (random() - 0.5) * (marble ? 6 : 28);
      const shade = panels[row * 4 + Math.floor(u / w)] - 0.5;
      const a = (x * tau) / n,
        b = (y * tau) / n;
      const vein = marble
        ? Math.pow(
            Math.abs(
              Math.cos(
                a +
                  b +
                  0.45 * Math.sin(3 * b) +
                  0.18 * Math.sin(5 * a + 4 * b) +
                  0.055 * Math.sin(13 * b - 7 * a),
              ),
            ),
            38,
          ) * 55
        : 0;
      const base = brick
        ? [166, 83, 59]
        : marble
          ? [227, 225, 218]
          : [193, 199, 205];
      for (let j = 0; j < 3; j++) {
        layers[0].pixels.data[i + j] =
          (seam
            ? brick
              ? 136
              : 128
            : base[j] + shade * (brick ? 60 : 18) - vein) + grit;
        layers[1].pixels.data[i + j] = (seam ? 245 : marble ? 85 : 213) + grit;
        layers[2].pixels.data[i + j] = seam ? 58 : 170 + grit + shade * 18;
        layers[j].pixels.data[i + 3] = 255;
      }
    }
  const [map, roughnessMap, bumpMap] = layers.map(({ canvas, ctx, pixels }) => {
    ctx.putImageData(pixels, 0, 0);
    const t = new T.CanvasTexture(canvas);
    t.userData.facade = true;
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  });
  map.colorSpace = T.SRGBColorSpace;
  return { map, roughnessMap, bumpMap };
}
export class Facades {
  private cache = new Map<Finish, ReturnType<typeof tile>>();
  material(geometry: T.BufferGeometry, kind: Finish, color: string) {
    if (!this.cache.has(kind)) this.cache.set(kind, tile(kind));
    const { position: p, normal: n, uv } = geometry.attributes;
    const scale = kind === "brick" ? 1.65 : 4;
    for (let i = 0; i < p.count; i++) {
      const horizontal = Math.abs(n.getY(i)) > 0.5;
      uv.setXY(
        i,
        (horizontal
          ? p.getX(i)
          : p.getX(i) * n.getZ(i) - p.getZ(i) * n.getX(i)) / scale,
        (horizontal ? p.getZ(i) : p.getY(i)) / scale,
      );
    }
    return new T.MeshStandardMaterial({
      ...this.cache.get(kind),
      color,
      bumpScale: kind === "marble" ? 0.012 : 0.045,
    });
  }
  dispose() {
    for (const tiles of this.cache.values())
      for (const texture of Object.values(tiles)) texture.dispose();
    this.cache.clear();
  }
}
