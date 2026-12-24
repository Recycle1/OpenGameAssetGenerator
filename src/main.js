import "./style.css";
import { initUpdaterUi } from "./updater.js";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import JSZip from "jszip";
const N = 16,
  M = 12,
  C = 40;
function bounds() {
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  const add = (x, z) => {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  };
  for (const k of floors) {
    const [x, z] = k.split(",").map(Number);
    add(x, z);
    add(x + 1, z + 1);
  }
  for (const k of walls.keys()) {
    const [a, x, z] = k.split(",");
    add(+x, +z);
    add(+x + (a === "h" ? 1 : 0), +z + (a === "v" ? 1 : 0));
  }
  return Number.isFinite(x0)
    ? { x0, z0, x1, z1 }
    : { x0: 0, z0: 0, x1: N, z1: M };
}
const cfg = {
  tile: 64,
  thick: 32,
  height: 96,
  doorW: 48,
  doorH: 80,
  elevation: 45,
  azimuth: 0,
  lightX: -500,
  lightZ: 400,
  resolution: 2048,
  styleMix: 0.5,
  doorTint: 1,
  castPower: 0.18,
  softness: 9,
  edgeWidth: 2.4,
  edgeDark: 0.5,
  edgeMix: 0.8,
  edgeSmooth: 0.5,
  aoStrength: 0.48,
  relief: 0.18,
  saturation: 0.92,
};
const renderKeys = ["lightX","lightZ","styleMix","doorTint","castPower","softness","edgeWidth","edgeDark","edgeMix","edgeSmooth","aoStrength","relief","saturation"];
const renderDefaults = Object.fromEntries(renderKeys.map(k=>[k,cfg[k]]));
function resetRender(){for(const k of renderKeys){cfg[k]=renderDefaults[k]; $("#p-"+k).value=cfg[k];} updateLight(); syncArt(); refreshInk(); if(studio.open) show(); draw();}
let floors = new Set(),
  walls = new Map(),
  mode = "floor",
  erase = false;
const key = (x, y) => `${x},${y}`;
const edgeKey = (axis, x, y) => `${axis},${x},${y}`;
document.querySelector("#app").innerHTML =
  `<header>Game Asset Generator · 地图资产编辑器</header><main><aside><div id="flow"></div><hr><b>绘制工具</b><div id="tools"></div><button id="erase">擦除：关</button><p>地板：点击或拖动格子。墙体、门洞：点击最近的网格边。擦除独立开关，仅作用于当前工具。墙体拖动锁定直线。滚轮缩放，鼠标中键平移。门洞必须位于已有墙体上。</p><hr><b>几何与视角</b><div id="params"></div><button id="resetRender">重置渲染参数</button><button id="camera">应用相机角度</button><button id="front">正视图</button><button id="fit">适配视图</button><hr><button id="demo">示例地图</button><button id="clear">清空</button><button id="save">保存 JSON</button><button id="load">载入 JSON</button><input id="file" type="file" accept=".json" hidden><button id="export">原始控制图 ZIP</button><div id="status"></div></aside><section><h3>平面布局</h3><div id="planWrap"><canvas id="plan" width="${N * C}" height="${M * C}"></canvas></div><div><button id="planMinus">−</button><button id="planPlus">＋</button><button id="planFit">适配全部地图</button></div><h3>可复用贴图清单</h3><div id="assets"></div><p style="padding:12px">蓝灰：地板 · 绿：外墙 · 黄：内墙 · 蓝：门洞</p></section><section><h3>3D 正交预览</h3><div id="view"></div><small style="padding:10px">左键旋转 · 滚轮缩放 · 右键平移</small></section></main>`;
const $ = (s) => document.querySelector(s),
  status = (s) => ($("#status").textContent = s);
