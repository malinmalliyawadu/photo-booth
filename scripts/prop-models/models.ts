/**
 * The props as 3D models, built in code. Runs in a browser page
 * (`render.ts` serves it to one), never in the booth.
 *
 * Every model is in the head's own space, in face widths (`Face.box`'s
 * width): the origin is the middle of the eyes, x runs to the frame's
 * right, y up, z out of the face towards the camera. So a hat at y 0.35 is
 * at the hairline, and the head's middle is about half a width behind the
 * eyes. The print is small and the room is dark: bold shapes, bright
 * edges, nothing finer than 2% of the picture.
 */
import * as THREE from "three";
import type { PropId } from "../../packages/core/src/props";

type V3 = [number, number, number];
const { PI, cos, sin, abs, sign, hypot } = Math;

/** The head the fits are for (`TYPICAL_HEAD`): behind the eyes, wider at the hairline than an egg. */
const HEAD = { z: -0.53, wide: 0.48, up: 0.64, down: 0.8, deep: 0.56, square: 2.5 };

/** The head as a solid, for what it hides and what falls on it in shadow. */
export function headShape(grow = 1): THREE.BufferGeometry {
  const shape = new THREE.SphereGeometry(1, 96, 64);
  const at = shape.attributes.position!;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const tall = y > 0 ? HEAD.up : HEAD.down;
    const n = HEAD.square;
    const r = (abs(x / HEAD.wide) ** n + abs(y / tall) ** n + abs(z / HEAD.deep) ** n) ** (-1 / n) * grow;
    const jaw = y < 0 ? 1 - 0.28 * y * y : 1;
    at.setXYZ(i, x * r * jaw, y * r, z * r + HEAD.z);
  }
  shape.computeVertexNormals();
  return shape;
}

const paint = (color: string, more: THREE.MeshPhysicalMaterialParameters = {}) =>
  new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, side: THREE.DoubleSide, ...more });
const gold = () => paint("#f7bd4a", { metalness: 0.88, roughness: 0.27, emissive: new THREE.Color("#a86a10"), emissiveIntensity: 0.32 });
const silver = () => paint("#eef0f6", { metalness: 1, roughness: 0.16 });
const satin = (color: string) => paint(color, { roughness: 0.34, sheen: 1, sheenColor: new THREE.Color(color).lerp(new THREE.Color("#fff"), 0.5), sheenRoughness: 0.35 });
const velvet = (color: string, sheen: string) => paint(color, { roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.45 });
const pearl = () => paint("#fff6ea", { roughness: 0.16, clearcoat: 1, sheen: 0.6, sheenColor: new THREE.Color("#ffd9e4") });
const jewel = (color: string) => paint(color, { roughness: 0.06, clearcoat: 1, emissive: new THREE.Color(color), emissiveIntensity: 0.25 });

function mesh(shape: THREE.BufferGeometry, material: THREE.Material, at: V3 = [0, 0, 0]): THREE.Mesh {
  const m = new THREE.Mesh(shape, material);
  m.position.set(...at);
  return m;
}
const ball = (r: number, material: THREE.Material, at: V3) => mesh(new THREE.SphereGeometry(r, 32, 24), material, at);
function group(...parts: THREE.Object3D[]): THREE.Group {
  const g = new THREE.Group();
  if (parts.length) g.add(...parts);
  return g;
}
function tube(points: V3[], r: number, material: THREE.Material, closed = false): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return mesh(new THREE.TubeGeometry(curve, Math.max(48, points.length * 10), r, 16, closed), material);
}

/** A point on an oval round the head: `a` is 0 at the forehead, a quarter turn at the frame's right ear. */
const round = (a: number, y: number, grow = 1, wide = 0.49, deep = 0.55): V3 => [sin(a) * wide * grow, y, cos(a) * deep * grow + HEAD.z];

/** A strip round the head whose lower and upper edges are functions of the angle, with some thickness. */
function band(from: number, to: number, low: (a: number) => number, high: (a: number) => number, lean: number, thick = 0.018, wide = 0.49, deep = 0.55): THREE.BufferGeometry {
  const steps = 720;
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    const [y0, y1] = [low(a), high(a)];
    // Round the section: the inside up, over the top, the outside down.
    const w = thick / wide;
    for (const [y, out] of [[y0, 1 - w], [y1, 1 - w], [y1, 1], [y0, 1]] as const) points.push(...round(a, y, out + lean * (y - y0), wide, deep));
    if (i < steps) for (let k = 0; k < 4; k++) {
      const [p, q] = [i * 4 + k, i * 4 + ((k + 1) % 4)];
      index.push(p, p + 4, q, q, p + 4, q + 4);
    }
  }
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  shape.setIndex(index);
  const flat = shape.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** A lathe round the head's middle, wider or deeper than round. */
function turned(profile: [number, number][], material: THREE.Material, wide = 1, deep = 1.1, steps = 128): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(profile.map(([r, y]) => new THREE.Vector3(r, y, 0)), false, "catmullrom", 0.15);
  const m = mesh(new THREE.LatheGeometry(curve.getPoints(profile.length * 12).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), steps), material, [0, 0, HEAD.z]);
  m.scale.set(wide, 1, deep);
  return m;
}

