import * as THREE from "three";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import * as CANNON from "cannon-es";
const $ = (id) => document.getElementById(id),
  setIf = (el, k, v) => el[k] !== v && (el[k] = v), // page writes only when the value changes (each write makes the browser lay the page out again)
  stage = $("stage");
const ROBOT = await (await fetch("robot.json")).json(),
  C = await (await fetch("cams.json")).json();
// ---------------- renderer, scene, light ----------------
// on a retina screen the pixels are already small: 4x antialiasing there would cost a lot of memory (the canvas held 4 times over) for little to see
const r = new THREE.WebGLRenderer({ antialias: devicePixelRatio < 1.5 });
// a pixel budget: 1.5 a point on a laptop's retina screen (sharp still, about half the pixels of 2); a phone's small screen gets its full density in the same budget. Lowered at run time if frames come too slowly (see frame())
let PR = Math.min(devicePixelRatio, Math.max(1.5, Math.sqrt((1440 * 900 * 2.25) / (innerWidth * innerHeight))));
r.setPixelRatio(PR);
r.shadowMap.enabled = true;
r.shadowMap.autoUpdate = false;
r.shadowMap.type = THREE.PCFSoftShadowMap;
r.toneMapping = THREE.ACESFilmicToneMapping;
stage.prepend(r.domElement);
const sc = new THREE.Scene();
sc.background = new THREE.Color("#e3e6ea");
sc.fog = new THREE.Fog(sc.background, 1.6, 3.4);
const cam = new THREE.PerspectiveCamera(34, 1, 0.01, 6);
cam.up.set(0, 0, 1);
// the opening view: from the front for a wide screen; from higher up for a tall one (a phone), so the mat fills it rather than the sky
const tall = () => stage.clientWidth < stage.clientHeight * 0.95;
const homeView = () =>
  tall()
    ? [new THREE.Vector3(0.33, -1.08, 1.2), new THREE.Vector3(0.23, -0.06, 0)]
    : [new THREE.Vector3(0.62, -1.22, 0.78), new THREE.Vector3(0.14, -0.03, 0.19)];
cam.position.copy(homeView()[0]);
const ctl = new OrbitControls(cam, r.domElement);
ctl.target.copy(homeView()[1]);
ctl.maxPolarAngle = 1.5;
ctl.minDistance = 0.25;
ctl.maxDistance = 2.2;
ctl.enableDamping = true;
ctl.update();
sc.add(new THREE.HemisphereLight(0xdfe8ff, 0x505050, 1.5));
const key = new THREE.DirectionalLight(0xffffff, 2.0);
key.position.set(0.12, 0.05, 1.6);
key.shadow.radius = 6;
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048); // the light covers 1.6 m: under 1 mm a texel, with a quarter of the memory of 4096
Object.assign(key.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.8, far: 2.2 });
key.shadow.bias = -0.0002;
key.shadow.normalBias = 0.003;
sc.add(key);
const rim = new THREE.DirectionalLight(0xffffff, 0.8);
rim.position.set(-0.6, -0.4, 0.5);
sc.add(rim);
const table = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: "#d5d9de", roughness: 0.9 }));
table.receiveShadow = true;
table.position.z = -0.0021;
sc.add(table); // just under the mat (whose top is z 0), so the two never flicker
// ---------------- the bench: our mat (mat mm, placed by common/arm_base.json) and the clutter that stays ----------------
const BASE = { x: 306.6, y: 491.0, yaw: (-89.63 * Math.PI) / 180 },
  mat = new THREE.Group();
sc.add(mat);
{
  const c = Math.cos(-BASE.yaw),
    s = Math.sin(-BASE.yaw);
  mat.rotation.z = -BASE.yaw;
  mat.position.set(-(c * BASE.x - s * BASE.y) / 1000, -(s * BASE.x + c * BASE.y) / 1000, 0);
  mat.scale.setScalar(0.001);
}
const std = (color, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6 }, o));
const put = (geo, m, x, y, z, rz = 0, parent = mat) => {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.rotation.z = rz;
  o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
};
const grp = (x, y, yawDeg, parent = mat) => {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  g.rotation.z = (yawDeg * Math.PI) / 180;
  parent.add(g);
  return g;
};
const rod = (len, r, m, seg = 16) => new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2); // along x
put(new THREE.BoxGeometry(660, 500, 2), std("#f6f6f3", { roughness: 0.85 }), 276, 200, -1); // its top is the table plane (z 0), where the physics puts the tools
[
  [0, 0],
  [553, 0],
  [553, 400],
  [0, 400],
].forEach(([x, y], i) => {
  const t = new THREE.TextureLoader().load(`aruco${i}.png`);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(50, 50),
    new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  m.position.set(x, y, 0.2);
  m.receiveShadow = true;
  m.renderOrder = 2;
  mat.add(m);
  const w = put(
    new THREE.PlaneGeometry(66, 66),
    std("#ffffff", { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
    x,
    y,
    0.2,
  );
  w.castShadow = false;
  w.renderOrder = 1;
}); // printed on the mat, 0.2 mm proud of it: the white border first, then the marker over it (draw order, no depth fight between the two, so neither drops out at a grazing angle)
// ---------------- the arm: ElRobot meshes, posed by forward kinematics over the URDF joint tree ----------------
const CH = ROBOT.chain,
  WORLD = new THREE.Matrix4().fromArray(CH.world);
const originM = (xyz, rpy) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rpy[0], rpy[1], rpy[2], "ZYX")).setPosition(...xyz);
const JS = CH.joints.map((j) => ({ ...j, O: originM(j.xyz, j.rpy), ax: new THREE.Vector3(...j.axis).normalize() }));
const ROOT = "base_link",
  LIM = CH.limits,
  tmp = new THREE.Matrix4();
function fk(q) {
  const a = {};
  CH.motors.forEach((n, i) => (a[n] = q[i]));
  for (const [n, k] of Object.entries(CH.mimic)) a[n] = k * q[7];
  const T = { [ROOT]: WORLD.clone() };
  let todo = JS.slice();
  while (todo.length)
    todo = todo.filter((j) => {
      const P = T[j.parent];
      if (!P) return true;
      const M = P.clone().multiply(j.O),
        v = a[j.name] ?? 0;
      if (j.type === "revolute" || j.type === "continuous") M.multiply(tmp.makeRotationAxis(j.ax, v));
      else if (j.type === "prismatic") M.multiply(tmp.makeTranslation(j.ax.x * v, j.ax.y * v, j.ax.z * v));
      T[j.child] = M;
      return false;
    });
  return T;
}
// ---------------- inverse kinematics in the browser (damped least squares over the same FK; tolerances as the arm's own solver: 3 mm, 2°) ----------------
const PATH = (() => {
  const by = {};
  JS.forEach((j) => (by[j.child] = j));
  const out = [];
  let l = "tcp";
  while (by[l]) {
    out.unshift(by[l]);
    l = by[l].parent;
  }
  return out;
})();
const MI = PATH.map((j) => CH.motors.indexOf(j.name)),
  R1 = new THREE.Matrix4();
function fkTcp(q, M = new THREE.Matrix4()) {
  M.copy(WORLD);
  PATH.forEach((j, i) => {
    M.multiply(j.O);
    if (MI[i] >= 0) M.multiply(R1.makeRotationAxis(j.ax, q[MI[i]]));
  });
  return M;
}
const POS_TOL = 0.003,
  ANG_TOL = (2 * Math.PI) / 180,
  READY_DOWN = [0, 0.48, -0.12, -0.05, 0, 1.26, 0];
function rotvec(Ra, Rb) {
  // rotation taking Rb to Ra, as an axis-angle vector (world frame)
  const m = new THREE.Matrix4().copy(Ra).multiply(new THREE.Matrix4().copy(Rb).transpose()).elements; // rotations only (translation ignored below)
  const c = clamp((m[0] + m[5] + m[10] - 1) / 2, -1, 1),
    a = Math.acos(c),
    v = new THREE.Vector3(m[6] - m[9], m[8] - m[2], m[1] - m[4]);
  if (a < 1e-9) return v.multiplyScalar(0.5);
  const sn = Math.sin(a);
  return sn < 1e-6 ? v.set(0, 0, 0).addScalar(0) : v.multiplyScalar(a / (2 * sn));
}
const rotOnly = (M) => new THREE.Matrix4().extractRotation(M);
function errOf(q, T) {
  const M = fkTcp(q),
    p = new THREE.Vector3().setFromMatrixPosition(M),
    pt = new THREE.Vector3().setFromMatrixPosition(T);
  const w = rotvec(rotOnly(T), rotOnly(M));
  return { e: [pt.x - p.x, pt.y - p.y, pt.z - p.z, w.x, w.y, w.z], pos: pt.distanceTo(p), ang: w.length() };
}
function solve6(A, b) {
  const n = 6,
    M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++)
      if (r !== c) {
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
  }
  return M.map((r, i) => r[n] / r[i]);
}
function ikFrom(T, start) {
  const W = 0.2,
    lam = 0.01,
    h = 1e-5;
  let q = start.map((a, i) => (i < 7 ? clamp(a, LIM[i][0], LIM[i][1]) : a)),
    E = errOf(q, T),
    best = E.pos + 0.05 * E.ang,
    stall = 0;
  for (let it = 0; it < 150 && (E.pos > POS_TOL * 0.3 || E.ang > ANG_TOL * 0.3); it++) {
    const e = E.e.map((v, i) => (i < 3 ? v : v * W)),
      J = [];
    for (let j = 0; j < 7; j++) {
      const q2 = q.slice();
      q2[j] += h;
      const E2 = errOf(q2, T);
      J.push(E.e.map((v, i) => ((v - E2.e[i]) / h) * (i < 3 ? 1 : W)));
    } // column j: d(pose)/dq_j
    const A = [...Array(6)].map((_, r) =>
      [...Array(6)].map((_, c) => J.reduce((s, col) => s + col[r] * col[c], 0) + (r === c ? lam * lam : 0)),
    );
    const y = solve6(A, e);
    let dq = J.map((col) => col.reduce((s, v, r) => s + v * y[r], 0));
    const mx = Math.max(...dq.map(Math.abs));
    if (mx > 0.25) dq = dq.map((v) => (v * 0.25) / mx);
    q = q.map((a, i) => (i < 7 ? clamp(a + dq[i], LIM[i][0], LIM[i][1]) : a));
    E = errOf(q, T);
    const sc_ = E.pos + 0.05 * E.ang;
    if (sc_ < best - 1e-6) {
      best = sc_;
      stall = 0;
    } else if (++stall > 15) break;
  }
  return { q, pos: E.pos, ang: E.ang, ok: E.pos < POS_TOL && E.ang < ANG_TOL };
}
let rng = 1;
const rand = () => (rng = (rng * 16807) % 2147483647) / 2147483647;
const SEEDS = (() => {
  rng = 1;
  const out = [];
  for (let k = 0; k < 8; k++) out.push(LIM.slice(0, 7).map(([lo, hi]) => (lo + (hi - lo) * rand()) * 0.6));
  return out;
})();
// a grip plan can take hundreds of solves (most of a second on a slow computer): the planner is a generator that yields after each solve,
// so the checks nobody waits for run a few ms per frame (see stepJob) and the picture keeps moving; run() does one in a go
const run = (g) => {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
};
const ik = (T, seed) => run(ikG(T, seed));
function* ikG(T, seed) {
  // like the arm's solver: caller's seed, home, ready-down, fixed restarts; prefer a comfortable margin from limits, then closeness to the seed
  const res = [];
  for (const s of [seed.slice(0, 7), [0, 0, 0, 0, 0, 0, 0], READY_DOWN, ...SEEDS]) {
    res.push(ikFrom(T, [...s, seed[7]]));
    yield;
  }
  const margin = (a) => Math.min(...a.slice(0, 7).map((v, i) => Math.min(v - LIM[i][0], LIM[i][1] - v))),
    dist = (a) => Math.hypot(...a.slice(0, 7).map((v, i) => v - seed[i]));
  const ok = res.filter((r) => r.ok).sort((a, b) => Math.min(margin(b.q), 0.2618) - Math.min(margin(a.q), 0.2618) || dist(a.q) - dist(b.q));
  return ok[0] || res.sort((a, b) => a.pos + 0.05 * a.ang - (b.pos + 0.05 * b.ang))[0];
}
const gripT = (x, y, z, yaw) =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 2, 0, yaw, "ZYX")).setPosition(x, y, z);
const wrap = (a) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
const wristYaw = (q) => {
  const e = fkTcp(q).elements;
  return Math.atan2(e[1], e[0]);
};
const L = new STLLoader(),
  body = std("#26282c", { roughness: 0.55, metalness: 0.1 }),
  motorM = std("#0e0f11", { roughness: 0.4, metalness: 0.2 });
const parts = await Promise.all(
  CH.visuals.map(async (v) => {
    let g;
    for (let k = 0; ; k++) {
      try {
        g = await L.loadAsync("assets/" + v.mesh);
        break;
      } catch (e) {
        if (k >= 4) throw e;
        await new Promise((r) => setTimeout(r, 300 * (k + 1)));
      }
    }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, v.mesh.startsWith("ST3215") ? motorM : body);
    m.scale.setScalar(0.001);
    m.castShadow = true;
    const G = new THREE.Group();
    G.matrixAutoUpdate = false;
    G.add(m);
    sc.add(G);
    return { G, link: v.link, V: originM(v.xyz, v.rpy) };
  }),
);
// ---------------- the tools you can ask for (where they lie, arm frame; long axis = local x) ----------------
const blk = std("#141518", { roughness: 0.45 }),
  band = std("#c9ced4", { metalness: 0.9, roughness: 0.25 });