for (const [v, t] of [
  ["floor", "地板"],
  ["outer", "外墙"],
  ["inner", "内墙"],
  ["door", "门洞"],
]) {
  const b = document.createElement("button");
  b.textContent = t;
  b.dataset.mode = v;
  b.onclick = () => {
    mode = v;
    document
      .querySelectorAll("#tools button")
      .forEach((e) => e.classList.toggle("active", e === b));
  };
  $("#tools").append(b);
}
$("#tools button").click();
$("#erase").onclick = () => {
  erase = !erase;
  $("#erase").textContent = "擦除：" + (erase ? "开" : "关");
  $("#erase").classList.toggle("active", erase);
};
const params = [
  ["tile", "地块尺寸", 16, 256],
  ["thick", "墙厚", 2, 128],
  ["height", "墙高", 8, 512],
  ["doorW", "门宽", 4, 256],
  ["doorH", "门高", 4, 512],
  ["elevation", "俯视角", 0, 89],
  ["azimuth", "水平角", -180, 180],
  ["lightX", "光源 X", -2000, 2000],
  ["lightZ", "光源 Z", -2000, 2000],
  ["resolution", "导出分辨率", 256, 4096],
  ["styleMix", "美术强度", 0, 1],
  ["castPower", "投影浓度", 0, 1],
  ["softness", "投影柔化 px", 0, 32],
  ["doorTint", "门楣标色", 0, 1],
  ["edgeWidth", "描边宽度 px", 0, 5],
  ["edgeDark", "描边深度", 0, 1],
  ["edgeMix", "局部颜色混合", 0, 1],
  ["edgeSmooth", "描边采样平滑", 0, 1],
  ["aoStrength", "接触阴影", 0, 1],
  ["relief", "立面明暗", 0, 0.5],
  ["saturation", "饱和度", 0, 1.5],
];
for (const [k, t, min, max] of params) {
  const l = document.createElement("label");
  l.innerHTML = `${t}<input type="number" step="any" id="p-${k}" min="${min}" max="${max}" value="${cfg[k]}">`;
  $("#params").append(l);
  l.lastChild.onchange = (e) => {
    cfg[k] = Math.max(
      min,
      Math.min(
        max,
        e.target.value.trim() !== "" && Number.isFinite(Number(e.target.value))
          ? Number(e.target.value)
          : cfg[k],
      ),
    );
    e.target.value = cfg[k];
    if (k === "tile" || k === "thick" || k === "height") rebuild();
    if (k.startsWith("light")) updateLight();
    syncArt();
    if (["edgeMix","edgeSmooth"].includes(k)) refreshInk();
    if (
      ["edgeWidth", "edgeDark", "aoStrength", "relief", "saturation"].includes(
        k,
      )
    )
      syncArt();
    if (k === "elevation" || k === "azimuth") applyCamera();
    draw();
  };
}
$("#resetRender").onclick=resetRender;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x252b35);
const camera = new THREE.OrthographicCamera(-600, 600, 450, -450, 1, 10000);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$("#view").append(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
// Keep the actual camera orientation inside the range the angle inputs allow:
// top-down (俯视角 89) down to level (俯视角 0), never below the floor.
controls.minPolarAngle = THREE.MathUtils.degToRad(90 - 89);
controls.maxPolarAngle = Math.PI / 2;
let syncingCamera = false;
scene.add(new THREE.AmbientLight(0xfff1dd, 0.95));
const light = new THREE.DirectionalLight(0xfff5e5, 1.45);
light.castShadow = true;
light.shadow.mapSize.set(2048, 2048);
light.shadow.bias = -0.0002;
light.shadow.normalBias = 1;
scene.add(light, light.target);
const group = new THREE.Group();
scene.add(group);
const mats = {
  floor: new THREE.MeshStandardMaterial({ color: 0x9b9e9d, roughness: 1 }),
  face: new THREE.MeshStandardMaterial({ color: 0x858b90, roughness: 1 }),
  top: new THREE.MeshStandardMaterial({ color: 0xc9c9bf, roughness: 1 }),
};
const preview = Object.fromEntries(
  Object.entries({
    outer_face: 0x718e80,
    outer_top: 0xa9c4b4,
    inner_face: 0xb39b70,
    inner_top: 0xe2d1a5,
  }).map(([k, color]) => [
    k,
    new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 }),
  ]),
);
// V6: screen-pixel edge ribbons and texture-independent stylized shading.
const art = {
  width: { value: cfg.edgeWidth },
  dark: { value: cfg.edgeDark },
  ao: { value: cfg.aoStrength },
  relief: { value: cfg.relief },
  sat: { value: cfg.saturation },
  viewport: { value: new THREE.Vector2(1, 1) },
  footprint: { value: null },
  region: { value: new THREE.Vector3(0, 0, 1) },
  span: { value: new THREE.Vector2(1, 1) },
  height: { value: cfg.height },
};
function syncArt() {
  mood.amount.value = cfg.styleMix;
  mood.mark.value = cfg.doorTint;
  mood.tile.value = cfg.tile;
  mood.light.value.set(cfg.lightX, 1000, cfg.lightZ).normalize();
  art.width.value = cfg.edgeWidth;
  art.dark.value = cfg.edgeDark;
  art.ao.value = cfg.aoStrength;
  art.relief.value = cfg.relief;
  art.sat.value = cfg.saturation;
  art.height.value = cfg.height;
}
function isSurface(o) {
  return o.isMesh && o.userData.kind !== "outline";
}
const lineMat = new THREE.ShaderMaterial({
  uniforms: { width: art.width, dark: art.dark, viewport: art.viewport },
  depthWrite: false,
  transparent: true,
  side: 2,
  vertexShader: `attribute vec3 other; attribute float side; attribute float weight; attribute vec3 ink; uniform vec2 viewport; uniform float width; varying vec3 vInk; varying float vSide; void main(){vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.); vec4 b=projectionMatrix*modelViewMatrix*vec4(other,1.); vec2 d=(b.xy/b.w-a.xy/a.w)*viewport; vec2 n=vec2(-d.y,d.x)/max(length(d),.001); a.xy+=n*side*width*weight/viewport*a.w; a.z-=0.000015*a.w; gl_Position=a; vInk=ink; vSide=side*sign(d.x+.00001*d.y);}`,
  fragmentShader:
    `uniform float dark; uniform float width; varying vec3 vInk; varying float vSide; void main(){if(width<.01)discard; gl_FragColor=vec4(vInk*(1.-dark*.85),1.-smoothstep(.65,1.,abs(vSide))); #include <colorspace_fragment> }`.replace(
      "#include <colorspace_fragment>",
      "\n#include <colorspace_fragment>\n",
    ),
});
function edgeMesh(edges) {
  const pos = [],
    other = [],
    side = [],
    weight = [],
    ink = [],
    types = [];
  const samples=[];
  for (const original of edges.values()) {
    const count=Math.max(1,Math.ceil(Math.hypot(...original.u.map((v,i)=>v-original.v[i]))/8));
    for(let part=0;part<count;part++){
    const e={...original,u:original.u.map((v,i)=>v+(original.v[i]-v)*part/count),v:original.u.map((v,i)=>v+(original.v[i]-v)*(part+1)/count)};
    if (e.n.size < 2) continue;
    const horizontal = e.u[1] === e.v[1],
      top = horizontal && e.u[1] > 0;
    const w = top ? 1.12 : horizontal ? 0.54 : 0.86;
    const c = new THREE.Color(e.type === 2 ? 0x718e80 : 0xb39b70);
    for (const [a, b, t] of [
      [e.u, e.v, -1],
      [e.u, e.v, 1],
      [e.v, e.u, -1],
      [e.u, e.v, -1],
      [e.v, e.u, -1],
      [e.v, e.u, 1],
    ]) {
      pos.push(...a);
      other.push(...b);
      side.push(t);
      weight.push(w);
      ink.push(c.r, c.g, c.b);
      types.push(e.type);
      samples.push({p:a, faces:e.faces});
    }
  }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v, n] of [
    ["position", pos, 3],
    ["other", other, 3],
    ["side", side, 1],
    ["weight", weight, 1],
    ["ink", ink, 3],
  ])
    g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
  const m = new THREE.Mesh(g, lineMat);
  m.userData.kind = "outline";
  m.userData.edgeTypes = types;
  m.userData.samples=samples;
  m.frustumCulled = false;
  m.renderOrder = 10;
  m.onBeforeRender = (r) => r.getDrawingBufferSize(art.viewport.value);
  return m;
}
const mood = {
  amount: { value: 1 },
  tile: { value: 64 },
  mark: { value: 1 },
  light: { value: new THREE.Vector3() },
};
function updateFootprint(volumes) {
  const b = bounds(),
    t = cfg.tile,
    x = (b.x0 - 1) * t,
    z = (b.z0 - 1) * t,
    w = (b.x1 - b.x0 + 2) * t,
    h = (b.z1 - b.z0 + 2) * t;
  const s = Math.min(2, 2048 / Math.max(w, h)),
    a = document.createElement("canvas");
  a.width = Math.ceil(w * s);
  a.height = Math.ceil(h * s);
  const g = a.getContext("2d"),
    c = a.cloneNode(),
    u = c.getContext("2d");
  function union(top) {
    g.clearRect(0, 0, a.width, a.height);
    g.beginPath();
    for (const v of volumes)
      if (top ? v.y1 === cfg.height : v.y0 === 0)
        g.rect(
          (v.x0 - x) * s,
          (v.z0 - z) * s,
          (v.x1 - v.x0) * s,
          (v.z1 - v.z0) * s,
        );
    g.fill();
  }
  const rgb = u.createImageData(a.width, a.height);
  function channel(k, r) {
    u.clearRect(0, 0, c.width, c.height);
    u.filter = "blur(" + Math.max(0.5, r * t * s) + "px)";
    u.drawImage(a, 0, 0);
    const d = u.getImageData(0, 0, c.width, c.height).data;
    for (let j = 0; j < d.length; j += 4) {
      rgb.data[j + k] = d[j + 3];
      rgb.data[j + 3] = 255;
    }
  }
  union(false);
  channel(0, 0.085);
  channel(1, 0.46);
  union(true);
  channel(2, 0.038);
  u.putImageData(rgb, 0, 0);
  art.footprint.value?.dispose();
  const tex = new THREE.Texture(c);
  tex.flipY = false;
  tex.needsUpdate = true;
  art.footprint.value = tex;
  art.region.value.set(x, z, 0);
  art.span.value.set(c.width / s, c.height / s);
  syncArt();
}
function stylize(mat) {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      artAO: art.ao,
      artRelief: art.relief,
      artSat: art.sat,
      artFoot: art.footprint,
      artRegion: art.region,
      artSpan: art.span,
      artHeight: art.height,
      strength: mood.amount,
      tileSize: mood.tile,
      markDoor: mood.mark,
      sunDir: mood.light,
    });
    shader.vertexShader =
      "varying vec3 wp; varying vec3 wn;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nwp=(modelMatrix*vec4(position,1.)).xyz; wn=normalize(mat3(modelMatrix)*normal);",
      );
    shader.fragmentShader =
      `varying vec3 wp; varying vec3 wn; uniform float artAO,artRelief,artSat,artHeight,strength,tileSize,markDoor;uniform sampler2D artFoot; uniform vec3 artRegion,sunDir;uniform vec2 artSpan;
float hashArt(vec2 p){vec3 v=fract(p.xyx*vec3(.1031,.103,.0973));v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
` +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
vec2 uvArt=(wp.xz-artRegion.xy)/artSpan;
vec3 occ=texture2D(artFoot,uvArt).rgb;
vec2 gridArt=wp.xz/tileSize;
float yArt=wp.y/artHeight;
float lowArt=1.-smoothstep(0.,.24,yArt);
float highArt=smoothstep(.79,1.,yArt);
vec3 srcArt=diffuseColor.rgb;
vec3 colArt=mix(vec3(dot(srcArt,vec3(.2126,.7152,.0722))),srcArt,artSat);
float variation=(hashArt(floor(gridArt*4.))-.5);
float grit=hashArt(floor(vec2(wp.x+wp.z*.7,wp.z+wp.y)))-.5;
float aoArt=0.;
if(wn.y>.9&&wp.y<.1){
aoArt=artAO*(1.14*occ.r+.95*occ.g);
// V8: no arbitrary floor illumination pools.
}else if(wn.y>.9){
vec2 d=tileSize*.035/artSpan;
float bevel=texture2D(artFoot,uvArt-vec2(d.x,0.)).b-texture2D(artFoot,uvArt+vec2(d.x,0.)).b+texture2D(artFoot,uvArt-vec2(0.,d.y)).b-texture2D(artFoot,uvArt+vec2(0.,d.y)).b;
colArt*=.78+artRelief*1.1-bevel*.96;
colArt+=vec3(.12,.095,.07)*max(0.,-bevel);
float door=markDoor*(1.-smoothstep(.04,.21,occ.r));
colArt=mix(colArt,vec3(.10,.25,.245)+vec3(.22,.28,.21)*smoothstep(.7,.95,occ.b),door*.93);
}else{
vec2 delta=wn.xz*tileSize/artSpan;
float corner=max(0.,texture2D(artFoot,uvArt+delta*.19).g-.34);
aoArt=artAO*(lowArt*.86+highArt*.58+corner*1.35);
colArt*=.84+artRelief*(dot(wn,sunDir)-.2);
colArt*=1.-.27*smoothstep(.96,.99,yArt);
colArt+=vec3(.075,.063,.043)*(1.-smoothstep(.003,.012,abs(yArt-.946)));
}
colArt*=mix(vec3(1.),vec3(.145,.205,.30),clamp(aoArt,0.,1.));
colArt*=1.+grit*.037;
diffuseColor.rgb=mix(srcArt,max(vec3(0.),colArt),strength);`,
      );
  };
  mat.customProgramCacheKey = () => "art7";
  return mat;
}
for (const m of [...Object.values(mats), ...Object.values(preview)]) stylize(m);
function meshBox(x, y, z, w, h, d, kind) {
  if (w <= 0 || h <= 0 || d <= 0) return;
  const g = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(
    g,
    kind === "floor"
      ? mats.floor
      : [mats.face, mats.face, mats.top, mats.face, mats.face, mats.face],
  );
  mesh.position.set(x, y, z);
  mesh.castShadow = kind !== "floor";
  mesh.receiveShadow = true;
  mesh.userData = { kind, id: kind };
  group.add(mesh);
  return mesh;
}
function updateLight() {
  const b = bounds(),
    x = ((b.x0 + b.x1) * cfg.tile) / 2,
    z = ((b.z0 + b.z1) * cfg.tile) / 2;
  light.target.position.set(x, 0, z);
  light.position.set(x + cfg.lightX, 1000, z + cfg.lightZ);
  const s = Math.max(1, b.x1 - b.x0, b.z1 - b.z0) * cfg.tile * 1.5;
  Object.assign(light.shadow.camera, {
    left: -s,
    right: s,
    top: s,
    bottom: -s,
    near: 1,
    far: 5000,
  });
  light.shadow.camera.updateProjectionMatrix();
}
// Build a union of axis-aligned wall volumes on a coordinate partition. Emit only exposed faces, so intersections have no internal seams.
function wallVolumes() {
  const a = [],
    t = Math.min(cfg.thick, cfg.tile * 0.9),
    H = cfg.height,
    T = cfg.tile;
  for (const [k, v] of walls) {
    const [axis, xs, ys] = k.split(","),
      x = +xs * T,
      z = +ys * T;
    const prev = walls.has(
        edgeKey(axis, +xs - (axis === "h"), +ys - (axis === "v")),
      ),
      next = walls.has(
        edgeKey(axis, +xs + (axis === "h"), +ys + (axis === "v")),
      ),
      start = prev ? 0 : -t / 2,
      end = next ? T : T + t / 2;
    const add = (lo, hi, y0, y1) => {
      if (hi <= lo || y1 <= y0) return;
      a.push(
        axis === "h"
          ? {
              x0: x + lo,
              x1: x + hi,
              z0: z - t / 2,
              z1: z + t / 2,
              y0,
              y1,
              type: v.type,
            }
          : {
              x0: x - t / 2,
              x1: x + t / 2,
              z0: z + lo,
              z1: z + hi,
              y0,
              y1,
              type: v.type,
            },
      );
    };
    if (v.door) {
      const w = Math.min(v.door.w, T),
        h = Math.min(v.door.h, H),
        lo = (T - w) / 2,
        hi = (T + w) / 2;
      add(start, lo, 0, H);
      add(hi, end, 0, H);
      add(lo, hi, h, H);
    } else add(start, end, 0, H);
  }
  return a;
}
function rebuild() {
  for (const o of [...group.children]) {
    group.remove(o);
    o.geometry?.dispose();
  }
  const T = cfg.tile;
  for (const k of floors) {
    const [x, z] = k.split(",").map(Number);
    meshBox((x + 0.5) * T, -1, (z + 0.5) * T, T, 2, T, "floor");
  }
  const a = wallVolumes();
  updateFootprint(a);
  if (a.length) {
    const uniq = (k) =>
      [...new Set(a.flatMap((v) => [v[k + "0"], v[k + "1"]]))].sort(
        (a, b) => a - b,
      );
    const X = uniq("x"),
      Y = uniq("y"),
      Z = uniq("z"),
      nx = X.length - 1,
      ny = Y.length - 1,
      nz = Z.length - 1;
    const cells = new Map(),
      idx = (i, j, k) => (i * ny + j) * nz + k;
    for (const v of a) {
      for (let i = X.indexOf(v.x0); i < X.indexOf(v.x1); i++)
        for (let j = Y.indexOf(v.y0); j < Y.indexOf(v.y1); j++)
          for (let k = Z.indexOf(v.z0); k < Z.indexOf(v.z1); k++)
            cells.set(
              idx(i, j, k),
              Math.max(
                cells.get(idx(i, j, k)) || 0,
                v.type === "outer" ? 2 : 1,
              ),
            );
    }
    const has = (i, j, k) =>
      i >= 0 &&
      j >= 0 &&
      k >= 0 &&
      i < nx &&
      j < ny &&
      k < nz &&
      cells.get(idx(i, j, k));
    const buffers = {};
    let cellType = 1;
    const edges = new Map();
    function quad(p, n, kind) {
      const id = (cellType === 2 ? "outer_" : "inner_") + kind;
      const b = (buffers[id] ??= { pos: [], uv: [], kind });
      for (const q of [p[0], p[1], p[2], p[0], p[2], p[3]]) {
        b.pos.push(...q);
        const [x, y, z] = q;
        b.uv.push(
          n[0] === "x"
            ? (n === "x+" ? -z : z) / T
            : n === "z-"
              ? -x / T
              : x / T,
          n[0] === "y" ? -z / T : y / cfg.height,
        );
      }
      for (let l = 0; l < 4; l++) {
        const u = p[l],
          v = p[(l + 1) % 4],
          s = [u.join(","), v.join(",")].sort().join("|");
        if (!edges.has(s)) edges.set(s, { u, v, n: new Set(), type: cellType, faces: [] });
        edges.get(s).n.add(n);
        edges.get(s).faces.push({id,n});
      }
    }
    for (const id of cells.keys()) {
      const k = id % nz,
        j = Math.floor(id / nz) % ny,
        i = Math.floor(id / (ny * nz));
      cellType = has(i, j, k);
      const x = X[i],
        xx = X[i + 1],
        y = Y[j],
        yy = Y[j + 1],
        z = Z[k],
        zz = Z[k + 1];
      if (!has(i - 1, j, k))
        quad(
          [
            [x, y, z],
            [x, y, zz],
            [x, yy, zz],
            [x, yy, z],
          ],
          "x-",
          "face",
        );
      if (!has(i + 1, j, k))
        quad(
          [
            [xx, y, zz],
            [xx, y, z],
            [xx, yy, z],
            [xx, yy, zz],
          ],
          "x+",
          "face",
        );
      if (!has(i, j - 1, k))
        quad(
          [
            [x, y, zz],
            [x, y, z],
            [xx, y, z],
            [xx, y, zz],
          ],
          "y-",
          "face",
        );
      if (!has(i, j + 1, k))
        quad(
          [
            [x, yy, z],
            [x, yy, zz],
            [xx, yy, zz],
            [xx, yy, z],
          ],
          "y+",
          "top",
        );
      if (!has(i, j, k - 1))
        quad(
          [
            [xx, y, z],
            [x, y, z],
            [x, yy, z],
            [xx, yy, z],
          ],
          "z-",
          "face",
        );
      if (!has(i, j, k + 1))
        quad(
          [
            [x, y, zz],
            [xx, y, zz],
            [xx, yy, zz],
            [x, yy, zz],
          ],
          "z+",
          "face",
        );
    }
    for (const [id, b] of Object.entries(buffers)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, preview[id]);
      m.userData = { kind: b.kind, id };
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
    group.add(edgeMesh(edges));
  }
  updateLight();
  refreshInk();
  assetList();
}
const canvas = $("#plan"),
  ctx = canvas.getContext("2d");
let zoom = 1,
  panX = 0,
  panY = 0,
  gesture = null;
function draw() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#171b22";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(zoom, 0, 0, zoom, panX, panY);
  const l = Math.floor(-panX / (C * zoom)),
    r = Math.ceil((canvas.width - panX) / (C * zoom)),
    t = Math.floor(-panY / (C * zoom)),
    b = Math.ceil((canvas.height - panY) / (C * zoom));
  for (const k of floors) {
    const [x, y] = k.split(",").map(Number);
    if (x < l || x > r || y < t || y > b) continue;
    ctx.fillStyle = "#596674";
    ctx.fillRect(x * C, y * C, C, C);
  }
  ctx.strokeStyle = "#343d49";
  ctx.lineWidth = 1 / zoom;
  const step = Math.max(1, Math.ceil(8 / (C * zoom)));
  ctx.beginPath();
  for (let x = Math.floor(l / step) * step; x <= r; x += step) {
    ctx.moveTo(x * C, t * C);
    ctx.lineTo(x * C, b * C);
  }
  for (let y = Math.floor(t / step) * step; y <= b; y += step) {
    ctx.moveTo(l * C, y * C);
    ctx.lineTo(r * C, y * C);
  }
  ctx.stroke();
  for (const [k, v] of walls) {
    const [a, xs, ys] = k.split(","),
      x = +xs * C,
      y = +ys * C;
    const seg = (lo, hi, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 5 / zoom;
      ctx.beginPath();
      ctx.moveTo(x + (a === "h" ? lo : 0), y + (a === "v" ? lo : 0));
      ctx.lineTo(x + (a === "h" ? hi : 0), y + (a === "v" ? hi : 0));
      ctx.stroke();
    };
    const color = v.type === "outer" ? "#65b58d" : "#e0b65c";
    if (v.door) {
      const w = Math.min(C, (v.door.w / cfg.tile) * C);
      seg(0, (C - w) / 2, color);
      seg((C + w) / 2, C, color);
      seg((C - w) / 2, (C + w) / 2, "#57b9ff");
    } else seg(0, C, color);
  }
}

function planTransform() {
  draw();
}
function planZoom(f, e) {
  const old = zoom;
  zoom = Math.max(0.025, Math.min(8, zoom * f));
  const r = canvas.getBoundingClientRect();
  const x = e ? e.clientX - r.left : r.width / 2,
    y = e ? e.clientY - r.top : r.height / 2;
  panX = x - ((x - panX) * zoom) / old;
  panY = y - ((y - panY) * zoom) / old;
  draw();
}
function planFit() {
  const b = bounds();
  zoom = Math.max(
    0.025,
    Math.min(
      8,
      Math.min(
        canvas.width / ((b.x1 - b.x0 + 4) * C),
        canvas.height / ((b.z1 - b.z0 + 4) * C),
      ),
    ),
  );
  panX = canvas.width / 2 - ((b.x0 + b.x1) * C * zoom) / 2;
  panY = canvas.height / 2 - ((b.z0 + b.z1) * C * zoom) / 2;
  draw();
}
new ResizeObserver(() => {
  const w = $("#planWrap");
  canvas.width = Math.max(1, w.clientWidth);
  canvas.height = Math.max(1, w.clientHeight);
  draw();
}).observe($("#planWrap"));
$("#planWrap").onwheel = (e) => {
  e.preventDefault();
  planZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e);
};
$("#planPlus").onclick = () => planZoom(1.25);
$("#planMinus").onclick = () => planZoom(0.8);
$("#planFit").onclick = planFit;
function point(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left - panX) / (C * zoom),
    y: (e.clientY - r.top - panY) / (C * zoom),
  };
}
function nearest(p) {
  const hx = Math.floor(p.x),
    hy = Math.round(p.y),
    vx = Math.round(p.x),
    vy = Math.floor(p.y);
  return Math.abs(p.y - hy) <= Math.abs(p.x - vx)
    ? { a: "h", line: hy, index: hx }
    : { a: "v", line: vx, index: vy };
}
function validEdge(a, x, y) {
  return Number.isSafeInteger(x) && Number.isSafeInteger(y);
}
function changeEdge(a, line, i) {
  const x = a === "h" ? i : line,
    y = a === "h" ? line : i;
  if (!validEdge(a, x, y)) return;
  const k = edgeKey(a, x, y),
    v = walls.get(k);
  if (mode === "door") {
    if (v) {
      if (erase) delete v.door;
      else v.door = { w: cfg.doorW, h: cfg.doorH };
    } else status("请先绘制墙体");
    return;
  }
  if (erase) {
    if (v?.type === mode) walls.delete(k);
  } else if (v?.type !== mode) walls.set(k, { type: mode, door: v?.door });
}
function changeFloor(p, q) {
  const steps = Math.max(1, Math.ceil(Math.hypot(p.x - q.x, p.y - q.y) * 4));
  for (let i = 0; i <= steps; i++) {
    const x = Math.floor(p.x + ((q.x - p.x) * i) / steps),
      y = Math.floor(p.y + ((q.y - p.y) * i) / steps);
    const k = key(x, y);
    if (erase) floors.delete(k);
    else floors.add(k);
  }
}
let pending = false;
function refresh() {
  draw();
  if (!pending) {
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      rebuild();
    });
  }
}
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointerdown = (e) => {
  if ($("#export").disabled) return;
  canvas.setPointerCapture(e.pointerId);
  if (e.button === 1 || e.button === 2) {
    gesture = { pan: true, x: e.clientX, y: e.clientY };
    return;
  }
  if (e.button !== 0) return;
  const p = point(e);
  gesture = { p, start: p };
  if (mode === "floor") {
    changeFloor(p, p);
    refresh();
  } else if (mode === "door") {
    const n = nearest(p);
    changeEdge(n.a, n.line, n.index);
    refresh();
    gesture = null;
  } else {
    gesture.edge = nearest(p);
    gesture.snapshot = new Map(walls);
    changeEdge(gesture.edge.a, gesture.edge.line, gesture.edge.index);
    refresh();
  }
};
canvas.onpointermove = (e) => {
  if (!gesture) return;
  if (gesture.pan) {
    panX += e.clientX - gesture.x;
    panY += e.clientY - gesture.y;
    gesture.x = e.clientX;
    gesture.y = e.clientY;
    planTransform();
    return;
  }
  const p = point(e);
  if (mode === "floor") {
    changeFloor(gesture.p, p);
    gesture.p = p;
  } else if (gesture.edge) {
    const { a, line, index } = gesture.edge;
    const end = Math.floor(a === "h" ? p.x : p.y);
    walls = new Map(gesture.snapshot);
    for (let i = Math.min(index, end); i <= Math.max(index, end); i++)
      changeEdge(a, line, i);
  }
  refresh();
};
canvas.onpointerup = canvas.onpointercancel = () => {
  gesture = null;
};

const names = {
  walkable: "可走区域",
  collision: "墙脚碰撞",
  occlusion: "墙体遮罩",
  wall_height: "墙面高度",
  test: "人物试走",
  walls: "独立墙体",
  ground: "带阴影地面",
  floor: "完整地板",
  outer_face: "外墙立面",
  outer_top: "外墙顶面",
  inner_face: "内墙立面",
  inner_top: "内墙顶面",
  shadow: "地面投影",
  wall_shadow: "墙面与墙顶投影",
  outline: "轮廓线",
  scene: "场景合成",
};
function needs() {
  const ids = new Set(group.children.map((o) => o.userData.id)),
    T = cfg.tile;
  return Object.keys(names)
    .filter((id) => ids.has(id))
    .map((id) => ({
      id,
      name: names[id],
      file: id + ".png",
      width: Math.round(T),
      height: Math.round(id.endsWith("face") ? cfg.height : T),
      uses:
        id === "floor"
          ? floors.size
          : [...walls.values()].filter((w) => id.startsWith(w.type)).length,
    }));
}
function assetData() {
  return {
    textures: needs(),
    notes:
      "每世界单位约 1 像素，墙顶按水平面双向平铺，门洞自动裁切。使用次数为逻辑格或墙段数。",
  };
}
function assetList() {
  $("#assets").innerHTML =
    needs()
      .map(
        (r) =>
          "<div>" +
          r.name +
          "　" +
          r.width +
          " × " +
          r.height +
          "　" +
          r.uses +
          " 处</div>",
      )
      .join("") || "暂无资产";
}
function applyCamera() {
  const a = THREE.MathUtils.degToRad(cfg.azimuth),
    b = THREE.MathUtils.degToRad(cfg.elevation),
    r = Math.max(2000, camera.far * 0.3);
  syncingCamera = true;
  try {
    // Drop leftover OrbitControls inertia; otherwise it would keep rotating
    // the camera away from the exact angles just applied.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    camera.position
      .copy(controls.target)
      .add(
        new THREE.Vector3(
          Math.sin(a) * Math.cos(b) * r,
          Math.sin(b) * r,
          Math.cos(a) * Math.cos(b) * r,
        ),
      );
    camera.lookAt(controls.target);
    controls.update();
    controls.enableDamping = damping;
  } finally {
    syncingCamera = false;
  }
}
// Dragging the preview changes the camera directly. Write those real angles
// back to the inputs so they (and saved JSON) never show a stale orientation.
controls.addEventListener("change", () => {
  if (syncingCamera) return;
  const v = camera.position.clone().sub(controls.target),
    d = v.length();
  if (d < 1e-9) return;
  const elevation = THREE.MathUtils.radToDeg(
      Math.asin(THREE.MathUtils.clamp(v.y / d, -1, 1))),
    azimuth = THREE.MathUtils.radToDeg(Math.atan2(v.x, v.z));
  cfg.elevation = +THREE.MathUtils.clamp(elevation, 0, 89).toFixed(2);
  cfg.azimuth = +azimuth.toFixed(2);
  if (Math.abs(cfg.azimuth) < 0.005) cfg.azimuth = 0;
  $("#p-elevation").value = cfg.elevation;
  $("#p-azimuth").value = cfg.azimuth;
});
function resize() {
  const v = $("#view"),
    w = Math.max(1, v.clientWidth),
    h = Math.max(1, v.clientHeight),
    aspect = w / h,
    b = bounds(),
    s =
      (Math.max(1, b.x1 - b.x0, b.z1 - b.z0) * cfg.tile * 0.85) /
      Math.min(1, aspect);
  Object.assign(camera, {
    left: -s * aspect,
    right: s * aspect,
    top: s,
    bottom: -s,
  });
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
new ResizeObserver(resize).observe($("#view"));
function fit() {
  const b = bounds();
  controls.target.set(
    ((b.x0 + b.x1) * cfg.tile) / 2,
    0,
    ((b.z0 + b.z1) * cfg.tile) / 2,
  );
  camera.far = Math.max(
    10000,
    Math.hypot(b.x1 - b.x0, b.z1 - b.z0) * cfg.tile * 4,
  );
  camera.zoom = 1;
  resize();
  applyCamera();
}
$("#camera").onclick = applyCamera;
$("#front").onclick = () => {
  cfg.azimuth = 0;
  cfg.elevation = 0;
  $("#p-azimuth").value = 0;
  $("#p-elevation").value = 0;
  // Centre on half the wall height so the front elevation sits in the frame.
  controls.target.y = cfg.height / 2;
  applyCamera();
};
$("#fit").onclick = fit;
function demo() {
  floors.clear();
  walls.clear();
  for (let x = 2; x < 14; x++)
    for (let y = 2; y < 10; y++) floors.add(key(x, y));
  for (let x = 2; x < 14; x++) {
    walls.set(edgeKey("h", x, 2), { type: "outer" });
    walls.set(edgeKey("h", x, 10), { type: "outer" });
  }
  for (let y = 2; y < 10; y++) {
    walls.set(edgeKey("v", 2, y), { type: "outer" });
    walls.set(edgeKey("v", 14, y), { type: "outer" });
    walls.set(edgeKey("v", 8, y), { type: "inner" });
  }
  walls.get(edgeKey("v", 8, 5)).door = { w: 48, h: 80 };
  walls.get(edgeKey("h", 5, 10)).door = { w: 48, h: 96 };
  draw();
  rebuild();
  fit();
  planFit();
}
$("#demo").onclick = demo;
$("#clear").onclick = () => {
  floors.clear();
  walls.clear();
  draw();
  rebuild();
};
function data() {
  return {
    version: 1,
    config: { ...cfg },
    floors: [...floors],
    walls: [...walls],
    camera: {
      position: camera.position.toArray(),
      target: controls.target.toArray(),
      zoom: camera.zoom,
    },
  };
}
function download(blob, name) {
  const u = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
$("#save").onclick = () =>
  download(
    new Blob([JSON.stringify(data(), null, 2)], { type: "application/json" }),
    "map.json",
  );
$("#load").onclick = () => $("#file").click();
$("#file").onchange = async (e) => {
  try {
    const d = JSON.parse(await e.target.files[0].text());
    if (d.version !== 1 || !Array.isArray(d.floors) || !Array.isArray(d.walls))
      throw Error("不支持的地图格式");
    Object.assign(cfg, d.config);
    floors = new Set(d.floors);
    walls = new Map(d.walls);
    for (const [k] of params) $("#p-" + k).value = cfg[k];
    draw();
    rebuild();
    fit();
    planFit();
    if (d.camera) {
      camera.position.fromArray(d.camera.position);
      controls.target.fromArray(d.camera.target);
      camera.zoom = d.camera.zoom;
      camera.updateProjectionMatrix();
      controls.update();
    }
  } catch (err) {
    status(err.message);
  }
};
$("#export").onclick = async () => {
  const btn = $("#export");
  btn.disabled = true;
  const oldSize = renderer.getSize(new THREE.Vector2()),
    oldBg = scene.background,
    oldOverride = scene.overrideMaterial,
    oldShadow = renderer.shadowMap.enabled;
  const objects = [...group.children],
    saved = objects.map((o) => ({
      o,
      visible: o.visible,
      material: o.material,
      cast: o.castShadow,
      receive: o.receiveShadow,
    }));
  const zip = new JSZip();
  const depth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.BasicDepthPacking,
    }),
    normal = new THREE.MeshNormalMaterial(),
    mask = new THREE.MeshBasicMaterial({ color: 0xffffff }),
    shadow = new THREE.ShadowMaterial({ opacity: cfg.castPower }),
    invisible = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    });
  const exportCamera = camera.clone();
  exportCamera.updateMatrixWorld();
  const size = cfg.resolution,
    w =
      oldSize.x >= oldSize.y
        ? size
        : Math.round((size * oldSize.x) / oldSize.y),
    h =
      oldSize.y >= oldSize.x
        ? size
        : Math.round((size * oldSize.y) / oldSize.x);
  const capture = async (name) => {
    renderer.render(scene, exportCamera);
    const blob = await new Promise((r) =>
      renderer.domElement.toBlob(r, "image/png"),
    );
    if (!blob) throw Error("PNG 导出失败");
    zip.file(name, blob);
  };
  const reset = () => {
    scene.overrideMaterial = null;
    for (const s of saved) {
      s.o.visible = s.visible;
      s.o.material = s.material;
      s.o.castShadow = s.cast;
      s.o.receiveShadow = s.receive;
    }
  };
  try {
    status("正在导出…");
    renderer.setSize(w, h, false);
    scene.background = null;
    await capture("preview.png");
    renderer.shadowMap.enabled = false;
    for (const kind of ["floor", "face", "top", "outline"]) {
      reset();
      for (const o of objects) o.visible = o.userData.kind === kind;
      await capture(
        ({ face: "wall_face", top: "wall_top" }[kind] || kind) + ".png",
      );
    } // normalize names
    for (const k of ["wall_face", "wall_top"]) {
      const f = zip.file(k);
      if (f) {
        zip.file(k + ".png", await f.async("uint8array"));
        zip.remove(k);
      }
    }
    for (const [name, mat] of [
      ["depth.png", depth],
      ["normal.png", normal],
      ["mask.png", mask],
    ]) {
      reset();
      for (const o of objects) {
        o.visible = isSurface(o);
        if (isSurface(o)) o.material = mat;
      }
      await capture(name);
    }
    reset();
    renderer.shadowMap.enabled = true;
    for (const o of objects) {
      if (!isSurface(o)) {
        o.visible = false;
        continue;
      }
      o.material = o.userData.kind === "floor" ? shadow : invisible;
      o.receiveShadow = o.userData.kind === "floor";
    }
    await capture("shadow.png");
    for(const o of objects){if(!isSurface(o))continue; o.material=o.userData.kind!=="floor"?shadow:invisible; o.receiveShadow=o.userData.kind!=="floor";}
    await capture("wall_shadow.png");
    zip.file("asset-list.json", JSON.stringify(assetData(), null, 2));
    zip.file("map.json", JSON.stringify(data(), null, 2));
    zip.file(
      "collision.json",
      JSON.stringify(
        {
          units: "world units",
          axes: "x,z",
          floors: [...floors],
          wallVolumes: wallVolumes(),
          note: "Use wall volumes intersecting actor height; overhead lintels are not ground obstacles.",
        },
        null,
        2,
      ),
    );
    download(await zip.generateAsync({ type: "blob" }), "map-assets.zip");
    status("导出完成");
  } catch (e) {
    status("导出失败：" + e.message);
  } finally {
    reset();
    scene.background = oldBg;
    scene.overrideMaterial = oldOverride;
    renderer.shadowMap.enabled = oldShadow;
    renderer.setSize(oldSize.x, oldSize.y, false);
    for (const m of [depth, normal, mask, shadow, invisible]) m.dispose();
    btn.disabled = false;
  }
};
$("#flow").innerHTML =
  `<b>二维资产 · V8</b><input id="theme" value="废弃商场，低饱和卡通像素风，轻微磨损"><button id="copy">复制贴图需求</button><button id="txt">下载 TXT</button><button class="primary" id="make">生成白模图层 →</button><small id="note"></small>`;
document.body.insertAdjacentHTML(
  "beforeend",
  `<dialog id="studio"><div class="bar"><button id="back">← 返回布局</button><b>图层工作台</b><button id="white">白模 ZIP</button><button id="pick">导入 ZIP / 多张图片</button><button id="final" class="primary">导出二维场景 ZIP</button></div>