/** Moves every point of a shape. */
function bend<T extends THREE.BufferGeometry>(shape: T, move: (x: number, y: number, z: number) => V3): T {
  const at = shape.attributes.position!;
  for (let i = 0; i < at.count; i++) at.setXYZ(i, ...move(at.getX(i), at.getY(i), at.getZ(i)));
  shape.computeVertexNormals();
  return shape;
}

/** An outline given a thickness and soft edges, its middle at z 0. */
function slab(shape: THREE.Shape, depth: number, bevel: number, segments = 48): THREE.BufferGeometry {
  const solid = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 6, curveSegments: segments });
  solid.translate(0, 0, -depth / 2);
  return solid;
}

function outline(points: [number, number][]): THREE.Shape {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 0)), true, "centripetal");
  return new THREE.Shape(curve.getPoints(160).map((p) => new THREE.Vector2(p.x, p.y)));
}

/** The same numbers every time, so the pictures only change when a model does. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function crown(): THREE.Object3D {
  const metal = gold();
  const [base, points] = [0.33, 8];
  // Eight points with a dip between: high in the middle of each.
  const peak = (a: number) => {
    const t = abs((((a * points) / (2 * PI)) % 1 + 1.5) % 1 - 0.5) * 2;
    return base + 0.17 + 0.2 * (1 - t) ** 1.7;
  };
  const g = group(mesh(band(-PI, PI, () => base, peak, 0.35), metal));
  for (const [y, r] of [[base + 0.01, 0.022], [base + 0.125, 0.014]] as const) {
    g.add(tube(Array.from({ length: 48 }, (_, i) => round((i / 48) * 2 * PI, y, 1.01 + 0.35 * (y - base))), r, metal, true));
  }
  for (let i = 0; i < points; i++) {
    const a = (i / points) * 2 * PI;
    g.add(ball(0.036, pearl(), round(a, base + 0.4, 1.14)));
    const big = ball(i % 2 ? 0.036 : 0.05, jewel(i % 2 ? "#1c4fd0" : "#d40f35"), round(a, base + 0.068, 1.03));
    big.scale.set(1, 1.05, 0.8);
    g.add(big, ball(0.02, pearl(), round(a + PI / points, base + 0.068, 1.035)));
    g.add(ball(0.024, jewel(i % 2 ? "#d40f35" : "#1c4fd0"), round(a, base + 0.215, 1.09)));
  }
  // The velvet inside, puffed, over the guest's hair.
  g.add(turned([[0.46, base + 0.1], [0.47, base + 0.2], [0.4, base + 0.29], [0.2, base + 0.34], [0, base + 0.35]], velvet("#5c0a1f", "#a02a48")));
  return g;
}

function tiara(): THREE.Object3D {
  const metal = silver();
  const base = 0.4;
  const reach = 1.35;
  const g = group();
  const along = (a: number, y: number, out = 1) => round(a, y - 0.05 * (1 - cos(a)), out);
  const line = (y: number, r: number) => tube(Array.from({ length: 40 }, (_, i) => along(-reach + (2 * reach * i) / 39, base + y)), r, metal);
  g.add(line(0, 0.02), line(0.065, 0.011));
  for (let i = -8; i <= 8; i++) g.add(ball(0.021, i % 2 ? pearl() : jewel("#dfeaff"), along(i * 0.15, base + 0.033, 1.02)));
  // Pointed arches that climb to the middle, a pearl on each and a drop inside.
  for (let i = -4; i <= 4; i++) {
    const a = i * 0.255;
    const tall = 0.11 + 0.2 * cos((i / 4.6) * (PI / 2)) ** 2;
    const half = 0.1275;
    const arch: V3[] = [-1, -0.92, -0.55, 0, 0.55, 0.92, 1].map((t) => along(a + t * half, base + 0.065 + tall * (1 - abs(t) ** 1.5), 1 + 0.14 * (1 - abs(t))));
    g.add(tube(arch, 0.0125, metal), ball(i === 0 ? 0.034 : 0.024, pearl(), along(a, base + 0.085 + tall, 1.15)));
    const drop = mesh(new THREE.OctahedronGeometry(i === 0 ? 0.052 : 0.032, 1), jewel(i === 0 ? "#ff5b86" : "#e8f1ff"), along(a, base + 0.075 + tall * 0.42, 1.06));
    drop.scale.y = 1.4;
    g.add(drop);
  }
  return g;
}

/** A garden rose, its middle facing out along z: a dome with petals wound round it, each edge lifted over the next and dark beneath. */
function rose(r: number, color: string, random: () => number): THREE.Group {
  const [rings, spokes] = [90, 160];
  const points: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const lit = new THREE.Color(color);
  const dark = lit.clone().multiply(new THREE.Color("#c4596a")).multiplyScalar(0.62);
  const start = random() * 2 * PI;
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= spokes; j++) {
    const [q, a] = [i / rings, (j / spokes) * 2 * PI];
    // Each turn of the spiral is a petal deep; its edge waves in and out, more so at the outside.
    const turn = q ** 0.8 * 3.9 + (a + start) / (2 * PI) + 0.17 * q * sin(a * 3 + start) + 0.1 * q * sin(a * 5 - q * 6);
    const lift = turn - Math.floor(turn);
    const edge = Math.min(1, (1 - lift) / 0.12);
    const out = r * q * (1 + 0.07 * q * sin(a * 5 + start));
    const dome = Math.sqrt(Math.max(0, 1 - (q * 0.985) ** 2));
    points.push(cos(a) * out, sin(a) * out, r * (0.72 * dome + 0.2 * lift ** 1.4 * edge * (0.4 + q) - 0.24 * Math.exp(-((q / 0.13) ** 2))));
    const c = dark.clone().lerp(lit, Math.min(1, 0.05 + 1.15 * lift ** 0.75) * (0.55 + 0.45 * edge));
    colors.push(c.r, c.g, c.b);
    if (i < rings && j < spokes) {
      const [p, n] = [i * (spokes + 1) + j, (i + 1) * (spokes + 1) + j];
      index.push(p, n, p + 1, p + 1, n, n + 1);
    }
  }
  const flower = new THREE.BufferGeometry();
  flower.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  flower.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  flower.setIndex(index);
  flower.computeVertexNormals();
  return group(mesh(flower, paint("#ffffff", { vertexColors: true, roughness: 0.62, sheen: 0.3 })));
}