const BUILD = {
  screwdriver: () => {
    const g = new THREE.Group();
    const c = (r, len, m, x) => {
      const o = new THREE.Mesh(rod(len, r, m, 24), m);
      o.position.set(x, 0, 0.007);
      o.castShadow = true;
      g.add(o);
    };
    c(0.007, 0.09, blk, -0.03);
    [-0.07, -0.05, -0.01, 0.012].forEach((x) => c(0.0072, 0.004, band, x));
    c(0.0016, 0.06, band, 0.045);
    return g;
  },
  cutter: () => {
    const g = new THREE.Group(),
      red = std("#d8323f", { roughness: 0.5 }),
      steel = std("#9aa0a6", { metalness: 0.85, roughness: 0.3 }),
      s = new THREE.Group();
    s.scale.setScalar(0.001);
    g.add(s);
    [-1, 1].forEach((k) => put(rod(78, 6.5, red), red, -38, k * 11, 7, -k * 0.13, s));
    put(new THREE.BoxGeometry(30, 15, 9), steel, 14, 0, 6, 0, s);
    put(new THREE.ConeGeometry(7, 18, 4).rotateZ(-Math.PI / 2), steel, 36, 0, 6, 0, s);
    return g;
  },
  eraser: () => {
    const g = new THREE.Group(),
      s = new THREE.Group();
    s.scale.setScalar(0.001);
    g.add(s);
    put(new THREE.BoxGeometry(42, 19, 12), std("#1fa36a"), 0, 0, 6, 0, s);
    put(new THREE.BoxGeometry(20, 20, 12.6), std("#f2f2f2"), 5, 0, 6.3, 0, s);
    return g;
  },
  clay: () => {
    const g = new THREE.Group(),
      b = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 28, 20), std("#4caf50", { roughness: 0.95 }));
    b.scale.z = 0.98;
    b.position.z = 0.0145;
    b.castShadow = true;
    g.add(b);
    return g;
  },
  pencil: () => {
    const g = new THREE.Group(),
      s = new THREE.Group();
    s.scale.setScalar(0.001);
    g.add(s);
    put(rod(150, 3.6, null, 6), std("#2f6fd6"), 0, 0, 3.6, 0, s);
    put(new THREE.ConeGeometry(3.6, 16, 6).rotateZ(-Math.PI / 2), std("#e2b07a"), 83, 0, 3.6, 0, s);
    put(rod(10, 3.7), std("#f08a2b"), -80, 0, 3.6, 0, s);
    return g;
  },
  forceps: () => {
    const g = new THREE.Group(),
      s = new THREE.Group(),
      steel = std("#b9bec4", { metalness: 0.9, roughness: 0.25 });
    s.scale.setScalar(0.001);
    g.add(s);
    [-1, 1].forEach((k) => put(new THREE.BoxGeometry(115, 4, 2.5), steel, 0, k * 4, 3.25, k * 0.06, s));
    put(new THREE.BoxGeometry(10, 6, 3), steel, -56, 0, 3.5, 0, s);
    return g;
  },
  hexkey: () => {
    const g = new THREE.Group(),
      s = new THREE.Group(),
      m = std("#2b2d31", { metalness: 0.7, roughness: 0.35 });
    s.scale.setScalar(0.001);
    g.add(s); // a 4 mm L-shaped hex key
    put(rod(92, 2.3, m, 6), m, -8, 0, 2.3, 0, s);
    put(new THREE.CylinderGeometry(2.3, 2.3, 30, 6), m, 37, 13, 2.3, 0, s);
    return g;
  },
  spanner: () => {
    const g = new THREE.Group(),
      s = new THREE.Group(),
      m = std("#c3c8ce", { metalness: 0.9, roughness: 0.25 });
    s.scale.setScalar(0.001);
    g.add(s); // a 10 mm combination spanner
    put(new THREE.BoxGeometry(100, 11, 4), m, 0, 0, 2, 0, s);
    put(new THREE.CylinderGeometry(12, 12, 4.4, 24).rotateX(Math.PI / 2), m, -58, 0, 2.2, 0, s);
    put(new THREE.BoxGeometry(9, 26, 4.4), m, 54, 0, 2.2, 0, s);
    [-1, 1].forEach((k) => put(new THREE.BoxGeometry(14, 7, 4.4), m, 64, k * 9.5, 2.2, 0, s));
    return g;
  },
  knife: () => {
    const g = new THREE.Group(),
      s = new THREE.Group();
    s.scale.setScalar(0.001);
    g.add(s); // a utility knife, blade retracted
    put(new THREE.BoxGeometry(128, 18, 13), std("#f2b705", { roughness: 0.5 }), 0, 0, 6.5, 0, s);
    put(new THREE.BoxGeometry(70, 18.6, 7), std("#2a2c30", { roughness: 0.8 }), -20, 0, 6.5, 0, s);
    put(new THREE.BoxGeometry(8, 3, 5), std("#c3c8ce", { metalness: 0.9, roughness: 0.25 }), 67, 0, 7, 0, s);
    return g;
  },
  probe: () => {
    const g = new THREE.Group(),
      s = new THREE.Group();
    s.scale.setScalar(0.001);
    g.add(s); // a multimeter test probe
    const red = std("#d0312d", { roughness: 0.45 });
    put(rod(105, 4.5, red, 20), red, -5, 0, 6.5, 0, s);
    put(rod(5, 6.5, red, 20), red, 20, 0, 6.5, 0, s);
    put(rod(22, 0.9, null, 8), std("#c3c8ce", { metalness: 0.9, roughness: 0.25 }), 58, 0, 6.5, 0, s);
    put(rod(24, 2.2, null, 10), std("#141518"), -69, 0, 6.5, 0, s);
    return g;
  },
};
const COL = {
  screwdriver: "#e5484d",
  cutter: "#3e8ef7",
  eraser: "#30a46c",
  clay: "#8bc34a",
  pencil: "#f5a524",
  forceps: "#8e7cf0",
  hexkey: "#5b6270",
  spanner: "#12a4b8",
  knife: "#e8a400",
  probe: "#c2185b",
};
const matToArm = (x, y, yawDeg) => {
  const c = Math.cos(BASE.yaw),
    s = Math.sin(BASE.yaw),
    dx = x - BASE.x,
    dy = y - BASE.y;
  return [(c * dx + s * dy) / 1000, (-s * dx + c * dy) / 1000, (yawDeg * Math.PI) / 180 - BASE.yaw];
};
// the pencil and the forceps were on the real mat too (out of reach there). They are thinner than the arm's 8 mm grip floor (the jaw tips sit at the grip point),
// so here they are gripped 3 mm under their top, 1 mm clear of the mat; the jaws close on the width as for the others
const MORE = [
  { name: "pencil", label: "Pencil", mat: [18, 150, 88], top: 0.0072, width: 7 },
  { name: "forceps", label: "Forceps", mat: [95, 372, 18], top: 0.0045, width: 12 },
  { name: "hexkey", label: "Hex key", mat: [120, 60, 30], top: 0.0046, width: 4.6 },
  { name: "spanner", label: "Spanner", mat: [300, 120, 150], top: 0.0044, width: 11 },
  { name: "knife", label: "Utility knife", mat: [330, 200, 75], top: 0.013, width: 18.6 },
  { name: "probe", label: "Multimeter probe", mat: [220, 60, 120], top: 0.013, width: 9 },
].map((P) => {
  const [x, y, a] = matToArm(...P.mat);
  return { ...P, xy: [x, y], axis: a, gz: Math.max(0.003, P.top - 0.003), shut: (50.7 - P.width) / 23.05 };
});
// ---------------- physics (cannon-es): the tools are rigid bodies on the table; the arm, a held or dragged tool and the hand on the mat push them ----------------
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, -9.81), allowSleep: true });
world.solver.iterations = 25;
world.solver.tolerance = 1e-5;
Object.assign(world.defaultContactMaterial, {
  friction: 0.5,
  restitution: 0,
  contactEquationStiffness: 3e6,
  contactEquationRelaxation: 4,
  frictionEquationStiffness: 3e6,
}); // soft, dead contacts: small tools don't pop off each other
world.addBody(new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() })); // the table top, z = 0
{
  // the mat's edges are walls (invisible, 30 cm high) so nothing leaves the mat; the arm, a held or dragged tool and the hand pass through them
  const W = new CANNON.Body({ type: CANNON.Body.STATIC }),
    mq = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 0, 1), mat.rotation.z);
  mat.updateMatrixWorld(true);
  [
    [276, -60, 680, 20],
    [153, 460, 434, 20],
    [600, 460, 32, 20],
    [-64, 200, 20, 540],
    [616, 200, 20, 540],
  ].forEach(([x, y, w, d]) => {
    // mat mm: the mat runs -54..606 by -50..450
    const c = mat.localToWorld(new THREE.Vector3(x, y, 150));
    W.addShape(new CANNON.Box(new CANNON.Vec3(w / 2000, d / 2000, 0.15)), new CANNON.Vec3(c.x, c.y, c.z), mq);
  });
  world.addBody(W);
}
// the tidy box: an open tray beside the arm's base along the mat's edge, so the mat stays free to work on. The mat's wall has a gap where the box stands.
const BOX = { a: Math.PI / 2, x: 0.001, y: 0.17, L: 0.19, W: 0.07, H: 0.035, t: 0.004 }; // square with the mat's edge, right beside the base, just off the mat (the mat ends at x .041): the arm reaches its inner half (the base turns only ±89°), which is where it puts things
const boxUV = (x, y) => {
  const dx = x - BOX.x,
    dy = y - BOX.y,
    c = Math.cos(BOX.a),
    s_ = Math.sin(BOX.a);
  return [c * dx + s_ * dy, -s_ * dx + c * dy];
};
const inBox = (it) => {
  const [u, v] = boxUV(it.x, it.y);
  return it.state === "mat" && Math.abs(u) < BOX.L / 2 + 0.005 && Math.abs(v) < BOX.W / 2 + 0.005;
};
{
  const g = new THREE.Group(),
    m = new THREE.MeshStandardMaterial({ color: "#b98a55", roughness: 0.85 }),
    B = new CANNON.Body({ type: CANNON.Body.STATIC }),
    q_ = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 0, 1), BOX.a);
  const L = BOX.L + 2 * BOX.t,
    W = BOX.W + 2 * BOX.t;
  [
    [0, 0, 0.0015, L, W, 0.003],
    [0, (W - BOX.t) / 2, BOX.H / 2, L, BOX.t, BOX.H],
    [0, -(W - BOX.t) / 2, BOX.H / 2, L, BOX.t, BOX.H],
    [(L - BOX.t) / 2, 0, BOX.H / 2, BOX.t, W, BOX.H],
    [-(L - BOX.t) / 2, 0, BOX.H / 2, BOX.t, W, BOX.H],
  ].forEach(([u, v, z, a, b, h]) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(a, b, h), m);
    o.position.set(u, v, z);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
    B.addShape(
      new CANNON.Box(new CANNON.Vec3(a / 2, b / 2, h / 2)),
      new CANNON.Vec3(BOX.x + Math.cos(BOX.a) * u - Math.sin(BOX.a) * v, BOX.y + Math.sin(BOX.a) * u + Math.cos(BOX.a) * v, z),
      q_,
    );
  });
  g.position.set(BOX.x, BOX.y, 0);
  g.rotation.z = BOX.a;
  sc.add(g);
  world.addBody(B);
}
// the hand-over tray: an open tray beside the mat (fully off it, past its near edge), where the hand comes in. On its way out the hand slides the tool into it;
// tools stay there (asleep, out of the physics) until someone drags one back onto the mat, or Scramble puts them all back (Tidy leaves them: the arm can't reach the tray).
const TR = { x: 0.2, y: -0.445, L: 0.3, W: 0.12, H: 0.028, t: 0.004 },
  inTray = [];
{
  const g = new THREE.Group(),
    m = new THREE.MeshStandardMaterial({ color: "#5d6873", roughness: 0.8 });
  const L = TR.L + 2 * TR.t,
    W = TR.W + 2 * TR.t;
  [
    [0, 0, 0.0015, L, W, 0.003],
    [0, (W - TR.t) / 2, TR.H / 2, L, TR.t, TR.H],
    [0, -(W - TR.t) / 2, TR.H / 2, L, TR.t, TR.H],
    [(L - TR.t) / 2, 0, TR.H / 2, TR.t, W, TR.H],
    [-(L - TR.t) / 2, 0, TR.H / 2, TR.t, W, TR.H],
  ].forEach(([x, y, z, a, b, h]) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(a, b, h), m);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  });
  g.position.set(TR.x, TR.y, 0);
  sc.add(g);
}
// where the next tool lies in the tray: along the tray, side by side across it, a second layer on top once a row is full
function traySpot(bb) {
  const w = bb.max.y - bb.min.y,
    h = bb.max.z - bb.min.z;
  let y = TR.y - TR.W / 2 + 0.004,
    z = 0.003;
  for (const t of inTray) {
    const b = new THREE.Box3().setFromObject(t.o);
    if (b.min.z > z + 0.002) continue;
    y = Math.max(y, b.max.y + 0.004);
  }
  if (y + w > TR.y + TR.W / 2 - 0.002) {
    y = TR.y - TR.W / 2 + 0.004;
    z = Math.max(0.003, ...inTray.map((t) => new THREE.Box3().setFromObject(t.o).max.z)) + 0.001;
  }
  return new THREE.Vector3(TR.x, y + w / 2, z + h / 2);
}
function emptyTray() {
  inTray.splice(0).forEach((it) => putBack(it));
}
const MAXV = 0.5,
  MAXW = 12; // speed caps for loose tools (m/s, rad/s): a hard shove slides or tips them, never launches them
world.addEventListener("postStep", () => {
  for (const it of items) {
    const b = it.body;
    if (b.type !== CANNON.Body.DYNAMIC) continue;
    const v = b.velocity.length();
    if (v > MAXV) b.velocity.scale(MAXV / v, b.velocity);
    const w = b.angularVelocity.length();
    if (w > MAXW) b.angularVelocity.scale(MAXW / w, b.angularVelocity);
  }
});
// weight: each part's volume times its material (steel or plastic, rubber, clay); the body turns about the real centre of mass, so a screwdriver lands handle-first
const DENS = (m) => (m.metalness >= 0.5 ? 7800 : 1150),
  FILL = 0.7; // kg/m³; FILL: the parts are rounder than their boxes
const v3 = (v) => new CANNON.Vec3(v.x, v.y, v.z),
  qu = (q) => new CANNON.Quaternion(q.x, q.y, q.z, q.w),
  ONE = new THREE.Vector3(1, 1, 1);
function surface(m, out) {
  // points over a mesh's faces (every ~3 mm), in its parent's frame: long flat faces have no vertices in their middle
  const g = m.geometry,
    P = g.attributes.position,
    I = g.index,
    n = I ? I.count : P.count,
    A = new THREE.Vector3(),
    B = new THREE.Vector3(),
    C = new THREE.Vector3(),
    V = (k, v) => v.fromBufferAttribute(P, I ? I.getX(k) : k).applyMatrix4(m.matrixWorld);
  const step = Math.max(1, Math.floor(n / 3 / 4000)) * 3;
  for (let k = 0; k < n; k += step) {
    V(k, A);
    V(k + 1, B);
    V(k + 2, C);
    const e = Math.max(1, Math.min(12, Math.ceil(Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) / 0.003)));
    for (let i = 0; i <= e; i++)
      for (let j = 0; j <= e - i; j++)
        out.push(
          new THREE.Vector3()
            .addScaledVector(A, 1 - (i + j) / e)
            .addScaledVector(B, i / e)
            .addScaledVector(C, j / e),
        );
  }
}
function toolBody(it) {
  const o = it.o,
    b = new CANNON.Body({
      mass: 1,
      allowSleep: true,
      sleepSpeedLimit: 0.12,
      sleepTimeLimit: 0.3,
      linearDamping: 0.02,
      angularDamping: 0.5,
    });
  it.boxes = [];
  it.verts = []; // rubbing on the mat soaks up spin, so a light thin tool (the forceps) does not twitch forever
  o.matrix.identity();
  o.updateMatrixWorld(true);
  const parts_ = [];
  o.traverse((m) => {
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    const gb = m.geometry.boundingBox,
      p = new THREE.Vector3(),
      q = new THREE.Quaternion(),
      s_ = new THREE.Vector3();
    m.matrixWorld.decompose(p, q, s_);
    const half = gb.getSize(new THREE.Vector3()).multiply(s_).multiplyScalar(0.5);
    half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z));
    const clay = it.P.name === "clay",
      vol = clay ? (4 / 3) * Math.PI * half.x ** 3 : 8 * half.x * half.y * half.z * FILL;
    parts_.push({
      ctr: gb.getCenter(new THREE.Vector3()).applyMatrix4(m.matrixWorld),
      half,
      q,
      clay,
      kg: vol * (clay ? 1800 : DENS(m.material)),
    });
    if (!clay) it.boxes.push(gb.clone().applyMatrix4(m.matrixWorld));
    surface(m, it.verts);
  }); // the real shape, in the tool's frame: what the fingers close on
  const kg = parts_.reduce((s_, p) => s_ + p.kg, 0);
  it.c = parts_.reduce((c, p) => c.addScaledVector(p.ctr, p.kg / kg), new THREE.Vector3()); // centre of mass = the body's origin
  parts_.forEach((p) => {
    const at = v3(p.ctr.clone().sub(it.c));
    p.clay ? b.addShape(new CANNON.Sphere(p.half.x), at) : b.addShape(new CANNON.Box(v3(p.half)), at, qu(p.q));
  });
  b.mass = kg;
  b.updateMassProperties();
  it.kg = kg;
  if (it.P.name === "clay") {
    b.linearDamping = 0.3;
    b.angularDamping = 0.9;
  } // soft clay: it hardly rolls
  if (["pencil", "probe", "hexkey"].includes(it.P.name)) b.angularDamping = 0.9; // round or hexagonal: soak up the roll, or they twitch on the mat
  return b;
}
const items = [...ROBOT.picks.filter((P) => P.name !== "balm"), ...MORE].map((P) => {
  const o = BUILD[P.name]();
  o.matrixAutoUpdate = false;
  sc.add(o);
  o.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(o); // footprint and height in the tool's own frame
  const it = {
    P,
    o,
    state: "mat",
    spawn: 1,
    z: 0,
    lb: { x0: bb.min.x, x1: bb.max.x, y0: bb.min.y, y1: bb.max.y, h: bb.max.z },
    c: bb.getCenter(new THREE.Vector3()),
  };
  it.body = toolBody(it);
  world.addBody(it.body);
  place(it, P.xy[0], P.xy[1], P.axis, 0);
  return it;
});
function place(it, x, y, yaw, z = it.z) {
  // put the tool there, lying flat (z = its underside): its body jumps there, at rest
  Object.assign(it, { x, y, yaw, z, plan: undefined });
  it.o.matrix.makeRotationZ(yaw).setPosition(x, y, z);
  it.home = it.o.matrix.clone();
  const p = it.c.clone().applyMatrix4(it.o.matrix),
    b = it.body;
  b.position.set(p.x, p.y, p.z);
  b.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 0, 1), yaw);
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.wakeUp();
}
const GC = new THREE.Vector3();
const ROUND = new Set(["screwdriver", "pencil", "probe"]);
function lowestZ(it) {
  const M = toolM(it);
  let lo = Infinity;
  for (const b of it.boxes)
    for (let k = 0; k < 8; k++)
      lo = Math.min(lo, GC.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(M).z);
  return lo;
} // the lowest corner of its collision boxes
function floorGuard(it) {
  // nothing sinks into the mat: the arm's boxes can't move out of the way, so they can press a tool down through it; lift it back onto the top
  if (
    it.state !== "mat" ||
    it.frozen ||
    it === drag?.it ||
    it.body.type !== CANNON.Body.DYNAMIC ||
    !it.body.world ||
    it.body.sleepState === CANNON.Body.SLEEPING
  )
    return; // only a real sink (1.5 mm), never nudging a resting tool
  const M = toolM(it);
  let lo = Infinity;
  if (!it.boxes.length)
    lo = it.body.position.z - it.lb.h / 2; // the clay ball
  else
    for (const b of it.boxes)
      for (let k = 0; k < 8; k++)
        lo = Math.min(lo, GC.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).applyMatrix4(M).z);
  if (lo < -0.0015) {
    it.body.position.z -= lo;
    if (it.body.velocity.z < 0) it.body.velocity.z = 0;
  }
}
// a tool lying still can jitter on its boxes (the solver: spins of up to ~2 rad/s that move it under 0.1 mm), so the speed test never lets it sleep,
// and the page keeps simulating and redrawing a still picture. Still to the eye for half a second (0.5 mm, ~0.5°): asleep. Anything that touches it wakes it as before
function restCheck(it) {
  const b = it.body;
  if (it.state !== "mat" || it === drag?.it || b.type !== CANNON.Body.DYNAMIC || !b.world || b.sleepState === CANNON.Body.SLEEPING) return (it.rest = null);
  const r = it.rest;
  if (!r || b.position.distanceTo(r.p) > 0.0005 || Math.abs(b.quaternion.x * r.q.x + b.quaternion.y * r.q.y + b.quaternion.z * r.q.z + b.quaternion.w * r.q.w) < 0.99999) {
    it.rest = { p: b.position.clone(), q: b.quaternion.clone(), t: world.time };
    return;
  }
  if (world.time - r.t > 0.5) {
    b.position.copy(r.p); // back to where it settled, so its picture is exactly the one it rests in
    b.quaternion.copy(r.q);
    b.velocity.setZero();
    b.angularVelocity.setZero();
    b.sleep();
    it.rest = null;
  }
}
const toolM = (it) => {
  const b = it.body;
  return new THREE.Matrix4()
    .compose(
      new THREE.Vector3(b.position.x, b.position.y, b.position.z),
      new THREE.Quaternion(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w),
      ONE,
    )
    .multiply(new THREE.Matrix4().makeTranslation(-it.c.x, -it.c.y, -it.c.z));
};
const bodyM = (it, M) => M.clone().multiply(new THREE.Matrix4().makeTranslation(it.c.x, it.c.y, it.c.z)); // the body's pose for a tool pose
function setKind(it, kinematic) {
  const b = it.body;
  b.type = kinematic ? CANNON.Body.KINEMATIC : CANNON.Body.DYNAMIC;
  b.allowSleep = !kinematic;
  b.collisionFilterMask = kinematic ? ~1 : -1; // held: it pushes the other tools, no pointless tests against the floor and walls
  b.velocity.setZero();
  b.angularVelocity.setZero();
  b.updateMassProperties();
  b.wakeUp();
}
const KP = new THREE.Vector3(),
  KQ = new THREE.Quaternion(),
  KS = new THREE.Vector3(),
  CQ = new THREE.Quaternion();
