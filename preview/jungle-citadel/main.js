// Dschungel-Zitadelle: a standalone preview scene (not part of the game). A sandstone citadel with domes and towers
// on a cliff above a jungle canyon, a river with waterfalls, snowy mountains and two moons at sunset.
// Textures, sky and plant/rock/prop models: Poly Haven (CC0). Everything else is built here.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ImprovedNoise } from 'three/addons/math/ImprovedNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V3 = THREE.Vector3;
const rnd = mulberry(20270102);
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const R = (a, b) => a + rnd() * (b - a);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- renderer, scene, camera
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: new URLSearchParams(location.search).has('still') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const FOG = new THREE.Color(0xf0c09a);
scene.fog = new THREE.FogExp2(FOG, 0.0009);
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.5, 9000);
const VIEW = { pos: new V3(-158, 74, 18), target: new V3(14, 26, -104) };
// VIEW is the viewpoint the plants are laid out for (a clear sight line); START is the opening camera
const START = { pos: new V3(-120, 66, -20), target: new V3(10, 30, -110) };
camera.position.copy(START.pos);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.copy(START.target);
controls.enableDamping = true; controls.maxDistance = 900; controls.maxPolarAngle = Math.PI * 0.495;
addEventListener('keydown', e => { if (e.code === 'KeyC') { camera.position.copy(START.pos); controls.target.copy(START.target); } });

const bar = document.querySelector('#bar i');
const manager = new THREE.LoadingManager();
manager.onProgress = (u, a, b) => { bar.style.width = (100 * a / b).toFixed(0) + '%'; };
const texLoader = new THREE.TextureLoader(manager);
const gltfLoader = new GLTFLoader(manager);

// a Poly Haven texture set (diff, nor, arm) with world-scale repeats
const TEX = {};
function texSet(name, rep = 1) {
  const k = name + ':' + rep; if (TEX[k]) return TEX[k];
  const mk = (f, srgb) => { const t = texLoader.load(`./textures/${name}/${f}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return TEX[k] = { map: mk('diff', true), normalMap: mk('nor', false), armMap: mk('arm', false) };
}
function pbr(name, rep, o = {}) {
  const t = texSet(name, rep);
  return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, aoMap: t.armMap, roughnessMap: t.armMap, roughness: 1, metalness: 0, ...o });
}

// ---------------------------------------------------------------- sky, sun, moons
const SUN_DIR = new V3(-0.62, 0.34, -0.71).normalize();
new HDRLoader(manager).setDataType(THREE.FloatType).load('./textures/sky.hdr', hdr => {
  hdr.mapping = THREE.EquirectangularReflectionMapping; scene.environment = hdr; scene.environmentIntensity = 0.5;
});
const skyMat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSun: { value: new V3(-0.74, 0.07, -0.67).normalize() }, uT: { value: 0 } },
  vertexShader: `varying vec3 vD; void main(){ vD=normalize(position); vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }`,
  fragmentShader: `varying vec3 vD; uniform vec3 uSun; uniform float uT;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fbm(vec2 p){float a=0.,m=.5;for(int i=0;i<6;i++){a+=m*n(p);p=p*2.03+vec2(1.7,9.2);m*=.5;}return a;}
    void main(){ vec3 d=normalize(vD); float y=max(d.y,0.);
      vec3 col=mix(vec3(1.0,0.74,0.42),vec3(0.98,0.66,0.48),smoothstep(0.0,0.14,y));
      col=mix(col,vec3(0.9,0.58,0.52),smoothstep(0.12,0.42,y)); col=mix(col,vec3(0.5,0.5,0.62),smoothstep(0.4,0.95,y));
      float sd=max(dot(d,uSun),0.); col+=vec3(1.,0.58,0.25)*pow(sd,6.)*0.55+vec3(1.,0.85,0.6)*pow(sd,200.)*2.5;
      vec2 cp=d.xz/(d.y+0.08)*1.3+vec2(uT*0.004,0.);
      float c=fbm(cp*1.1)*0.7+fbm(cp*3.3+4.)*0.35; float band=smoothstep(0.02,0.1,y)*(1.-smoothstep(0.45,0.8,y));
      float cov=smoothstep(0.52,0.78,c)*band;
      vec3 cc=mix(vec3(0.95,0.58,0.6),vec3(1.0,0.86,0.78),smoothstep(0.55,0.9,c)); cc=mix(cc,vec3(1.,0.78,0.55),pow(sd,3.)*0.6);
      col=mix(col,cc,cov*0.85);
      col=mix(col,vec3(0.96,0.72,0.55),1.-smoothstep(-0.02,0.05,d.y));
      gl_FragColor=vec4(pow(col,vec3(2.2)),1.);
      #include <colorspace_fragment>
    }` });
const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 48, 24), skyMat); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
const sun = new THREE.DirectionalLight(0xffd2a0, 2.6);
sun.position.copy(SUN_DIR).multiplyScalar(400).add(new V3(20, 0, -80));
sun.target.position.set(20, 30, -80);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 1200 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xffe2c8, 0x4a5a30, 0.7));

function moonTex(seed) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), r = mulberry(seed);
  const gr = g.createRadialGradient(256, 256, 0, 256, 256, 250); gr.addColorStop(0, '#f4efe8'); gr.addColorStop(0.85, '#ddd6cc'); gr.addColorStop(1, '#c8c0b6');
  g.fillStyle = gr; g.beginPath(); g.arc(256, 256, 250, 0, 7); g.fill();
  for (let i = 0; i < 70; i++) { const x = 256 + (r() - 0.5) * 420, y = 256 + (r() - 0.5) * 420, s = 6 + r() ** 3 * 60; if (Math.hypot(x - 256, y - 256) > 245 - s) continue;
    g.fillStyle = `rgba(150,140,130,${0.15 + r() * 0.3})`; g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.arc(x - s * 0.2, y - s * 0.2, s * 0.7, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function addMoon(dir, size, seed, phase) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: moonTex(seed), transparent: true, opacity: 0.92, fog: false, depthWrite: false }));
  if (phase) { m.material.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float dd=distance(vMapUv,vec2(0.5+${phase.toFixed(2)},0.56)); diffuseColor.a*=smoothstep(0.38,0.5,dd);`); }; }
  m.position.copy(dir.clone().normalize().multiplyScalar(7000)); m.lookAt(0, 0, 0); m.renderOrder = -9; m.material.toneMapped = false; m.material.color.setRGB(0.93, 0.9, 0.92); m.material.opacity = 0.95; scene.add(m); return m;
}
const moons = [addMoon(new V3(-0.34, 0.36, -1), 1000, 11, 0), addMoon(new V3(-0.02, 0.5, -1), 380, 5, 0.16)];

// ---------------------------------------------------------------- the land: height field
const noise = new ImprovedNoise();
const nz = (x, z, f, o = 0) => noise.noise(x * f, z * f, o);
function fbm(x, z, f = 1 / 160, oct = 5) { let a = 0, amp = 1, s = 0; for (let i = 0; i < oct; i++) { a += amp * nz(x, z, f, 1.7 + i * 3.1); s += amp; f *= 2.03; amp *= 0.5; } return a / s; }