function flowers(): THREE.Object3D {
  const random = dice(11);
  const g = group();
  const y = 0.42;
  const leaf = () => paint(random() > 0.5 ? "#6f8f63" : "#4d7350", { roughness: 0.6 });
  const outward = (o: THREE.Object3D, a: number, tip: number) => {
    o.rotation.set(tip, a, 0, "YXZ");
    return o;
  };
  g.add(tube(Array.from({ length: 40 }, (_, i) => round((i / 40) * 2 * PI, y, 1.02)), 0.018, paint("#4d6b43"), true));
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * 2 * PI + random() * 0.1;
    const l = mesh(new THREE.SphereGeometry(0.1, 16, 10), leaf());
    l.scale.set(0.42, 1, 0.13);
    const h = outward(group(l), a, -0.5 + random() * 0.4);
    l.rotation.z = (random() - 0.5) * 2.6;
    l.position.y = i % 2 ? 0.07 : -0.05;
    h.position.set(...round(a, y, 1.07));
    g.add(h);
  }
  const colors = ["#f4a6b8", "#fff1dd", "#d9647f", "#ffd3cf", "#a92f4d", "#fff1dd"];
  const count = 16;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * 2 * PI;
    // The biggest at the forehead's middle.
    const r = 0.098 + 0.034 * Math.max(0, cos(a)) + (i % 2 ? -0.014 : 0.008);
    const f = outward(rose(r, colors[i % colors.length]!, random), a, -0.3 + (i % 2 ? 0.22 : -0.05));
    f.position.set(...round(a, y + (i % 2 ? -0.018 : 0.022), 1.12));
    g.add(f);
  }
  for (let i = 0; i < 40; i++) {
    const a = random() * 2 * PI;
    g.add(ball(0.013 + random() * 0.009, paint("#fffaf0"), round(a, y + 0.1 + random() * 0.06, 1.12)));
  }
  return g;
}

function halo(): THREE.Object3D {
  const g = group();
  const ring = (r: number, material: THREE.Material) => {
    const m = mesh(new THREE.TorusGeometry(0.4, r, 32, 128), material);
    m.rotation.x = PI / 2;
    return m;
  };
  g.add(ring(0.036, paint("#ffcf5a", { metalness: 0.55, roughness: 0.25, emissive: new THREE.Color("#ffb52e"), emissiveIntensity: 0.55 })));
  // Its glow: shells, each fainter.
  for (let i = 1; i <= 7; i++) g.add(ring(0.036 + i * 0.011, new THREE.MeshBasicMaterial({ color: "#ffe39a", transparent: true, opacity: 0.075 - i * 0.008, depthWrite: false })));
  g.position.set(0, 0.88, HEAD.z);
  g.rotation.x = 0.24;
  return g;
}

function topHat(): THREE.Object3D {
  const silk = paint("#1b1522", { roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.3, sheen: 1, sheenColor: new THREE.Color("#55476c"), sheenRoughness: 0.4 });
  const y = 0.36;
  const brim = turned([[0.46, y], [0.56, y - 0.012], [0.66, y + 0.004], [0.715, y + 0.03], [0.725, y + 0.045], [0.71, y + 0.05], [0.64, y + 0.025], [0.55, y + 0.012], [0.46, y + 0.02]], silk);
  bend(brim.geometry, (x, h, z) => [x, h + 0.16 * Math.max(0, abs(x) - 0.42) ** 1.5 * 2 - 0.05 * Math.max(0, abs(z) - 0.45), z]);
  const body = turned([[0.475, y], [0.468, y + 0.1], [0.462, y + 0.4], [0.49, y + 0.68], [0.51, y + 0.77], [0.5, y + 0.79], [0.46, y + 0.795], [0, y + 0.795]], silk);
  const ribbon = turned([[0.478, y + 0.015], [0.486, y + 0.02], [0.483, y + 0.15], [0.472, y + 0.155]], satin("#d9a13a"));
  return group(brim, body, ribbon);
}