function drive(b, M, dt, vmax = Infinity) {
  // a kinematic body follows a pose by velocity, so that it pushes what it meets (no teleporting through things)
  M.decompose(KP, KQ, KS);
  if (!b.ready) {
    b.position.set(KP.x, KP.y, KP.z);
    b.quaternion.set(KQ.x, KQ.y, KQ.z, KQ.w);
    b.ready = true;
  }
  b.velocity.set((KP.x - b.position.x) / dt, (KP.y - b.position.y) / dt, (KP.z - b.position.z) / dt);
  const v = b.velocity.length();
  if (v > vmax) b.velocity.scale(vmax / v, b.velocity);
  const d = KQ.clone().multiply(CQ.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).invert());
  if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
  const sn = Math.sqrt(Math.max(0, 1 - d.w * d.w)),
    ang = 2 * Math.acos(clamp(d.w, -1, 1));
  if (sn < 1e-6) b.angularVelocity.setZero();
  else b.angularVelocity.set(((d.x / sn) * ang) / dt, ((d.y / sn) * ang) / dt, ((d.z / sn) * ang) / dt);
}
// footprints (for dropping a dragged tool onto others, and for finding a free spot)
function rect(it) {
  const c = Math.cos(it.yaw),
    s = Math.sin(it.yaw),
    L = it.lb,
    cx = (L.x0 + L.x1) / 2,
    cy = (L.y0 + L.y1) / 2;
  return {
    c: [it.x + c * cx - s * cy, it.y + s * cx + c * cy],
    ax: [
      [c, s],
      [-s, c],
    ],
    he: [(L.x1 - L.x0) / 2 - 0.001, (L.y1 - L.y0) / 2 - 0.001],
  };
}
function overlap(A, B, pad = 0) {
  const a = rect(A),
    b = rect(B),
    d = [b.c[0] - a.c[0], b.c[1] - a.c[1]]; // two rectangles on the mat (separating axes)
  for (const u of [...a.ax, ...b.ax]) {
    const r = (R) => R.he[0] * Math.abs(R.ax[0][0] * u[0] + R.ax[0][1] * u[1]) + R.he[1] * Math.abs(R.ax[1][0] * u[0] + R.ax[1][1] * u[1]);
    if (Math.abs(d[0] * u[0] + d[1] * u[1]) > r(a) + r(b) + pad) return false;
  }
  return true;
}
const restZ = (it, under) => under.filter((o) => o !== it && overlap(it, o)).reduce((m, o) => Math.max(m, o.z + o.lb.h), 0);
// ---------------- cameras where the real ones sat, and their mounts ----------------
const V3 = (a) => new THREE.Vector3(...a),
  alu = std("#a9aeb4", { metalness: 0.8, roughness: 0.35 }),
  glass = std("#0b0d12", { roughness: 0.1, metalness: 0.3 });
const lens = (r, x, y, p) => {
  const l = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.004, 20).rotateX(Math.PI / 2), glass);
  l.position.set(x, y, -0.002);
  p.add(l);
};
function camBody(kind) {
  const g = new THREE.Group();
  let b;
  if (kind === "realsense") {
    b = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.025, 0.025), std("#3a3d42", { metalness: 0.5, roughness: 0.35 }));
    b.position.z = 0.0125;
    g.add(b);
    [-0.035, -0.015, 0.015, 0.035].forEach((x, i) => lens(i === 1 ? 0.0045 : 0.0035, x, 0, g));
  }
  if (kind === "webcam") {
    b = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.028), std("#1b1c1f"));
    b.position.z = 0.014;
    g.add(b);
    lens(0.008, 0, 0, g);
  }
  if (kind === "thermal") {
    b = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.012), std("#1d5e3b", { roughness: 0.7 }));
    b.position.z = 0.006;
    g.add(b);
    lens(0.005, 0, 0, g);
  }
  if (kind === "gripcam") {
    b = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.026, 0.014), std("#202226"));
    b.position.z = 0.007;
    g.add(b);
    lens(0.005, 0, 0, g);
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.07, 0.004), std("#2a2c30"));
    br.position.set(0, -0.04, 0.016);
    br.rotation.x = -0.35;
    g.add(br);
  }
  g.traverse((o) => {
    if (o.isMesh) o.userData.heat = 0.14;
  });
  return g;
}
const camMatrix = (pos, at, up) => new THREE.Matrix4().lookAt(pos, at, up).setPosition(pos);
const placed = (obj, M) => {
  obj.matrixAutoUpdate = false;
  obj.matrix.copy(M);
  sc.add(obj);
  return obj;
};
const pole = (a, b, rr = 0.008, m = alu) => {
  const d = b.clone().sub(a),
    o = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, d.length(), 16), m);
  o.position.copy(a).add(b).multiplyScalar(0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  sc.add(o);
  return o;
};
const OV = camMatrix(V3(C.overhead.pos), V3(C.overhead.at), V3(C.overhead.up).normalize()),
  SD = camMatrix(V3(C.side.pos), V3(C.side.at), V3(C.side.up).normalize());
const bodies = {
  overhead: placed(camBody("realsense"), OV),
  side: placed(camBody("webcam"), SD),
  thermal: placed(camBody("thermal"), SD.clone().multiply(new THREE.Matrix4().makeTranslation(0.065, 0, 0))),
  gripper: placed(camBody("gripcam"), new THREE.Matrix4()),
};
{
  const cpos = V3(C.overhead.pos),
    back = cpos.clone().add(new THREE.Vector3(0.02, 0.2, 0)),
    base = back.clone().setZ(0),
    blackM = std("#1b1c1f", { roughness: 0.45 }),
    silver = std("#b8bdc3", { metalness: 0.85, roughness: 0.3 });
  const box = (w, d, h, m, p) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), m);
    o.position.copy(p);
    sc.add(o);
  };
  const ball = (rr, m, p) => {
    const o = new THREE.Mesh(new THREE.SphereGeometry(rr, 20, 14), m);
    o.position.copy(p);
    sc.add(o);
  };
  box(0.05, 0.04, 0.06, blackM, base.clone().setZ(0.03));
  const P0 = back.clone().setZ(0.44);
  pole(base, P0.clone().setZ(0.47), 0.008, silver);
  box(0.045, 0.04, 0.04, blackM, P0);
  const B0 = P0.clone().add(new THREE.Vector3(0, -0.03, 0)),
    B1 = cpos.clone().add(new THREE.Vector3(0, 0, 0.03)),
    E = B0.clone()
      .lerp(B1, 0.5)
      .add(new THREE.Vector3(0, 0.02, 0.12));
  ball(0.012, silver, B0);
  ball(0.012, silver, B1);
  pole(B0, E, 0.011, blackM);
  pole(E, B1, 0.011, blackM);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 24), blackM);
  knob.position.copy(E);
  knob.rotation.x = Math.PI / 2;
  sc.add(knob);
  pole(B1, cpos.clone().add(new THREE.Vector3(0, 0, 0.015)), 0.005, silver);
}
{
  const spos = V3(C.side.pos),
    foot = spos
      .clone()
      .setZ(0)
      .add(new THREE.Vector3(0.02, 0.032, 0));
  pole(foot, spos.clone().add(new THREE.Vector3(0.02, 0.032, -0.022)), 0.007);
  pole(spos.clone().add(new THREE.Vector3(0.012, -0.03, -0.022)), spos.clone().add(new THREE.Vector3(0.012, 0.09, -0.022)), 0.005);
  [0, 2.1, 4.2].forEach((a) =>
    pole(foot.clone().setZ(0.12), foot.clone().add(new THREE.Vector3(0.11 * Math.cos(a), 0.11 * Math.sin(a), 0)), 0.004),
  );
}
const GRIPCAM_LOCAL = camMatrix(new THREE.Vector3(0, -0.06, -0.075), new THREE.Vector3(0, 0.1, -0.03), new THREE.Vector3(0, 0, -1));
const vcam = (vfov) => {
  const c = new THREE.PerspectiveCamera(vfov, 4 / 3, 0.008, 4);
  c.matrixAutoUpdate = false;
  return c;
};
const cams = { overhead: vcam(C.overhead.vfov), gripper: vcam(78), side: vcam(C.side.vfov), thermal: vcam(C.side.vfov) };
cams.overhead.matrix.copy(OV);
cams.side.matrix.copy(SD);
cams.thermal.matrix.copy(SD);
{
  // the thermal camera sits beside the webcam on the same mount; on the real rig it was aligned to it by a hand-wave test (vision/calib_thermal.json):
  // an affine map from thermal pixel (col 0-31, row 0-23) to webcam pixel (640x480). Its view here is exactly that: the webcam's projection, then the map's inverse
  // (it sees more than the webcam sideways and is rolled about 5°; the mount is upside down, and like the real dashboard the picture is flipped upright)
  const A = new THREE.Matrix3().set(35.8123, 0.98257, -436.952, -3.5463, -16.8342, 484.924, 0, 0, 1),
    toPx = new THREE.Matrix3().set(320, 0, 320, 0, -240, 240, 0, 0, 1), // webcam NDC -> pixel
    toNdc = new THREE.Matrix3().set(1 / 16, 0, 0.5 / 16 - 1, 0, -1 / 12, 1 - 0.5 / 12, 0, 0, 1), // thermal pixel centre -> NDC, row 0 at the top of the render, which the palette pass shows at the bottom
    n = toNdc.multiply(A.invert()).multiply(toPx).elements; // column-major
  cams.thermal.projectionMatrix
    .set(n[0], n[3], 0, n[6], n[1], n[4], 0, n[7], 0, 0, 1, 0, 0, 0, 0, 1)
    .multiply(cams.side.projectionMatrix);
  cams.thermal.projectionMatrixInverse.copy(cams.thermal.projectionMatrix).invert();
}
Object.values(cams).forEach((c) => c.updateMatrixWorld(true));
// thermal: everything as heat, 32x24, through a palette
const heatRT = new THREE.WebGLRenderTarget(32, 24, { magFilter: THREE.NearestFilter, minFilter: THREE.NearestFilter }),
  heatMats = new Map();
const heatOf = (o) => o.userData.heat ?? (o.material === motorM ? 0.32 : 0.12);
const quadScene = new THREE.Scene(),
  quadCam = new THREE.Camera();
quadScene.add(
  new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { tex: { value: heatRT.texture } },
      toneMapped: false,
      depthTest: false,
      vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }",
      fragmentShader: `uniform sampler2D tex; varying vec2 v; float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 pal(float t){ vec3 c0=vec3(.16,.12,.62),c1=vec3(.36,.30,.95),c2=vec3(.85,.23,.84),c3=vec3(1.,.24,.31),c4=vec3(1.,.55,.23),c5=vec3(1.,.95,.63);
    return t<.25?mix(c0,c1,t/.25):t<.5?mix(c1,c2,(t-.25)/.25):t<.7?mix(c2,c3,(t-.5)/.2):t<.85?mix(c3,c4,(t-.7)/.15):mix(c4,c5,(t-.85)/.15); }
  void main(){ vec2 px = floor(vec2(v.x, 1. - v.y) * vec2(32., 24.)); float t = texture2D(tex, (px + .5) / vec2(32., 24.)).r + (h(px) - .5) * .05; gl_FragColor = vec4(pal(clamp(t, 0., 1.)), 1.); }`,
    }),
  ),
);
const COOL = new THREE.Color(0.1, 0.1, 0.1); // the cold background, as heat
function renderThermal() {
  const swaps = [];
  sc.traverse((o) => {
    if (o.isMesh && o.visible) {
      const k = heatOf(o);
      if (!heatMats.has(k)) heatMats.set(k, new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k) }));
      swaps.push([o, o.material]);
      o.material = heatMats.get(k);
    }
  });
  const bg = sc.background,
    fog = sc.fog;
  sc.background = COOL;
  sc.fog = null;
  r.setRenderTarget(heatRT);
  r.render(sc, cams.thermal);
  r.setRenderTarget(null);
  swaps.forEach(([o, m]) => (o.material = m));
  sc.background = bg;
  sc.fog = fog;
}
// ---------------- people: the hand that takes the tool, and one that reaches onto the mat ----------------
const skin = std("#d6a082", { roughness: 0.7 }),
  sleeve = std("#3c4656", { roughness: 0.9 });
function makeHand() {
  // a simple hand, palm up (+z), fingers along +y, the thumb on the +x side, about 19 cm long: a rounded palm, one straight capsule per finger
  // (no joints, so no seams or overlaps to flicker when it passes near things), a thumb capsule and the forearm. Few parts, none crossing another's surface much.
  const h = new THREE.Group();
  sc.add(h);
  h.visible = false;
  const p = (geo, m, x, y, z, rx = 0, rz = 0, parent = h) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, 0, rz);
    o.castShadow = true;
    o.receiveShadow = false; // no self-shadow speckle on the small round parts
    o.userData.heat = m === sleeve ? 0.55 : 0.92;
    parent.add(o);
    return o;
  };
  // the palm: a rounded trapezoid, 22 mm thick, narrower at the heel
  const o = new THREE.Shape();
  o.moveTo(-0.03, -0.05);
  o.lineTo(0.03, -0.05);
  o.quadraticCurveTo(0.042, -0.048, 0.042, -0.03);
  o.lineTo(0.041, 0.032);
  o.quadraticCurveTo(0.0, 0.05, -0.039, 0.03);
  o.lineTo(-0.036, -0.03);
  o.quadraticCurveTo(-0.035, -0.048, -0.03, -0.05);
  const palm = new THREE.ExtrudeGeometry(o, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 3, curveSegments: 8 });
  palm.translate(0, 0, -0.006);
  p(palm, skin, 0, 0, 0);
  // fingers: [base x, base y, fan angle, length, radius]: little, ring, middle, index. Each starts inside the palm's front edge and points out, slightly up
  [
    [-0.028, 0.026, 0.12, 0.07, 0.0076],
    [-0.0095, 0.033, 0.04, 0.082, 0.0085],
    [0.0095, 0.035, -0.02, 0.088, 0.0088],
    [0.028, 0.03, -0.09, 0.08, 0.0086],
  ].forEach(([x, y, fan, L, r]) => p(new THREE.CapsuleGeometry(r, L - 2 * r, 4, 12).translate(0, L / 2, 0), skin, x, y, 0.002, 0.12, fan));
  // the thumb: one capsule from low on the palm's side, out and forwards
  p(new THREE.CapsuleGeometry(0.0105, 0.05, 4, 12).translate(0, 0.03, 0), skin, 0.03, -0.022, 0.002, 0.1, -0.7);
  // the forearm, rising behind the wrist (as an arm reaching down onto a table does), and the sleeve over it
  const fore = new THREE.Group();
  fore.position.set(0, -0.045, 0.002);
  fore.rotation.x = -0.32;
  h.add(fore);
  p(new THREE.CylinderGeometry(0.027, 0.029, 0.12, 20).scale(1, 1, 0.7), skin, 0, -0.05, 0, 0, 0, fore);
  p(new THREE.CylinderGeometry(0.036, 0.04, 0.24, 20), sleeve, 0, -0.21, -0.002, 0, 0, fore);
  return h;
}
const taker = makeHand(),
  intruder = makeHand(),
  dropper = makeHand(); // brings handed-over tools back to the tray
dropper.rotation.order = "ZYX"; // its yaw, then a roll about its own fingers
// ---------------- poses and the sequencer ----------------
const PO = ROBOT.poses,
  OPEN = ROBOT.open_rad,
  smooth = (k) => k * k * (3 - 2 * k),
  clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let q = PO.rest.slice(),
  qs = q.slice(),
  queue = [],
  seg = null,
  held = null,
  mode = "idle";
const S = { home: false, estop: false, reach: false, handover: false, speed: 1, fails: 0.1 }; // fails: the chance a pick shows a failure (a missed close, or leaning out over a tool lying the wrong way)   // handover: the arm holds a tool out (a hand may come)
const safety = () =>
  S.estop
    ? ["STOP", "E-stop pressed"]
    : (S.reach || S.handMoving) && !S.handover && (seg || queue.length)
      ? ["STOP", S.reach ? "hand in the work zone" : "waiting for the hand to leave"]
      : S.speed <= 0.5
        ? ["SLOW", `${S.speed}× speed`]
        : ["RUN", S.reach ? "hand on the mat (arm idle)" : "all clear"];
const move = (to, dur, opts = {}) => queue.push({ kind: "move", to, dur, ...opts });
const call = (fn) => queue.push({ kind: "call", fn });
const waitFor = (cond, opts = {}) => queue.push({ kind: "wait", cond, ...opts });
const pause = (dur) => queue.push({ kind: "pause", dur });
const withJaw = (a, j) => {
  const b = a.slice();
  b[7] = j;
  return b;
};
const tcpM = () => fk(qs).tcp.clone();
function ui(o) {
  for (const [k, v] of Object.entries(o)) $(k).textContent = v;
  if (o.says && o.says !== lastSays) {
    lastSays = o.says;
    say(o.says);
  }
}
// ---------------- sound: a quiet motor whir that follows how fast the joints turn, and the arm's lines as recorded clips (off until clicked: browsers need a click first) ----------------
let snd = null,
  soundOn = false,
  whir = 0,
  lastSays = "";
