// Shader grass, the same as in Rally Horizon's free world (which takes it from the Free World editor): every blade
// comes from gl_InstanceID (patch + blade index) in one draw call per level of detail. Blades stand on a height grid,
// grow where the grass mask says so and only on gentle slopes, bend in the wind and grow towards the viewer.
// Blade shape, wind and lighting follow SimonDev's "Quick_Grass" (MIT, https://github.com/simondevyoutube/Quick_Grass).
// Here: a square region (centre cx, cz, size ws) with its own height and mask grids, and denser blades than the game.
import * as THREE from 'three';

export function createGrass(scene, { heights, mask, res, ws, cx, cz, sunDir, sunCol, horCol }) {
  const PATCH = 8, MAXP = 4096, B_HIGH = 5200, B_LOW = 1500, MAXD = 175, LODD = 36;
  const ht = new THREE.DataTexture(heights, res, res, THREE.RedFormat, THREE.FloatType); ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.needsUpdate = true;
  const mt = new THREE.DataTexture(mask, res, res, THREE.RedFormat, THREE.UnsignedByteType); mt.minFilter = mt.magFilter = THREE.LinearFilter; mt.unpackAlignment = 1; mt.needsUpdate = true;
  const COMMON = `
uniform sampler2D uH;uniform sampler2D uMask;uniform float uRes;uniform float uWS;uniform vec2 uC;
vec2 loc(vec2 xz){return (xz-uC)/uWS+0.5;}
float gridH(vec2 xz){float m=uRes-1.0;vec2 tc=clamp(loc(xz)*m,vec2(0.0),vec2(m));vec2 i0=min(floor(tc),vec2(m-1.0));vec2 f=tc-i0;ivec2 a=ivec2(i0);
  float h10=texelFetch(uH,a+ivec2(1,0),0).r,h01=texelFetch(uH,a+ivec2(0,1),0).r;
  if(f.x+f.y<=1.0){float h00=texelFetch(uH,a,0).r;return h00+(h10-h00)*f.x+(h01-h00)*f.y;}
  float h11=texelFetch(uH,a+ivec2(1,1),0).r;return h11+(h01-h11)*(1.0-f.x)+(h10-h11)*(1.0-f.y);}
uvec4 mh42(uvec2 s){const uint M=0x5bd1e995u;uvec4 h=uvec4(1190494759u,2147483647u,3559788179u,179424673u);s*=M;s^=s>>24u;s*=M;h*=M;h^=s.x;h*=M;h^=s.y;h^=h>>13u;h*=M;h^=h>>15u;return h;}
vec4 hash42u(uvec2 s){uvec4 h=mh42(s);return uintBitsToFloat(h&0x007fffffu|0x3f800000u)-1.0;}
uint mh12(uvec2 s){const uint M=0x5bd1e995u;uint h=1190494759u;s*=M;s^=s>>24u;s*=M;h*=M;h^=s.x;h*=M;h^=s.y;h^=h>>13u;h*=M;h^=h>>15u;return h;}
float hash12(vec2 s){uint h=mh12(floatBitsToUint(s));return uintBitsToFloat(h&0x007fffffu|0x3f800000u)-1.0;}
float noise12(vec2 p){vec2 i=floor(p),f=fract(p),u=smoothstep(vec2(0.0),vec2(1.0),f);return mix(mix(hash12(i),hash12(i+vec2(1,0)),u.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),u.x),u.y)*2.0-1.0;}
float remap(float v,float a,float b,float c,float d){return mix(c,d,(v-a)/(b-a));}
float easeOut(float x,float t){return 1.0-pow(1.0-x,t);}float easeIn(float x,float t){return pow(x,t);}
mat3 rotX(float t){float c=cos(t),s=sin(t);return mat3(1,0,0,0,c,-s,0,s,c);}
mat3 rotY(float t){float c=cos(t),s=sin(t);return mat3(c,0,s,0,1,0,-s,0,c);}
mat3 rotAxis(vec3 a,float g){a=normalize(a);float s=sin(g),c=cos(g),o=1.0-c;return mat3(o*a.x*a.x+c,o*a.x*a.y-a.z*s,o*a.z*a.x+a.y*s,o*a.x*a.y+a.z*s,o*a.y*a.y+c,o*a.y*a.z-a.x*s,o*a.z*a.x-a.y*s,o*a.y*a.z+a.x*s,o*a.z*a.z+c);}
`;
  const VERT = COMMON + `
#include <fog_pars_vertex>
uniform sampler2D uPatch;uniform float uBPP;uniform float uBLow;uniform float uSeg;uniform float uIsLow;uniform float uTime;uniform float uLodD;uniform float uMaxD;uniform float uWB;
attribute float vertIndex;
varying vec3 vCol;varying vec3 vN1;varying vec3 vN2;varying vec3 vWP;varying vec4 vP;
void main(){
  int bpp=int(uBPP);int pi=gl_InstanceID/bpp;int blade=gl_InstanceID-pi*bpp;
  vec4 pd=texelFetch(uPatch,ivec2(pi,0),0);uint cell=uint(pd.w)*65536u+uint(pd.z);vec4 h=hash42u(uvec2(cell,uint(blade)));
  vec2 po=hash42u(uvec2(cell,0xffffffffu)).xy;vec2 r2=fract(po+float(blade)*vec2(0.7548776662,0.5698402910));r2=fract(r2+(h.xy-0.5)*(0.6/sqrt(uBPP)));
  vec2 xz=pd.xy+r2*${PATCH.toFixed(1)};
  vec3 root=vec3(xz.x,gridH(xz),xz.y);
  float e=uWS/(uRes-1.0);vec3 gN=normalize(vec3(gridH(xz-vec2(e,0.0))-gridH(xz+vec2(e,0.0)),2.0*e,gridH(xz-vec2(0.0,e))-gridH(xz+vec2(0.0,e))));
  float gw=texture2D(uMask,clamp(loc(xz),0.0,1.0)).r;
  float dist=distance(cameraPosition,root);
  float allowed=smoothstep(h.w*0.7+0.15,h.w*0.7+0.3,gw)*smoothstep(0.72,0.84,gN.y);
  float lowA=mix(smoothstep(uLodD*0.55,uLodD,dist),1.0,uIsLow);
  float thin=float(blade)<uBLow?1.0:1.0-lowA;
  float farFade=1.0-smoothstep(uMaxD*0.7,uMaxD,dist);
  float clump=noise12(xz*0.11)*0.5+0.5;
  float hs=allowed*thin*farFade*mix(0.8,1.2,clump)*mix(0.85,1.15,h.z);
  if(hs<0.02){gl_Position=vec4(2.0,2.0,2.0,1.0);return;}
  float xSide=mod(vertIndex,2.0);float hp=(vertIndex-xSide)/(uSeg*2.0);
  float bh=0.62*hs;float bw=0.055*mix(easeOut(1.0-hp,2.0),1.0-hp,lowA)*mix(1.0,uWB,lowA)*(1.0+smoothstep(60.0,uMaxD,dist)*1.2);
  float ra=h.x*6.28318;float rl=remap(h.y,0.0,1.0,0.15,0.45)+noise12(vec2(uTime*0.35)+xz*137.423)*0.1;
  float wd=noise12(xz*0.05+0.05*uTime)*3.14159;float wn=noise12(xz*0.25+uTime);
  float wl=easeIn(remap(wn,-1.0,1.0,0.25,1.0),2.0)*0.9*hp;vec3 wa=vec3(cos(wd),0.0,sin(wd));
  float eh=mix(easeIn(hp,2.0),1.0,lowA);float curve=-rl*eh;
  vec3 n1=rotX(curve)*vec3(0.0,hp+0.01,0.0);vec3 n2=rotX(curve*0.9)*vec3(0.0,(hp+0.01)*0.9,0.0);vec3 nc=normalize(n1-n2);vec3 bN=vec3(0.0,-nc.z,nc.y);
  mat3 gm=rotAxis(wa,wl)*rotY(ra);
  vec3 vn1=gm*(rotY(3.14159*0.3)*bN),vn2=gm*(rotY(-3.14159*0.3)*bN);
  float gb=mix(0.25,0.75,lowA);vN1=normalize(mix(vn1,gN,gb));vN2=normalize(mix(vn2,gN,gb));
  vec3 lp=gm*(rotX(curve)*vec3((xSide-0.5)*bw,hp*bh,0.0));vec3 wp=root+lp;
  vec4 c=hash42u(uvec2(cell^0x9e3779b9u,uint(blade)));
  vec3 baseC=mix(vec3(0.020,0.050,0.008),vec3(0.030,0.070,0.012),c.x);
  vec3 tipC=mix(vec3(0.30,0.42,0.10),vec3(0.46,0.50,0.14),c.y);tipC=tipC*vec3(0.62,1.05,0.55);
  float sh=mix(0.75,1.05,c.z);vec3 hiC=mix(baseC,tipC,easeIn(hp,1.6))*sh;vec3 loC=mix(baseC*1.6,tipC,hp);
  vCol=mix(hiC,loC,lowA);vP=vec4(hp,xSide,lowA,mix(0.35,1.0,easeIn(hp,1.4)));vWP=wp;
  vec3 fN=gm*vec3(0.0,0.0,1.0);vec3 vd=normalize(vec3(cameraPosition.x-root.x,0.0,cameraPosition.z-root.z)+vec3(0.0001,0.0,0.0));
  float vdn=abs(dot(normalize(vec3(fN.x,0.0,fN.z)),vd));float th=easeOut(1.0-vdn,4.0)*smoothstep(0.0,0.2,vdn);
  vec4 mvPosition=viewMatrix*vec4(wp,1.0);mvPosition.x+=th*(xSide-0.5)*bw*0.5;
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
  // the game's grass shader tone maps itself; here the output pass does that, so the result stays linear
  const FRAG = `
#include <fog_pars_fragment>
uniform vec3 uSunDir;uniform vec3 uSunCol;uniform vec3 uHor;
varying vec3 vCol;varying vec3 vN1;varying vec3 vN2;varying vec3 vWP;varying vec4 vP;
void main(){
  float xSide=vP.y,lowA=vP.z,ao=vP.w;
  vec3 N=normalize(mix(vN1,vN2,xSide));N*=gl_FrontFacing?1.0:-1.0;if(N.y<-0.2)N=-N;
  vec3 L=normalize(uSunDir),V=normalize(cameraPosition-vWP);
  float diff=clamp((dot(N,L)+0.5)/1.5,0.0,1.0);float back=clamp((dot(V,-L)+0.5)/1.5,0.0,1.0);float sc=back*0.5*(1.0-lowA);
  float rib=mix(smoothstep(0.1,0.0,abs(xSide-0.5))*0.15+0.85,1.0,lowA);
  vec3 alb=vCol*ao*rib;vec3 hemi=mix(vec3(0.05,0.06,0.05),uHor*0.46,N.y*0.5+0.5);
  vec3 H=normalize(L+V);float sp=pow(max(dot(N,H),0.0),40.0)*0.08*diff;
  vec3 cl=alb*(uSunCol*(diff*1.75+sc)+hemi*1.05)+uSunCol*sp*ao;
  gl_FragColor=vec4(cl,1.0);
  #include <fog_fragment>
}`;
  function bladeGeo(seg) {
    const n = (seg + 1) * 2, vi = new Float32Array(n); for (let i = 0; i < n; i++) vi[i] = i; const idx = [];
    for (let i = 0; i < seg; i++) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 2, v + 1, v + 3); }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('vertIndex', new THREE.BufferAttribute(vi, 1)); g.setIndex(idx);
    g.instanceCount = 0; return g;
  }
  const shared = { uH: { value: ht }, uMask: { value: mt }, uRes: { value: res }, uWS: { value: ws }, uC: { value: new THREE.Vector2(cx, cz) }, uTime: { value: 0 }, uLodD: { value: LODD }, uMaxD: { value: MAXD },
    uBLow: { value: B_LOW }, uWB: { value: Math.sqrt(B_HIGH / B_LOW) }, uSunDir: { value: sunDir.clone() }, uSunCol: { value: sunCol }, uHor: { value: horCol } };
  function layer(seg, isLow, order) {
    const data = new Float32Array(MAXP * 4), tex = new THREE.DataTexture(data, MAXP, 1, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter;
    const u = Object.assign({}, THREE.UniformsLib.fog, shared, { uPatch: { value: tex }, uSeg: { value: seg }, uIsLow: { value: isLow ? 1 : 0 }, uBPP: { value: 1 } });
    const m = new THREE.Mesh(bladeGeo(seg), new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, side: THREE.DoubleSide, fog: true }));
    m.frustumCulled = false; m.renderOrder = order; m.name = 'grass';
    return { m, data, tex, u, n: 0 };
  }
  const hi = layer(6, false, 1), lo = layer(1, true, 2); scene.add(hi.m, lo.m);
  const half = ws / 2, cell = ws / (res - 1), x0 = cx - half, z0 = cz - half;
  const hAt = (x, z) => { const fx = clamp((x - x0) / cell, 0, res - 1.0001), fz = clamp((z - z0) / cell, 0, res - 1.0001), a = fx | 0, b = fz | 0, dx = fx - a, dz = fz - b, i = b * res + a;
    return (heights[i] * (1 - dx) + heights[i + 1] * dx) * (1 - dz) + (heights[i + res] * (1 - dx) + heights[i + res + 1] * dx) * dz; };
  const mAt = (x, z) => { const a = Math.round(clamp((x - x0) / cell, 0, res - 1)), b = Math.round(clamp((z - z0) / cell, 0, res - 1)); return mask[b * res + a]; };
  const info = new Map();
  function patchInfo(ix, iz) { const k = iz * 65536 + ix; let v = info.get(k); if (v) return v; const px = x0 + ix * PATCH, pz = z0 + iz * PATCH; let mn = 1e9, mx = -1e9, g = 0;
    for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) { const x = px + i * PATCH / 2, z = pz + j * PATCH / 2, hh = hAt(x, z); mn = Math.min(mn, hh); mx = Math.max(mx, hh); g = Math.max(g, mAt(x, z)); }
    v = { px, pz, mn, mx, g }; info.set(k, v); return v; }
  const fwd = new THREE.Vector3(), tmp = new THREE.Vector3(), NP = Math.floor(ws / PATCH);
  hi.m.onBeforeRender = (r, s, cam) => {
    const cp = cam.position; cam.getWorldDirection(fwd);
    const cosCut = Math.cos(Math.min(Math.PI * 0.5, (cam.fov || 60) * Math.PI / 180 * 0.5 * Math.max(1, cam.aspect || 1) + 0.35));
    hi.n = lo.n = 0;
    const c0 = v => Math.max(0, Math.floor((v - MAXD) / PATCH)), c1 = v => Math.min(NP - 1, Math.floor((v + MAXD) / PATCH));
    for (let iz = c0(cp.z - z0); iz <= c1(cp.z - z0); iz++) for (let ix = c0(cp.x - x0); ix <= c1(cp.x - x0); ix++) {
      const p = patchInfo(ix, iz); if (p.g < 30) continue;
      const qx = Math.max(p.px, Math.min(cp.x, p.px + PATCH)), qz = Math.max(p.pz, Math.min(cp.z, p.pz + PATCH)), qy = Math.max(p.mn - 0.5, Math.min(cp.y, p.mx + 2));
      const d = Math.hypot(qx - cp.x, qy - cp.y, qz - cp.z); if (d > MAXD) continue;
      if (d > PATCH * 1.5) { tmp.set(p.px + PATCH / 2 - cp.x, (p.mn + p.mx) / 2 - cp.y, p.pz + PATCH / 2 - cp.z).normalize(); if (tmp.dot(fwd) < cosCut) continue; }
      const L = d < LODD ? hi : lo; if (L.n >= MAXP) continue; const o = L.n * 4; L.data[o] = p.px; L.data[o + 1] = p.pz; L.data[o + 2] = ix; L.data[o + 3] = iz; L.n++;
    }
    for (const [L, b] of [[hi, B_HIGH], [lo, B_LOW]]) { L.u.uBPP.value = b; L.m.geometry.instanceCount = L.n * b; L.tex.needsUpdate = true; }
  };
  return { update(t) { shared.uTime.value = t; } };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