<div class="desk"><div class="side"><b>材质槽</b><p>按文件名匹配，或点击单项替换。支持 PNG、JPG、WebP。</p><div id="slots"></div><button id="resetStudio">重置渲染参数</button><button id="resetTex">清空贴图</button><p id="msg"></p></div>
<div class="stage"><div id="tabs"></div><div id="check"><canvas id="output"></canvas></div><div id="info"></div></div></div><input hidden id="files" type="file" multiple accept=".zip,.png,.jpg,.jpeg,.webp"></dialog>`,
);
const studio = $("#studio"),
  out = $("#output"),
  textures = new Map(),
  whiteMat = new THREE.MeshBasicMaterial({ color: 0xf7f7f7 }),
  block = new THREE.MeshBasicMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  }),
  shade = new THREE.ShadowMaterial({ opacity: 0.52, depthWrite:false });
let selected = "scene",
  single = "",
  cam,
  W,
  H,
  busy = false;
function requestText() {
  const b = bounds(),
    v = camera.position.clone().sub(controls.target);
  return [
    $("#theme").value,
    "场景占地 " +
      (b.x1 - b.x0) +
      " × " +
      (b.z1 - b.z0) +
      " 格，墙厚 " +
      Math.min(cfg.thick, cfg.tile * 0.9) +
      "，墙高 " +
      cfg.height +
      "，门洞 " +
      [...walls.values()].filter((w) => w.door).length +
      " 个。正交俯角 " +
      THREE.MathUtils.radToDeg(Math.atan2(v.y, Math.hypot(v.x, v.z))).toFixed(
        1,
      ) +
      "°。",
    "请分别生成以下不透明 PNG 材质，每项只需一张，按文件名打包 ZIP。尺寸为宽×高，可等比放大 4 倍。整张铺满，无边框、文字、描边、透视、投影或门窗。立面正视，顶部朝上，左右无缝，门洞侧面复用立面。地板与墙顶垂直俯视，四边无缝。墙顶按方形材质裁切，避免方向性边线。",
    ...needs().map(
      (r) =>
        r.file +
        "  " +
        r.name +
        "  " +
        r.width +
        "×" +
        r.height +
        " px（复用 " +
        r.uses +
        " 段/格）",
    ),
  ].join("\n");
}
$("#txt").onclick = () =>
  download(new Blob(["\ufeff", requestText()]), "textures.txt");
$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(requestText());
    $("#note").textContent = "已复制 " + needs().length + " 项";
  } catch {
    $("#txt").click();
    $("#note").textContent = "剪贴板不可用，已改为下载";
  }
};
const guide = `所有 PNG 和 navigation.json 共用当前导出画布坐标，原点左上，单位像素。完整地板在 layers/floor.png。墙面和墙顶投影在 layers/wall_shadow.png，叠放在墙体材质层之后、描边之前。ground.png 含地面阴影，walls.png 是独立透明墙体合图。可用 ground + walls 静态合成。
walkable.png 白色为脚底点允许区域，透明为不可走。collision.png 只含落地墙段，地图外也不可走。navigation.json 的 floors 多边形取并集后减去 blockers。门楣不阻挡脚底，未计算人物半径、净高或家具。occlusion.png 是所有可见墙体的遮罩，不能直接当碰撞。
Godot 4 单角色动态遮挡示例：底层 scene.png（白模包为 white.png），中间人物，最上层 walls.png。两张地图 Sprite2D 均取消 Centered，保持相同位置、比例。给顶层挂 ShaderMaterial，加载 WallOverlay.gdshader，将 wall_height.png 赋给 wall_height，关闭纹理压缩和 mipmaps。每帧用角色脚底 Marker2D 更新参数：
wall_overlay.material.set_shader_parameter("feet_y", wall_overlay.to_local(foot.global_position).y)
每个墙面像素按实际高度还原到落地 Y，再与角色脚底比较。适合正交斜俯视，单个参数只处理一名角色。多角色需分别遮罩。不要叠加其他重复墙层。
`;
const extras = [
  "walkable",
  "collision",
  "occlusion",
  "wall_height",
  "walls",
  "ground",
];
const heightMat = new THREE.ShaderMaterial({
  vertexShader:
    "varying float h; void main(){h=position.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
  fragmentShader:
    "varying float h; uniform float maxH; void main(){gl_FragColor=vec4(vec3(clamp(h/maxH,0.,1.)),1.);}",
  uniforms: { maxH: { value: 96 } },
});
function project(x, y, z) {
  const p = new THREE.Vector3(x, y, z).project(cam);
  return [((1 + p.x) * W) / 2, ((1 - p.y) * H) / 2];
}
function rectPoly(x, z, r, b) {
  return [
    [x, z],
    [r, z],
    [r, b],
    [x, b],
  ].map(([u, v]) => project(u, 0, v));
}
function nav() {
  const t = cfg.tile;
  const ground = [...floors].map((k) => {
    const [x, z] = k.split(",").map(Number);
    return rectPoly(x * t, z * t, (x + 1) * t, (z + 1) * t);
  });
  const solid = wallVolumes()
    .filter((a) => a.y0 === 0)
    .map((a) => rectPoly(a.x0, a.z0, a.x1, a.z1));
  return {
    space:
      "PNG pixels, top left, x right, y down. Union floors minus union blockers. Point feet.",
    width: W,
    height: H,
    floors: ground,
    blockers: solid,
    wallRise: project(0, 0, 0)[1] - project(0, cfg.height, 0)[1],
  };
}
function mask(id) {
  out.width = W;
  out.height = H;
  const c = out.getContext("2d"),
    n = nav();
  c.fillStyle = "white";
  function fill(list) {
    c.beginPath();
    for (const poly of list) {
      c.moveTo(...poly[0]);
      for (const p of poly.slice(1)) c.lineTo(...p);
      c.closePath();
    }
    c.fill();
  }
  let base;
  if (id === "walkable") {
    fill(n.floors);
    base = c.getImageData(0, 0, W, H).data;
    c.clearRect(0, 0, W, H);
  }
  fill(n.blockers);
  const a = c.getImageData(0, 0, W, H);
  for (let i = 0; i < a.data.length; i += 4)
    a.data.fill(
      (base ? base[i + 3] >= 128 && a.data[i + 3] < 128 : a.data[i + 3] >= 128)
        ? 255
        : 0,
      i,
      i + 4,
    );
  c.putImageData(a, 0, 0);
}
let trial = null;
function trialStart() {
  const c = out.getContext("2d");
  function snap(id) {
    paint(id);
    return c.getImageData(0, 0, W, H);
  }
  trial = {
    walk: snap("walkable"),
    height: snap("wall_height"),
    bg: snap("scene"),
    rise: nav().wallRise,
  };
  c.putImageData(trial.bg, 0, 0);
  $("#info").textContent =
    "移动鼠标指定脚底 · 绿色可走，红色阻挡 · 按脚底点判定";
}
out.onpointermove = (e) => {
  if (selected !== "test" || !trial || busy) return;
  const r = out.getBoundingClientRect(),
    s = Math.min(r.width / W, r.height / H);
  const x = Math.floor((e.clientX - r.left - r.width / 2) / s + W / 2),
    y = Math.floor((e.clientY - r.top - r.height / 2) / s + H / 2);
  const c = out.getContext("2d"),
    t = trial;
  c.putImageData(t.bg, 0, 0);
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const ok = t.walk.data[(y * W + x) * 4 + 3] > 0;
  const u = Math.max(0.1, t.rise / cfg.height),
    col = ok ? "#49efb2" : "#ff685e";
  c.save();
  c.translate(x, y);
  c.scale(u, u);
  c.fillStyle = "#293245";
  c.fillRect(-14, -46, 11, 46);
  c.fillRect(3, -46, 11, 46);
  c.fillStyle = col;
  c.fillRect(-19, -82, 38, 45);
  c.fillStyle = "#ffe3bb";
  c.beginPath();
  c.arc(0, -100, 20, 0, 7);
  c.fill();
  c.fillStyle = "#333";
  c.fillRect(-9, -102, 4, 5);
  c.fillRect(5, -102, 4, 5);
  c.restore();
  const l = Math.max(0, Math.floor(x - 22 * u)),
    a = Math.max(0, Math.floor(y - 122 * u)),
    w = Math.min(W - l, Math.ceil(45 * u) + 2);
  const part = c.getImageData(l, a, w, y - a + 1);
  for (let j = a; j <= y; j++)
    for (let i = l; i < l + w; i++) {
      const k = (j * W + i) * 4,
        b = ((j - a) * w + i - l) * 4;
      if (
        t.height.data[k + 3] > 127 &&
        j + 0.5 + (t.height.data[k] / 255) * t.rise > y
      )
        part.data.set(t.bg.data.subarray(k, k + 4), b);
    }
  c.putImageData(part, l, a);
  c.strokeStyle = col;
  c.lineWidth = 1.5;
  c.beginPath();
  c.arc(x, y, Math.max(3, 7 * u), 0, 7);
  c.stroke();
  $("#info").textContent =
    (ok ? "可通行" : "被阻挡") +
    " · 脚底 " +
    x +
    ", " +
    y +
    " px · 圆圈仅标记脚底位置";
};
const shader = `shader_type canvas_item;
// Godot 4. Sprite2D: walls.png, centered=false, position=(0,0).
// Put this overlay above the actor. Use scene.png as background.
uniform sampler2D wall_height : filter_nearest, repeat_disable;
uniform float feet_y = 0.0;
uniform float wall_rise = 1.0;
uniform float image_height = 1.0;
void fragment(){
 vec4 h = texture(wall_height, UV);
 if(h.a < 0.5 || UV.y*image_height+h.r*wall_rise <= feet_y) discard;
}`;

function layers() {
  return [
    "floor",
    "shadow",
    ...needs()
      .map((r) => r.id)
      .filter((k) => k !== "floor"),
    "wall_shadow",
    "outline",
  ];
}
function slots() {
  const rows = needs();
  $("#slots").replaceChildren();
  for (const r of rows) {
    const t = textures.get(r.id),
      b = document.createElement("button");
    b.textContent =
      r.name +
      " · " +
      (t ? "已载入" : "待导入") +
      "\n" +
      r.file +
      "  " +
      r.width +
      "×" +
      r.height;
    if (t) {
      const im = new Image();
      im.src = t.mat.map.image.src;
      b.prepend(im);
      b.title = t.name;
    }
    b.onclick = () => {
      single = r.id;
      $("#files").multiple = false;
      $("#files").click();
    };
    $("#slots").append(b);
  }
  $("#final").disabled = rows.some((r) => !textures.has(r.id));
  $("#tabs").replaceChildren();
  for (const id of ["scene", "test", ...extras, ...layers()]) {
    const b = document.createElement("button");
    b.textContent = names[id];
    b.classList.toggle("active", id === selected);
    b.onclick = () => {
      selected = id;
      slots();
      show();
    };
    $("#tabs").append(b);
  }
}
function pass(id, white) {
  for (const o of group.children) {
    const k = o.userData.id;
    o.visible =
      id === "floor" ? k === "floor" : isSurface(o) || id === "outline";
    if (id === "occlusion" || id === "wall_height") {
      o.visible = !!isSurface(o) && k !== "floor";
      heightMat.uniforms.maxH.value = cfg.height;
      o.material = id === "occlusion" ? whiteMat : heightMat;
      continue;
    }
    if (!isSurface(o)) continue;
    o.material =
      id === k
        ? white
          ? whiteMat
          : textures.get(k)?.mat || whiteMat
        : ((id === "shadow" && k === "floor") || (id === "wall_shadow" && k !== "floor"))
          ? shade
          : block;
    o.renderOrder = o.material === block ? -1 : 0;
  }
  renderer.shadowMap.enabled = id === "shadow" || id === "wall_shadow";
  if(id === "wall_shadow"){
    const receivers=group.children.filter(o=>isSurface(o)&&o.material===shade);
    for(const o of receivers)o.material=block;
    renderer.render(scene,cam);
    for(const o of receivers)o.material=shade;
    const auto=renderer.autoClear;renderer.autoClear=false;
    try{renderer.render(scene,cam);}finally{renderer.autoClear=auto;}
  }else renderer.render(scene, cam);
}
function paint(id, white = false) {
  if (id === "walkable" || id === "collision") return mask(id);
  const saved = group.children.map((o) => [
      o,
      o.material,
      o.visible,
      o.renderOrder,
    ]),
    bg = scene.background,
    sz = renderer.getSize(new THREE.Vector2()),
    sh = renderer.shadowMap.enabled;
  try {
    scene.background = null;
    renderer.setSize(W, H, false);
    out.width = W;
    out.height = H;
    const c = out.getContext("2d");
    for (const key of id === "ground"
      ? ["floor", "shadow"]
      : id === "walls"
        ? layers().slice(2)
        : id === "scene"
          ? layers()
          : [id]) {
      shade.opacity = cfg.castPower;
      light.shadow.radius = Math.max(1,cfg.softness/3);
      pass(key, white);
      c.save();
      if (key === "shadow" && cfg.softness > 0) {
        c.beginPath();
        for (const poly of nav().floors) {
          c.moveTo(...poly[0]);
          for (const pt of poly.slice(1)) c.lineTo(...pt);
          c.closePath();
        }
        c.clip();
        c.filter = "blur(" + (cfg.softness * Math.max(W, H)) / 2048 + "px)";
      }
      c.drawImage(renderer.domElement, 0, 0);
      c.restore();
    }
  } finally {
    for (const [o, m, v, r] of saved) {
      o.material = m;
      o.visible = v;
      o.renderOrder = r;
    }
    scene.background = bg;
    renderer.shadowMap.enabled = sh;
    renderer.setSize(sz.x, sz.y, false);
  }
}
function refreshInk(){
  const images=new Map();
  for(const [id,t] of textures){const im=t.mat.map.image; const c=document.createElement('canvas');c.width=Math.min(256,im.width);c.height=Math.min(256,im.height);const g=c.getContext('2d');g.drawImage(im,0,0,c.width,c.height);const d=g.getImageData(0,0,c.width,c.height);let avg=[0,0,0];for(let i=0;i<d.data.length;i+=4)for(let k=0;k<3;k++)avg[k]+=d.data[i+k];avg=avg.map(v=>v/(c.width*c.height*255));images.set(id,{d,avg});}
  const fract=x=>x-Math.floor(x);
  function sample(f,p){const im=images.get(f.id);if(!im)return preview[f.id]?.color.clone()||new THREE.Color(0x999999);const [x,y,z]=p,n=f.n,T=cfg.tile;
    let u=n[0]==='x'?(n==='x+'?-z:z)/T:n==='z-'?-x/T:x/T;let v=n[0]==='y'?-z/T:y/cfg.height;
    const {data,width:w,height:h}=im.d;let ix=Math.floor(fract(u)*w),iy=Math.min(h-1,Math.floor((1-fract(v))*h));if(n[0]!=='y')iy=Math.min(h-1,Math.max(0,Math.floor((1-Math.max(0,Math.min(1,v)))*h)));
    const r=Math.min(w-1,h-1,Math.round(cfg.edgeSmooth*5)),sum=[0,0,0];let count=0;for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++){const xx=(ix+dx+w)%w,yy=n[0]==='y'?(iy+dy+h)%h:Math.max(0,Math.min(h-1,iy+dy));const i=(yy*w+xx)*4;for(let k=0;k<3;k++)sum[k]+=data[i+k];count++;}
    const c=sum.map((a,k)=>im.avg[k]*(1-cfg.edgeMix)+a/(255*count)*cfg.edgeMix);return new THREE.Color().setRGB(...c,THREE.SRGBColorSpace);
  }
  for(const o of group.children){if(o.userData.kind!=='outline')continue;const a=o.geometry.getAttribute('ink');for(let i=0;i<a.count;i++){const q=o.userData.samples[i];const c=new THREE.Color(0,0,0);for(const f of q.faces)c.add(sample(f,q.p));c.multiplyScalar(1/Math.max(1,q.faces.length));a.setXYZ(i,c.r,c.g,c.b);}a.needsUpdate=true;}
}
function show() {
  refreshInk();
  trial = null;
  if (selected === "test") return trialStart();
  paint(selected);
  $("#info").textContent =
    names[selected] +
    "　" +
    W +
    " × " +
    H +
    " px　·　当前相机构图　·　" +
    needs().filter((r) => textures.has(r.id)).length +
    " / " +
    needs().length +
    " 张已匹配";
}
function setupStudioCamera() {
  cam = camera.clone();
  cam.updateMatrixWorld();
  const ratio = renderer.domElement.width / renderer.domElement.height;
  W = Math.max(1, Math.round(cfg.resolution * Math.min(1, ratio)));
  H = Math.max(1, Math.round(cfg.resolution / Math.max(1, ratio)));
}
$("#make").onclick = () => {
  if (!needs().length) {
    $("#note").textContent = "请先绘制场景";
    return;
  }
  setupStudioCamera();
  selected = "scene";
  studio.showModal();
  slots();
  show();
  $("#msg").textContent =
    "白色表示尚未导入材质。请先确认场景没有超出相机画面。";
};
$("#back").onclick = () => studio.close();
studio.oncancel = (e) => {
  if (busy) e.preventDefault();
};
$("#pick").onclick = () => {
  single = "";
  $("#files").multiple = true;
  $("#files").click();
};
function release(k) {
  const t = textures.get(k);
  if (t) {
    URL.revokeObjectURL(t.mat.map.image.src);
    t.mat.map.dispose();
    t.mat.dispose();
    textures.delete(k);
  }
}
$("#resetStudio").onclick=resetRender;
$("#resetTex").onclick = () => {
  for (const k of textures.keys()) release(k);
  slots();
  show();
};
async function run(fn) {
  if (busy) return;
  busy = true;
  studio.inert = true;
  try {
    await fn();
  } catch (e) {
    $("#msg").textContent = "处理失败 " + e.message;
  } finally {
    busy = false;
    studio.inert = false;
    slots();
    show();
  }
}
$("#files").onchange = () =>
  run(async () => {
    const files = [...$("#files").files],
      issues = [],
      seen = new Set();
    $("#files").value = "";
    async function take(name, get) {
      const base = name.split("/").pop(),
        stem = base.replace(/\.[^.]+$/, "").toLowerCase();
      const r = needs().find((r) =>
        single ? r.id === single : r.id === stem || r.name === stem,
      );
      if (!r || seen.has(r.id)) {
        issues.push("未匹配或重复 " + base);
        return;
      }
      const img = new Image();
      try {
        img.src = URL.createObjectURL(await get());
        await img.decode();
        if (Math.abs(img.width / img.height / (r.width / r.height) - 1) > 0.02)
          issues.push(base + " 比例不符，已拉伸");
        const map = new THREE.Texture(img);
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.magFilter = THREE.NearestFilter;
        map.needsUpdate = true;
        release(r.id);
        textures.set(r.id, {
          name: base,
          mat: stylize(new THREE.MeshBasicMaterial({ map }), r.id),
        });
        seen.add(r.id);
      } catch {
        URL.revokeObjectURL(img.src);
        issues.push("读取失败 " + base);
      }
    }
    for (const file of files) {
      if (/\.zip$/i.test(file.name)) {
        if (single) throw Error("请从顶部按钮导入 ZIP");
        const z = await JSZip.loadAsync(file);
        for (const f of Object.values(z.files))
          if (
            !f.dir &&
            !f.name.includes("__MACOSX") &&
            /\.(png|jpe?g|webp)$/i.test(f.name)
          )
            await take(f.name, () => f.async("blob"));
      } else await take(file.name, () => file);
    }
    $("#msg").textContent = ["本次载入 " + seen.size + " 张", ...issues].join(
      "\n",
    );
  });
async function buildPackZip(white) {
  setupStudioCamera();
  const zip = new JSZip(),
    order = layers(),
    tag = white ? "white" : "scene";
  for (const id of [...order, ...extras, "scene"]) {
    if (studio.open) $("#msg").textContent = "正在生成 " + names[id];
    paint(id, white);
    const blob = await new Promise((resolve) => out.toBlob(resolve));
    if (!blob) throw Error("无法编码图片");
    zip.file(
      id === "scene"
        ? tag + ".png"
        : (extras.includes(id) ? "game/" : "layers/") + id + ".png",
      blob,
    );
  }
  const n = nav();
  zip.file("game/navigation.json", JSON.stringify(n));
  zip.file(
    "game/WallOverlay.gdshader",
    shader
      .replace("wall_rise = 1.0", "wall_rise = " + n.wallRise.toFixed(6))
      .replace("image_height = 1.0", "image_height = " + H + ".0"),
  );
  zip.file("game/使用说明.txt", guide);
  zip.file("textures.txt", requestText());
  zip.file("asset-list.json", JSON.stringify(assetData(), null, 2));
  zip.file("map.json", JSON.stringify(data()));
  zip.file(
    "collision.json",
    JSON.stringify({
      axes: "world x,z",
      wallVolumes: wallVolumes(),
      floors: [...floors],
      tile: cfg.tile,
    }),
  );
  zip.file(
    "layers.json",
    JSON.stringify(
      {
        width: W,
        height: H,
        bottomToTop: order,
        projection: cam.projectionMatrix.toArray(),
        view: cam.matrixWorldInverse.toArray(),
        blend: "source-over",
      },
      null,
      2,
    ),
  );
  return { zip, tag };
}
function pack(white) {
  return run(async () => {
    const { zip, tag } = await buildPackZip(white);
    download(await zip.generateAsync({ type: "blob" }), tag + ".zip");
    if (studio.open) $("#msg").textContent = "已生成 " + tag + ".zip";
  });
}
$("#white").onclick = () => pack(true);
$("#final").onclick = () => pack(false);

// Local MCP bridge. The Electron main process reaches this small, semantic
// API instead of clicking the UI. Keep validation here so bad model calls
// cannot leave the editor in a half-applied state.
const mcpConfigSpec = Object.fromEntries(
  params.map(([k, label, min, max]) => [k, { label, min, max }]),
);
const MCP_MAX_FLOOR_CELLS = 4096,
  MCP_MAX_WALLS = 8192,
  MCP_COORD_LIMIT = 256;
function normalizeMcpConfig(patch) {
  if (patch === undefined || patch === null) return {};
  if (typeof patch !== "object" || Array.isArray(patch))
    throw Error("config 必须是对象");
  const normalized = {},
    unknown = Object.keys(patch).filter((k) => !mcpConfigSpec[k]);
  if (unknown.length)
    throw Error("config 含未知字段：" + unknown.join(", "));
  for (const [k, value] of Object.entries(patch)) {
    const { label, min, max } = mcpConfigSpec[k];
    if (typeof value !== "number" || !Number.isFinite(value))
      throw Error(`config.${k}（${label}）必须是有限数字`);
    if (value < min || value > max)
      throw Error(`config.${k}（${label}）必须在 ${min} 到 ${max} 之间`);
    if (k === "resolution" && !Number.isInteger(value))
      throw Error("config.resolution 必须是整数");
    normalized[k] = value;
  }
  return normalized;
}
function applyMcpConfig(patch, doFit) {
  const changes = normalizeMcpConfig(patch);
  const geometryChanged = ["tile", "thick", "height"].some(
    (k) => k in changes && cfg[k] !== changes[k],
  );
  const angleChanged = ["elevation", "azimuth"].some(
    (k) => k in changes && cfg[k] !== changes[k],
  );
  Object.assign(cfg, changes);
  for (const k of Object.keys(changes)) {
    const input = document.querySelector("#p-" + k);
    if (input) input.value = cfg[k];
  }
  syncArt();
  rebuild();
  draw();
  if (doFit) {
    fit();
    planFit();
  } else {
    if (geometryChanged) resize();
    if (angleChanged) applyCamera();
  }
}
function mcpGetMap() {
  const b = bounds();
  let doors = 0;
  for (const wall of walls.values()) if (wall.door) doors++;
  return {
    app: "OpenGameAssetGenerator",
    summary: {
      floors: floors.size,
      walls: walls.size,
      doors,
      bounds: b,
      textureSlots: needs().length,
    },
    map: { version: 1, config: { ...cfg }, floors: [...floors], walls: [...walls] },
    constraints: {
      maxFloorCells: MCP_MAX_FLOOR_CELLS,
      maxWallSegments: MCP_MAX_WALLS,
      coordinateAbsoluteLimit: MCP_COORD_LIMIT,
      configRanges: mcpConfigSpec,
    },
    notes:
      "floor==[x,z] covers one cell. Walls use axis h (along x at fixed z) or v (along z at fixed x). type is outer or inner. A door is optional on any wall, with w/h in world units.",
  };
}
function parseMcpCell(value, index) {
  let x, z;
  if (typeof value === "string") {
    const match = /^(-?\d+),(-?\d+)$/.exec(value);
    if (!match) throw Error(`floors[${index}] 不是 x,z 坐标`);
    x = Number(match[1]);
    z = Number(match[2]);
  } else if (Array.isArray(value) && value.length === 2) {
    [x, z] = value;
  } else if (value && typeof value === "object" && !Array.isArray(value)) {
    const unknown = Object.keys(value).filter((k) => k !== "x" && k !== "z");
    if (unknown.length)
      throw Error(`floors[${index}] 含未知字段：${unknown.join(", ")}`);
    x = value.x;
    z = value.z;
  } else throw Error(`floors[${index}] 应为 [x,z] 或 "x,z"`);
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(z))
    throw Error(`floors[${index}] 的 x、z 必须是整数`);
  if (Math.abs(x) > MCP_COORD_LIMIT || Math.abs(z) > MCP_COORD_LIMIT)
    throw Error(`floors[${index}] 的坐标超出 ±${MCP_COORD_LIMIT}`);
  return [x, z];
}
function mcpSetLayout(args) {
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("参数必须是对象");
  const unknownArgs = Object.keys(args).filter(
    (k) => !["floors", "walls", "config", "fit"].includes(k),
  );
  if (unknownArgs.length)
    throw Error("set_layout 含未知参数：" + unknownArgs.join(", "));
  if (!Array.isArray(args.floors) || !Array.isArray(args.walls))
    throw Error("floors 和 walls 都必须是数组");
  if (args.floors.length > MCP_MAX_FLOOR_CELLS)
    throw Error(`floors 最多 ${MCP_MAX_FLOOR_CELLS} 项`);
  if (args.walls.length > MCP_MAX_WALLS)
    throw Error(`walls 最多 ${MCP_MAX_WALLS} 项`);
  const patch = normalizeMcpConfig(args.config),
    nextCfg = { ...cfg, ...patch },
    nextFloors = new Set();
  for (let i = 0; i < args.floors.length; i++) {
    const [x, z] = parseMcpCell(args.floors[i], i);
    nextFloors.add(key(x, z));
  }
  const nextWalls = new Map();
  for (let i = 0; i < args.walls.length; i++) {
    let item = args.walls[i];
    // Also accept the canonical saved form: ["h,2,2", {type,door?}].
    if (
      Array.isArray(item) &&
      item.length === 2 &&
      typeof item[0] === "string" &&
      item[1] &&
      typeof item[1] === "object"
    ) {
      const [axis, xs, zs] = item[0].split(",");
      item = { axis, x: Number(xs), z: Number(zs), ...item[1] };
    }
    if (!item || typeof item !== "object" || Array.isArray(item))
      throw Error(`walls[${i}] 必须是对象`);
    const unknown = Object.keys(item).filter(
      (k) => !["axis", "x", "z", "type", "door"].includes(k),
    );
    if (unknown.length)
      throw Error(`walls[${i}] 含未知字段：${unknown.join(", ")}`);
    if (item.axis !== "h" && item.axis !== "v")
      throw Error(`walls[${i}].axis 只能是 h 或 v`);
    if (!Number.isSafeInteger(item.x) || !Number.isSafeInteger(item.z))
      throw Error(`walls[${i}] 的 x、z 必须是整数`);
    if (Math.abs(item.x) > MCP_COORD_LIMIT || Math.abs(item.z) > MCP_COORD_LIMIT)
      throw Error(`walls[${i}] 的坐标超出 ±${MCP_COORD_LIMIT}`);
    if (item.type !== "outer" && item.type !== "inner")
      throw Error(`walls[${i}].type 只能是 outer 或 inner`);
    const wallKey = edgeKey(item.axis, item.x, item.z);
    if (nextWalls.has(wallKey))
      throw Error(`walls[${i}] 与前面的墙段重复：${wallKey}`);
    const wall = { type: item.type };
    if (item.door !== undefined && item.door !== null && item.door !== false) {
      let door;
      if (item.door === true) {
        door = { w: nextCfg.doorW, h: nextCfg.doorH };
      } else if (typeof item.door === "object" && !Array.isArray(item.door)) {
        const unknownDoor = Object.keys(item.door).filter(
          (k) => k !== "w" && k !== "h",
        );
        if (unknownDoor.length)
          throw Error(
            `walls[${i}].door 含未知字段：${unknownDoor.join(", ")}`,
          );
        door = {
          w: item.door.w === undefined ? nextCfg.doorW : item.door.w,
          h: item.door.h === undefined ? nextCfg.doorH : item.door.h,
        };
      } else throw Error(`walls[${i}].door 必须是 true 或 {w,h}`);
      if (
        typeof door.w !== "number" ||
        !Number.isFinite(door.w) ||
        door.w <= 0 ||
        door.w > nextCfg.tile
      )
        throw Error(`walls[${i}].door.w 必须大于 0 且不超过 tile`);
      if (
        typeof door.h !== "number" ||
        !Number.isFinite(door.h) ||
        door.h <= 0 ||
        door.h > nextCfg.height
      )
        throw Error(`walls[${i}].door.h 必须大于 0 且不超过 height`);
      wall.door = door;
    }
    nextWalls.set(wallKey, wall);
  }
  if (studio.open) studio.close();
  Object.assign(cfg, patch);
  for (const k of Object.keys(patch)) {
    const input = document.querySelector("#p-" + k);
    if (input) input.value = cfg[k];
  }
  floors = nextFloors;
  walls = nextWalls;
  syncArt();
  draw();
  rebuild();
  if (args.fit !== false) {
    fit();
    planFit();
  } else {
    resize();
    planFit();
  }
  return mcpGetMap();
}
function mcpSetConfig(args) {
  if (!args || typeof args !== "object" || Array.isArray(args))
    throw Error("参数必须是对象");
  const unknown = Object.keys(args).filter((k) => k !== "patch" && k !== "fit");
  if (unknown.length)
    throw Error("set_config 含未知参数：" + unknown.join(", "));
  if (!args.patch || typeof args.patch !== "object" || Array.isArray(args.patch))
    throw Error("patch 必须是配置对象");
  if (studio.open) studio.close();
  applyMcpConfig(args.patch, args.fit !== false);
  return mcpGetMap();
}
function mcpRenderPreview(args) {
  const unknown = Object.keys(args || {}).filter((k) => k !== "max_size");
  if (unknown.length)
    throw Error("render_preview 含未知参数：" + unknown.join(", "));
  const maxSize = args?.max_size === undefined ? 960 : args.max_size;
  if (!Number.isInteger(maxSize) || maxSize < 128 || maxSize > 2048)
    throw Error("max_size 必须是 128 到 2048 之间的整数");
  if (!needs().length) throw Error("当前地图为空，无法渲染预览");
  const saved = { cam, W, H };
  try {
    setupStudioCamera();
    const scale = Math.min(1, maxSize / Math.max(W, H));
    W = Math.max(1, Math.round(W * scale));
    H = Math.max(1, Math.round(H * scale));
    paint("scene", true);
    const preview = document.createElement("canvas");
    preview.width = W;
    preview.height = H;
    const g = preview.getContext("2d");
    g.fillStyle = "#202833";
    g.fillRect(0, 0, W, H);
    g.drawImage(out, 0, 0);
    return {
      mimeType: "image/png",
      width: W,
      height: H,
      base64: preview.toDataURL("image/png").split(",")[1],
      note: "白色几何来自当前相机，只用于检查构图与结构。",
    };
  } finally {
    cam = saved.cam;
    W = saved.W;
    H = saved.H;
    if (studio.open) show();
  }
}
async function mcpExportWhitebox(args) {
  if (args && Object.keys(args).length)
    throw Error("export_whitebox 不接受参数");
  if (!needs().length) throw Error("当前地图为空，无法导出白模");
  if (busy) throw Error("应用正在执行另一个导出，请稍后再试");
  busy = true;
  studio.inert = true;
  try {
    const { zip } = await buildPackZip(true);
    const bytes = new Uint8Array(
      await (await zip.generateAsync({ type: "blob" })).arrayBuffer(),
    );
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return {
      mimeType: "application/zip",
      base64: btoa(binary),
      bytes: bytes.length,
      width: W,
      height: H,
      files: Object.keys(zip.files).filter((name) => !zip.files[name].dir),
    };
  } finally {
    busy = false;
    studio.inert = false;
  }
}
const mcpOperations = Object.freeze({
  get_map: () => mcpGetMap(),
  set_layout: mcpSetLayout,
  set_config: mcpSetConfig,
  render_preview: mcpRenderPreview,
  export_whitebox: mcpExportWhitebox,
});
let mcpQueue = Promise.resolve();
window.__ogaMcpBridge = Object.freeze({
  call(operation, args = {}) {
    const run = mcpQueue.then(async () => {
      if (busy) throw Error("应用正在执行另一个导出，请稍后再试");
      if (!Object.prototype.hasOwnProperty.call(mcpOperations, operation))
        throw Error("未知的 MCP 操作：" + operation);
      if (!args || typeof args !== "object" || Array.isArray(args))
        throw Error("参数必须是对象");
      return mcpOperations[operation](args);
    });
    mcpQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  },
});

demo();
initUpdaterUi();
renderer.setAnimationLoop(() => {
  if ($("#export").disabled || studio.open) return;
  controls.update();
  renderer.render(scene, camera);
});