function soundInit() {
  const ac = new AudioContext(),
    out = ac.createGain();
  out.gain.value = 0;
  out.connect(ac.destination);
  const len = ac.sampleRate * 2,
    buf = ac.createBuffer(1, len, ac.sampleRate),
    d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < len; i++) {
    b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
    d[i] = b * 4;
  } // soft (brown) noise: the gears
  const n = ac.createBufferSource();
  n.buffer = buf;
  n.loop = true;
  const bp = ac.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 2.5;
  n.connect(bp);
  bp.connect(out);
  n.start();
  const o = ac.createOscillator();
  o.type = "sawtooth";
  const lp = ac.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  const og = ac.createGain();
  og.gain.value = 0.22;
  o.connect(lp);
  lp.connect(og);
  og.connect(out);
  o.start();
  snd = { ac, out, bp, o };
}
function soundFrame() {
  if (!snd) return;
  const t = snd.ac.currentTime,
    k = clamp(whir / 1.2, 0, 1);
  snd.out.gain.setTargetAtTime(soundOn ? 0.05 * Math.sqrt(k) : 0, t, 0.05);
  snd.o.frequency.setTargetAtTime(65 + 150 * k, t, 0.08);
  snd.bp.frequency.setTargetAtTime(240 + 760 * k, t, 0.08);
}
// every line is a recorded clip (assets/voice, named after its words): the browsers' live speech clicked at the end of each line in Firefox
const clips = new Map(); // file name -> its decoded audio
const clipOf = (text) => {
  const name = (/^\W*All tidy, but/.test(text) ? "All tidy, but I couldn't reach everything" : text) // the screen names the tools left over, the voice doesn't
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!clips.has(name))
    clips.set(
      name,
      fetch(`assets/voice/${name}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`no clip: ${name}`))))
        .then((b) => snd.ac.decodeAudioData(b))
        .catch((e) => {
          clips.delete(name); // try again next time
          console.warn(e.message);
        }),
    );
  return clips.get(name);
};
let talking = null, // the clip playing now
  sayN = 0,
  quietAt = 0;
function hush() {
  sayN++; // a clip still loading is dropped too
  if (!talking) return;
  const { src, g } = talking,
    t = snd.ac.currentTime;
  g.gain.setTargetAtTime(0, t, 0.015); // fade out: cutting a sound off mid-wave is a click of its own
  src.stop(t + 0.1);
}
async function say(text) {
  if (!soundOn || drag) return;
  hush();
  const n = sayN,
    buf = await clipOf(text);
  if (!buf || n !== sayN || !soundOn) return;
  const src = snd.ac.createBufferSource(),
    g = snd.ac.createGain(),
    me = { src, g };
  src.buffer = buf;
  src.connect(g);
  g.connect(snd.ac.destination);
  g.gain.setValueAtTime(0, snd.ac.currentTime);
  g.gain.linearRampToValueAtTime(1, snd.ac.currentTime + 0.005); // some clips start mid-sound
  talking = me;
  try {
    rec?.abort();
  } catch (e) {} // the mic is off while the arm talks: it must not hear itself
  src.onended = () => {
    if (talking !== me) return; // the next line has already started
    talking = null;
    quietAt = performance.now();
    setTimeout(() => {
      if (micOn && !talking)
        try {
          rec.start();
        } catch (e) {}
    }, 700);
  };
  src.start();
}
// the grip: straight down like the real arm first; further out it tilts the gripper outwards (up to 50°) and/or takes a long tool near its end nearer the arm
const tiltT = (x, y, z, yaw, tilt) => {
  const M = gripT(x, y, z, yaw);
  if (!tilt) return M;
  const r = Math.hypot(x, y);
  return M.setPosition(0, 0, 0)
    .premultiply(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(-y / r, x / r, 0), -tilt))
    .setPosition(x, y, z);
};
const FINGER = 0.011; // half the fingers' width along the tool
function section(it, s, z = 1) {
  let lo = 1,
    hi = -1,
    top = 0; // the tool's width (below height z) and top across its long axis, under the whole finger width at s (tool frame), from its real mesh
  for (const v of it.verts)
    if (Math.abs(v.x - s) <= FINGER) {
      top = Math.max(top, v.z);
      if (v.z <= z) {
        lo = Math.min(lo, v.y);
        hi = Math.max(hi, v.y);
      }
    }
  return { w: hi - lo, top };
}
function grips(it) {
  // where along the tool: its grip point first, then every 1.5 cm along its whole length, middle out: if any part of it is in reach, it can be picked
  if (!it.boxes.length) return [{ s: 0, gz: it.P.gz, shut: it.P.shut, any: true }]; // the clay ball: round, so from any side
  const ss = [0];
  for (let s = it.lb.x0 + 0.012; s <= it.lb.x1 - 0.012; s += 0.015) if (Math.abs(s) >= 0.008) ss.push(s);
  return ss
    .sort((a, b) => Math.abs(a) - Math.abs(b))
    .flatMap((s) => {
      const t = section(it, s),
        gz = Math.max(0.003, Math.min(it.P.gz, t.top - 0.003)),
        c = section(it, s, gz + 0.006);
      if (c.w <= 0.002 || c.w > 0.04) return []; // nothing to hold there, or wider than the jaws open
      return [{ s, gz, shut: clamp((50.7 - c.w * 1000 + 0.8) / 23.05, OPEN, 2.1) }];
    })
    .concat(along(it));
} // close on its widest point under the fingers (less 0.8 mm: a firm hold)
function along(it) {
  // short enough to fit in the open jaws end to end (like the eraser): it can also be held by its ends, so it never has to be turned to point at the arm
  const len = it.lb.x1 - it.lb.x0,
    m = (it.lb.x0 + it.lb.x1) / 2;
  if (len > 0.044) return []; // the jaws open to 48 mm: keep 2 mm spare each side
  const t = section(it, m),
    gz = Math.max(0.003, Math.min(it.P.gz, t.top - 0.003));
  return [{ s: m, gz, shut: clamp((50.7 - len * 1000 + 0.8) / 23.05, OPEN, 2.1), along: true }];
}
// the mat is a floor: no part of the arm ever goes below its top. Checked on the real meshes (a few hundred points each) for every pose the planner uses, and along the moves between them
const FIXED = new Set(["base_link", "ST3215_1_v1_1", "Joint_01_1", "ST3215_2_v1_1"]),
  FLOOR = 0.003,
  PTS = parts.map((p) => {
    const m = p.G.children[0];
    m.updateMatrix();
    const a = m.geometry.attributes.position,
      st = Math.max(1, Math.floor(a.count / 400)),
      out = [];
    for (let i = 0; i < a.count; i += st) out.push(new THREE.Vector3(a.getX(i), a.getY(i), a.getZ(i)));
    return out;
  }),
  FP = new THREE.Vector3(),
  FM = new THREE.Matrix4();
function lowest(q) {
  const T = fk(q);
  let lo = Infinity;
  parts.forEach((p, k) => {
    if (FIXED.has(p.link)) return;
    FM.copy(T[p.link]).multiply(p.V).multiply(p.G.children[0].matrix);
    for (const v of PTS[k]) lo = Math.min(lo, FP.copy(v).applyMatrix4(FM).z);
  });
  return lo;
}
function jawLows(q) {
  const T = fk(q),
    lo = {}; // the lowest point of each finger
  parts.forEach((p, k) => {
    if (!/Jaw/.test(p.link)) return;
    FM.copy(T[p.link]).multiply(p.V).multiply(p.G.children[0].matrix);
    let m = Infinity;
    for (const v of PTS[k]) m = Math.min(m, FP.copy(v).applyMatrix4(FM).z);
    lo[p.link] = m;
  });
  return Object.values(lo);
}
const LEVEL = 0.01; // leaning over, the two fingertips may differ by at most 1 cm in height
const clearPath = (a, b, fl = FLOOR) => [0, 0.25, 0.5, 0.75, 1].every((k) => lowest(a.map((x, i) => x + (b[i] - x) * k)) >= fl);
const TILTS = [0, 0.3, 0.6, 0.85],
  ALIGN = Math.sin((15 * Math.PI) / 180); // a tilted grip: the jaws within 15° of square to the arm
function plan(it) {
  // above, down (open), up, for the tool where it lies now; null when out of reach
  if (it.plan !== undefined) return it.plan;
  jobs = jobs.filter((j) => j.it !== it); // wanted now: done here, in one go
  return run(planG(it));
}
function* planG(it) {
  // the answer is kept aside and put on the tool only when done, so a half-done check is never read as "out of reach"
  const o = { pp: [it.x, it.y, it.yaw, it.z], plan: null, why: "far", tryLean: null },
    done = () => (Object.assign(it, o), o.plan);
  let lined = false;
  const ws = wristYaw(PO.rest),
    jaws = [wrap(it.yaw + Math.PI / 2), wrap(it.yaw - Math.PI / 2)].sort((a, b) => Math.abs(wrap(a - ws)) - Math.abs(wrap(b - ws)));
  const G = grips(it).map((g) => ({ ...g, x: it.x + Math.cos(it.yaw) * g.s, y: it.y + Math.sin(it.yaw) * g.s }));
  if (Math.min(...G.map((g) => Math.hypot(g.x, g.y))) > REACH.max + 0.02) return done(); // clearly past the arm's reach: no need to solve
  const hi = Math.max(0.06, it.z + it.lb.h + 0.03);
  const fl = it.lb.h < 0.006 ? 0.001 : FLOOR; // a flat tool under 6 mm tall (hex key, spanner): leaning over, the fingertip corners may skim 1 mm over the mat to pinch it   // above the tool, also when it lies on another
  const yaws = (g) =>
    g.any
      ? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => wrap(ws + (k * Math.PI) / 4))
      : g.along
        ? [wrap(it.yaw), wrap(it.yaw + Math.PI)].sort((a, b) => Math.abs(wrap(a - ws)) - Math.abs(wrap(b - ws)))
        : jaws;
  for (const tilt of TILTS)
    for (const g of G)
      for (const yaw of yaws(g)) {
        // tilted, the jaws must open sideways (at right angles to the line from the base) so both fingers are the same distance out; the tool then has to point at the arm
        let h = hi,
          a = yield* ikG(tiltT(g.x, g.y, h, yaw, tilt), [...PO.rest.slice(0, 7), OPEN]);
        if (!a.ok) {
          h = Math.max(0.03, it.z + it.lb.h + 0.025);
          a = yield* ikG(tiltT(g.x, g.y, h, yaw, tilt), [...PO.rest.slice(0, 7), OPEN]);
        } // stretched out, the arm can't hover 6 cm up: come in lower over a flat tool
        if (!a.ok) continue;
        let gz = g.gz,
          d = yield* ikG(tiltT(g.x, g.y, it.z + gz, yaw, tilt), [...a.q.slice(0, 7), OPEN]);
        if (!d.ok) continue;
        const dip = fl - Math.min(lowest(withJaw(d.q, OPEN)), lowest(withJaw(d.q, g.shut))); // the fingers (open or shut) would go into the mat: grip higher up the tool
        if (dip > 0) {
          gz += dip + 0.001;
          d = yield* ikG(tiltT(g.x, g.y, it.z + gz, yaw, tilt), [...d.q.slice(0, 7), OPEN]);
          if (!d.ok) continue;
          if (Math.min(...jawLows(withJaw(d.q, g.shut))) > it.z + it.lb.h - 0.0015) continue;
        } // raised, the fingertips must still reach 1.5 mm down the tool's side
        if (tilt) {
          const [j1, j2] = jawLows(withJaw(d.q, OPEN));
          if (Math.abs(j1 - j2) > LEVEL) {
            lined = true;
            o.tryLean ??= { above: withJaw(a.q, OPEN), down: withJaw(d.q, OPEN) };
            continue;
          }
        } // leaning over with one finger far below the other: try another angle
        const u = yield* ikG(tiltT(g.x, g.y, h, yaw, tilt), [...d.q.slice(0, 7), OPEN]);
        if (!u.ok) continue;
        if (
          !clearPath(withJaw(a.q, OPEN), withJaw(d.q, OPEN), fl) ||
          !clearPath(withJaw(d.q, g.shut), withJaw(u.q, g.shut), fl) ||
          lowest(withJaw(d.q, g.shut)) < fl
        )
          continue;
        if (!it.probe && it.verts.length && !contact(it, withJaw(d.q, g.shut))) continue; // both finger pads must close on it (leaning over, the upper one can pass above a flat tool); not for a what-if turned pose, contact reads where it really lies
        o.plan = { above: withJaw(a.q, OPEN), down: withJaw(d.q, OPEN), up: u.q, gz, shut: g.shut, tilt, s: g.s };
        return done();
      }
  if (lined)
    o.why = "turn"; // in reach, but only leaning over with the tool pointing at the arm
  else if (!it.probe && it.boxes.length) {
    const r = Math.atan2(it.y, it.x); // out of reach as it lies: would it work turned to point at the arm (its near end then comes within reach)?
    for (const yaw of [r, r + Math.PI])
      if (yield* planG({ ...it, yaw, plan: undefined, probe: true })) {
        o.why = "turn";
        break;
      }
  }
  return done();
}
// checks under way a little each frame, the first first: { it (the tool, if for one), g, then }
let jobs = [];
function stepJob(ms) {
  const t0 = performance.now();
  while (jobs.length && performance.now() - t0 < ms) {
    const j = jobs[0],
      r = j.g.next();
    if (!r.done) continue;
    jobs.shift();
    if (j.it && j.it === drag?.it) j.it.plan = undefined; // picked up again meanwhile: that answer is old, and not kept
    else j.then?.(r.value);
  }
}
let detN = 0;
const found = (it) => detN - (it.seenN ?? -1e9) < 24; // boxed under its own name in the last 24 camera frames (~0.4 s)
const short = (P) => P.label.replace(/ \(.*/, "").toLowerCase();
const many = (P) => /cutters|forceps/i.test(P.label); // "the side cutters are", "move them"
function pick(it, tries = 0) {
  if (tries && S.home) {
    mode = "home";
    goHome();
    return;
  } // "Go home" pressed: no second try
  if (tries > 1 || it.state !== "mat") {
    goHome();
    call(() => ui({ says: `“I couldn't get the ${short(it.P)}. Can you check where ${many(it.P) ? "they are" : "it is"}?”` }));
    return;
  }
  if (!tries && !found(it)) {
    ui({ heard: `“Robot, ${short(it.P)} please”`, says: `“I can't find the ${short(it.P)} on the mat”` });
    return;
  } // the camera has no box for it under its own name right now: it goes only by what it sees
  it.plan = undefined;
  const pl = plan(it); // fresh, for exactly where it lies now: the kept plan allows 1 cm or 3° of drift, and a pencil gripped near its end misses by then
  if (!pl && tries) {
    goHome();
    call(() => ui({ says: `“I can't get the ${short(it.P)} now. Can you move ${many(it.P) ? "them" : "it"} closer?”` }));
    return;
  }
  if (!pl && it.why === "turn" && it.tryLean && Math.random() < S.fails) {
    leanOut(it);
    return;
  }
  if (!pl) {
    ui({
      heard: `“Robot, ${short(it.P)} please”`,
      says:
        it.why === "turn"
          ? `“To reach the ${short(it.P)} out there, turn ${many(it.P) ? "them" : "it"} to point at me, or move ${many(it.P) ? "them" : "it"} closer”`
          : `“The ${short(it.P)} ${many(it.P) ? "are" : "is"} too far for me. Can you move ${many(it.P) ? "them" : "it"} closer?”`,
    });
    flash(it);
    return;
  }
  mode = "pick";
  ui({ heard: `“Robot, ${short(it.P)} please”`, says: `“Getting the ${short(it.P)}”`, arm: "Picking up a tool", armsub: it.P.label });
  if (atHome()) move(PO.rest_up, 1.1);
  const P = grab(it, pl, () => {
    mode = "idle";
    pick(it, tries + 1);
  });
  call(() => ui({ arm: "Handing over", says: `“Here's the ${short(P)}”` }));
  move(withJaw(PO.handover, P.shut), 2.6);
  call(() => {
    S.handover = true;
    $("take").style.display = "block";
    ui({ armsub: "waiting for a hand" });
    handIn();
  });
  waitFor(() => taker.userData.arrived);
  call(() => {
    $("take").style.display = "none";
    ui({ grip: "Open", gripsub: "released", armsub: "released" });
    release();
  });
  move(withJaw(PO.handover, OPEN), 0.5);
  pause(1.2);
  call(() => {
    S.handover = false;
    ui({ armsub: "waiting for the hand to leave" });
    handOut();
  });
  waitFor(() => !taker.visible); // the arm stays put until the person's arm is out of the way
  goHome();
}
const atHome = () => Math.abs(q[0] - PO.rest[0]) < 0.05 && Math.abs(q[1] - PO.rest[1]) < 0.05;
// the real arm's two ways a pick went wrong (arm/arm_node.py pick_at): the jaws closed all the way on nothing (missed: open, up, down again, one more try),
// and the planner turning a pick down before anything moves. With "show failures" on, now and then the arm acts them out: a missed close, or leaning out to a tool lying the wrong way
function missPose(P) {
  // the same grip with the aim off to the side the jaws open (4 or 6 cm, either way): they close on air. Only a spot where no tool lies in the fingers' space
  if (P.tilt) return null;
  const ys = wristYaw(P.down),
    e = fkTcp(P.down).elements,
    z = e[14],
    v = new THREE.Vector3(),
    half = (50.7 - 23.05 * OPEN) / 2000 + 0.01; // the open jaws' half span, plus a finger's thickness and some air
  for (const off of [0.04, -0.04, 0.06, -0.06]) {
    const x = e[12] - Math.sin(ys) * off,
      y = e[13] + Math.cos(ys) * off;
    if (Math.hypot(x, y) > REACH.max || Math.hypot(x, y) < REACH.min) continue;
    const d = ik(gripT(x, y, z, ys), P.down),
      a = d.ok && ik(gripT(x, y, z + 0.05, ys), d.q);
    if (!d.ok || !a.ok) continue;
    const Mi = fkTcp(withJaw(d.q, OPEN)).invert();
    const hit = items.some(
      (it) =>
        it.state === "mat" &&
        it.verts.some((p) => {
          v.copy(p).applyMatrix4(toolM(it)).applyMatrix4(Mi);
          return Math.abs(v.x) < half && v.y > -0.04 && v.y < 0.006 && Math.abs(v.z) < FINGER + 0.004;
        }),
    );
    if (hit) continue;
    const dq = withJaw(d.q, OPEN),
      aq = withJaw(a.q, OPEN);
    if (lowest(withJaw(d.q, 2.1)) >= FLOOR && clearPath(aq, dq)) return { down: dq, above: aq };
  }
  return null;
}
// no picking by air: the jaws only hold a tool they have closed on. In the gripper's frame the jaws open along x, the fingertips are at y = 0 and the fingers
// are 22 mm wide (z); the tool must have surface right against each finger pad (lower 25 mm of the fingers), or the close went past it (like the real arm: jaws closed all the way = missed)
function contact(it, qq) {
  const gap = (50.7 - 23.05 * qq[7]) / 1000,
    M = fkTcp(qq).invert().multiply(toolM(it)),
    v = new THREE.Vector3();
  let a = false,
    b = false;
  for (const p of it.verts) {
    v.copy(p).applyMatrix4(M);
    if (v.y < -0.025 || v.y > 0.001 || Math.abs(v.z) > FINGER) continue;
    if (v.x <= -gap / 2 + 0.0025) a = true;
    if (v.x >= gap / 2 - 0.0025) b = true;
    if (a && b) return true;
  }
  return false;
}
function leanOut(it) {
  // in reach, but lying across: lean out over it as if to pick it, stop just before a fingertip touches the mat, give up, ask for it to be turned
  const { above, down } = it.tryLean;
  let lo = 0,
    hi = 1;
  const at = (k) => above.map((v, i) => v + (down[i] - v) * k);
  for (let n = 0; n < 12; n++) {
    const m = (lo + hi) / 2;
    if (lowest(at(m)) >= FLOOR + 0.006) lo = m;
    else hi = m;
  } // the furthest down the fingers stay 6 mm over the mat
  mode = "pick";
  ui({
    heard: `“Robot, ${short(it.P)} please”`,
    says: `“Getting the ${short(it.P)}”`,
    arm: "Picking up a tool",
    armsub: `${it.P.label}: leaning out`,
  });
  if (atHome()) move(PO.rest_up, 1.1);
  move(above, 2.4, { grip: ["Open", "leaning out"] });
  move(at(lo), 1.4);
  pause(0.5);
  call(() =>
    ui({ arm: "Can't grip it", armsub: "one finger would hit the mat", says: `“It's lying the wrong way. My finger would hit the mat”` }),
  );
  pause(1.2);
  move(above, 1.0);
  goHome();
  call(() => {
    ui({ says: `“Turn the ${short(it.P)} to point at me, then ask again”` });
    flash(it);
  });
}
function grab(it, pl, redo) {
  // over the tool, down, close, lift: the tool stays put for the grip (the jaws don't fight it); others still get pushed
  const P = { ...it.P, ...pl };
  setKind(it, true);
  it.frozen = true;
  const miss = Math.random() < S.fails && missPose(P);
  if (miss) {
    move(miss.above, 2.2, { grip: ["Open", "on the way"] });
    move(miss.down, 1.3);
    call(() => ui({ grip: "Closing", gripsub: "normal torque" }));
    move(withJaw(miss.down, 2.1), 0.8);
    call(() => ui({ grip: "Missed", gripsub: "closed all the way: nothing between the jaws", says: "“Missed it. One more try”" }));
    move(miss.down, 0.4);
    move(miss.above, 0.8);
    call(() => ui({ grip: "Open", gripsub: "re-aiming with the gripper camera" }));
    move(P.above, 1.2);
  } else move(P.above, 2.2, { grip: ["Open", "on the way"] });
  move(P.down, 1.3);
  const shut = withJaw(P.down, P.shut),
    delicate = P.name === "clay";
  call(() => ui({ grip: "Closing", gripsub: delicate ? "delicate: 1% jaw torque" : "normal torque" }));
  move(shut, delicate ? 1.8 : 1.0);
  call(() => {
    if (contact(it, q)) {
      held = it;
      it.state = "held";
      it.off = tcpM().invert().multiply(it.o.matrix);
      ui({ grip: "Holding", gripsub: P.label });
      return;
    }
    queue.length = 0;
    it.frozen = false;
    it.plan = undefined;
    setKind(it, false);
    it.body.wakeUp(); // nothing between the jaws (the tool was moved, or the aim was off): the rest of this pick is off
    ui({ grip: "Missed", gripsub: "closed all the way: nothing between the jaws", says: "“Missed it”" });
    move(withJaw(q, 2.1), 0.5);
    move(withJaw(q, OPEN), 0.4);
    move(P.above, 0.9);
    call(redo);
  });
  move(withJaw(P.up, P.shut), 1.2);
  return P;
}
// ---------------- tidy up: every tool the arm can reach goes into the box, nearest first, one at a time (each pick planned where the tool lies by then) ----------------
const SLOTS = [
  [-0.03, -0.019],
  [0, -0.019],
  [-0.03, 0],
  [0, 0],
  [0.03, -0.019],
  [0.03, 0],
]; // (along, across): across -.019 is the side nearest the mat   // in the box (along, across), nearest the arm first
function tidy() {
  mode = "tidy"; // what is in the hand-over tray stays there: it was handed back, and the arm can't reach the tray
  items.forEach((i) => {
    i.skip = false;
    i.misses = 0;
  });
  ui({ heard: "“Robot, tidy up”", says: "“Tidying up. Everything goes in the box”", arm: "Tidying up", armsub: "" });
  if (atHome()) move(PO.rest_up, 1.1);
  tidyNext();
}
function tidyNext() {
  if (S.home) {
    goHome();
    return;
  } // "Go home" pressed: the tool in hand is in the box, so stop here
  jobs.unshift({ g: tidyG(), then: tidyGo }); // which tool next: worked out over the next frames, the arm waiting (still busy tidying)
}
function* tidyG() {
  const todo = items.filter((i) => i.state === "mat" && !inBox(i) && !i.skip),
    ok = [];
  for (const i of todo) if (i.plan !== undefined ? i.plan : yield* planG(i)) ok.push(i);
  const next = ok.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y))[0];
  if (next) {
    next.plan = undefined;
    yield* planG(next); // fresh, for exactly where it lies now
  }
  return [todo, next];
}
function tidyGo([todo, next]) {
  if (mode !== "tidy") return;
  if (!next) {
    const left = todo.map((i) => short(i.P)),
      list = left.length > 1 ? left.slice(0, -1).join(", ") + " and " + left.at(-1) : left[0];
    goHome();
    call(() => ui({ says: left.length ? `“All tidy, but the ${list} ${left.length > 1 || many(todo[0].P) ? "are" : "is"} out of my reach”` : "“All tidy!”" }));
    return;
  }
  call(() => ui({ armsub: next.P.label, says: `“The ${short(next.P)}”` }));
  if (!next.plan) {
    call(tidyNext);
    return;
  }
  const P = grab(next, next.plan, () => {
    next.misses = (next.misses || 0) + 1;
    if (next.misses > 1) next.skip = true;
    tidyNext();
  });
  call(() => intoBox(next, P));
}
function intoBox(it, P) {
  // carry it over a free spot in the box (lying along the box, flat as it was picked), down, open, up; then the next one
  const n = items.filter((i) => i !== it && inBox(i)).length,
    [su0, sv] = SLOTS[n % SLOTS.length],
    room = Math.max(0, BOX.L / 2 - 0.006 - (it.lb.x1 - it.lb.x0) / 2), // a long tool goes nearer the middle: never over an end wall
    su = clamp(su0, -room, room),
    layer = Math.floor(n / SLOTS.length);
  const c = Math.cos(BOX.a),
    s_ = Math.sin(BOX.a),
    gx = BOX.x + c * su - s_ * sv,
    gy = BOX.y + s_ * su + c * sv,
    gz = BOX.H + 0.012 + layer * 0.015 + it.lb.h / 2;
  const cT = it.c.clone().applyMatrix4(it.off),
    e = tcpM().elements,
    now = Math.atan2(e[1], e[0]); // the tool's middle in the gripper's frame; which way the jaws open now
  const yaws = [BOX.a + Math.PI / 2, BOX.a - Math.PI / 2].sort((a, b) => Math.abs(wrap(a - now)) - Math.abs(wrap(b - now)));
  for (const tilt of [P.tilt, ...TILTS.filter((t) => t !== P.tilt)])
    for (const yaw of yaws) {
      const R = tiltT(gx, gy, 0, yaw, tilt).setPosition(0, 0, 0),
        o = cT.clone().applyMatrix4(R),
        x = gx - o.x,
        y = gy - o.y,
        z = gz - o.z;
      const d = ik(tiltT(x, y, z, yaw, tilt).setPosition(x, y, z), [...q.slice(0, 7), P.shut]);
      if (!d.ok) continue;
      const a = ik(tiltT(x, y, z + 0.05, yaw, tilt).setPosition(x, y, z + 0.05), [...d.q.slice(0, 7), P.shut]);
      if (!a.ok) continue;
      if (lowest(withJaw(d.q, OPEN)) < BOX.H + 0.004) continue; // the open jaws stay above the walls
      call(() => ui({ arm: "Tidying up", armsub: `${it.P.label} into the box`, grip: "Holding", gripsub: "over the box" }));
      move(withJaw(a.q, P.shut), 2.2);
      move(withJaw(d.q, P.shut), 0.9);
      call(() => {
        held = null;
        it.frozen = false;
        it.state = "mat";
        it.plan = undefined;
        setKind(it, false);
        ui({ grip: "Open", gripsub: "let go" });
      });
      move(withJaw(d.q, OPEN), 0.4);
      move(withJaw(a.q, OPEN), 0.7);
      call(tidyNext);
      return;
    }
  // no way over the box from here: put it back down where it was and leave it
  move(withJaw(P.down, P.shut), 1.3);
  call(() => {
    held = null;
    it.frozen = false;
    it.state = "mat";
    it.skip = true;
    it.plan = undefined;
    setKind(it, false);
  });
  move(P.down, 0.4);
  move(withJaw(P.up, OPEN), 0.8);
  call(tidyNext);
}
// scatter the tools to random free spots on the mat, turned any way: inside the arm's reach (so they can be asked for), clear of the box, the put-back spots and each other
function scatter(list) {
  const keep = items.filter((i) => !list.includes(i) && i.state === "mat"),
    spots = [];
  const boxR = { x: BOX.x, y: BOX.y, yaw: BOX.a, lb: { x0: -BOX.L / 2, x1: BOX.L / 2, y0: -BOX.W / 2, y1: BOX.W / 2, h: BOX.H } }; // the box's footprint
  const corners = (c) =>
    [
      [c.lb.x0, c.lb.y0],
      [c.lb.x1, c.lb.y0],
      [c.lb.x0, c.lb.y1],
      [c.lb.x1, c.lb.y1],
    ].map(([u, v]) => ({ x: c.x + u * Math.cos(c.yaw) - v * Math.sin(c.yaw), y: c.y + u * Math.sin(c.yaw) + v * Math.cos(c.yaw) }));
  for (const it of list) {
    let sp = null;
    const near = Math.random() < 0.75; // 3 in 4 land where the arm can reach them (10-23 cm out, picked straight down), the rest elsewhere on the mat   // anywhere on the mat, except the arm's base, the box and the put-back spots (mat mm x 422-570, y 150-410)
    for (let n = 0; n < 600 && !sp; n++) {
      const mx = 10 + Math.random() * 560,
        my = 10 + Math.random() * 410,
        [x, y, yaw] = matToArm(mx, my, Math.random() * 360),
        c = { ...it, x, y, yaw };
      if ((mx > 405 && my > 140 && my < 420) || Math.hypot(x, y) < 0.09 || !corners(c).every(onMat) || overlap(c, boxR, 0.02)) continue;
      const r = Math.hypot(x, y);
      if (near !== (inZone(x, y) && r >= 0.1 && r <= 0.23) && n < 500) continue;
      if ([...keep, ...spots].some((o) => overlap(c, o, 0.015))) continue;
      sp = c;
    }
    if (!sp) {
      const [x, y] = it.P.xy;
      sp = { ...it, x, y, yaw: it.P.axis };
    }
    spots.push(sp);
  }
  list.forEach((it, k) => {
    const sp = spots[k]; // all at once: each one shrinks away and grows back in at its new spot, lying flat (no fall: cheaper, and nothing to settle)
    place(it, sp.x, sp.y, sp.yaw, 0.0005);
    it.spawn = 0;
  });
  tween(0.45, (k) => list.forEach((it) => (it.spawn = k)));
}
function goHome() {
  call(() => ui({ arm: "Going home", armsub: "", says: "“Back to my spot”" }));
  move(withJaw(PO.rest_up, OPEN), 2.4);
  move(PO.rest, 1.2);
  call(() => {
    mode = "idle";
    ui({ arm: "Ready", armsub: "at home", grip: "Closed", gripsub: " ", says: "“Ready when you are”" });
  });
}
// the real dance (arm/arm_node.py DANCE_KEYS): straight up facing forward, a worm-like wave running up the arm, then a bow
function dance() {
  mode = "dance";
  ui({ heard: "“Robot, dance”", arm: "Dancing", armsub: "the worm", says: "“Let's dance!”" });
  const up = PO.upright.slice();
  up[0] = 0;
  move(PO.rest_up, 1.0);
  move(up, 2.6);
  const pts = [up],
    durs = [],
    worm = (cycles, sway) => {
      for (let i = 0; i < cycles * 8; i++) {
        const ph = (2 * Math.PI * i) / 8,
          a = up.slice();
        a[1] += 0.22 * Math.sin(ph);
        a[3] += 0.45 * Math.sin(ph - 1);
        a[5] += 0.55 * Math.sin(ph - 2);
        a[6] += 0.35 * Math.sin(ph - 2.5);
        a[0] += sway * Math.sin(ph / 2);
        pts.push(a);
        durs.push(0.4);
      }
    };
  worm(2, 0);
  worm(4, 0.5);
  const bow = up.slice();
  bow[1] += 0.1;
  bow[3] += 0.3;
  bow[5] += 0.6;
  bow[7] = OPEN;
  pts.push(bow);
  durs.push(1.2);
  pts.push(up);
  durs.push(1.2);
  queue.push({ kind: "path", pts, durs });
  call(() => ui({ armsub: "bow", says: "“Thank you!”" }));
  move(PO.rest_up, 2.6);
  move(PO.rest, 1.1);
  call(() => {
    mode = "idle";
    ui({ arm: "Ready", armsub: "at home", says: "“Ready when you are”" });
  });
}
function catmull(p0, p1, p2, p3, u) {
  return p1.map((_, i) => {
    const a = p0[i],
      b = p1[i],
      c = p2[i],
      d = p3[i];
    return 0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
  });
}
function step(dt) {
  const [st] = safety();
  if (st === "STOP") return; // holds still: no command, nothing moves
  if (!seg) {
    if (!queue.length) return;
    seg = queue.shift();
    seg.t = 0;
    seg.from = q.slice();
    if (seg.grip) ui({ grip: seg.grip[0], gripsub: seg.grip[1] });
  }
  seg.t += dt * S.speed; // the speed slider: at half speed or under, the safety card shows SLOW
  if (seg.kind === "move") {
    const k = smooth(clamp(seg.t / seg.dur, 0, 1));
    q = seg.from.map((a, i) => a + (seg.to[i] - a) * k);
    if (k >= 1) seg = null;
  } else if (seg.kind === "call") {
    seg.fn();
    seg = null;
  } else if (seg.kind === "pause") {
    if (seg.t >= seg.dur) seg = null;
  } else if (seg.kind === "wait") {
    if (seg.cond()) seg = null;
  } else if (seg.kind === "path") {
    let t = seg.t,
      i = 0;
    while (i < seg.durs.length && t > seg.durs[i]) t -= seg.durs[i++];
    if (i >= seg.durs.length) {
      q = seg.pts.at(-1).slice();
      seg = null;
    } else {
      const P = seg.pts,
        g = (k) => P[clamp(k, 0, P.length - 1)];
      q = catmull(g(i - 1), g(i), g(i + 1), g(i + 2), smooth(t / seg.durs[i]) * 0.35 + (t / seg.durs[i]) * 0.65);
    }
  }
  q = q.map((a, i) => clamp(a, LIM[i][0], LIM[i][1]));
}
// ---------------- the servos as they look on the real arm: 4096 steps a turn (STS3215), a slight tremor while driving, a little overshoot when a move ends ----------------
const TICK = (2 * Math.PI) / 4096,
  jit = Array(8).fill(0),
  peak = Array(8).fill(0),
  dir = Array(8).fill(0),
  wobA = Array(8).fill(0);