function cowboy(): THREE.Object3D {
  const suede = paint("#5a3018", { roughness: 0.84, sheen: 0.5, sheenColor: new THREE.Color("#a8764c"), sheenRoughness: 0.5 });
  const y = 0.32;
  const brim = turned([[0.46, y], [0.62, y - 0.01], [0.8, y], [0.87, y + 0.008], [0.875, y + 0.02], [0.865, y + 0.03], [0.8, y + 0.022], [0.62, y + 0.014], [0.46, y + 0.024]], suede, 1.02, 1.0);
  // Rolled up at the sides, dipped at the front and back.
  bend(brim.geometry, (x, h, z) => {
    const side = Math.max(0, abs(x) - 0.42);
    return [x - sign(x) * side ** 2 * 0.35, h + side ** 1.6 * 1.25 - Math.max(0, abs(z) - 0.45) ** 1.3 * 0.22, z];
  });
  const body = turned([[0.47, y], [0.46, y + 0.12], [0.44, y + 0.3], [0.4, y + 0.46], [0.33, y + 0.53], [0.2, y + 0.555], [0, y + 0.56]], suede, 1, 1.12);
  // The crease along the top, and a pinch either side of the front.
  bend(body.geometry, (x, h, z) => {
    const up = Math.max(0, (h - y - 0.18) / 0.38);
    const crease = 0.15 * up ** 3 * Math.exp(-((x / 0.13) ** 2));
    const pinch = up * 0.3 * Math.exp(-(((abs(x) - 0.27) / 0.13) ** 2)) * Math.max(0, z / 0.45);
    return [x * (1 - pinch * 0.5), h - crease, z * (1 - pinch)];
  });
  const strap = turned([[0.474, y + 0.02], [0.484, y + 0.025], [0.476, y + 0.1], [0.462, y + 0.105]], paint("#3a1d10", { roughness: 0.45 }), 1, 1.12);
  const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 ? 0.032 : 0.075;
    return new THREE.Vector2(sin((i / 10) * 2 * PI) * r, cos((i / 10) * 2 * PI) * r);
  }));
  const badge = mesh(slab(star, 0.012, 0.008), gold(), [0, y + 0.066, HEAD.z + 0.565]);
  return group(brim, body, strap, badge);
}

function partyHat(): THREE.Object3D {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const draw = canvas.getContext("2d")!;
  draw.fillStyle = "#5b2a86";
  draw.fillRect(0, 0, 1024, 512);
  // Diagonal stripes that meet at the seam, and confetti between.
  const colors = ["#ff5f8f", "#ffc83d", "#28b8b0"];
  for (let i = -8; i < 20; i++) {
    draw.fillStyle = colors[((i % 3) + 3) % 3]!;
    const x = i * (1024 / 12);
    draw.beginPath();
    draw.moveTo(x, 512);
    draw.lineTo(x + 42, 512);
    draw.lineTo(x + 42 + 256, 0);
    draw.lineTo(x + 256, 0);
    draw.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;
  const [r, tall] = [0.36, 0.84];
  const g = group(mesh(new THREE.CylinderGeometry(0.012, r, tall, 128, 1, true), paint("#ffffff", { map, roughness: 0.35, clearcoat: 0.6 }), [0, tall / 2, 0]));
  const random = dice(5);
  const fluff = (at: V3, size: number, color: string, n: number) => {
    for (let i = 0; i < n; i++) {
      const [a, z] = [random() * 2 * PI, random() * 2 - 1];
      const q = Math.sqrt(1 - z * z);
      const strand = mesh(new THREE.ConeGeometry(size * 0.16, size, 6), paint(color, { roughness: 0.8, sheen: 1, sheenColor: new THREE.Color("#fff") }));
      const out = new THREE.Vector3(q * cos(a), q * sin(a), z);
      strand.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
      strand.position.set(...at).addScaledVector(out, size / 2);
      g.add(strand);
    }
  };
  fluff([0, tall + 0.03, 0], 0.115, "#ffd75e", 260);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * 2 * PI;
    g.add(ball(0.045, paint("#ffd75e", { roughness: 0.75, sheen: 1, sheenColor: new THREE.Color("#fff") }), [sin(a) * r, 0.01, cos(a) * r]));
  }
  g.position.set(0, 0.52, HEAD.z + 0.06);
  g.rotation.set(0.08, 0, -0.1);
  return g;
}

/** A headband over the top of the head, ear to ear. */
function headband(r: number, material: THREE.Material): THREE.Mesh {
  return tube(Array.from({ length: 25 }, (_, i) => {
    const a = -1.45 + (2.9 * i) / 24;
    const n = 2.4;
    const k = (abs(sin(a)) ** n + abs(cos(a)) ** n) ** (-1 / n);
    return [sin(a) * k * 0.5, cos(a) * k * 0.655, HEAD.z + 0.12] as V3;
  }), r, material);
}

/** An outline filled like a cushion, `thick` through its middle. The outline must be seen whole from its own middle. */
function cushion(points: [number, number][], thick: number): THREE.BufferGeometry {
  const ring = outline(points).getPoints();
  const box = new THREE.Box2().setFromPoints(ring);
  const middle = box.getCenter(new THREE.Vector2());
  const reach = (a: number) => {
    const [dx, dy] = [cos(a), sin(a)];
    let far = 0;
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i]!.clone().sub(middle), ring[(i + 1) % ring.length]!.clone().sub(middle)];
      const e = q.clone().sub(p);
      const d = dx * e.y - dy * e.x;
      if (abs(d) < 1e-12) continue;
      const [t, u] = [(p.x * e.y - p.y * e.x) / d, (p.x * dy - p.y * dx) / d];
      if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t);
    }
    return far;
  };
  return bend(new THREE.SphereGeometry(1, 128, 64).rotateX(PI / 2), (x, y, z) => {
    const [q, a] = [hypot(x, y), Math.atan2(y, x)];
    const out = q < 1e-6 ? 0 : reach(a) * q;
    return [middle.x + cos(a) * out, middle.y + sin(a) * out, (z * thick) / 2];
  });
}