// the river, from the high terrace (twin falls at z -330) down to the front left
const RIVER = [[-6, -620], [-14, -480], [-26, -380], [-36, -330], [-58, -260], [-82, -190], [-94, -130], [-100, -70], [-104, -10], [-98, 60], [-84, 160], [-70, 320]].map(p => new THREE.Vector2(p[0], p[1]));
const FALL_Z = -333;
const waterY = z => z < FALL_Z - 4 ? 44 + (FALL_Z - z) * 0.02 : z < FALL_Z + 4 ? 44 : lerp(-4, -12, clamp((z - (FALL_Z + 4)) / 450, 0, 1));
function riverInfo(x, z) {
  let best = 1e9, bz = z;
  for (let i = 0; i < RIVER.length - 1; i++) { const a = RIVER[i], b = RIVER[i + 1], abx = b.x - a.x, abz = b.y - a.y, t = clamp(((x - a.x) * abx + (z - a.y) * abz) / (abx * abx + abz * abz), 0, 1);
    const px = a.x + abx * t, pz = a.y + abz * t, d = Math.hypot(x - px, z - pz); if (d < best) { best = d; bz = pz; } }
  return { d: best, z: bz };
}
const riverHalfW = z => 21 + 5 * Math.sin(z * 0.013) + (z < FALL_Z ? -6 : 0);
const riverX = z => { for (let i = 0; i < RIVER.length - 1; i++) { const a = RIVER[i], b = RIVER[i + 1]; if (z >= a.y && z <= b.y) return lerp(a.x, b.x, (z - a.y) / (b.y - a.y)); } return RIVER[RIVER.length - 1].x; };
// paved levels of the citadel
const UP = { x0: -60, x1: 96, z0: -165, z1: -42, y: 38 }, LOW = { x0: -32, x1: 60, z0: -44, z1: -14, y: 35 };
function rectMask(r, x, z, fall) { const dx = Math.max(r.x0 - x, 0, x - r.x1), dz = Math.max(r.z0 - z, 0, z - r.z1); return 1 - sstep(0, fall, Math.hypot(dx, dz)); }
function height(x, z) {
  // jungle plateaus, higher behind the falls
  let base = 31 + fbm(x, z) * 9 + fbm(x, z, 1 / 40, 3) * 1.6;
  base += sstep(-250, -360, z) * 22;
  // under the citadel
  const mu = rectMask(UP, x, z, 22), ml = rectMask(LOW, x, z, 8);
  base = lerp(base, UP.y - 0.35, mu); base = lerp(base, LOW.y - 0.35, Math.max(ml, 0) * (1 - rectMask(UP, x, z, 0.01)));
  // the ground drops in front of the lower terrace (a cliff with a small fall)
  const front = sstep(-12, 0, z) * (1 - sstep(30, 60, z)) * sstep(-75, -40, x) * (1 - sstep(70, 95, x));
  base = lerp(base, 8 + fbm(x, z, 1 / 30, 3) * 3, front);
  // the canyon
  const ri = riverInfo(x, z), w = riverHalfW(ri.z), wy = waterY(ri.z);
  const jag = fbm(x, z, 1 / 22, 3) * 7, dd = ri.d + jag;
  const bed = wy - 2.2 - 1.2 * (1 - sstep(0, w * 0.7, ri.d));
  let s = sstep(w - 2, w + 14 + Math.abs(jag) * 0.4, dd);
  // ledges in the cliff faces
  s = s + 0.06 * Math.sin(dd * 0.9) * s * (1 - s) * 4;
  const canyon = lerp(bed, Math.max(base, wy + 1), clamp(s, 0, 1));
  let h = Math.min(base, canyon);
  // the step of the twin falls
  if (ri.d < w + 30) { const st = sstep(FALL_Z + 5, FALL_Z - 2, ri.z); const hi = lerp(h, Math.max(h, waterY(FALL_Z - 6) - 2.2 - (1 - sstep(0, w, ri.d)) * 1.5), st * (1 - sstep(w + 6, w + 28, ri.d))); h = Math.max(h, hi); }
  return h;
}