let prevQ = q.slice(),
  wobT = 9,
  wasMoving = false;
function servo(dt) {
  // qs: what the joints show, from q: what the motion plan commands
  if (safety()[0] === "STOP") {
    prevQ = q.slice();
    whir = 0;
    return;
  } // holding still means still: no tremor either
  const vel = q.map((a, i) => (a - prevQ[i]) / Math.max(dt, 1e-3));
  prevQ = q.slice();
  const moving = vel.slice(0, 7).some((v) => Math.abs(v) > 0.03);
  whir = vel.slice(0, 7).reduce((s_, v) => s_ + Math.abs(v), 0) + 0.4 * Math.abs(vel[7]);
  vel.forEach((v, i) => {
    if (Math.abs(v) > 0.03) {
      peak[i] = Math.max(peak[i], Math.abs(v));
      dir[i] = Math.sign(v);
    }
  });
  if (wasMoving && !moving) {
    wobT = 0;
    peak.forEach((p, i) => {
      wobA[i] = dir[i] * Math.min(0.007, p * 0.006);
      peak[i] = 0;
    });
  }
  wasMoving = moving;
  wobT += dt;
  for (let i = 0; i < 8; i++) {
    const sp = Math.min(1, Math.abs(vel[i]) / 0.4);
    jit[i] = jit[i] * 0.82 + (Math.random() - 0.5) * 0.0022 * sp;
    if (moving && sp > 0.1 && Math.random() < dt * 0.7) jit[i] += (Math.random() < 0.5 ? -1 : 1) * 0.0035; // now and then a gear hiccup
    const w = wobT < 0.6 ? wobA[i] * Math.exp(-wobT / 0.13) * Math.sin(2 * Math.PI * 8 * wobT) : 0;
    let a = q[i] + jit[i] + w;
    if (i < 7) a = Math.round(a / TICK) * TICK;
    qs[i] = clamp(a, LIM[i][0], LIM[i][1]);
  }
}
// ---------------- the hand-over: hand in under the tool, the tool drops into the palm and lies flat, hand away ----------------
const anim = []; // independent little animations (people, tools), not the arm: {t, dur, fn(k), done}
const tween = (dur, fn, done) => anim.push({ t: 0, dur, fn, done });
function handIn() {
  const it = held;
  it.o.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(it.o),
    tipZ = new THREE.Vector3().setFromMatrixPosition(tcpM()).z,
    palmTop = Math.min(bb.min.z, tipZ) - 0.015;
  it.palmTop = palmTop;
  it.drop = new THREE.Vector3((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, palmTop);
  const palm = new THREE.Vector3(it.drop.x, it.drop.y, palmTop - 0.012);
  taker.visible = true;
  taker.userData.arrived = false;
  taker.userData.palm = palm;
  // one person: if their hand is still over the tray dropping a tool back, it finishes and leaves first (the arm holds the tool out meanwhile)
  const go = () =>
    dropper.visible ? setTimeout(go, 250) : tween(
      2.2,
      (k) => {
        const e = 1 - smooth(k); // 1 far away .. 0 under the tool
        taker.position.set(palm.x, palm.y - OUT * e, palm.z + 0.03 * e + 0.22 * e * e); // from well outside the view, low at the end
      },
      () => (taker.userData.arrived = true),
    );
  taker.position.set(palm.x, palm.y - OUT, palm.z + 0.25);
  taker.userData.go = go;
  taker.userData.timer = setTimeout(() => {
    if (!taker.userData.started) {
      taker.userData.started = true;
      go();
    }
  }, 6000);
}
$("take").onclick = () => {
  if (taker.userData.go && !taker.userData.started) {   // only while a hand-over is waiting
    taker.userData.started = true;
    clearTimeout(taker.userData.timer);
    taker.userData.go();
  }
};
function release() {
  const it = held;
  held = null;
  it.state = "palm";
  it.frozen = false;
  world.removeBody(it.body);
  const M0 = it.o.matrix.clone(),
    p0 = new THREE.Vector3(),
    q0 = new THREE.Quaternion(),
    s0 = new THREE.Vector3();
  M0.decompose(p0, q0, s0);
  const q1 = new THREE.Quaternion();
  it.home.decompose(new THREE.Vector3(), q1, new THREE.Vector3());
  const bbMinZ = new THREE.Box3().setFromObject(it.o).min.z,
    land = p0.clone();
  land.z -= bbMinZ - it.palmTop;
  const flat = new THREE.Vector3(it.drop.x, it.drop.y, it.palmTop + it.P.top / 2 - (it.P.name === "clay" ? 0.0145 - 0.015 : 0));
  // the item's origin sits on its underside for some builds: keep its lowest point on the palm
  tween(
    0.6,
    (k) => {
      let M;
      if (k < 0.45) {
        const f = (k / 0.45) ** 2;
        M = new THREE.Matrix4().compose(p0.clone().lerp(land, f), q0, s0);
      } else {
        const f = smooth((k - 0.45) / 0.55);
        M = new THREE.Matrix4().compose(land.clone().lerp(flatPos(it, q1), f), q0.clone().slerp(q1, f), s0);
      }
      it.o.matrix.copy(M);
    },
    () => {
      it.inPalm = it.o.matrix.clone().premultiply(new THREE.Matrix4().makeTranslation(...taker.position.toArray().map((v) => -v)));
    },
  );
}
function flatPos(it, q1) {
  // where the item's origin goes so that, lying flat, its underside is on the palm
  const probe = it.o.clone();
  probe.matrixAutoUpdate = false;
  probe.matrix.compose(new THREE.Vector3(it.drop.x, it.drop.y, 0), q1, new THREE.Vector3(1, 1, 1));
  probe.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(probe),
    c = bb.getCenter(new THREE.Vector3());
  return new THREE.Vector3(2 * it.drop.x - c.x, 2 * it.drop.y - c.y, it.palmTop - bb.min.z);
}
const OUT = 0.9; // how far the hand comes from / goes to: well outside the camera's view, so it never pops in or out
function handOut() {
  const palm = taker.userData.palm,
    carried = items.find((i) => i.state === "palm");
  const rel = carried
    ? carried.o.matrix.clone().premultiply(new THREE.Matrix4().makeTranslation(-taker.position.x, -taker.position.y, -taker.position.z))
    : null;
  tween(
    2.2,
    (k) => {
      const e = smooth(k);
      taker.position.set(palm.x, palm.y - OUT * e, palm.z + 0.03 * e + 0.22 * e * e); // pulls back and lifts away, out of the view before it goes
      if (carried)
        carried.o.matrix.copy(rel).premultiply(new THREE.Matrix4().makeTranslation(taker.position.x, taker.position.y, taker.position.z));
    },
    () => {
      taker.visible = false;
      taker.userData = {};
      if (carried) {
        carried.state = "away";
        carried.o.visible = false;
        setTimeout(() => bringBack(carried), 5000 + Math.random() * 5000);
      }
    },
  );
}
// a while after the hand-over the hand brings the tool back from the side, lying along its fingers, holds it over the tray,
// turns its palm sideways and lets it drop in. One at a time; the hand stays off the mat, out of the arm's way.
const returns = [];
function bringBack(it) {
  returns.push(it);
  if (returns.length === 1) nextReturn();
}
function nextReturn() {
  const it = returns[0];
  if (!it) return;
  if (taker.visible) return setTimeout(nextReturn, 400); // the same person's hand is busy with a hand-over: bring it back after
  const H = dropper;
  // the tool's own size, lying flat: which way is it long?
  it.o.matrix.identity();
  it.o.updateMatrixWorld(true);
  const lb = new THREE.Box3().setFromObject(it.o),
    c = lb.getCenter(new THREE.Vector3()),
    hgt = lb.max.z - lb.min.z,
    longX = lb.max.x - lb.min.x >= lb.max.y - lb.min.y,
    centre = new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z);
  // its pose in the tray: long side along the tray, in the next free spot
  const flat = new THREE.Matrix4().makeRotationZ(longX ? 0 : Math.PI / 2).multiply(centre);
  it.o.matrix.copy(flat);
  it.o.updateMatrixWorld(true);
  const spot = traySpot(new THREE.Box3().setFromObject(it.o)),
    final = flat.clone().premultiply(new THREE.Matrix4().makeTranslation(spot.x, spot.y, spot.z));
  // on the palm: along the fingers (the hand's y), on top of the palm
  const onPalm = new THREE.Matrix4().makeTranslation(0, 0.02, 0.012 + hgt / 2).multiply(new THREE.Matrix4().makeRotationZ(longX ? Math.PI / 2 : 0)).multiply(centre),
    ride = () => {
      H.updateMatrix();
      it.o.matrix.copy(onPalm).premultiply(H.matrix);
    };
  const top = Math.max(TR.H, ...inTray.map((t) => new THREE.Box3().setFromObject(t.o).max.z)),
    over = new THREE.Vector3(spot.x, spot.y - 0.03, top + 0.05), // the palm's little-finger edge over the spot (it tips that way)
    from = new THREE.Vector3(spot.x - OUT, over.y, over.z + 0.25);
  H.rotation.set(0, 0, -Math.PI / 2); // fingers along +x: the arm comes in from the side, along the tray
  H.position.copy(from);
  H.visible = true;
  it.o.visible = true;
  ride();
  tween(
    2.2,
    (k) => {
      const e = smooth(k);
      H.position.lerpVectors(from, over, e);
      ride();
    },
    () => {
      let dropped = false,
        M0 = null;
      tween(
        0.7,
        (k) => {
          H.rotation.y = -1.1 * smooth(k); // turns sideways, little finger down
          if (!dropped) ride();
          if (!dropped && k > 0.45) {
            dropped = true;
            M0 = it.o.matrix.clone();
            const p0 = new THREE.Vector3(),
              q0 = new THREE.Quaternion(),
              p1 = new THREE.Vector3(),
              q1 = new THREE.Quaternion(),
              sc_ = new THREE.Vector3();
            M0.decompose(p0, q0, sc_);
            final.decompose(p1, q1, sc_);
            tween(0.3, (j) => {
              const f = j * j; // falls, speeding up
              it.o.matrix.compose(p0.clone().lerp(p1, f), q0.clone().slerp(q1, Math.min(1, j * 1.4)), ONE);
            }, () => it.o.matrix.copy(final));
          }
        },
        () => {
          it.state = "tray";
          inTray.push(it);
          const s2 = H.position.clone();
          tween(
            2.2,
            (k) => {
              const e = smooth(k);
              H.rotation.y = -1.1 * (1 - Math.min(1, e * 2.5));
              H.position.set(s2.x - OUT * e, s2.y, s2.z + 0.22 * e * e); // back the way it came, lifting away out of the view
            },
            () => {
              H.visible = false;
              returns.shift();
              nextReturn();
            },
          );
        },
      );
    },
  );
}
// a tool back onto the mat (out of the tray on Tidy or Scramble, or one that fell off the mat): the first free spot along the mat's far side, nearest the arm first
const BACK = [
  [545, 330],
  [510, 330],
  [475, 330],
  [545, 220],
  [510, 220],
  [475, 220],
  [440, 330],
  [440, 220],
];
function putBack(it) {
  const yaw = matToArm(0, 0, 90)[2],
    others = items.filter((i) => i !== it && i.state === "mat");
  const spots = BACK.map(([mx, my]) => {
      const [x, y] = matToArm(mx, my, 0);
      return { x, y };
    }),
    probe = (sp) => ({ ...it, x: sp.x, y: sp.y, yaw });
  const sp = spots.find((sp) => !others.some((o) => overlap(probe(sp), o, 0.004))) || spots[0];
  it.o.visible = true;
  it.state = "mat";
  it.frozen = false;
  setKind(it, false);
  if (!world.bodies.includes(it.body)) world.addBody(it.body);
  place(it, sp.x, sp.y, yaw, restZ(probe(sp), others) + 0.002);
  it.spawn = 0;
  tween(0.5, (k) => (it.spawn = k));
}
// picked up out of the hand-over tray by the pointer: back in the physics, lying flat as it lay in the tray, on the nearest bit of mat under the pointer (the tray is just off the mat's near edge), from where it is dragged as any tool
function fromTray(it) {
  // out of the tray where it lies (no jump): the drag lifts it over the rim and glides it to the pointer
  inTray.splice(inTray.indexOf(it), 1);
  const e = it.o.matrix.elements;
  it.state = "mat";
  it.frozen = false;
  setKind(it, false);
  if (!world.bodies.includes(it.body)) world.addBody(it.body);
  place(it, e[12], e[13], Math.atan2(e[1], e[0]), e[14]);
}
// someone reaches onto the mat: the supervisor sends STOP while the arm moves (any move but the hand-over); it resumes when the hand is gone
// each time a new spot in the arm's workspace (its reach zone), from a new side, at a new height, hovering over the tools
const reachAt = new THREE.Vector3(),
  reachDir = new THREE.Vector2(0, 1);