/** An ear standing at the origin and facing z: a cushion of fur with another, `hollow` its size, set in the front. */
function ear(points: [number, number][], hollow: number, outer: THREE.Material, inner: THREE.Material): THREE.Group {
  const top = Math.max(...points.map(([, y]) => y));
  const middle = top * 0.44;
  const small = points.map(([x, y]) => [x * hollow, middle + (y - middle) * (hollow + 0.1)] as [number, number]);
  const front = cushion(small, 0.05).translate(0, 0, 0.037);
  return group(mesh(cushion(points, 0.09), outer), mesh(front, inner));
}

function bunny(): THREE.Object3D {
  const fur = () => paint("#fffaf6", { roughness: 0.9, sheen: 1, sheenColor: new THREE.Color("#ffffff"), sheenRoughness: 0.6 });
  const pink = () => paint("#ff8fb0", { roughness: 0.75, sheen: 1, sheenColor: new THREE.Color("#ffe1ea") });
  const g = group(headband(0.03, fur()));
  for (const side of [-1, 1]) {
    const e = ear([[0, 0], [0.085, 0.12], [0.128, 0.36], [0.1, 0.62], [0, 0.78], [-0.1, 0.62], [-0.128, 0.36], [-0.085, 0.12]], 0.62, fur(), pink());
    // One ear flops over at the tip.
    if (side > 0) for (const part of e.children) bend((part as THREE.Mesh).geometry, (x, y, z) => {
      const over = Math.max(0, y - 0.42);
      return [x + over * over * 1.1, y - over * over * 0.75, z + over * over * 1.9];
    });
    e.position.set(side * 0.2, 0.6, HEAD.z + 0.12);
    e.rotation.set(0.02, side * -0.12, side * -0.2);
    g.add(e);
  }
  return g;
}

function cat(): THREE.Object3D {
  const fur = () => paint("#241b2c", { roughness: 0.6, sheen: 1, sheenColor: new THREE.Color("#c2a9e6"), sheenRoughness: 0.4 });
  const pink = () => paint("#ff9db4", { roughness: 0.75, sheen: 1, sheenColor: new THREE.Color("#ffe6ec") });
  const g = group(headband(0.027, fur()));
  for (const side of [-1, 1]) {
    const e = ear([[-0.19, 0], [0, -0.02], [0.19, 0], [0.15, 0.15], [0.03, 0.35], [0, 0.375], [-0.03, 0.35], [-0.15, 0.15]], 0.64, fur(), pink());
    e.position.set(side * 0.31, 0.5, HEAD.z + 0.13);
    e.rotation.set(0, side * 0.22, side * -0.42);
    g.add(e);
  }
  return g;
}

/** Glasses: two rims with their lenses, wrapped a little round the face, a bridge, and arms back to the ears. */
function glasses(shape: () => THREE.Shape, eye: number, thick: number, frame: THREE.Material, lens: THREE.Material, bridge: V3[], hinge: number): THREE.Object3D {
  const front = 0.1;
  const wrap = (x: number, y: number, z: number): V3 => [x, y, z + front - 0.28 * x * x];
  const g = group();
  for (const side of [-1, 1]) {
    const points = shape().getPoints(96).map((p) => new THREE.Vector2((p.x + eye) * side, p.y));
    const rim = tube(points.filter((p, i) => i === 0 || p.distanceTo(points[i - 1]!) > 1e-4).map((p) => wrap(p.x, p.y, 0)), thick, frame, true);
    const glass = mesh(bend(slab(new THREE.Shape(points), 0.008, 0), wrap), lens);
    g.add(rim, glass);
    const far = Math.max(...points.map((p) => abs(p.x)));
    g.add(tube([wrap(side * far, hinge, 0), [side * (far + 0.03), hinge, 0.02], [side * 0.515, hinge - 0.005, -0.12], [side * 0.525, hinge - 0.01, -0.42], [side * 0.51, hinge - 0.1, -0.6]], thick * 0.85, frame));
  }
  g.add(tube(bridge.map(([x, y, z]) => wrap(x, y, z)), thick * 0.95, frame));
  return g;
}

const glassy = (color: string, opacity: number) => paint(color, { roughness: 0.04, clearcoat: 1, transparent: true, opacity, envMapIntensity: 1.5 });

function hearts(): THREE.Object3D {
  const heart = () => outline([[0, -0.2], [0.11, -0.095], [0.185, 0.03], [0.165, 0.125], [0.09, 0.155], [0.022, 0.12], [0, 0.085], [-0.022, 0.12], [-0.09, 0.155], [-0.165, 0.125], [-0.185, 0.03], [-0.11, -0.095]]);
  return glasses(heart, 0.215, 0.022, paint("#ff1f5a", { roughness: 0.18, clearcoat: 1 }), glassy("#ff4f86", 0.72), [[-0.05, 0.075, 0], [0, 0.092, 0.012], [0.05, 0.075, 0]], 0.09);
}