const TW = 1500, TN = 600, TCX = 0, TCZ = -330;
const tGeo = new THREE.PlaneGeometry(TW, TW, TN, TN); tGeo.rotateX(-Math.PI / 2);
{ const p = tGeo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) + TCX, z = p.getZ(i) + TCZ; p.setXYZ(i, x, height(x, z), z); } tGeo.computeVertexNormals(); }
function terrainMaterial() {
  const rock = texSet('rock_face_03', 1), ground = texSet('forest_leaves_04', 1), moss = texSet('aerial_grass_rock', 1);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { tRock: { value: rock.map }, tRockN: { value: rock.normalMap }, tGround: { value: ground.map }, tMoss: { value: moss.map } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <fog_vertex>', '#include <fog_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; varying vec3 vWN; uniform sampler2D tRock,tRockN,tGround,tMoss;
      vec3 tri(sampler2D t,vec3 p,vec3 w,float s){return texture2D(t,p.zy*s).rgb*w.x+texture2D(t,p.xz*s).rgb*w.y+texture2D(t,p.xy*s).rgb*w.z;}`)
      .replace('#include <map_fragment>', `
      vec3 n=normalize(vWN); vec3 bw=pow(abs(n),vec3(4.)); bw/=bw.x+bw.y+bw.z;
      vec3 rock=tri(tRock,vWP,bw,1./9.); rock=mix(rock,vec3(dot(rock,vec3(0.3,0.5,0.2))),0.55)*vec3(0.95,0.9,0.84);
      vec3 rockF=tri(tRock,vWP,bw,1./41.); rockF=mix(rockF,vec3(dot(rockF,vec3(0.3,0.5,0.2))),0.55)*vec3(0.9,0.85,0.78);
      rock=mix(rock,rockF,0.45)*(0.8+0.2*sin(vWP.y*0.55+tri(tMoss,vWP,bw,1./60.).g*6.));
      vec3 gr=texture2D(tGround,vWP.xz/7.).rgb, ms=texture2D(tMoss,vWP.xz/11.).rgb;
      float pch=texture2D(tMoss,vWP.xz/173.).g;
      vec3 g=mix(ms*vec3(0.42,0.62,0.22),gr*vec3(0.45,0.55,0.25),smoothstep(0.45,0.75,pch));
      float flatness=smoothstep(0.58,0.78,n.y);
      // moss hangs onto ledges of the cliffs
      float mossy=smoothstep(0.2,0.55,n.y)*(1.-flatness)*smoothstep(0.25,0.5,tri(tMoss,vWP,bw,1./23.).g);
      vec3 col=mix(rock,g,flatness); col=mix(col,ms*vec3(0.36,0.52,0.2),mossy*0.9);
      // wet and dark at the water
      col*=mix(0.55,1.,smoothstep(2.,9.,vWP.y-(vWP.z<-337.?44.:mix(-4.,-12.,clamp((vWP.z+329.)/450.,0.,1.)))));
      diffuseColor.rgb*=col;`);
  };
  return m;
}
const terrain = new THREE.Mesh(tGeo, terrainMaterial()); terrain.receiveShadow = true; terrain.castShadow = true; scene.add(terrain);

// ---------------------------------------------------------------- snowy mountains far behind
{
  const g = new THREE.PlaneGeometry(6400, 2400, 360, 140); g.rotateX(-Math.PI / 2); g.translate(0, 0, -2300);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), far = sstep(-1250, -2100, z);
    let r = 0, amp = 1, f = 1 / 900; for (let o = 0; o < 6; o++) { r += amp * (1 - Math.abs(nz(x, z, f, 9 + o))); amp *= 0.48; f *= 2.1; }
    const h = 40 + far * (Math.pow(r / 1.9, 2.4) * 620 + Math.max(0, nz(x, z, 1 / 1500, 3)) * 260) + (1 - far) * r * 60;
    p.setY(i, Math.max(20, h));
  }
  g.computeVertexNormals();
  const nn = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), ny = nn.getY(i), snow = sstep(540, 680, y + ny * 80 + nz(p.getX(i), p.getZ(i), 1 / 60) * 90) * sstep(0.55, 0.78, ny);
    c.setRGB(0.07, 0.1, 0.06).lerp(new THREE.Color(0.11, 0.11, 0.14), sstep(120, 320, y)).lerp(new THREE.Color(0.97, 0.96, 0.98), snow); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, fog: false });
  // own haze: a thin peach veil that thickens toward the foot of the range
  mm.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vMW;').replace('#include <fog_vertex>', 'vMW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vMW;').replace('#include <dithering_fragment>', 'float hz=clamp(0.34+0.18*(1.-smoothstep(40.,420.,vMW.y)),0.,0.9); gl_FragColor.rgb=mix(gl_FragColor.rgb,vec3(0.86,0.6,0.56),hz);\n#include <dithering_fragment>'); };
  const m = new THREE.Mesh(g, mm); scene.add(m);
}

// ---------------------------------------------------------------- water: the river and its falls
function waterNormals() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), im = g.createImageData(256, 256);
  const hh = (x, y) => { let v = 0; for (let k = 1; k < 5; k++) v += Math.sin((x * k * 0.049 + y * 0.031 * k * (k % 2 ? 1 : -1)) * Math.PI * 2 / 1.6 + k * 1.3) / k + Math.sin((y * k * 0.043 - x * 0.02 * k) * Math.PI * 2 / 1.3 + k) / k; return v; };
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const dx = hh(x + 1, y) - hh(x - 1, y), dy = hh(x, y + 1) - hh(x, y - 1), l = Math.hypot(dx * 0.6, dy * 0.6, 1), i = (y * 256 + x) * 4;
    im.data[i] = (dx * 0.6 / l * 0.5 + 0.5) * 255; im.data[i + 1] = (dy * 0.6 / l * 0.5 + 0.5) * 255; im.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; im.data[i + 3] = 255; }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
const wN = waterNormals(); wN.repeat.set(1 / 14, 1 / 14);
const waterMat = new THREE.MeshStandardMaterial({ color: 0x1c3a34, roughness: 0.18, metalness: 0.0, normalMap: wN, normalScale: new THREE.Vector2(0.5, 0.5), transparent: true, opacity: 0.95, envMapIntensity: 0.45 });
{
  // a ribbon along the river at its water level (split where it falls)
  const pts = [], curve = new THREE.CatmullRomCurve3(RIVER.map(p => new V3(p.x, 0, p.y)));
  const N = 700, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, p = curve.getPointAt(t), tg = curve.getTangentAt(t), side = new V3(-tg.z, 0, tg.x).normalize(), w = riverHalfW(p.z) + 3;
    const y = waterY(p.z) + (p.z > FALL_Z - 4 && p.z < FALL_Z + 4 ? -40 : 0);
    for (const s of [-1, 1]) { pos.push(p.x + side.x * w * s, y, p.z + side.z * w * s); uv.push(p.x + side.x * w * s, p.z + side.z * w * s); }
    if (i) { const a = (i - 1) * 2; if (Math.abs(waterY(p.z) - waterY(curve.getPointAt((i - 1) / N).z)) < 3) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    pts.push(p);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const river = new THREE.Mesh(g, waterMat); river.receiveShadow = true; scene.add(river);
}
function streakTex() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 512; const g = c.getContext('2d'), r = mulberry(77);
  g.clearRect(0, 0, 128, 512);
  for (let i = 0; i < 260; i++) { const x = r() * 128, w = 1 + r() * 5, y = r() * 512, l = 40 + r() * 260, a = 0.15 + r() * 0.5;
    const gr = g.createLinearGradient(0, y, 0, y + l); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; for (const dy of [-512, 0, 512]) g.fillRect(x, y + dy, w, l); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function softTex(inner = 'rgba(255,255,255,1)') {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(0.45, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const SOFT = softTex();
const falls = [], mists = [];
// a fall: from the lip a (with its outward direction) down to b, w wide; it bows out as it drops
function addFall(a, out, b, w, speed = 1) {
  const tex = streakTex(), N = 24, pos = [], uv = [], idx = [], side = new V3().crossVectors(out, new V3(0, 1, 0)).normalize(), H = a.y - b.y;
  for (let i = 0; i <= N; i++) { const t = i / N, y = lerp(a.y, b.y, t), o = Math.sqrt(t) * Math.max(2, H * 0.12), c = a.clone().lerp(b, t * t).setY(y).addScaledVector(out, o), ww = w * (1 + t * 0.35);
    for (const s of [-1, 1]) { pos.push(c.x + side.x * ww * s / 2, c.y, c.z + side.z * ww * s / 2); uv.push(s * 0.5 + 0.5, t * H / 14); }
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  for (const [op, sp, col] of [[0.55, 1, 0xdfe9ea], [0.85, 1.6, 0xffffff]]) {
    const t = tex.clone(); t.needsUpdate = true; t.repeat.set(w / 10 + 0.6, 1);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, alphaMap: t, color: col, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide, roughness: 0.4, emissive: 0x6a6a66, emissiveMap: t }));
    scene.add(m); falls.push({ t, sp: sp * speed });
  }
  // spray where it lands
  for (let i = 0; i < 9; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: SOFT, color: 0xf2efe8, transparent: true, opacity: 0.32, depthWrite: false }));
    const sz = w * R(1.6, 2.8); s.scale.set(sz, sz * 0.7, 1); s.position.copy(b).add(new V3(R(-w, w), R(0, w * 0.6), R(-w, w) * 0.5).addScaledVector(out, R(1, 5))); scene.add(s); mists.push({ s, b: s.position.clone(), ph: R(0, 6), op: 0.32 }); }
}
{ const ri = RIVER[3]; // the twin falls at the terrace step
  const fx = riverX(FALL_Z);
  addFall(new V3(fx - 7, waterY(FALL_Z - 6), FALL_Z - 3), new V3(0.05, 0, 1).normalize(), new V3(fx - 7, waterY(FALL_Z + 6) - 0.5, FALL_Z + 12), 12, 0.9);
  addFall(new V3(fx + 8, waterY(FALL_Z - 6), FALL_Z - 3), new V3(0.1, 0, 1).normalize(), new V3(fx + 8, waterY(FALL_Z + 6) - 0.5, FALL_Z + 12), 8, 1.1); }

{ // the left fall: where the left wall of the canyon is highest near z -118
  const z = -118, cx = riverX(-118); let x = cx - riverHalfW(z); while (height(x, z) < waterY(z) + 18 && x > cx - 80) x -= 0.5;
  const top = height(x - 1, z) + 0.4; addFall(new V3(x - 1, top, z), new V3(1, 0, 0.15).normalize(), new V3(cx - riverHalfW(z) + 3, waterY(z), z + 2), 6, 0.9);
  // a little stream on the plateau leading to it
  const sg = new THREE.PlaneGeometry(40, 5, 20, 1); sg.rotateX(-Math.PI / 2); const sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const xx = x - 1 - 20 + sp.getX(i) + 0, zz = z + sp.getZ(i) + Math.sin(sp.getX(i) * 0.15) * 2; sp.setXYZ(i, xx, height(xx, zz) + 0.35, zz); }
  sg.computeVertexNormals(); scene.add(new THREE.Mesh(sg, waterMat)); }
addFall(new V3(12, LOW.y - 1.2, LOW.z1 + 0.6), new V3(0, 0, 1), new V3(12, height(12, LOW.z1 + 16) + 0.3, LOW.z1 + 16), 2.6, 1.2);


// ---------------------------------------------------------------- the citadel
const M = {
  wall: pbr('coral_fort_wall_02', 1, { color: 0xf0dcc0 }),
  wall2: pbr('beige_wall_001', 1, { color: 0xf0e0cc }),
  trim: pbr('clay_plaster', 1, { color: 0xe6d2b8 }),
  plaster: pbr('clay_plaster', 1, { color: 0xeadbc6 }),
  dome: pbr('grey_roof_01', 1, { color: 0xa8a49e }),
  roof: pbr('grey_roof_01', 1, { color: 0xc9bda9 }),
  pave: pbr('cobblestone_floor_08', 1, { color: 0xe9d4b8 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2b211b, roughness: 0.8 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.7 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x5d5a55, roughness: 0.35, metalness: 0.85 }),
  brass: new THREE.MeshStandardMaterial({ color: 0x9c7c4a, roughness: 0.35, metalness: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x17130f, roughness: 0.12, metalness: 0.4 }),
  glow: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb45c, emissiveIntensity: 2.2 }),
};
// UVs of a surface in meters, so a texture of 4 m repeats the same on every building
function metricUV(g, scaleU = 1, scaleV = 1, size = 4) {
  g.computeBoundingBox(); const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ny = Math.abs(n.getY(i));
    if (ny > 0.8) uv.setXY(i, x / size, z / size); else uv.setXY(i, (Math.atan2(z, x) * Math.hypot(x, z) * scaleU) / size, (y * scaleV) / size);
  }
  uv.needsUpdate = true; return g;
}
const citadel = new THREE.Group(); scene.add(citadel);
function add(mesh, parent = citadel) { mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; }
function cyl(r0, r1, h, mat, seg = 48, open = false) { const g = new THREE.CylinderGeometry(r1, r0, h, seg, Math.max(1, Math.round(h / 3)), open); g.translate(0, h / 2, 0); return new THREE.Mesh(metricUV(g), mat); }
function ring(r, y, tube, mat, parent) { const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 64), mat); m.rotation.x = Math.PI / 2; m.position.y = y; return add(m, parent); }
function domeGeo(r, h) { const g = new THREE.SphereGeometry(r, 56, 20, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, h / r, 1); const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); uv.setXY(i, Math.atan2(z, x) * r / 4, Math.acos(clamp(y / h, -1, 1)) * r / 4); } return g; }
// an arched opening (window or door) set into a round wall at angle a, its sill at height y
function arch(parent, r, a, y, w, h, mat = M.dark, frame = M.wall2) {
  const g = new THREE.Group(); g.position.set(Math.cos(a) * r, y, Math.sin(a) * r); g.rotation.y = -a + Math.PI / 2; parent.add(g);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h - w / 2, 0.5), mat); body.position.y = (h - w / 2) / 2; add(body, g);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, 0.5, 20, 1, false, -Math.PI / 2, Math.PI), mat); top.rotation.x = -Math.PI / 2; top.position.y = h - w / 2; add(top, g);
  const fr = new THREE.Mesh(new THREE.TorusGeometry(w / 2 + 0.08, 0.13, 6, 20, Math.PI), frame); fr.position.set(0, h - w / 2, 0.22); add(fr, g);
  for (const s of [-1, 1]) { const j = new THREE.Mesh(new THREE.BoxGeometry(0.22, h - w / 2, 0.3), frame); j.position.set(s * (w / 2 + 0.08), (h - w / 2) / 2, 0.22); add(j, g); }
  const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.2, 0.55), frame); sill.position.set(0, 0, 0.25); add(sill, g);
  return g;
}
function spire(parent, y, h, r = 0.5) {
  const c = add(new THREE.Mesh(new THREE.ConeGeometry(r, h, 12), M.metal), parent); c.position.y = y + h / 2;
  const b = add(new THREE.Mesh(new THREE.SphereGeometry(r * 0.9, 12, 8), M.metal), parent); b.position.y = y + h * 0.3;
  const n = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, h * 0.6, 6), M.metal), parent); n.position.y = y + h + h * 0.28;
}
// a round house: a drum with arched windows and a door, a cornice and a ribbed dome
function roundHouse({ x, z, y, r, h, domeH = r * 0.55, windows = 8, door = null, rows = 1, spireH = 0, parent = citadel, wallMat = M.wall2, drumOnly = false }) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  add(cyl(r + 0.35, r + 0.35, 0.9, M.wall2), g);
  add(cyl(r, r * 0.985, h, wallMat), g);
  ring(r + 0.18, h * 0.34, 0.16, M.wall2, g);
  add(cyl(r + 0.55, r + 0.75, 0.75, M.wall2), g).position.y = h - 0.2;
  for (let row = 0; row < rows; row++) {
    const wy = h * (rows > 1 ? 0.2 + row * 0.42 : 0.42), ww = clamp(r * 0.16, 0.7, 1.4);
    for (let i = 0; i < windows; i++) { const a = (i + row * 0.5) / windows * Math.PI * 2 + 0.3; if (door != null && Math.abs(Math.atan2(Math.sin(a - door), Math.cos(a - door))) < 0.45 && row === 0) continue; arch(g, r - 0.15, a, wy, ww, ww * 1.9); }
  }
  if (door != null) { const dw = clamp(r * 0.28, 1.4, 2.6); arch(g, r - 0.1, door, 0.9, dw, dw * 1.75, M.wood); }
  if (!drumOnly) {
    const d = add(new THREE.Mesh(domeGeo(r + 0.35, domeH), M.dome), g); d.position.y = h + 0.5;
    for (let k = 1; k <= 3; k++) { const t = k / 4, rr = (r + 0.4) * Math.sqrt(1 - t * t); ring(rr, h + 0.5 + domeH * t, 0.12, M.roof, g); }
    const cap = add(cyl(r * 0.18, r * 0.12, 0.7, M.roof, 20), g); cap.position.y = h + 0.4 + domeH;
    if (spireH) spire(g, h + 1.1 + domeH, spireH, Math.max(0.35, r * 0.07));
  }
  return g;
}
// a tower of stacked drums with a balcony
function tower({ x, z, y, parts, spireH = 8 }) {
  const g = new THREE.Group(); g.position.set(x, y, z); citadel.add(g); let yy = 0;
  parts.forEach((p, i) => {
    const last = i === parts.length - 1;
    const hsub = roundHouse({ x: 0, z: 0, y: yy, r: p.r, h: p.h, windows: p.win || 6, rows: p.rows || 1, domeH: p.domeH || p.r * 0.6, drumOnly: !last, spireH: last ? spireH : 0, parent: g, door: i === 0 ? p.door ?? null : null });
    yy += p.h + 0.6;
    if (!last) { // a balcony round the step
      add(cyl(p.r + 1.3, p.r + 1.5, 0.5, M.wall2), g).position.y = yy - 0.55;
      for (let k = 0; k < 28; k++) { const a = k / 28 * Math.PI * 2, po = add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 5), M.metal), g); po.position.set(Math.cos(a) * (p.r + 1.3), yy + 0.45, Math.sin(a) * (p.r + 1.3)); }
      ring(p.r + 1.3, yy + 0.95, 0.06, M.metal, g);
    }
  });
  return g;
}
// a paved slab on a stone foundation that goes down dep meters
function slab(x0, x1, z0, z1, y, th = 1.2, mat = M.pave, dep = 0) { const H = th + dep, g = new THREE.BoxGeometry(x1 - x0, H, z1 - z0); const uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  for (let i = 0; i < p.count; i++) { const X = p.getX(i) + cx, Y = p.getY(i) + y - H / 2, Z = p.getZ(i) + cz, nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    if (ny > 0.5) uv.setXY(i, X / 3.2, Z / 3.2); else if (nx > 0.5) uv.setXY(i, Z / 4, Y / 4); else uv.setXY(i, X / 4, Y / 4); }
  const side = dep ? M.wall : mat, m = add(new THREE.Mesh(g, [side, side, mat, side, side, side])); m.position.set(cx, y - H / 2, cz); return m; }
// a low wall with a capping from a to b
function wallLine(a, b, y, h = 1.2, th = 0.7) { const d = b.clone().sub(a), L = d.length(), g = new THREE.Group(); g.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2); g.rotation.y = -Math.atan2(d.z, d.x); citadel.add(g);
  const w = new THREE.Mesh(metricUV(new THREE.BoxGeometry(L, h, th).translate(0, h / 2, 0)), M.plaster); add(w, g);
  const c = new THREE.Mesh(new THREE.BoxGeometry(L + 0.3, 0.22, th + 0.3), M.wall2); c.position.y = h + 0.1; add(c, g); return g; }
function rail(a, b, y, h = 1.05) { const d = b.clone().sub(a), L = d.length(), n = Math.max(2, Math.round(L / 1.6)), g = new THREE.Group(); citadel.add(g);
  for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n), po = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 5), M.metal), g); po.position.set(p.x, y + h / 2, p.z); }
  for (const hh of [h, h * 0.5]) { const t = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, L, 5), M.metal), g); t.position.set((a.x + b.x) / 2, y + hh, (a.z + b.z) / 2); t.rotation.z = Math.PI / 2; t.rotation.y = -Math.atan2(d.z, d.x); } }
// steps from (x,z) going along dir, from y0 down to y1, w wide
function stairs(x, z, dir, y0, y1, w, tread = 0.42) { const n = Math.round(Math.abs(y0 - y1) / 0.18), g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = -dir; citadel.add(g);
  for (let i = 0; i < n; i++) { const top = y0 - (y0 - y1) * i / n, s = new THREE.Mesh(new THREE.BoxGeometry(tread + 0.02, top - y1 + 0.4, w), M.wall2); s.position.set(i * tread + tread / 2, (top + y1 - 0.4) / 2, 0); add(s, g); }
  for (const sd of [-1, 1]) { const L = n * tread, cheek = new THREE.Mesh(new THREE.BoxGeometry(L, 1, 0.5), M.plaster); cheek.position.set(L / 2, (y0 + y1) / 2 + 0.55, sd * (w / 2 + 0.25)); cheek.rotation.z = -Math.atan2(y0 - y1, L); add(cheek, g); }
  return g; }

// the two paved levels and the walls round them
slab(UP.x0, UP.x1, UP.z0, UP.z1 + 0.2, UP.y, 1.2, M.pave, 26);
slab(LOW.x0, LOW.x1, LOW.z0 + 0.5, LOW.z1, LOW.y, 1.2, M.pave, 30);
wallLine(new V3(LOW.x0, 0, LOW.z1), new V3(LOW.x1, 0, LOW.z1), LOW.y, 1.1);
wallLine(new V3(LOW.x0, 0, LOW.z0 + 0.5), new V3(LOW.x0, 0, LOW.z1), LOW.y, 1.1);
wallLine(new V3(LOW.x1, 0, LOW.z0), new V3(LOW.x1, 0, LOW.z1 - 12), LOW.y, 1.1);
// the retaining wall between the two levels, with broad steps
wallLine(new V3(LOW.x0, 0, LOW.z0 + 0.4), new V3(-6, 0, LOW.z0 + 0.4), LOW.y, UP.y - LOW.y + 1.0);
wallLine(new V3(12, 0, LOW.z0 + 0.4), new V3(LOW.x1, 0, LOW.z0 + 0.4), LOW.y, UP.y - LOW.y + 1.0);
stairs(3, UP.z1 + 0.2, Math.PI / 2, UP.y, LOW.y, 17);
rail(new V3(UP.x0, 0, UP.z0), new V3(UP.x0, 0, -78), UP.y);
rail(new V3(UP.x0, 0, -54), new V3(UP.x0, 0, UP.z1), UP.y);

// the landing platform on its pillar, over the canyon
{ const g = new THREE.Group(); g.position.set(-74, UP.y + 1.2, -66); citadel.add(g);
  const deck = add(cyl(13, 13, 1.2, M.pave, 64), g); deck.position.y = -1.2;
  add(cyl(13.3, 13.3, 0.5, M.wall2, 64), g).position.y = -1.6;
  const pil = add(cyl(6.5, 4.2, 30, M.wall, 40), g); pil.position.y = -31.5;
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, br = add(new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 12, 10), M.wall2), g); br.position.set(Math.cos(a) * 8, -7, Math.sin(a) * 8); br.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5); }
  for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2; if (Math.cos(a) > 0.93) continue; const po = add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.1, 5), M.metal), g); po.position.set(Math.cos(a) * 12.7, 0.55, Math.sin(a) * 12.7); }
  ring(12.7, 1.1, 0.06, M.metal, g); ring(12.7, 0.6, 0.045, M.metal, g);
  const circle = new THREE.Mesh(new THREE.RingGeometry(7.5, 8, 64), new THREE.MeshStandardMaterial({ color: 0xcfb58e, roughness: 0.8 })); circle.rotation.x = -Math.PI / 2; circle.position.y = 0.02; g.add(circle);
  slab(UP.x0 - 3, UP.x0 + 1, -71, -61, UP.y, 1.2); }

// the houses and towers
roundHouse({ x: 4, z: -80, y: UP.y, r: 12.5, h: 9.5, domeH: 6.8, windows: 12, door: Math.PI / 2 + 0.25, spireH: 0 });
tower({ x: 26, z: -114, y: UP.y, parts: [{ r: 7.6, h: 16, win: 8, rows: 2, door: Math.PI / 2 }, { r: 5.8, h: 11, win: 7, rows: 2 }, { r: 4.2, h: 8, win: 6 }, { r: 3, h: 5, win: 5, domeH: 2.4 }], spireH: 12 });
tower({ x: -10, z: -100, y: UP.y, parts: [{ r: 4.6, h: 22, win: 5, rows: 3, door: Math.PI / 2 }, { r: 3.5, h: 7, win: 5 }, { r: 2.6, h: 4, win: 4, domeH: 2.2 }], spireH: 9 });
tower({ x: 48, z: -136, y: UP.y, parts: [{ r: 6.4, h: 14, win: 7, rows: 2 }, { r: 4.8, h: 9, win: 6, rows: 2 }, { r: 3.4, h: 5, win: 5, domeH: 2.6 }], spireH: 8 });
tower({ x: -26, z: -74, y: UP.y, parts: [{ r: 4, h: 12, win: 5, rows: 2 }, { r: 3, h: 6, win: 4, domeH: 2.2 }], spireH: 6 });
tower({ x: 60, z: -50, y: UP.y, parts: [{ r: 3.6, h: 15, win: 4, rows: 3 }, { r: 2.6, h: 5, win: 4, domeH: 2 }], spireH: 5 });
roundHouse({ x: 44, z: -30, y: LOW.y, r: 10.5, h: 10, domeH: 6, windows: 9, door: Math.PI * 0.78, spireH: 0 });
roundHouse({ x: 30, z: -64, y: UP.y, r: 5, h: 6, domeH: 3.2, windows: 6, door: Math.PI / 2 });
roundHouse({ x: 70, z: -96, y: UP.y, r: 7.5, h: 8, domeH: 4.5, windows: 8, door: Math.PI * 0.7 });
roundHouse({ x: 80, z: -62, y: UP.y, r: 6, h: 7, domeH: 3.6, windows: 7, door: Math.PI * 0.8 });
roundHouse({ x: 66, z: -146, y: UP.y, r: 8.5, h: 9, domeH: 5, windows: 9 });
roundHouse({ x: -24, z: -128, y: UP.y, r: 5.5, h: 7, domeH: 3.5, windows: 6, spireH: 4 });
roundHouse({ x: 86, z: -128, y: UP.y, r: 5, h: 12, domeH: 3, windows: 5, rows: 2, spireH: 5 });
roundHouse({ x: -28, z: -56, y: UP.y, r: 3.2, h: 9, domeH: 2, windows: 4, rows: 2, spireH: 3.5 });
roundHouse({ x: -46, z: -112, y: UP.y, r: 6.5, h: 8, domeH: 4, windows: 8, door: 0 });
tower({ x: -48, z: -142, y: UP.y, parts: [{ r: 5, h: 13, win: 6, rows: 2 }, { r: 3.6, h: 6, win: 5, domeH: 2.6 }], spireH: 7 });
roundHouse({ x: -44, z: -88, y: UP.y, r: 3.6, h: 6, domeH: 2.2, windows: 5, door: Math.PI });
// blocks between the round houses, with arcades
function block(x, z, w, d, h, rot = 0) { const g = new THREE.Group(); g.position.set(x, UP.y, z); g.rotation.y = rot; citadel.add(g);
  const b = new THREE.Mesh(metricUV(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0)), M.plaster); add(b, g);
  const c = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.5, d + 0.6), M.wall2); c.position.y = h; add(c, g);
  const n = Math.max(2, Math.floor(w / 3.2)); for (let i = 0; i < n; i++) { const xx = -w / 2 + (i + 0.5) * w / n, a = arch(g, 0, 0, 0.4, 1.9, 3.6); a.position.set(xx, 0.4, d / 2); a.rotation.y = 0; }
  return g; }
block(44, -100, 22, 10, 7, 0.2); block(54, -118, 12, 9, 9, -0.3); block(-4, -126, 16, 8, 6, 0.1); block(84, -84, 8, 14, 8, 0);
// an arched bridge from the great hall over the plaza, with steps down to the lower terrace
{ const a = new V3(15, 0, -73), b = new V3(30, 0, -50), d = b.clone().sub(a), L = d.length(), y = UP.y + 6;
  const ybL = -(y - UP.y), ybR = -(y - UP.y), span = L * 0.36, c = ybL;
  const s = new THREE.Shape(); s.moveTo(-L / 2, 0); s.lineTo(L / 2, 0); s.lineTo(L / 2, ybR); s.lineTo(span, ybR); s.absellipse(0, c, span, -c - 1.6, 0, Math.PI, false); s.lineTo(-L / 2, ybL); s.lineTo(-L / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 3.2, bevelEnabled: false, curveSegments: 28 }); g.translate(0, 0, -1.6);
  const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + p.getZ(i)) / 4, p.getY(i) / 4);
  const br = add(new THREE.Mesh(g, M.wall)); br.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2); br.rotation.y = -Math.atan2(d.z, d.x);
  for (const sd of [-1, 1]) { const pw = add(new THREE.Mesh(new THREE.BoxGeometry(L, 1, 0.35), M.wall2), br); pw.position.set(0, 0.5, sd * 1.45); }
  stairs(b.x, b.z + 1.6, Math.PI / 2, y, LOW.y, 3.2); }
// pipes and tanks on the front house
for (let k = 0; k < 4; k++) { const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 9, 10), M.metal)); p.position.set(44 + Math.cos(2.6 + k * 0.07) * 10.8, LOW.y + 4.5, -30 + Math.sin(2.6 + k * 0.07) * 10.8); }
{ const t = add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 3.2, 20), M.metal)); t.position.set(58, LOW.y + 1.6, -20); }

// planters with a small tree, and stacks of crates
const planters = [[-8, -60], [20, -96], [40, -84], [-30, -118], [58, -76], [8, -140]];
for (const [x, z] of planters) { const p = add(cyl(1.8, 1.6, 1.0, M.trim, 24)); p.position.set(x, UP.y, z); }
const crateM = new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.8, map: texSet('bark_willow', 1).map });
for (const [x, z, n] of [[LOW.x1 - 6, -20, 3], [LOW.x0 + 5, -18, 2], [12, -60, 3], [-50, -124, 2], [70, -70, 2]]) for (let i = 0; i < n; i++) { const c = add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), crateM)); const base = z > -44 ? LOW.y : UP.y; c.position.set(x + (i % 2) * 1.4, base + 0.65 + Math.floor(i / 2) * 1.3, z + R(-0.2, 0.2)); c.rotation.y = R(-0.3, 0.3); }

// two hover speeders on the lower terrace (an own design: a long cream body, an open cockpit, twin engines)
function speeder(x, z, rot, paint) {
  const g = new THREE.Group(); g.position.set(x, LOW.y + 0.9, z); g.rotation.y = rot; scene.add(g);
  const bodyM = new THREE.MeshStandardMaterial({ color: paint, roughness: 0.35, metalness: 0.35, envMapIntensity: 1.1 });
  const stripeM = new THREE.MeshStandardMaterial({ color: 0x8e2b1e, roughness: 0.4, metalness: 0.3 });
  const shape = new THREE.Shape(); shape.moveTo(-3.1, 0); shape.bezierCurveTo(-3.3, 0.5, -2.2, 0.85, -0.6, 0.9); shape.lineTo(2.6, 0.75); shape.bezierCurveTo(3.2, 0.7, 3.3, 0.1, 3.0, 0); shape.lineTo(-3.1, 0);
  const bg = new THREE.ExtrudeGeometry(shape, { depth: 2.0, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 5, curveSegments: 16 }); bg.translate(0, 0, -1);
  const body = add(new THREE.Mesh(bg, bodyM), g); body.rotation.y = Math.PI / 2;
  const st = add(new THREE.Mesh(new THREE.BoxGeometry(2.78, 0.16, 6.3), stripeM), g); st.position.y = 0.5;
  const cock = add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 2.2), M.dark), g); cock.position.set(0, 0.95, 0.3);
  for (const sx of [-0.5, 0.5]) { const seat = add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.9, 0.5), M.wood), g); seat.position.set(sx, 1.3, 1.2); }
  const ws = add(new THREE.Mesh(new THREE.PlaneGeometry(2, 0.7), new THREE.MeshStandardMaterial({ color: 0x9fb6bf, transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0.5, side: THREE.DoubleSide })), g); ws.position.set(0, 1.45, -0.85); ws.rotation.x = -0.6;
  for (const sx of [-1.15, 1.15]) { const en = add(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 2.4, 20), bodyM), g); en.rotation.x = Math.PI / 2; en.position.set(sx, 1.05, 2.7);
    const ex = add(new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.1, 20), M.glow), g); ex.rotation.x = Math.PI / 2; ex.position.set(sx, 1.05, 3.92); }
  const eng = add(new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.35, 0.8), M.metal), g); eng.position.set(0, 1.05, 2.6);
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 7), new THREE.MeshBasicMaterial({ map: SOFT, color: 0x9fd2ff, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })); glow.rotation.x = -Math.PI / 2; glow.position.y = -0.85; g.add(glow);
  return g;
}
mergeStatic(citadel);
const speeders = [speeder(2, -24, 0.35, 0xe0d2bd), speeder(20, -20, -0.25, 0xd8c8b0)];

// ---------------------------------------------------------------- plants: big trees, umbrella trees, tree ferns
const leafTex = [texLoader.load('./textures/leaf_cluster.webp'), texLoader.load('./textures/leaf_cluster_b.webp')];
leafTex.forEach(t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; });
const leafMat = leafTex.map((t, i) => new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75, color: i ? 0xc0dc98 : 0xe4f4c0, shadowSide: THREE.DoubleSide }));
const bark = pbr('bark_willow', 1, { color: 0xc8b8a4 });
const cards = [[], []];
function cardsAround(c, rx, ry, rz, n, size, k = 0) { for (let i = 0; i < n; i++) { const u = rnd() * 2 - 1, th = rnd() * 6.283, rr = Math.cbrt(rnd()), s = Math.sqrt(1 - u * u);
  const p = new V3(c.x + Math.cos(th) * s * rx * rr, c.y + u * ry * rr, c.z + Math.sin(th) * s * rz * rr);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(R(-1.6, 1.6), R(0, 6.28), R(-0.6, 0.6))); const sz = size * R(0.7, 1.25);
  cards[k].push(new THREE.Matrix4().compose(p, q, new V3(sz, sz, sz))); } }
const trunkGeo = []; // merged by hand into one geometry per material
function limb(a, b, r0, r1) { const d = b.clone().sub(a), L = d.length(), g = new THREE.CylinderGeometry(r1, r0, L, 10, 3); g.translate(0, L / 2, 0);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (r0 + r1) * 1.6, uv.getY(i) * L / 3);
  const m = new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(1, 1, 1)); g.applyMatrix4(m); trunkGeo.push(g); }
// a great rainforest tree: a flared trunk, a few big limbs and heavy clumps of leaves
function bigTree(x, z, s = 1) { const y = height(x, z) - 0.5, H = R(26, 38) * s, base = new V3(x, y, z);
  for (let k = 0; k < 5; k++) { const a = k / 5 * 6.283 + R(0, 1); limb(base.clone().add(new V3(Math.cos(a) * 2.8 * s, -0.5, Math.sin(a) * 2.8 * s)), base.clone().add(new V3(Math.cos(a) * 0.6 * s, 5 * s, Math.sin(a) * 0.6 * s)), 0.9 * s, 0.5 * s); }
  const top = base.clone().add(new V3(R(-2, 2), H * 0.62, R(-2, 2))); limb(base, top, 1.6 * s, 0.9 * s);
  const n = 4 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) { const a = k / n * 6.283 + R(0, 0.8), len = H * R(0.3, 0.45), tip = top.clone().add(new V3(Math.cos(a) * len, R(0.25, 0.5) * len, Math.sin(a) * len));
    const mid = top.clone().lerp(tip, 0.5).add(new V3(R(-1.5, 1.5) * s, R(1, 3) * s, R(-1.5, 1.5) * s)); limb(top, mid, 0.7 * s, 0.45 * s); limb(mid, tip, 0.45 * s, 0.22 * s); cardsAround(tip.clone().add(new V3(0, 2 * s, 0)), 7 * s, 3.6 * s, 7 * s, 26, 5.5 * s, k % 2); }
  cardsAround(top.clone().add(new V3(0, H * 0.33, 0)), 9 * s, 4.5 * s, 9 * s, 46, 6 * s, 0);
  // vines hanging from the limbs
  for (let k = 0; k < 6; k++) { const a = R(0, 6.28), st = top.clone().add(new V3(Math.cos(a) * R(3, 9) * s, R(2, 6) * s, Math.sin(a) * R(3, 9) * s)); vine(st, R(8, 18) * s); } }
// an umbrella tree: a slim trunk and flat, layered crowns
function umbrellaTree(x, z, s = 1) { const y = height(x, z) - 0.3, H = R(22, 34) * s, base = new V3(x, y, z), top = base.clone().add(new V3(R(-2, 2), H, R(-2, 2)));
  limb(base, top, 0.9 * s, 0.45 * s);
  for (let l = 0; l < 3; l++) { const c = top.clone().add(new V3(R(-1, 1), l * 1.6 * s - 1, R(-1, 1))), rr = (11 - l * 3) * s;
    for (let i = 0; i < 40 - l * 10; i++) { const a = R(0, 6.28), d = Math.sqrt(rnd()) * rr, p = c.clone().add(new V3(Math.cos(a) * d, R(-0.4, 0.4), Math.sin(a) * d)), sz = 6 * s * R(0.8, 1.2);
      cards[1].push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2 + R(-0.25, 0.25), 0, R(0, 6.28))), new V3(sz, sz, sz))); } }
  for (let k = 0; k < 4; k++) { const a = k / 4 * 6.28 + R(0, 1); limb(top.clone().addScaledVector(new V3(0, -1, 0), 3 * s), top.clone().add(new V3(Math.cos(a) * 7 * s, 0.5, Math.sin(a) * 7 * s)), 0.4 * s, 0.15 * s); } }
const vineGeo = [];
function vine(a, L) { const pts = []; for (let i = 0; i <= 8; i++) pts.push(a.clone().add(new V3(Math.sin(i * 0.7 + a.x) * 0.5, -L * i / 8, Math.cos(i * 0.6 + a.z) * 0.5)));
  vineGeo.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.06, 4, false));
  for (let i = 2; i < 9; i += 2) cards[0].push(new THREE.Matrix4().compose(pts[i], new THREE.Quaternion().setFromEuler(new THREE.Euler(R(-0.5, 0.5), R(0, 6), R(-0.4, 0.4))), new V3(2.6, 2.6, 2.6))); }
const inView = (x, z) => { const fx = VIEW.target.x - VIEW.pos.x, fz = VIEW.target.z - VIEW.pos.z, L = Math.hypot(fx, fz), t = ((x - VIEW.pos.x) * fx + (z - VIEW.pos.z) * fz) / L, lat = Math.abs((x - VIEW.pos.x) * fz - (z - VIEW.pos.z) * fx) / L; return t > -10 && t < 240 && lat < 14 + t * 0.32; };
const okGround = (x, z) => { const ri = riverInfo(x, z); if (ri.d < riverHalfW(ri.z) + 18) return false; if (rectMask(UP, x, z, 0.01) > 0.5 || rectMask(LOW, x, z, 0.01) > 0.5) return false;
  if (rectMask(UP, x, z, 0.01) > 0 || rectMask(LOW, x, z, 0.01) > 0 || (x > UP.x0 - 3 && x < UP.x1 + 3 && z > UP.z0 - 3 && z < LOW.z1 + 3 && !(z > UP.z1 && (x < LOW.x0 - 3 || x > LOW.x1 + 3)))) return false; const e = 2, dx = height(x + e, z) - height(x - e, z), dz = height(x, z + e) - height(x, z - e); return Math.hypot(dx, dz) / (2 * e) < 0.55; };
// trees placed for the picture: one huge on each side in front, a row on the far bank, umbrella trees left
bigTree(-160, -30, 1.35); bigTree(-178, -40, 1.2); bigTree(-122, 40, 1.2); bigTree(-160, -105, 1.1); bigTree(118, -160, 1.1); bigTree(120, -70, 1.0); bigTree(60, -215, 1.0); bigTree(-10, -230, 0.95); bigTree(-150, -230, 1.0);
umbrellaTree(-168, -158, 1.15); umbrellaTree(-140, -300, 1.0); umbrellaTree(-200, -250, 1.1); umbrellaTree(150, -220, 1.0); umbrellaTree(95, -300, 0.9); umbrellaTree(-60, -420, 1.0); umbrellaTree(-215, -110, 0.95);
for (let i = 0, n = 0; i < 12000 && n < 230; i++) { const x = R(-420, 420), z = R(-560, 160); if (!okGround(x, z) || inView(x, z)) continue; if (rnd() < 0.2) umbrellaTree(x, z, R(0.7, 1)); else bigTree(x, z, R(0.6, 1)); n++; }
// far forest: crowns only, as a carpet of clumps over the hills
for (let i = 0, n = 0; i < 60000 && n < 7000; i++) { const x = R(-750, 750), z = R(-1080, 380); const d = Math.hypot(x - VIEW.pos.x, z - VIEW.pos.z); if (d < 90 || inView(x, z) || !okGround(x, z)) continue;
  const y = height(x, z), s = R(5, 9) * (d > 500 ? 1.5 : 1); cardsAround(new V3(x, y + s * 1.9, z), s * 1.1, s * 0.7, s * 1.1, d > 500 ? 6 : 10, s * 1.5, n % 2); n++; }
{ const g = mergeGeos(trunkGeo.splice(0)); if (g) add(new THREE.Mesh(g, bark), scene); const v = mergeGeos(vineGeo); if (v) add(new THREE.Mesh(v, new THREE.MeshStandardMaterial({ color: 0x3b4a22, roughness: 0.9 })), scene); }
const cardsDone = cards.map(l => l.length);
cards.forEach((list, k) => { const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), leafMat[k], list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = true; im.receiveShadow = true; scene.add(im); });
function mergeGeos(list) { if (!list.length) return null; let nv = 0, ni = 0; list.forEach(g => { nv += g.attributes.position.count; ni += g.index.count; });
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni); let ov = 0, oi = 0;
  for (const g of list) { pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3); uv.set(g.attributes.uv.array, ov * 2); for (let i = 0; i < g.index.count; i++) idx[oi + i] = g.index.array[i] + ov; ov += g.attributes.position.count; oi += g.index.count; g.dispose(); }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); m.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); m.setIndex(new THREE.BufferAttribute(idx, 1)); return m; }

// ---------------------------------------------------------------- Poly Haven models: ferns, shrubs, rocks, lanterns, barrels
function loadModel(name) { return new Promise(res => gltfLoader.load(`./models/${name}/${name}.gltf`, g => res(g.scene), undefined, () => res(null))); }
// Poly Haven files hold several variants side by side (top level nodes; bark, leaves and glass parts share a variant).
// Each placement gets one variant, moved to the origin. shadow: whether the copies cast shadows.
function instances(root, mats, shadow = true) { if (!root || !mats.length) return; root.updateMatrixWorld(true);
  const groups = new Map(); for (const c of root.children) { const k = c.name.replace(/_(bark|leaves|glass)/, ''); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  const variants = [...groups.values()], off = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  variants.forEach((nodes, vi) => {
    const mine = mats.filter((_, i) => i % variants.length === vi); if (!mine.length) return;
    const t = nodes[0].position; off.makeTranslation(-t.x, 0, -t.z);
    for (const n of nodes) n.traverse(o => { if (!o.isMesh) return; const im = new THREE.InstancedMesh(o.geometry, o.material, mine.length);
      mine.forEach((m, i) => im.setMatrixAt(i, tmp.copy(m).multiply(off).multiply(o.matrixWorld))); im.computeBoundingSphere();
      im.castShadow = shadow; im.receiveShadow = true; if (o.material.map) o.material.map.anisotropy = 4; scene.add(im); });
  }); }
// bake a static group into one mesh per material
function mergeStatic(group) { group.updateMatrixWorld(true); const byMat = new Map(), dead = [];
  group.traverse(o => { if (!o.isMesh || o.isInstancedMesh) return; dead.push(o);
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(), mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const k of Object.keys(src.attributes)) if (!['position', 'normal', 'uv'].includes(k)) src.deleteAttribute(k);
    src.applyMatrix4(o.matrixWorld);
    const parts = Array.isArray(o.material) && src.groups.length ? src.groups.map(g => { const p = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'uv']) { const a = src.attributes[k]; p.setAttribute(k, new THREE.BufferAttribute(a.array.slice(g.start * a.itemSize, (g.start + g.count) * a.itemSize), a.itemSize)); } return [mats[g.materialIndex], p]; }) : [[mats[0], src]];
    for (const [m, p] of parts) { if (!byMat.has(m)) byMat.set(m, []); byMat.get(m).push(p); } });
  for (const o of dead) o.parent.remove(o);
  for (const [m, list] of byMat) { const g = mergeGeometries(list, false); const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); } }
const mat4 = (x, y, z, s, ry = R(0, 6.28), rx = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), new V3(s, s, s));
function scatter(n, s0, s1, test, near = 260) { const out = []; for (let i = 0; i < n * 30 && out.length < n; i++) { const a = R(0, 6.28), d = Math.sqrt(rnd()) * near, x = 20 + Math.cos(a) * d, z = -70 + Math.sin(a) * d; if (!test(x, z)) continue; out.push(mat4(x, height(x, z) - 0.15, z, R(s0, s1))); } return out; }
Promise.all(['fern_02', 'calathea_orbifolia_01', 'anthurium_botany_01', 'shrub_03', 'shrub_04', 'rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'Lantern_01', 'Barrel_01', 'pachira_aquatica_01', 'tree_stump_01'].map(loadModel)).then(([fern, cala, anth, sh3, sh4, rk1, rk2, boulder, lantern, barrel, pachira, stump]) => {
  instances(fern, scatter(900, 2.2, 4.2, okGround), false);
  instances(cala, scatter(220, 2.5, 4.5, okGround), false);
  instances(anth, scatter(160, 2.5, 4.5, okGround), false);
  instances(sh3, scatter(300, 2, 3.5, okGround), false);
  instances(sh4, scatter(20, 2, 3.5, okGround), false);
  instances(pachira, scatter(50, 3, 5, okGround, 200));
  const nearCam = (n, s0, s1) => { const out = []; for (let i = 0; i < n * 20 && out.length < n; i++) { const a = R(0, 6.28), d = 6 + Math.sqrt(rnd()) * 110, x = VIEW.pos.x + Math.cos(a) * d, z = VIEW.pos.z + Math.sin(a) * d; if (!okGround(x, z)) continue; out.push(mat4(x, height(x, z) - 0.2, z, R(s0, s1))); } return out; };
  instances(fern, nearCam(500, 2.5, 4.5), false); instances(cala, nearCam(160, 3, 5), false); instances(anth, nearCam(120, 3, 5), false); instances(sh4, nearCam(15, 2.5, 4), false); instances(sh3, nearCam(160, 2.5, 4), false);
  instances(stump, scatter(6, 2, 3, okGround, 160));
  instances(pachira, planters.map(([x, z]) => mat4(x, UP.y + 0.9, z, 1.6)));
  // tree ferns: a slim trunk crowned with big ferns
  const crowns = []; for (let i = 0, n = 0; i < 3000 && n < 55; i++) { const x = R(-300, 300), z = R(-420, 120); if (!okGround(x, z) || inView(x, z)) continue;
    const y = height(x, z), H = R(5, 11), top = new V3(x + R(-1, 1), y + H, z + R(-1, 1)); limb(new V3(x, y, z), top, 0.35, 0.25); crowns.push(mat4(top.x, top.y - 0.6, top.z, R(6, 9))); n++; }
  instances(fern, crowns, false); { const g = mergeGeos(trunkGeo.splice(0)); if (g) add(new THREE.Mesh(g, bark), scene); }
  // plants at the edges of the terraces and hanging over the cliffs
  const edge = []; for (let x = LOW.x0; x < LOW.x1; x += 2.2) { edge.push(mat4(x + R(-0.5, 0.5), LOW.y - 0.6, LOW.z1 + R(0.6, 1.8), R(2.5, 4), R(0, 6), R(0.3, 0.9))); }
  for (let z = UP.z0; z < UP.z1; z += 2.5) edge.push(mat4(UP.x0 - R(0.6, 1.8), UP.y - 0.8, z, R(2.5, 4), R(0, 6), R(-0.9, -0.3)));
  for (let x = UP.x0; x < UP.x1; x += 3) { edge.push(mat4(x + R(-1, 1), height(x, UP.z0 - 3), UP.z0 - R(2, 4), R(3, 5))); }
  for (let z = UP.z0; z < UP.z1; z += 3) edge.push(mat4(UP.x1 + R(2, 4), height(UP.x1 + 3, z), z, R(3, 5)));
  instances(sh3, edge, false); instances(sh4, edge.filter((_, i) => i % 12 === 0), false);
  const hang = []; for (let z = UP.z0 + 4; z < UP.z1 - 2; z += R(3, 7)) { if (Math.abs(z + 66) < 14) continue; const x = UP.x0 - 0.35; vine(new V3(x, UP.y - 0.2, z), R(4, 14)); }
  for (let x = LOW.x0 + 3; x < LOW.x1 - 2; x += R(4, 8)) vine(new V3(x, LOW.y - 0.2, LOW.z1 + 0.35), R(4, 12));
  { const v = mergeGeos(vineGeo.splice(0)); if (v) add(new THREE.Mesh(v, new THREE.MeshStandardMaterial({ color: 0x3b4a22, roughness: 0.9 })), scene); }
  cards.forEach((list, k) => { const extra = list.splice(cardsDone[k]); if (!extra.length) return; const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), leafMat[k], extra.length); extra.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = im.receiveShadow = true; scene.add(im); }); instances(fern, edge.filter((_, i) => i % 2).map(m => m.clone().multiply(new THREE.Matrix4().makeTranslation(0.4, -0.6, 0.3))), false);
  // rocks by the water and at the feet of the cliffs
  const rocks = []; for (let i = 0; i < 2600 && rocks.length < 140; i++) { const z = R(-600, 200), ri = RIVER, t = R(-1, 1); const p = new THREE.CatmullRomCurve3(RIVER.map(p => new V3(p.x, 0, p.y))).getPointAt(clamp((z + 620) / 940, 0, 1));
    const x = p.x + t * (riverHalfW(p.z) + R(0, 10)), y = height(x, p.z); if (y > waterY(p.z) + 6) continue; rocks.push(mat4(x, y - 0.6, p.z, R(2, 7))); }
  instances(rk1, rocks.filter((_, i) => i % 3 === 0)); instances(rk2, rocks.filter((_, i) => i % 3 === 1)); instances(boulder, rocks.filter((_, i) => i % 20 === 2).map(m => m.clone().multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5))));
  // lanterns on posts along the terraces, barrels and their light
  const lamps = [[-30, LOW.y, -9], [-6, LOW.y, -9], [22, LOW.y, -9], [56, LOW.y, -9], [-57, UP.y, -56], [-57, UP.y, -100], [-57, UP.y, -140], [14, UP.y, -46], [60, UP.y, -60], [32, UP.y, -88]];
  const lm = []; for (const [x, y, z] of lamps) { const post = add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 3.2, 8), M.metal)); post.position.set(x, y + 1.6, z);
    const arm = add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.08), M.metal)); arm.position.set(x + 0.4, y + 3.15, z); lm.push(mat4(x + 0.8, y + 2.35, z, 2.2, 0));
    const l = new THREE.PointLight(0xffb45c, 14, 14, 2); l.position.set(x + 0.8, y + 2.7, z); scene.add(l); }
  instances(lantern, lm);
  instances(barrel, [[LOW.x1 - 3, LOW.y, -40], [LOW.x1 - 4.5, LOW.y, -39], [LOW.x0 + 3, LOW.y, -40], [30, UP.y, -55], [31.3, UP.y, -55.6], [-52, UP.y, -80]].map(([x, y, z]) => mat4(x, y, z, 1.1)));
  if (++loaded === 2) ready();
});

// ---------------------------------------------------------------- mist in the valley
const mistMat = new THREE.SpriteMaterial({ map: SOFT, color: 0xf6e2cc, transparent: true, opacity: 0.2, depthWrite: false, fog: true });
for (let i = 0; i < 70; i++) { const z = R(-700, -120), p = new THREE.CatmullRomCurve3(RIVER.map(p => new V3(p.x, 0, p.y))).getPointAt(clamp((z + 620) / 940, 0, 1)), s = new THREE.Sprite(mistMat.clone());
  const sz = R(60, 160); s.scale.set(sz, sz * 0.35, 1); s.position.set(p.x + R(-60, 60), waterY(z) + R(8, 30), z + R(-30, 30)); s.material.opacity = R(0.08, 0.22); scene.add(s); mists.push({ s, b: s.position.clone(), ph: R(0, 6), op: s.material.opacity }); }
for (let i = 0; i < 40; i++) { const s = new THREE.Sprite(mistMat.clone()), sz = R(160, 420); s.scale.set(sz, sz * 0.25, 1); s.position.set(R(-900, 900), R(60, 160), R(-1300, -800)); s.material.opacity = R(0.12, 0.3); scene.add(s); }

// ---------------------------------------------------------------- post and loop
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.28, 0.5, 1.05); composer.addPass(bloom);
composer.addPass(new OutputPass());
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });
let loaded = 0; manager.onLoad = () => { if (++loaded === 2) ready(); };
function ready() { const l = document.getElementById('load'); l.style.opacity = '0'; setTimeout(() => l.remove(), 900); window.__ready = true; }
const timer = new THREE.Timer();
const STILL = new URLSearchParams(location.search).has('still');
window.__render = () => { controls.update(); composer.render(); return true; };
renderer.info.autoReset = false;
window.__info = () => { const r = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; renderer.info.reset(); return r; };
if (!STILL) renderer.setAnimationLoop(() => {
  timer.update(); const dt = Math.min(0.05, timer.getDelta()), t = timer.getElapsed();
  skyMat.uniforms.uT.value = t; wN.offset.x += dt * 0.004; wN.offset.y -= dt * 0.012;
  for (const f of falls) f.t.offset.y += dt * 0.55 * f.sp;
  for (const m of mists) { m.s.position.x = m.b.x + Math.sin(t * 0.13 + m.ph) * 3; m.s.material.opacity = m.op * (0.75 + 0.25 * Math.sin(t * 0.4 + m.ph)); }
  speeders.forEach((s, i) => { s.position.y = LOW.y + 0.9 + Math.sin(t * 1.3 + i * 2) * 0.08; });
  controls.update();
  composer.render();
});
window.__scene = { scene, camera, controls, height, moons, bloom, mists, sky };