function newReach() {
  const T = fk(qs),
    arm = []; // the arm where it stands now (it holds still while the hand is out): a few points of every part's mesh
  parts.forEach((p, k) => {
    FM.copy(T[p.link]).multiply(p.V).multiply(p.G.children[0].matrix);
    for (let i = 0; i < PTS[k].length; i += 6) arm.push(PTS[k][i].clone().applyMatrix4(FM));
  });
  const tcp = T.tcp.elements;
  for (let n = 0; n < 600; n++) {
    const r = 0.11 + Math.random() * 0.17,
      a = (Math.random() * 2 - 1) * REACH.ang,
      x = r * Math.cos(a),
      y = r * Math.sin(a),
      th = Math.random() * 2 * Math.PI,
      dx = Math.cos(th),
      dy = Math.sin(th); // the way the hand travels in
    const sx = x - 0.34 * dx,
      sy = y - 0.34 * dy; // where it comes from
    if (Math.hypot(x - tcp[12], y - tcp[13]) < 0.1) continue; // not into the gripper
    let clear = true; // the forearm's path, from outside to the spot, keeps off the arm's base
    const bc = Math.cos(BOX.a),
      bs = Math.sin(BOX.a);
    for (let k = 0; k <= 10 && clear; k++) {
      const px = x - 0.4 * dx * (k / 10),
        py = y - 0.4 * dy * (k / 10),
        u = bc * (px - BOX.x) + bs * (py - BOX.y),
        v = -bs * (px - BOX.x) + bc * (py - BOX.y);
      clear = Math.hypot(px, py) > 0.1 && (Math.abs(u) > BOX.L / 2 + 0.05 || Math.abs(v) > BOX.W / 2 + 0.05); // and off the tool box
    }
    if (!clear || Math.hypot(sx, sy) < 0.2) continue;
    const z = 0.065 + Math.random() * 0.06; // always hovering: the hand's lowest point stays above the tallest tool (and the tool box), so it never knocks anything
    // the hand, fingertips to sleeve, is a fat line from 13 cm ahead of the palm to 45 cm behind it: no arm point within 7 cm of it, at the hand's height
    const hit = arm.some((a) => {
      const t = clamp((a.x - x) * dx + (a.y - y) * dy, -0.45, 0.13),
        hz = z + Math.max(0, -0.035 - t) * 0.33; // the forearm rises behind the wrist
      if (a.z > hz + 0.08 || a.z < hz - 0.06) return false;
      return Math.hypot(a.x - x - t * dx, a.y - y - t * dy) < 0.07;
    });
    if (hit) continue;
    reachAt.set(x, y, z);
    reachDir.set(dx, dy);
    return;
  }
  reachAt.set(0.215, -0.045, 0.08);
  reachDir.set(0, 1);
}
$("reach").onclick = () => {
  if (S.handMoving) return; // one move of the hand at a time
  S.handMoving = true;
  S.reach = !S.reach;
  $("reach").classList.toggle("on", S.reach);
  $("reach").textContent = S.reach ? "✋ Take the hand away" : "✋ Reach onto the mat";
  if (S.reach) newReach();
  intruder.visible = true;
  intruder.rotation.set(0, 0, Math.atan2(reachDir.y, reachDir.x) - Math.PI / 2); // the fingers (+y) point the way it travels
  const from = S.reach ? 0 : 1,
    to = S.reach ? 1 : 0;
  tween(
    0.9,
    (k) => {
      const e = smooth(from + (to - from) * k);
      intruder.position.set(reachAt.x - 0.34 * (1 - e) * reachDir.x, reachAt.y - 0.34 * (1 - e) * reachDir.y, reachAt.z + 0.05 * (1 - e));
    },
    () => {
      intruder.visible = S.reach;
      S.handMoving = false; // the hand is all the way in, or all the way out: only now may the arm go on
    },
  );
};
// ---------------- move the tools: drag on the mat, scroll or Q/E to turn; the arm plans the pick for wherever it lies ----------------
const REACH = { min: 0.07, max: 0.34, ang: (88 * Math.PI) / 180 }; // measured with the IK above: .224 m pointing straight down, .34 m with the gripper tilted out
const zone = new THREE.Mesh(
  new THREE.RingGeometry(REACH.min, REACH.max, 96, 1, -REACH.ang, 2 * REACH.ang),
  new THREE.MeshBasicMaterial({
    color: "#1f9d55",
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  }),
);
zone.position.z = 0.0003;
zone.renderOrder = 2;
sc.add(zone);
const marker = new THREE.Mesh(
  new THREE.RingGeometry(0.03, 0.036, 48),
  new THREE.MeshBasicMaterial({ color: "#1f9d55", transparent: true, opacity: 0.9, depthWrite: false }),
);
marker.position.z = 0.0005;
marker.renderOrder = 3;
marker.visible = false;
sc.add(marker);
const ray = new THREE.Raycaster(),
  ndc = new THREE.Vector2(),
  hitP = new THREE.Vector3(),
  table0 = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
let press = null, // a tool in the hand-over tray pressed on: { it, at } until the pointer moves (then it is dragged out) or lets go
  drag = null,
  sel = null,
  hover = null,
  zoneK = 0;