function shades(): THREE.Object3D {
  const lens = () => outline([[-0.165, 0.105], [0, 0.118], [0.17, 0.12], [0.185, 0.08], [0.16, -0.055], [0.09, -0.125], [-0.03, -0.13], [-0.12, -0.08], [-0.165, 0.03]]);
  return glasses(lens, 0.215, 0.022, paint("#0e0b11", { roughness: 0.12, clearcoat: 1 }), glassy("#1a1420", 0.9), [[-0.06, 0.07, 0], [0, 0.088, 0.01], [0.06, 0.07, 0]], 0.09);
}

function specs(): THREE.Object3D {
  const lens = () => new THREE.Shape(Array.from({ length: 72 }, (_, i) => new THREE.Vector2(cos((i / 72) * 2 * PI) * 0.165, sin((i / 72) * 2 * PI) * 0.165)));
  return glasses(lens, 0.215, 0.017, gold(), glassy("#fff8e8", 0.13), [[-0.055, 0.03, 0], [0, 0.062, 0.012], [0.055, 0.03, 0]], 0.03);
}

function mask(): THREE.Object3D {
  // Round the face, and off it at the nose.
  const wrap = (x: number, y: number, z: number): V3 => [x, y, z + 0.075 - 0.75 * x * x + 0.05 * Math.exp(-((x / 0.09) ** 2)) * (1 - y * 2)];
  const half: [number, number][] = [[0, 0.125], [0.1, 0.165], [0.25, 0.185], [0.42, 0.2], [0.535, 0.255], [0.52, 0.12], [0.475, -0.02], [0.38, -0.135], [0.24, -0.165], [0.12, -0.125], [0.05, -0.075], [0, -0.06]];
  const edge = [...half, ...half.slice(1, -1).reverse().map(([x, y]) => [-x, y] as [number, number])];
  const hole = (side: number) => [[-0.105, -0.005], [-0.05, 0.05], [0.03, 0.062], [0.115, 0.04], [0.09, -0.03], [0.02, -0.055], [-0.06, -0.045]].map(([x, y]) => [side * (0.21 + x!), y!] as [number, number]);
  const shape = outline(edge);
  shape.holes = [-1, 1].map((s) => new THREE.Path(outline(hole(s)).getPoints()));
  // Cut fine, so it bends round the face rather than folding.
  const flat = new THREE.PlaneGeometry(1.2, 0.6, 300, 150);
  const inside = (ring: THREE.Vector2[], x: number, y: number) => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [p, q] = [ring[i]!, ring[j]!];
      if (p.y > y !== q.y > y && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x) odd = !odd;
    }
    return odd;
  };
  const [rim, ...holes] = [shape.getPoints(), ...shape.holes.map((h) => h.getPoints())];
  const at = flat.attributes.position!;
  const from = flat.index!.array;
  const index: number[] = [];
  for (let i = 0; i < from.length; i += 3) {
    const three = [from[i]!, from[i + 1]!, from[i + 2]!];
    const x = three.reduce((s, v) => s + at.getX(v), 0) / 3;
    const y = three.reduce((s, v) => s + at.getY(v), 0) / 3;
    if (inside(rim!, x, y) && !holes.some((h) => inside(h, x, y))) index.push(...three);
  }
  flat.setIndex(index);
  const metal = gold();
  const trim = (ring: [number, number][], r: number) => tube(outline(ring).getPoints().slice(0, -1).filter((_, i) => i % 2 === 0).map((p) => wrap(p.x, p.y, 0.004)), r, metal, true);
  const g = group(mesh(bend(flat, wrap), velvet("#2a1838", "#b58be0")), trim(edge, 0.015), trim(hole(-1), 0.012), trim(hole(1), 0.012));
  for (const s of [-1, 1]) {
    // A scroll over each brow, and stones out to the corner.
    g.add(tube([[0.06, 0.09], [0.15, 0.115], [0.27, 0.12], [0.36, 0.09], [0.4, 0.03], [0.375, -0.02], [0.345, 0.01], [0.362, 0.035]].map(([x, y]) => wrap(s * x!, y!, 0.008)), 0.008, metal));
    for (const [x, y, r] of [[0.445, 0.14, 0.022], [0.44, 0.075, 0.015], [0.24, -0.115, 0.014], [0.31, -0.1, 0.012]] as const) g.add(ball(r, pearl(), wrap(s * x, y, 0.012)));
  }
  const stone = ball(0.036, jewel("#d40f35"), wrap(0, 0.075, 0.018));
  stone.scale.set(0.85, 1.25, 0.7);
  g.add(stone);
  return g;
}

/** A lock of hair along a spine, thinner to its tip. */
function lock(spine: V3[], r: number, thin: number, material: THREE.Material): THREE.Mesh {
  const steps = 48;
  const curve = new THREE.CatmullRomCurve3(spine.map((p) => new THREE.Vector3(...p)));
  const hair = new THREE.TubeGeometry(curve, steps, r, 8);
  const at = hair.attributes.position!;
  for (let s = 0; s <= steps; s++) {
    const c = curve.getPointAt(s / steps);
    const k = 1 - thin * (s / steps);
    for (let j = 0; j <= 8; j++) {
      const n = s * 9 + j;
      at.setXYZ(n, c.x + (at.getX(n) - c.x) * k, c.y + (at.getY(n) - c.y) * k, c.z + (at.getZ(n) - c.z) * k);
    }
  }
  return mesh(hair, material);
}