const inZone = (x, y) => {
  const d = Math.hypot(x, y),
    a = Math.atan2(y, x);
  return d >= REACH.min && d <= REACH.max && Math.abs(a) <= REACH.ang;
};
function aim(e) {
  const b = r.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, (-(e.clientY - b.top) / b.height) * 2 + 1);
  ray.setFromCamera(ndc, viewCam());
}
const canMove = () => !busy() || safety()[0] === "STOP"; // tools can be moved by hand while the arm is idle, or held still by STOP (not the one it is picking)
function toolAt(e) {
  aim(e);
  if (!canMove()) return null;
  const pool = items.filter((i) => (i.state === "mat" || i.state === "tray") && i.spawn >= 1 && !i.frozen); // in the tray too: picked up from there, it goes back onto the mat
  const h = ray.intersectObjects(
    pool.map((i) => i.o),
    true,
  )[0];
  if (!h) return null;
  return pool.find((i) => {
    for (let o = h.object; o; o = o.parent) if (o === i.o) return true;
    return false;
  });
}
const onMat = (it) => {
  const m = mat.worldToLocal(new THREE.Vector3(it.x, it.y, 0));
  return m.x > -60 && m.x < 612 && m.y > -56 && m.y < 456;
};
function keepOnMat(x, y) {
  // stay on the mat, and off the arm's base
  const m = mat.worldToLocal(new THREE.Vector3(x, y, 0));
  m.x = clamp(m.x, -30, 585);
  m.y = clamp(m.y, -25, 425);
  const w = mat.localToWorld(m);
  const d = Math.hypot(w.x, w.y);
  if (d < 0.075) {
    const k = 0.075 / Math.max(d, 1e-6);
    w.x *= k;
    w.y *= k;
  }
  return [w.x, w.y];
}
function judge(it, final) {
  // live while dragging: the zone; on letting go: a real IK solve for the grip, worked out over the next frames
  if (final) {
    it.plan = undefined;
    jobs = jobs.filter((j) => j.it !== it);
    jobs.unshift({ it, g: planG(it), then: (pl) => said(it, !!pl) });
    return;
  }
  const ok = inZone(it.x, it.y);
  marker.material.color.set(ok ? "#1f9d55" : "#d92d3a");
  ui({ says: ok ? "“In reach”" : "“Too far for me”" });
  return ok;
}
function said(it, ok) {
  if (sel === it) marker.material.color.set(ok ? "#1f9d55" : "#d92d3a");
  ui({
    says: ok
      ? `“I can reach the ${short(it.P)} there”`
      : it.why === "turn"
        ? `“Out there, turn the ${short(it.P)} to point at me”`
        : `“That's too far for me. Move the ${short(it.P)} closer?”`,
  });
}
function flash(it) {
  sel = it;
  marker.visible = true;
  marker.material.color.set("#d92d3a");
  zoneK = 1.6;
}
const others = (it) => items.filter((i) => i.state === "mat" && i !== it);
function lift(it) {
  drag.z = restZ({ ...it, x: drag.x, y: drag.y, yaw: drag.yaw }, drag.under) + 0.004;
} // a dragged tool glides just over whatever is under it
function turn(it, da) {
  sel = it;
  if (drag) {
    if (blocked(it, drag.x, drag.y, drag.yaw + da)) return; // would swing into a wall
    drag.yaw += da;
    lift(it);
    Object.assign(it, { yaw: drag.yaw, plan: undefined });
    judge(it, false);
    return;
  }
  const b = it.body;
  b.quaternion = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 0, 1), da).mult(b.quaternion);
  b.wakeUp(); // turns about its middle; what it hits gets pushed
  Object.assign(it, { yaw: it.yaw + da, plan: undefined });
  judge(it, true);
}
stage.addEventListener(
  "pointerdown",
  (e) => {
    if (e.target !== r.domElement || e.button !== 0) return;
    const it = toolAt(e);
    if (!it) return;
    e.stopPropagation();
    ctl.enabled = false;
    ray.ray.intersectPlane(table0, hitP);
    r.domElement.setPointerCapture(e.pointerId);
    r.domElement.style.cursor = "grabbing";
    if (it.state === "tray") {
      press = { it, at: [e.clientX, e.clientY] }; // a click leaves it in the tray: it comes out onto the mat once dragged
      return;
    }
    grabTool(it);
  },
  true,
);
function grabTool(it) {
  drag = { it, dx: it.x - hitP.x, dy: it.y - hitP.y, x: it.x, y: it.y, yaw: it.yaw };
  drag.out = WALLS.find((w) => overlap(it, w)); // starting in the tray or the box: up over its rim first
  drag.under = others(it).filter((o) => !(o.z > it.z + 0.003 && overlap(it, o))); // what lies on top of it now isn't something to climb over: it slides out from under (and what was on it drops)
  lift(it);
  setKind(it, true);
  sel = it;
  marker.visible = true;
  judge(it, false);
}
stage.addEventListener("pointermove", (e) => {
  if (press) {
    aim(e);
    if (Math.hypot(e.clientX - press.at[0], e.clientY - press.at[1]) < 6 || !ray.ray.intersectPlane(table0, hitP)) return;
    const it = press.it;
    press = null;
    if (it.state !== "tray") return;
    fromTray(it);
    grabTool(it); // it starts in the tray: lifted out over the rim
    const [x, y] = keepOnMat(hitP.x + drag.dx, hitP.y + drag.dy);
    Object.assign(drag, { x, y });
    lift(it);
    return;
  }
  if (drag) {
    aim(e);
    if (!ray.ray.intersectPlane(table0, hitP)) return;
    let [x, y] = keepOnMat(hitP.x + drag.dx, hitP.y + drag.dy);
    const it = drag.it;
    if (blocked(it, x, y, drag.yaw)) {
      // into a wall: slide along it, or stay put
      if (!blocked(it, x, drag.y, drag.yaw)) y = drag.y;
      else if (!blocked(it, drag.x, y, drag.yaw)) x = drag.x;
      else return;
    }
    Object.assign(drag, { x, y });
    lift(it);
    Object.assign(it, { x, y });
    judge(drag.it, false);
    return;
  }
  if (e.target !== r.domElement || e.buttons) return;
  hover = toolAt(e);
  r.domElement.style.cursor = hover ? "grab" : "";
});
addEventListener("pointerup", () => {
  if (press) {
    press = null;
    ctl.enabled = !RIDE[view];
    r.domElement.style.cursor = "grab";
    return;
  } // only clicked: it stays in the tray
  if (!drag) return;
  const it = drag.it;
  if (drag.out) place(it, drag.x, drag.y, drag.yaw, drag.z - 0.004); // let go while still over the tray or box: it lands where it was headed
  Object.assign(it, { x: drag.x, y: drag.y, yaw: drag.yaw, z: drag.z - 0.004, plan: undefined });
  drag = null;
  ctl.enabled = !RIDE[view];
  setKind(it, false);
  r.domElement.style.cursor = "grab";
  judge(it, true);
  zoneK = 1.6;
}); // let go: it drops, and the physics settles it
stage.addEventListener(
  "wheel",
  (e) => {
    const it = drag ? drag.it : hover;
    if (!it || !canMove() || it.frozen || it.state !== "mat") return;
    e.preventDefault();
    e.stopPropagation();
    turn(it, (Math.sign(e.deltaY) * Math.PI) / 12);
  },
  { capture: true, passive: false },
);
addEventListener("keydown", (e) => {
  if (!sel || busy() || sel.state !== "mat" || !/^Key[QE]$/.test(e.code)) return;
  turn(sel, ((e.code === "KeyQ" ? 1 : -1) * Math.PI) / 12);
});
// the arm and the hand as solid bodies that push the tools, posed by the FK every frame.
// each link as a cluster of small boxes fitted to its mesh (15 mm cells, each the bounds of the mesh's vertices in it), not one box round the whole part:
// a jaw is a thin finger, and one box round it (49x58x63 mm) shoved tools it never visibly touched
const CELL = 15; // mm, the meshes' own units
const armBodies = parts.map((p) => {
  const m = p.G.children[0],
    pos = m.geometry.attributes.position;
  m.geometry.computeBoundingBox();
  const gb = m.geometry.boundingBox,
    cells = new Map(),
    v = new THREE.Vector3();
  const add = (q) => {
    const key = [0, 1, 2].map((a) => Math.floor((q.getComponent(a) - gb.min.getComponent(a)) / CELL)).join();
    if (!cells.has(key)) cells.set(key, new THREE.Box3());
    cells.get(key).expandByPoint(q);
  };
  const idx = m.geometry.index,
    A = new THREE.Vector3(),
    B = new THREE.Vector3(),
    C = new THREE.Vector3(),
    n = idx ? idx.count : pos.count;
  for (let t = 0; t < n; t += 3) {
    // points across each triangle, no more than 5 mm apart, so a big flat face fills every cell it crosses
    const at = (k) => (idx ? idx.getX(t + k) : t + k);
    A.fromBufferAttribute(pos, at(0));
    B.fromBufferAttribute(pos, at(1));
    C.fromBufferAttribute(pos, at(2));
    const steps = Math.max(1, Math.ceil(Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) / 5));
    for (let i = 0; i <= steps; i++)
      for (let j = 0; j <= steps - i; j++) {
        const u = i / steps,
          w = j / steps;
        add(v.set(0, 0, 0).addScaledVector(A, 1 - u - w).addScaledVector(B, u).addScaledVector(C, w));
      }
  }
  const b = new CANNON.Body({ type: CANNON.Body.KINEMATIC, allowSleep: false });
  for (const c of cells.values()) {
    c.expandByScalar(1); // 1 mm all round: the cells' boxes overlap, so no gaps between them
    b.addShape(new CANNON.Box(v3(c.getSize(new THREE.Vector3()).multiplyScalar(0.0005))), v3(c.getCenter(new THREE.Vector3()).multiplyScalar(0.001)));
  }
  m.geometry.computeBoundingSphere();
  world.addBody(b);
  return { b, p, ctr: m.geometry.boundingSphere.center.clone().multiplyScalar(0.001), rad: m.geometry.boundingSphere.radius * 0.001 };
});
// many small boxes cost time: each arm part only collides with the tools within 1 cm of it this frame (each tool has its own collision group bit),
// so the engine's costly box-against-box test runs only where the arm really meets a tool, almost never
items.forEach((it, k) => (it.body.collisionFilterGroup = 2 << k));
const WC = new THREE.Vector3();
function nearMask(ctr, rad) {
  let mask = 0; // never the floor, the walls or the box: the engine would test a moving body against them every step, all for nothing
  for (const it of items) {
    const b = it.body;
    if (!b.world) continue;
    if (b.aabbNeedsUpdate) b.updateAABB();
    const lo = b.aabb.lowerBound,
      hi = b.aabb.upperBound,
      dx = Math.max(lo.x - ctr.x, 0, ctr.x - hi.x),
      dy = Math.max(lo.y - ctr.y, 0, ctr.y - hi.y),
      dz = Math.max(lo.z - ctr.z, 0, ctr.z - hi.z);
    if (dx * dx + dy * dy + dz * dz < (rad + 0.01) ** 2) mask |= b.collisionFilterGroup;
  }
  return mask;
}
const handBody = new CANNON.Body({ type: CANNON.Body.KINEMATIC, allowSleep: false });
handBody.addShape(new CANNON.Box(new CANNON.Vec3(0.045, 0.085, 0.013)), new CANNON.Vec3(0, 0.035, 0));
handBody.addShape(new CANNON.Box(new CANNON.Vec3(0.035, 0.18, 0.03)), new CANNON.Vec3(0, -0.035 - 0.19 * Math.cos(0.32), 0.19 * Math.sin(0.32)), new CANNON.Quaternion().setFromEuler(-0.32, 0, 0)); // the forearm, rising from the wrist
handBody.collisionFilterMask = ~1; // the tools only (not the static floor and walls, group 1)
// the fixed things a dragged tool can't go through: the tray's and the box's outer walls (a held tool is kinematic, so the physics wouldn't stop it)
const WALLS = [
  { x: TR.x, y: TR.y, yaw: 0, lb: { x0: -TR.L / 2 - TR.t, x1: TR.L / 2 + TR.t, y0: -TR.W / 2 - TR.t, y1: TR.W / 2 + TR.t, h: TR.H } },
  { x: BOX.x, y: BOX.y, yaw: BOX.a, lb: { x0: -BOX.L / 2 - BOX.t, x1: BOX.L / 2 + BOX.t, y0: -BOX.W / 2 - BOX.t, y1: BOX.W / 2 + BOX.t, h: BOX.H } },
];
const blocked = (it, x, y, yaw) => WALLS.some((w) => w !== drag?.out && overlap({ ...it, x, y, yaw }, w, 0.002));
const nowPose = (it) => {
  const e = it.o.matrix.elements;
  return { ...it, x: e[12], y: e[13], yaw: Math.atan2(e[1], e[0]) };
};
const SEE = 0.01; // a tool counts as moved (re-plan its pick) past 1 cm or ~3°
function physics(dt) {
  armBodies.forEach(({ b, p, ctr, rad }) => {
    drive(b, p.G.matrix, dt);
    b.collisionFilterMask = nearMask(WC.copy(ctr).applyMatrix4(p.G.matrix), rad);
  });
  if (intruder.visible !== handBody.inWorld) {
    handBody.inWorld = intruder.visible;
    handBody.ready = false;
    handBody.inWorld ? world.addBody(handBody) : world.removeBody(handBody);
  }
  if (handBody.inWorld) drive(handBody, intruder.matrix, dt);
  if (held) drive(held.body, bodyM(held, held.o.matrix), dt);
  if (drag) {
    let { x, y, z } = drag;
    if (drag.out) {
      // starting in the tray or the box: straight up over its rim, then along to the pointer
      const cur = nowPose(drag.it),
        up = drag.out.lb.h + 0.012;
      if (!overlap(cur, drag.out, 0.004)) drag.out = null; // clear of it: from here it settles as it goes
      else {
        z = Math.max(z, up);
        if (drag.it.o.matrix.elements[14] < up - 0.004) [x, y] = [cur.x, cur.y]; // still below the rim: straight up first
      }
    }
    drive(drag.it.body, bodyM(drag.it, new THREE.Matrix4().makeRotationZ(drag.yaw).setPosition(x, y, z)), dt, 0.6); // the dragged tool follows the pointer at a sane speed
  }
  items.forEach((it) => {
    if (it.frozen && it.state === "mat") {
      it.body.velocity.setZero();
      it.body.angularVelocity.setZero();
    }
  });
  world.step(1 / 240, dt, 12);
  items.forEach(floorGuard);
  items.forEach(restCheck);
  items.forEach((it) => {
    if (it.state !== "mat") return;
    const M = toolM(it),
      e = M.elements;
    if (it.spawn < 1) {
      const k = 0.001 + it.spawn;
      M.multiply(new THREE.Matrix4().makeScale(k, k, k));
    }
    it.o.matrix.copy(M);
    if (it === drag?.it || it.frozen) return;
    Object.assign(it, { x: e[12], y: e[13], z: Math.max(0, e[14]), yaw: Math.atan2(e[1], e[0]) });
    it.home = M.clone();
    if (
      ROUND.has(it.P.name) &&
      it.spawn >= 1 &&
      Math.abs(e[10]) < 0.9986 &&
      Math.abs(e[2]) < 0.25 &&
      it.body.velocity.length() < 0.05 &&
      lowestZ(it) < 0.003
    ) {
      const b = it.body.position,
        yaw = it.yaw,
        c = Math.cos(yaw),
        sn = Math.sin(yaw);
      place(it, b.x - (c * it.c.x - sn * it.c.y), b.y - (sn * it.c.x + c * it.c.y), yaw, 0);
      return;
    } // a round tool (screwdriver, pencil, probe) at rest on the mat, rolled about its length: it looks the same at any roll, so set it back to the pose the planner knows
    if (Math.hypot(it.x, it.y) > 1.2 || (!onMat(it) && !inBox(it))) {
      putBack(it);
      return;
    } // somehow off the mat (fell from the hand-over spot): back onto it
    const pp = it.pp;
    if (
      pp &&
      it.plan !== undefined &&
      (Math.hypot(it.x - pp[0], it.y - pp[1]) > SEE || Math.abs(wrap(it.yaw - pp[2])) > 0.05 || Math.abs(it.z - pp[3]) > 0.005)
    )
      it.plan = undefined;
    if (it.plan === undefined && !jobs.length && (it.body.sleepState === CANNON.Body.SLEEPING || it.body.velocity.length() < 0.005)) jobs.push({ it, g: planG(it) });
  });
}
items.forEach(plan); // which tools the arm can reach where they lie now
// ---------------- controls ----------------
const busy = () => mode !== "idle";
items.forEach((it) => {
  const b = document.createElement("button");
  b.innerHTML = `<span class=dot style="background:${COL[it.P.name]}"></span>${it.P.label}`;
  it.btn = b;
  b.onclick = () => {
    if (!busy() && it.state === "mat") pick(it);
  };
  $("tools").appendChild(b);
});
// "Go home": the arm finishes what it is doing (the hand-over, the tool on its way to the box, the dance move under way), then goes home
$("home").onclick = () => {
  if (!busy() || S.home) return;
  S.home = true;
  ui({ says: "“I'll go home after this”" });
  if (mode !== "dance") return; // a pick ends at home anyway; tidying stops once the tool in hand is in the box
  queue.length = 0;
  if (seg?.kind === "path") {
    let t = seg.t,
      i = 0;
    while (i < seg.durs.length && t > seg.durs[i]) t -= seg.durs[i++];
    seg.pts = seg.pts.slice(0, i + 2);
    seg.durs = seg.durs.slice(0, i + 1);
  } // to the end of the wave under way, then home
  goHome();
};
$("dance").onclick = () => {
  if (!busy()) dance();
};
const toggleStop = () => {
  S.estop = !S.estop;
  $("estop").classList.toggle("latched", S.estop);
  $("estop").textContent = S.estop ? "RELEASE E-STOP" : "EMERGENCY STOP";
};
$("estop").onclick = toggleStop;
$("sound").onclick = () => {
  soundOn = !soundOn;
  if (soundOn && !snd) soundInit();
  clearTimeout(snd.off);
  if (soundOn) snd.ac.resume();
  else {
    hush();
    snd.off = setTimeout(() => snd.ac.suspend(), 500); // once it has faded out, let go of the speakers: off means nothing is playing at all
  }
  $("sound").classList.toggle("on", soundOn);
  $("sound").textContent = soundOn ? "🔊 Sound: on" : "🔇 Sound: off";
  if (soundOn) say(lastSays || "“Ready when you are”");
};
$("tidy").onclick = () => {
  if (!busy()) tidy();
};
setTimeout(() => scatter(items), 600); // on load the tools rain down onto the mat at random spots
$("scramble").onclick = () => {
  if (busy()) return;
  emptyTray();
  scatter(items.filter((i) => i.state === "mat"));
}; // every tool on the mat or in the box, out to a random spot
const setSpeed = (v) => {
  S.speed = v;
  $("speed").value = v;
  $("speedv").textContent = v + "×";
};
$("speed").oninput = (e) => setSpeed(+e.target.value);
// ---------------- voice: the browser's own free speech recognition (Chrome, Edge, Safari). It only reports the words; plain code below decides what to do ----------------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null,
  micOn = false,
  sorryAt = -1e9;
const echo = (t) => {
  const w = (x) =>
      x
        .toLowerCase()
        .replace(/[^a-z ]/g, "")
        .split(/\s+/)
        .filter((v) => v.length > 2),
    a = w(t),
    b = new Set(w(lastSays || "")); // mostly the arm's own last words: an echo
  return a.length > 0 && a.filter((v) => b.has(v)).length / a.length > 0.6;
};
const WORDS = [
  [/screw ?driver/, "screwdriver"],
  [/cutter|snips|wire cutter/, "cutter"],
  [/eraser|rubber/, "eraser"],
  [/clay|ball/, "clay"],
  [/pencil/, "pencil"],
  [/forceps|tweezers/, "forceps"],
  [/hex|allen|alan/, "hexkey"],
  [/spanner|wrench/, "spanner"],
  [/knife|box cutter|stanley/, "knife"],
  [/probe|multimeter/, "probe"],
];
function heardVoice(raw) {
  const t = raw.toLowerCase(),
    b = (id) => $(id).click();
  if (/\b(stop|halt|freeze)\b/.test(t) && !/release|resume/.test(t)) {
    if (!S.estop) toggleStop();
  } else if (/release|resume|carry on|continue/.test(t)) {
    if (S.estop) toggleStop();
  } else if (/slow/.test(t)) setSpeed(0.25);
  else if (/normal speed|full speed|faster/.test(t)) setSpeed(1);
  else if (/tidy|clean up|put (everything|it all) away/.test(t)) b("tidy");
  else if (/scramble|shuffle|mess|unpack/.test(t)) b("scramble");
  else if (/dance/.test(t)) b("dance");
  else {
    const w = WORDS.find(([re]) => re.test(t)),
      it = w && items.find((i) => i.P.name === w[1]);
    if (!it) {
      const now = performance.now(),
        again = now - sorryAt < 15000;
      sorryAt = now; // say it once, not after every stray sound
      ui({ heard: `“${raw}”`, ...(again ? {} : { says: "“Sorry, I didn't catch a tool name. Try: screwdriver, please”" }) });
      return;
    }
    if (it.state !== "mat") {
      ui({ heard: `“${raw}”`, says: it.state === "tray" ? `“The ${short(it.P)} ${many(it.P) ? "are" : "is"} in the tray”` : `“The ${short(it.P)} ${many(it.P) ? "aren't" : "isn't"} on the mat”` });
      return;
    }
    if (busy()) {
      ui({ heard: `“${raw}”`, says: "“One moment, I'm busy”" });
      return;
    }
    pick(it);
  }
  $("heard").textContent = `“${raw}”`;
}
function micStart() {
  rec = new SR();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = (e) => {
    const r = e.results[e.results.length - 1];
    const t = r[0].transcript.trim();
    if (!r.isFinal || !t || talking || performance.now() - quietAt < 1500 || echo(t)) return;
    heardVoice(t);
  }; // skip what the arm itself said, and the tail end of it
  rec.onerror = (e) => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      micOn = false;
      micBtn();
      $("heard").textContent = "microphone blocked";
    }
  };
  rec.onend = () => {
    if (micOn && !talking)
      try {
        rec.start();
      } catch (e) {}
  }; // the browser ends it after a quiet spell: keep listening while it's on
  rec.start();
}
const micBtn = () => {
  $("mic").classList.toggle("on", micOn);
  $("mic").textContent = SR ? `🎤 Voice: ${micOn ? "on, listening" : "off"}` : "🎤 Voice: not in this browser (try Chrome, Edge or Safari)";
};
$("mic").onclick = () => {
  if (!SR) return;
  micOn = !micOn;
  micBtn();
  if (micOn) micStart();
  else rec?.stop();
};
micBtn();

addEventListener("keydown", (e) => {
  if (e.code === "Space") {
    e.preventDefault();
    toggleStop();
  }
});
const CAMS = [
  ["overhead", "Overhead RealSense"],
  ["gripper", "Gripper camera"],
  ["side", "Side webcam"],
  ["thermal", "Thermal 32×24"],
];
const CAMV = { overhead: "top", gripper: "grip", side: "side" }; // click a camera inset to ride along with it, click it again for the free view (the thermal one has no full view)
CAMS.forEach(([n, t]) => {
  $("cams").insertAdjacentHTML(
    "beforeend",
    `<div class=cam id=c_${n} ${CAMV[n] ? `data-v=${CAMV[n]} title="Click to look through this camera"` : ""}><span>${t}</span></div>`,
  );
  if (CAMV[n]) $("c_" + n).onclick = () => setView(view === CAMV[n] ? "free" : CAMV[n]);
});
// ---------------- views: the free 360° orbit, or ride along with one of the real cameras (click its inset, or keys 1-4) ----------------
const VIEWS = [
    ["free", "Free 360°"],
    ["top", "Overhead cam"],
    ["side", "Side cam"],
    ["grip", "Gripper cam"],
  ],
  RIDE = { top: "overhead", side: "side", grip: "gripper" };