function moustache(): THREE.Object3D {
  const random = dice(3);
  const g = group();
  const lip = -0.4;
  const dark = [paint("#2c170d", { roughness: 0.5 }), paint("#4a2816", { roughness: 0.45 }), paint("#381d10", { roughness: 0.5 })];
  // Locks of hair combed out from the middle and curled up at the tips.
  for (const side of [-1, 1]) for (let i = 0; i < 90; i++) {
    const [u, v] = [random() * 2 - 1, random()];
    const spine: V3[] = [[0.008, 0.02], [0.07, 0.035], [0.15, 0.012], [0.225, -0.02], [0.29, 0], [0.325, 0.055], [0.3, 0.095], [0.272, 0.075]].map(([x, y], k, all) => {
      const t = k / (all.length - 1);
      const full = 0.052 * (1 - t) ** 0.8 * (0.5 + 1.6 * Math.min(1, t * 4)) + 0.004;
      return [side * x!, lip + y! + u * full, 0.075 + Math.sqrt(1 - u * u) * full * 0.9 * v - 0.75 * x! * x!];
    });
    g.add(lock(spine, 0.0095, 0.55, dark[i % 3]!));
  }
  return g;
}

/** A full beard, combed down from the sideburns and the lower lip to a soft point, with its own moustache. */
function beard(): THREE.Object3D {
  const random = dice(17);
  const g = group();
  const brown = ["#26130a", "#3f2214", "#321a0e", "#532f1a"].map((c) => paint(c, { roughness: 0.55, sheen: 0.25, sheenColor: new THREE.Color("#b07a4c") }));
  // The jaw: how far out the face is at a height, by the angle round the head.
  const face = (a: number, y: number, grow: number): V3 => {
    const down = Math.min(0.97, abs(y) / 0.86);
    const k = (1 - down ** 2.5) ** 0.4;
    return [sin(a) * 0.462 * k * (1 - 0.2 * down * down) * grow, y, cos(a) * 0.6 * Math.max(k, 0.72) * grow + HEAD.z];
  };
  // Where it starts: under the lip in the middle, round the mouth, and up the cheek to the ear.
  const top = (a: number) => {
    const t = abs(a) / 1.4;
    return t < 0.3 ? -0.64 + 0.13 * (t / 0.3) ** 2 : -0.51 + 0.36 * ((t - 0.3) / 0.7) ** 1.25;
  };
  for (let i = 0; i < 1500; i++) {
    const a = (random() * 2 - 1) * 1.4;
    const middle = cos(a) ** 2;
    const start = top(a) + (random() ** 1.3) * (-0.74 - top(a));
    const long = (0.16 + 0.15 * middle) * (0.8 + 0.4 * random());
    const out = 1.03 + 0.07 * random();
    const root = face(a, start, out);
    const curl = (random() - 0.5) * 0.05;
    const spine = [0, 0.33, 0.66, 1].map((t): V3 => {
      const y = start - long * t;
      const on = face(a, Math.max(y, -0.74), out + 0.05 * sin(t * PI));
      // Gathers to the middle below the chin.
      const gather = 1 - 0.22 * Math.max(0, -0.62 - y) / 0.5;
      return [on[0] * gather + curl * t * t, y, Math.max(on[2], root[2] - 0.05) + 0.03 * t * middle];
    });
    g.add(lock(spine, 0.0145, 0.75, brown[Math.floor(random() * 4)]!));
  }
  for (const side of [-1, 1]) for (let i = 0; i < 110; i++) {
    const [u, v] = [random() * 2 - 1, random()];
    const spine = ([[0.004, 0.105], [0.07, 0.12], [0.15, 0.085], [0.215, 0.01], [0.245, -0.09]] as const).map(([x, y], k): V3 => {
      const full = 0.04 * (0.55 + 0.45 * sin((k / 4) * PI));
      return [side * (x + (k > 2 ? u * full * 0.8 : 0)), -0.5 + y + u * full, 0.07 + Math.sqrt(1 - u * u) * full * v - 0.95 * x * x];
    });
    g.add(lock(spine, 0.011, 0.5, brown[Math.floor(random() * 4)]!));
  }
  return g;
}

/** Big glossy lips, a cushion each, over the guest's own. */
function lips(): THREE.Object3D {
  const gloss = () => paint("#b00a2a", { roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.06 });
  const onFace = (lift: number) => (x: number, y: number, z: number): V3 => [x, y - 0.5, z + lift - 0.85 * x * x];
  const upper = cushion([[-0.235, 0.004], [-0.15, 0.072], [-0.062, 0.118], [0, 0.088], [0.062, 0.118], [0.15, 0.072], [0.235, 0.004], [0.12, -0.008], [0, -0.02], [-0.12, -0.008]], 0.15);
  const lower = cushion([[-0.215, -0.002], [-0.1, 0.004], [0, -0.006], [0.1, 0.004], [0.215, -0.002], [0.15, -0.09], [0.06, -0.138], [-0.06, -0.138], [-0.15, -0.09]], 0.19);
  return group(mesh(bend(upper, onFace(0.05)), gloss()), mesh(bend(lower, onFace(0.05)), gloss()));
}

/** A tulle veil from a comb of roses: back over the head, and down either side of the face to the shoulders. */
function veil(): THREE.Object3D {
  const g = group();
  const [across, down] = [420, 120];
  const points: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const [crownOf, hem] = [0.665, -1.12];
  for (let i = 0; i <= across; i++) {
    // From one side of the face, over the back, to the other.
    const u = (i / across) * 2 - 1;
    const a = PI - sign(u) * (PI - 1.02 - 2.12 * (1 - abs(u)) );
    const side = abs(u) ** 1.5;
    for (let j = 0; j <= down; j++) {
      const t = j / down;
      const y = crownOf - 0.02 * side + (hem - crownOf) * t;
      // Close over the head, then falling free and wider, in folds that deepen on the way.
      const over = Math.min(1, t / 0.2);
      const cap = Math.sqrt(1 - (1 - over) ** 2.6);
      const wide = 0.53 * cap + 0.6 * Math.max(0, t - 0.12) ** 1.05;
      const fold = sin(u * 46 + 1.4 * sin(u * 9)) * 0.045 * Math.max(0, t - 0.08) ** 0.7;
      const r = wide + fold;
      points.push(sin(a) * r, y + 0.015 * sin(u * 92) * t ** 8, cos(a) * r * 1.08 + HEAD.z - 0.02 + 0.1 * side * (1 - t));
      // Sheer, thicker in the folds and at the edges, and gone behind the neck, where the guest would hide it.
      const crease = 0.5 + 0.5 * sin(u * 46 + 1.4 * sin(u * 9) + 1.3);
      const trim = Math.max(Math.exp(-(((1 - abs(u)) / 0.006) ** 2)), Math.exp(-(((1 - t) / 0.016) ** 2)));
      const shown = 1 - Math.min(1, Math.max(0, (t - 0.35) / 0.2)) * Math.min(1, Math.max(0, (0.58 - abs(sin(a) * r)) / 0.2));
      colors.push(1, 1, 1, Math.min(0.95, 0.3 + 0.28 * crease + 0.42 * trim) * shown);
      if (i < across && j < down) {
        const p = i * (down + 1) + j;
        index.push(p, p + down + 1, p + 1, p + 1, p + down + 1, p + down + 2);
      }
    }
  }
  const tulle = new THREE.BufferGeometry();
  tulle.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  tulle.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  tulle.setIndex(index);
  tulle.computeVertexNormals();
  g.add(mesh(tulle, paint("#ffffff", { vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9, emissive: new THREE.Color("#fff4ea"), emissiveIntensity: 0.22 })));

  const random = dice(23);
  const comb = (t: number, out: number): V3 => {
    const k = (abs(sin(t)) ** 2.4 + abs(cos(t)) ** 2.4) ** (-1 / 2.4) * out;
    return [sin(t) * k * 0.5, cos(t) * k * 0.65, HEAD.z + 0.2];
  };
  for (let i = -4; i <= 4; i++) {
    const t = i * 0.205;
    const f = rose(0.112 - 0.011 * abs(i), ["#fff3e2", "#ffe3dc", "#fffaf2"][(i + 9) % 3]!, random);
    f.position.set(...comb(t, 1.03));
    f.rotation.set(-0.5, 0, -t * 0.8, "ZXY");
    g.add(f);
  }
  for (let i = 0; i < 34; i++) {
    const t = (random() * 2 - 1) * 0.98;
    const at = comb(t, 0.93 + random() * 0.26);
    g.add(ball(0.014 + random() * 0.012, pearl(), [at[0], at[1], at[2] + 0.05 + random() * 0.05]));
  }
  for (let i = 0; i < 16; i++) {
    const t = (i / 15) * 2.1 - 1.05;
    const l = mesh(new THREE.SphereGeometry(0.09, 16, 10), paint(i % 2 ? "#6f8f63" : "#4d7350", { roughness: 0.6 }), comb(t, i % 2 ? 1.14 : 0.93));
    l.scale.set(0.4, 1, 0.14);
    l.rotation.z = -t + (random() - 0.5) * 1.6;
    g.add(l);
  }
  return g;
}

function bowTie(): THREE.Object3D {
  const cloth = satin("#a5152f");
  const g = group();
  for (const side of [-1, 1]) {
    // A cushion pinched at the knot, with folds running into it.
    const wing = bend(new THREE.SphereGeometry(1, 96, 64), (x, y, z) => {
      const out = (x + 1) / 2;
      const fat = 0.3 + 0.7 * out ** 0.8;
      const square = (v: number) => sign(v) * abs(v) ** 0.55;
      const fold = 1 + 0.16 * cos(y * 11) * (1 - out * 0.75);
      return [side * (0.03 + 0.36 * ((square(x) + 1) / 2)), square(y) * 0.155 * fat, z * 0.085 * fat * fold];
    });
    g.add(mesh(wing, cloth));
  }
  const knot = mesh(bend(new THREE.SphereGeometry(1, 64, 48), (x, y, z) => [sign(x) * abs(x) ** 0.6 * 0.06, sign(y) * abs(y) ** 0.6 * 0.078, z * 0.085 * (1 + 0.1 * cos(x * 9))]), cloth, [0, 0, 0.03]);
  g.add(knot);
  // At the collar: under the chin, and a little back from it.
  g.position.set(0, -0.9, -0.16);
  return g;
}

export const MODELS: Record<Exclude<PropId, "none">, () => THREE.Object3D> = {
  crown, tiara, flowers, veil, halo, tophat: topHat, cowboy, partyhat: partyHat, bunny, cat, hearts, shades, specs, mask, moustache, beard, lips, bowtie: bowTie,
};