let view = "free";
const rideCam = new THREE.PerspectiveCamera(50, 1, 0.005, 6);
rideCam.matrixAutoUpdate = false;
const viewCam = () => (RIDE[view] ? rideCam : cam);
let mainBoxes = true;
$("mainboxes").onclick = () => {
  mainBoxes = !mainBoxes;
  $("mainboxes").classList.toggle("on", mainBoxes);
  $("mainboxes").textContent = `Detection boxes: ${mainBoxes ? "on" : "off"}`;
};
function setView(v) {
  view = v;
  ctl.enabled = !RIDE[v];
  $("mainboxes").style.display = v === "top" ? "" : "none";
  [...$("views").children].forEach((b) => b.classList.toggle("on", b.dataset.v === v));
  document.querySelectorAll(".cam[data-v]").forEach((c) => c.classList.toggle("on", c.dataset.v === v));
  if (v === "free") {
    const p0 = cam.position.clone(),
      t0 = ctl.target.clone(),
      [P1, T1] = homeView();
    tween(0.9, (k) => {
      const e = smooth(k);
      cam.position.lerpVectors(p0, P1, e);
      ctl.target.lerpVectors(t0, T1, e);
    });
  }
}
// the free view's button; the cameras' buttons only show when their insets are hidden (a narrow screen), as there is then no other way to them
VIEWS.forEach(([v, t]) => {
  const b = document.createElement("button");
  b.textContent = t;
  b.dataset.v = v;
  if (RIDE[v]) b.className = "ride";
  b.onclick = () => setView(v);
  $("views").appendChild(b);
});
setView("free"); // the cameras are picked by clicking their insets
addEventListener("keydown", (e) => {
  const n = +e.key;
  if (n >= 1 && n <= VIEWS.length && !e.metaKey && !e.ctrlKey) setView(VIEWS[n - 1][0]);
});
// ---------------- render loop ----------------
let CW = 0,
  CH_ = 0,
  camW = 0,
  camH = 0,
  camsOn = true;
const bx = $("boxes"),
  g2 = bx.getContext("2d");
// where inset i sits: x and y from the canvas's bottom left (for WebGL), and its top in page terms (for the boxes)
const insetAt = (i) => {
    const col = i % 2,
      row = Math.floor(i / 2),
      x = 10 + col * (camW + 6),
      yTop = CH_ - 10 - (2 - row) * camH - (1 - row) * 6;
    return [x, CH_ - yTop - camH, yTop];
  },
  insetBox = (i) => [insetAt(i)[0], insetAt(i)[2]];
// a number that changes whenever anything visible moves, appears, disappears or fades; and one for the view
function sceneSig() {
  let s = 0,
    k = 1;
  sc.traverseVisible((o) => {
    const e = o.matrixWorld.elements;
    s += k * (e[0] + e[1] * 1.3 + e[2] * 1.7 + e[4] * 2.3 + e[5] * 2.9 + e[6] * 3.3 + e[12] * 3.1 + e[13] * 3.7 + e[14] * 4.3);
    if (o.material?.transparent) s += k * (o.material.opacity + o.material.color.r * 0.71 + o.material.color.g * 0.29); // fades, and the drop marker turning red or green
    k += 0.37;
  });
  return s;
}
function viewSig() {
  const e = (RIDE[view] ? cams[RIDE[view]] : cam).matrixWorld.elements;
  return e[0] + e[1] * 1.3 + e[2] * 1.7 + e[4] * 2.3 + e[5] * 2.9 + e[6] * 3.3 + e[12] * 3.1 + e[13] * 3.7 + e[14] * 4.3 + CW * 5.1 + CH_ * 5.3 + PR * 7 + VIEWS.findIndex((v) => v[0] === view) * 11 + (mainBoxes ? 13 : 0) + (camsOn ? 17 : 0);
}
let lastObj = NaN,
  lastView = NaN,
  thermDirty = true,
  slowT = 0,
  slowMs = 16,
  slowAt = 0;
// frames drawn back to back that come slower than ~26 a second for a while (a weak graphics chip): draw fewer pixels, a quarter step at a time, down to one per screen point
function slowCheck(now) {
  if (slowT && now - slowT < 250) slowMs += (now - slowT - slowMs) * 0.05;
  slowT = now;
  if (PR > 1 && slowMs > 38 && now > 8000 && now - slowAt > 2500) {
    PR = Math.max(1, PR - 0.25);
    r.setPixelRatio(PR);
    resize();
    slowAt = now;
    slowMs = 16;
  }
}
let camRect = null; // where the insets sit on the boxes canvas (for the hole in the main view's boxes)
function resize() {
  CW = stage.clientWidth;
  CH_ = stage.clientHeight;
  r.setSize(CW, CH_);
  cam.aspect = CW / CH_;
  cam.updateProjectionMatrix();
  camW = Math.round(clamp(CW * 0.16, 120, 230));
  camH = Math.round(camW * 0.75);
  CAMS.forEach(([n]) => Object.assign($("c_" + n).style, { width: camW + "px", height: camH + "px" }));
  camsOn = CW > 480;
  $("cams").style.display = camsOn ? "" : "none"; // the camera insets, unless the stage is too narrow for them
  document.querySelectorAll("#views .ride").forEach((b) => (b.hidden = camsOn));
  bx.width = CW * devicePixelRatio;
  bx.height = CH_ * devicePixelRatio;
  Object.assign(bx.style, { width: CW + "px", height: CH_ + "px" });
  thermDirty = true;
  camRect = null;
}
addEventListener("resize", resize);
resize();
const PAIRS = new Map();
let pairT = 0; // tools touching or stacked, as the detector sees them: re-checked 5 times a second
function crowd() {
  const on = items.filter((it) => it.state === "mat" && it.spawn > 0.9),
    W = new Map(),
    out = new Map();
  on.forEach((it) => {
    const M = toolM(it),
      st = Math.max(1, Math.floor(it.verts.length / 40)),
      P = [];
    for (let k = 0; k < it.verts.length; k += st) P.push(it.verts[k].clone().applyMatrix4(M));
    W.set(it, P);
    it.hid = 0;
  });
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const A = on[i],
        B = on[j],
        PA = W.get(A),
        PB = W.get(B);
      let gap = 1,
        over = 0;
      for (const p of PA)
        for (const q of PB) {
          const dx = p.x - q.x,
            dy = p.y - q.y,
            dz = p.z - q.z;
          gap = Math.min(gap, Math.sqrt(dx * dx + dy * dy + dz * dz));
        }
      if (gap > 0.012) continue;
      const [lo, hi] = A.z + A.lb.h / 2 < B.z + B.lb.h / 2 ? [A, B] : [B, A],
        PL = W.get(lo),
        PH = W.get(hi); // the lower one is partly hidden under the upper one
      for (const p of PL) if (PH.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 0.006 && q.z > p.z + 0.002)) over++;
      lo.hid = Math.max(lo.hid, over / PL.length);
      const stacked = over > 0;
      out.set(A.P.name + "|" + B.P.name, { A, B, stacked });
    }
  return out;
}
function drawBoxes(views, paint) {
  // YOLO-style boxes on the overhead camera (its inset, and the main view when riding it), like the dashboard: tools still on the mat.
  // The detector runs every frame (the arm goes by what it sees); the boxes are drawn again only when the picture under them was
  const DET = { clay: "clay_ball", hexkey: "hex_key", knife: "utility_knife", probe: "probe" },
    now = performance.now();
  if (now - pairT > 200) {
    pairT = now;
    const pairs = crowd(),
      grp = new Map(),
      cl = new Map();
    // touching tools form groups; in each group one tool, picked at random once (its fixed rank), is the one the detector now and then loses into a neighbour's box: always the same one, into the same neighbour, under the neighbour's name
    const root = (t) => (grp.get(t) === t || !grp.has(t) ? t : root(grp.get(t)));
    for (const { A, B } of pairs.values()) {
      A.rank ??= Math.random();
      B.rank ??= Math.random();
      grp.set(root(A), root(B));
      if (!grp.has(root(B))) grp.set(root(B), root(B));
    }
    const weakOf = new Map();
    for (const { A, B } of pairs.values())
      for (const t of [A, B]) {
        const r = root(t),
          w = weakOf.get(r);
        if (!w || t.rank > w.rank) weakOf.set(r, t);
      }
    for (const w of weakOf.values()) {
      let best = null;
      for (const c of pairs.values()) {
        const o = c.A === w ? c.B : c.B === w ? c.A : null;
        if (o && (!best || o.rank > best.o.rank)) best = { o, stacked: c.stacked };
      }
      if (best) cl.set(w.P.name + "|" + best.o.P.name, { A: best.o, B: w, stacked: best.stacked });
    }
    // now and then that pair reads as one blob: one box round both, less sure. Re-decided every 1-2.5 s, more often for a stack
    for (const [k, c] of cl) {
      const old = PAIRS.get(k);
      c.merge = old && now < old.until ? old.merge : Math.random() < (c.stacked ? 0.45 : 0.3);
      c.until = old && now < old.until ? old.until : now + 1000 + Math.random() * 1500;
    }
    PAIRS.clear();
    cl.forEach((c, k) => PAIRS.set(k, c));
  }
  const tcp = new THREE.Vector3().setFromMatrixPosition(fkTcp(qs));
  // the confidence a detector gives: steady per tool, flickering a point or two frame to frame, lower while the tool moves, the gripper hangs over it or another tool lies on it; under 50% the box drops out
  const seen = items
    .filter((it) => it.state === "mat" && it.spawn > 0.9)
    .map((it) => {
      const v = it.body.velocity.length(),
        near = Math.hypot(tcp.x - it.x, tcp.y - it.y);
      const base = 87 + ([...it.P.name].reduce((h, c) => h + c.charCodeAt(0), 0) % 8),
        cover = tcp.z < 0.2 ? clamp(1 - near / 0.07, 0, 1) * (1 - tcp.z / 0.2) * 55 : 0;
      it.cn = clamp((it.cn || 0) * 0.98 + (Math.random() - 0.5) * 0.7, -2.5, 2.5);
      const want = base + it.cn - (it === drag?.it || v > 0.02 ? 14 : 0) - cover - (it.hid || 0) * 130;
      it.conf = it.conf == null ? want : it.conf + (want - it.conf) * 0.12;
      it.o.updateMatrixWorld(true);
      return {
        it,
        name: DET[it.P.name] || it.P.name,
        col: COL[it.P.name],
        conf: Math.min(99, Math.round(it.conf)),
        bb: new THREE.Box3().setFromObject(it.o),
      };
    });
  const by = new Map(seen.map((d) => [d.it, d])),
    boxes = [];
  PAIRS.forEach((c) => {
    const A = by.get(c.A),
      B = by.get(c.B);
    if (!c.merge || !A || !B || A.gone || B.gone) return;
    A.gone = B.gone = true;
    boxes.push({ ...A, conf: Math.round(A.conf * 0.88), bb: A.bb.clone().union(B.bb) });
  });
  seen.forEach((d) => {
    if (!d.gone) boxes.push(d);
  });
  detN++;
  boxes.forEach((d) => d.conf >= 50 && (d.it.seenN = detN)); // the tool has a box under its own name: the arm knows where it is (one merged into another's box doesn't)
  if (!paint) return;
  g2.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  g2.clearRect(0, 0, CW, CH_);
  if (!views.length) return;
  const V = new THREE.Vector3();
  if (!camRect) {
    const c = $("cams").getBoundingClientRect(),
      s = g2.canvas.getBoundingClientRect();
    camRect = [c.right - s.left, c.top - s.top, -c.width, c.height];
  }
  for (const [cm, x0, y0, w, h, big] of views) {
    g2.save();
    g2.beginPath();
    g2.rect(x0, y0, w, h);
    if (big && camsOn) g2.rect(...camRect); // the main view's boxes stay off the camera insets (a hole, drawn the other way round)
    g2.clip("evenodd");
    const fs = big ? 13 : 9,
      lh = fs + 3,
      pad = big ? 4 : 2;
    boxes
      .filter((d) => d.conf >= 50)
      .forEach(({ bb, col, name, conf }) => {
        let a = 1e9,
          b = 1e9,
          c = -1e9,
          d = -1e9;
        for (let k = 0; k < 8; k++) {
          V.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).project(cm);
          const x = x0 + ((V.x + 1) / 2) * w,
            y = y0 + ((1 - V.y) / 2) * h;
          a = Math.min(a, x);
          c = Math.max(c, x);
          b = Math.min(b, y);
          d = Math.max(d, y);
        }
        a -= pad;
        b -= pad;
        c += pad;
        d += pad;
        g2.strokeStyle = g2.fillStyle = col;
        g2.lineWidth = big ? 2 : 1.5;
        g2.strokeRect(a, b, c - a, d - b);
        g2.font = `600 ${fs}px system-ui`;
        const t = `${name} ${conf}%`;
        g2.fillRect(a - 0.75, b - lh, g2.measureText(t).width + 6, lh);
        g2.fillStyle = "#fff";
        g2.fillText(t, a + 2, b - lh * 0.25);
      });
    g2.restore();
  }
}
let last = performance.now(),
  wasHeld = "";
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  step(dt);
  for (let i = anim.length - 1; i >= 0; i--) {
    const a = anim[i];
    a.t += dt;
    const k = clamp(a.t / a.dur, 0, 1);
    a.fn(k);
    if (k >= 1) {
      anim.splice(i, 1);
      a.done && a.done();
    }
  }
  servo(dt);
  soundFrame();
  const T = fk(qs);
  parts.forEach((p) => {
    p.G.matrix.copy(T[p.link]).multiply(p.V);
  });
  if (held) held.o.matrix.copy(T.tcp).multiply(held.off);
  physics(dt);
  stepJob(jobs[0]?.then ? 8 : 4); // a grip check: a little each frame (one someone is waiting on gets more)
  const GM = T.tcp.clone().multiply(GRIPCAM_LOCAL);
  bodies.gripper.matrix.copy(GM);
  cams.gripper.matrix.copy(GM);
  cams.gripper.updateMatrixWorld(true);
  const [st, why] = safety();
  setIf($("safety"), "className", "card " + st);
  setIf($("st"), "textContent", st);
  setIf($("why"), "textContent", why);
  const held_ = st === "STOP" && (seg || queue.length);
  if (held_ && !wasHeld) {
    wasHeld = $("armsub").textContent;
    $("armsub").textContent = "holding still (STOP)";
  } else if (!held_ && wasHeld) {
    $("armsub").textContent = wasHeld;
    wasHeld = "";
  }
  setIf($("tidy"), "disabled", busy());
  setIf($("scramble"), "disabled", busy());
  items.forEach((it) => {
    const ib = inBox(it);
    if (it.btn.classList.contains("inbox") !== ib) it.btn.classList.toggle("inbox", ib);
    const lost = !ib && it.state === "mat" && !found(it);
    if (it.btn.classList.contains("lost") !== lost) it.btn.classList.toggle("lost", lost);
    setIf(it.btn, "disabled", busy() || it.state !== "mat" || ib || lost);
    const tr = it.state === "tray";
    if (it.btn.classList.contains("tray") !== tr) it.btn.classList.toggle("tray", tr);
    const far = !ib && !lost && it.plan === null && it.why !== "turn",
      tn = !ib && !lost && it.plan === null && it.why === "turn";
    if (it.btn.classList.contains("far") !== far) it.btn.classList.toggle("far", far);
    if (it.btn.classList.contains("turn") !== tn) it.btn.classList.toggle("turn", tn);
  });
  zoneK = Math.max(0, zoneK - dt);
  zone.material.opacity = drag ? 0.2 : 0.2 * clamp(zoneK, 0, 1);
  if (sel) {
    const e = sel.o.matrix.elements; // under the tool where it is now: while dragged it trails the pointer (its speed is capped), and the circle goes with the tool
    marker.position.x = e[12];
    marker.position.y = e[13];
    marker.visible = sel.state === "mat" && (drag || zoneK > 0 || hover === sel);
  }
  setIf($("dance"), "disabled", busy());
  if (!busy()) S.home = false;
  setIf($("home"), "disabled", !busy() || S.home);
  setIf($("home"), "textContent", S.home ? "🏠 Going home next" : "🏠 Go home");
  ctl.update();
  sc.updateMatrixWorld(true);
  // draw only when something changed: nothing moved and the view is the same, so the canvas keeps its last picture.
  // A frame that draws draws it all (the browser keeps no part of the last one); the shadows and the thermal picture only when something moved
  const os = sceneSig(),
    vs = viewSig(),
    moved = os !== lastObj;
  if (moved) {
    lastObj = os;
    r.shadowMap.needsUpdate = true;
    thermDirty = true;
  }
  const thermNow = camsOn && thermDirty,
    draw = moved || vs !== lastView || thermNow;
  lastView = vs;
  if (draw) {
    r.setScissorTest(false);
    r.setViewport(0, 0, CW, CH_);
    if (RIDE[view]) {
      const c = cams[RIDE[view]];
      rideCam.matrix.copy(c.matrix);
      rideCam.aspect = CW / CH_;
      // a tall stage (a phone) keeps the camera's whole width in view, rather than a slice of its middle
      const hw = Math.tan(((c.fov / 2) * Math.PI) / 180) * c.aspect;
      rideCam.fov = Math.max(c.fov, (2 * Math.atan(hw / rideCam.aspect) * 180) / Math.PI);
      rideCam.updateProjectionMatrix();
      rideCam.updateMatrixWorld(true);
      const b = bodies[RIDE[view]];
      b.visible = false;
      r.render(sc, rideCam);
      b.visible = true;
    } else r.render(sc, cam);
    if (thermNow) {
      // after the main view: that render took the shadows, with every camera body in them
      thermDirty = false;
      bodies.thermal.visible = bodies.side.visible = false;
      renderThermal();
      bodies.thermal.visible = bodies.side.visible = true;
    }
    if (camsOn) {
      r.setScissorTest(true);
      CAMS.forEach(([n], i) => {
        const [x, y] = insetAt(i);
        r.setViewport(x, y, camW, camH);
        r.setScissor(x, y, camW, camH);
        if (n === "thermal") r.render(quadScene, quadCam);
        else {
          const b = bodies[n];
          b.visible = false;
          r.render(sc, cams[n]);
          b.visible = true;
        }
      });
      r.setScissorTest(false);
    }
    slowCheck(now);
  } else slowT = 0;
  const bv = [];
  if (camsOn) bv.push([cams.overhead, ...insetBox(0), camW, camH]);
  if (view === "top" && mainBoxes) bv.push([rideCam, 0, 0, CW, CH_, true]);
  drawBoxes(bv, draw);
requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
