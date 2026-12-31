const __cReg=(globalThis.__christopiaModules??=Object.create(null));const __cDef=(id,fn)=>{if(!__cReg[id])__cReg[id]={fn,exp:null};};const __cReq=(id)=>{const m=__cReg[id];if(!m)throw new Error("Missing bundled module: "+id);if(!m.exp){m.exp=Object.create(null);m.fn(m.exp,__cReq);}return m.exp;};
__cDef("apps/universe/universe-renderer.js",(__exp,__cReq)=>{const MAX_DPR=2;const QUAD_VERTICES=new Float32Array([-1,-1,1,-1,-1,1,1,1,]);const BG_VERT=`
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;const BG_FRAG=`
precision highp float;

varying vec2 v_uv;
uniform vec2 u_resolution;
uniform float u_time;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

vec3 starLayer(vec2 px, float scale, float density, float timeScale, float baseSize) {
  vec2 gv = px / scale;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;

  vec2 rnd = hash22(id);
  if (rnd.x > density) return vec3(0.0);

  vec2 offset = (rnd - 0.5) * 0.72;
  float d = length(f - offset) * scale;

  float size = baseSize * (0.45 + 0.95 * fract(rnd.y * 13.37));
  float core = smoothstep(size, size * 0.12, d);
  float halo = exp(-d * (2.4 / max(size, 0.5))) * 0.38;

  float twinklePhase = rnd.x * 62.8318 + rnd.y * 19.13;
  float twinkle = 0.78 + 0.22 * sin(u_time * timeScale + twinklePhase);

  // Star temperature tint: cool blue-white, pure white, warm gold.
  float temp = fract(rnd.x * 91.7 + rnd.y * 37.3);
  vec3 tint = mix(vec3(0.68, 0.82, 1.0), vec3(1.0, 0.98, 0.95), smoothstep(0.0, 0.55, temp));
  tint = mix(tint, vec3(1.0, 0.86, 0.66), smoothstep(0.65, 1.0, temp));

  return tint * (core + halo) * twinkle;
}

void main() {
  vec2 px = v_uv * u_resolution;
  float minDim = max(min(u_resolution.x, u_resolution.y), 1.0);
  vec2 aspectUv = (px - 0.5 * u_resolution) / minDim;

  // Deep cosmic void base gradient.
  vec3 col = mix(vec3(0.012, 0.018, 0.042), vec3(0.026, 0.038, 0.082), 1.0 - v_uv.y * 0.85);
  col += vec3(0.014, 0.010, 0.028) * smoothstep(0.0, 1.0, v_uv.x);

  // Subtle Milky Way galactic band running diagonally.
  float ca = 0.82;
  float sa = 0.57;
  vec2 galUv = vec2(aspectUv.x * ca + aspectUv.y * sa, -aspectUv.x * sa + aspectUv.y * ca);
  float band = exp(-galUv.y * galUv.y * 7.5);
  float n1 = fbm(galUv * 2.8 + vec2(3.1, -1.7));
  float n2 = fbm(galUv * 6.4 + vec2(-5.2, 2.9));
  float dustLane = smoothstep(0.32, 0.72, fbm(galUv * 4.5 + vec2(9.4, 4.1)));

  vec3 nebulaCool = vec3(0.055, 0.082, 0.165);
  vec3 nebulaViolet = vec3(0.095, 0.058, 0.155);
  vec3 nebulaWarm = vec3(0.115, 0.085, 0.075);
  vec3 nebula = mix(nebulaCool, nebulaViolet, smoothstep(0.25, 0.75, n1));
  nebula = mix(nebula, nebulaWarm, smoothstep(0.55, 0.90, n2) * 0.45);
  float nebulaMask = band * (0.35 + 0.65 * n1) * (1.0 - 0.52 * dustLane);
  col += nebula * nebulaMask * 0.72;

  // Multi-layer twinkling starfield.
  col += starLayer(px, 26.0, 0.24, 1.3, 0.95) * 0.45;
  col += starLayer(px + vec2(137.0, 291.0), 48.0, 0.20, 1.9, 1.25) * 0.72;
  col += starLayer(px + vec2(523.0, 117.0), 96.0, 0.16, 2.4, 1.75) * 1.05;

  // Distant glowing sun in the upper-left sky.
  vec2 sunPos = vec2(0.085 * u_resolution.x, 0.115 * u_resolution.y);
  vec2 toSun = (px - sunPos) / minDim;
  float sunDist = length(toSun);

  float sunCore = exp(-sunDist * 42.0) * 1.65;
  float sunCorona = exp(-sunDist * 9.5) * 0.58;
  float sunHalo = exp(-sunDist * 2.4) * 0.18;

  // Subtle diffraction spikes.
  float spikeH = exp(-abs(toSun.y) * 180.0) * exp(-abs(toSun.x) * 8.5);
  float spikeV = exp(-abs(toSun.x) * 180.0) * exp(-abs(toSun.y) * 8.5);
  float breathe = 0.94 + 0.06 * sin(u_time * 1.4);
  float spikes = (spikeH + spikeV) * 0.42 * breathe;

  vec3 sunColor = vec3(1.0, 0.96, 0.86) * sunCore
                + vec3(1.0, 0.76, 0.44) * (sunCorona + spikes)
                + vec3(0.88, 0.54, 0.30) * sunHalo;
  col += sunColor;

  // Subtle vignette to frame deep space.
  float vig = 1.0 - 0.18 * dot(v_uv - 0.5, v_uv - 0.5);
  col *= vig;

  gl_FragColor = vec4(col, 1.0);
}
`;const ORBIT_VERT=`
attribute vec2 a_pos;
uniform vec2 u_resolution;
uniform vec2 u_center;
uniform vec2 u_radii;
uniform float u_angle;
uniform float u_pad;

varying vec2 v_local;

void main() {
  vec2 local = a_pos * (u_radii + vec2(u_pad));
  float c = cos(u_angle);
  float s = sin(u_angle);
  vec2 rot = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vec2 cssPos = u_center + rot;
  vec2 ndc = vec2((cssPos.x / u_resolution.x) * 2.0 - 1.0, 1.0 - (cssPos.y / u_resolution.y) * 2.0);
  v_local = local;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;const ORBIT_FRAG=`
precision highp float;

varying vec2 v_local;
uniform vec2 u_radii;
uniform float u_time;
uniform float u_phase;

void main() {
  vec2 q = v_local / max(u_radii, vec2(1.0));
  float lenQ = length(q);
  float f = lenQ - 1.0;

  vec2 grad = v_local / (max(u_radii * u_radii, vec2(1.0)) * max(lenQ, 1e-4));
  float distPx = abs(f) / max(length(grad), 1e-5);

  float line = smoothstep(1.35, 0.2, distPx);
  if (line <= 0.001) discard;

  float theta = atan(q.y, q.x);
  float shimmer = 0.65 + 0.35 * sin(theta * 2.0 - u_time * 0.45 + u_phase);
  vec3 col = mix(vec3(0.36, 0.56, 0.86), vec3(0.62, 0.80, 0.98), shimmer);
  float alpha = line * (0.14 + 0.10 * shimmer);

  gl_FragColor = vec4(col * alpha, alpha);
}
`;const SPRITE_VERT=`
attribute vec2 a_pos;
uniform vec2 u_resolution;
uniform vec2 u_center;
uniform float u_radius;
uniform float u_quadScale;

varying vec2 v_local;

void main() {
  vec2 cssPos = u_center + a_pos * (u_radius * u_quadScale);
  vec2 ndc = vec2((cssPos.x / u_resolution.x) * 2.0 - 1.0, 1.0 - (cssPos.y / u_resolution.y) * 2.0);
  // Flip Y so v_local is Y-up in 3D camera space.
  v_local = vec2(a_pos.x, -a_pos.y) * u_quadScale;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;const PLANET_FRAG=`
precision highp float;

varying vec2 v_local;
uniform int u_planetType; // 0 = math, 1 = cs, 2 = social
uniform float u_time;

const vec3 LIGHT_DIR = normalize(vec3(-0.68, 0.56, 0.48));
const vec3 VIEW_DIR  = vec3(0.0, 0.0, 1.0);

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float vnoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);

  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * vnoise3(p);
    p = p * 2.07 + vec3(13.1, 7.7, 19.3);
    a *= 0.5;
  }
  return v;
}

vec3 rotateY(vec3 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}

vec3 rotateX(vec3 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
}

vec3 rotateZ(vec3 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z);
}

// Procedural crater field on 3D unit sphere for Social ice world.
vec2 craterField(vec3 p) {
  vec3 sp = p * 4.2;
  vec3 id = floor(sp);
  vec3 f = fract(sp);

  float minDist = 10.0;
  float craterHeight = 0.0;

  for (int z = -1; z <= 1; z++) {
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec3 cell = vec3(float(x), float(y), float(z));
        vec3 cid = id + cell;
        float h1 = hash31(cid);
        if (h1 > 0.55) continue;
        vec3 center = cell + vec3(
          hash31(cid + vec3(11.3, 0.0, 0.0)),
          hash31(cid + vec3(0.0, 23.7, 0.0)),
          hash31(cid + vec3(0.0, 0.0, 37.1))
        ) * 0.72 + 0.14;

        float d = length(f - center);
        float rad = 0.22 + 0.24 * hash31(cid + vec3(5.5, 9.1, 2.3));
        if (d < rad * 1.45) {
          float q = d / rad;
          float bowl = -0.36 * (1.0 - smoothstep(0.0, 0.85, q));
          float rim = 0.22 * exp(-pow((q - 0.88) * 5.2, 2.0));
          craterHeight += bowl + rim;
          minDist = min(minDist, q);
        }
      }
    }
  }
  return vec2(craterHeight, minDist);
}

// Evaluate CS ring color & alpha at 3D ring-plane radius.
vec4 evalRing(float rad, float angle) {
  if (rad < 1.32 || rad > 2.42) return vec4(0.0);

  float t = (rad - 1.32) / (2.42 - 1.32);
  float ringlets = 0.55 + 0.45 * sin(t * 95.0 + sin(t * 21.0) * 1.6);
  float fine = 0.75 + 0.25 * sin(t * 240.0 + angle * 2.0);

  // Cassini-style division around t = 0.62 and inner gap around t = 0.24.
  float cassini = 1.0 - 0.88 * exp(-pow((t - 0.62) * 26.0, 2.0));
  float innerGap = 1.0 - 0.55 * exp(-pow((t - 0.24) * 34.0, 2.0));

  float edgeFade = smoothstep(0.0, 0.07, t) * smoothstep(1.0, 0.90, t);
  float alpha = edgeFade * cassini * innerGap * (0.28 + 0.52 * ringlets * fine);

  vec3 innerCol = vec3(0.95, 0.78, 0.50);
  vec3 midCol   = vec3(0.84, 0.62, 0.36);
  vec3 outerCol = vec3(0.68, 0.52, 0.38);
  vec3 col = mix(innerCol, midCol, smoothstep(0.0, 0.55, t));
  col = mix(col, outerCol, smoothstep(0.55, 1.0, t));
  col *= 0.82 + 0.28 * ringlets;

  return vec4(col, clamp(alpha, 0.0, 0.88));
}

void main() {
  float r2 = dot(v_local, v_local);
  float r = sqrt(r2);

  // Orthographic camera ray for exact silhouette radius = 1.0.
  vec3 ro = vec3(v_local, 4.0);
  vec3 rd = vec3(0.0, 0.0, -1.0);

  bool hitSphere = r2 <= 1.0;
  float zSphere = hitSphere ? sqrt(max(1.0 - r2, 0.0)) : -10.0;

  // Ring geometry for CS gas giant (u_planetType == 1).
  bool hasRing = (u_planetType == 1);
  vec3 ringN = normalize(vec3(0.18, 0.88, 0.44));
  bool hitRing = false;
  float zRing = -10.0;
  vec4 ringSample = vec4(0.0);

  if (hasRing) {
    float denom = dot(rd, ringN);
    if (abs(denom) > 0.001) {
      float tRing = -dot(ro, ringN) / denom;
      vec3 pRing = ro + rd * tRing;
      float rad = length(pRing);
      if (rad >= 1.30 && rad <= 2.45) {
        zRing = pRing.z;
        float ang = atan(pRing.z, pRing.x);
        ringSample = evalRing(rad, ang);
        if (ringSample.a > 0.003) {
          // Planet shadow cast onto ring.
          float b = dot(pRing, LIGHT_DIR);
          vec3 closest = pRing - LIGHT_DIR * b;
          float shadow = 1.0;
          if (b < 0.0) {
            float d2 = dot(closest, closest);
            shadow = smoothstep(0.94, 1.05, sqrt(d2));
          }
          // Subtle forward scattering & warm sunlight on rings.
          float sunLit = 0.25 + 0.75 * shadow;
          ringSample.rgb *= sunLit * vec3(1.05, 0.96, 0.84);
          hitRing = true;
        }
      }
    }
  }

  vec3 finalRgb = vec3(0.0);
  float finalAlpha = 0.0;

  // Back ring behind the sphere.
  if (hitRing && (!hitSphere || zRing < zSphere)) {
    finalRgb += ringSample.rgb * ringSample.a;
    finalAlpha += ringSample.a;
  }

  // Planet sphere surface.
  if (hitSphere) {
    vec3 N = normalize(vec3(v_local, zSphere));
    vec3 P = N;

    // Axial tilt + time rotation.
    float spinSpeed = (u_planetType == 1) ? 0.16 : (u_planetType == 0 ? 0.12 : 0.08);
    vec3 tilted = rotateZ(P, (u_planetType == 1) ? -0.26 : 0.18);
    vec3 rotP = rotateY(tilted, u_time * spinSpeed);

    vec3 surfCol = vec3(0.5);
    vec3 surfN = N;
    float specStrength = 0.0;
    float shininess = 24.0;
    vec3 atmoColor = vec3(0.4, 0.7, 1.0);
    float atmoStrength = 0.65;

    if (u_planetType == 0) {
      // MATH: Turquoise ocean, green continents, and swirling clouds.
      float cont = fbm3(rotP * 2.15 + vec3(1.4, -0.8, 2.2));
      float detail = fbm3(rotP * 6.8 + vec3(4.1, 3.3, -1.9));
      float elev = cont + (detail - 0.5) * 0.22;

      float landMask = smoothstep(0.48, 0.525, elev);
      float coastMask = smoothstep(0.42, 0.49, elev) * (1.0 - landMask);

      vec3 deepOcean = vec3(0.025, 0.34, 0.48);
      vec3 turquoise = vec3(0.06, 0.62, 0.68);
      vec3 oceanCol = mix(deepOcean, turquoise, smoothstep(0.25, 0.49, elev) + coastMask * 0.45);

      vec3 lowland = vec3(0.11, 0.56, 0.28);
      vec3 highland = vec3(0.32, 0.64, 0.26);
      vec3 peak = vec3(0.56, 0.62, 0.38);
      vec3 landCol = mix(lowland, highland, smoothstep(0.51, 0.66, elev));
      landCol = mix(landCol, peak, smoothstep(0.66, 0.80, elev));

      // Subtle polar ice caps.
      float polar = smoothstep(0.76, 0.92, abs(tilted.y) + (detail - 0.5) * 0.12);
      surfCol = mix(oceanCol, landCol, landMask);
      surfCol = mix(surfCol, vec3(0.88, 0.96, 0.98), polar);

      // Perturb normal slightly for continent relief.
      float eps = 0.03;
      float ex = fbm3((rotP + vec3(eps, 0.0, 0.0)) * 2.15 + vec3(1.4, -0.8, 2.2));
      float ey = fbm3((rotP + vec3(0.0, eps, 0.0)) * 2.15 + vec3(1.4, -0.8, 2.2));
      vec3 bump = vec3(cont - ex, cont - ey, 0.0) * 1.4 * landMask;
      surfN = normalize(N + bump);

      // Swirling cloud layer rotating slightly faster.
      vec3 cloudP = rotateY(tilted, u_time * 0.175 + 1.2);
      float swirl = fbm3(cloudP * 3.1 + vec3(fbm3(cloudP * 2.0) * 1.2));
      float clouds = smoothstep(0.50, 0.72, swirl);
      surfCol = mix(surfCol, vec3(0.95, 0.98, 1.0), clouds * 0.78);

      specStrength = (1.0 - landMask) * (1.0 - clouds * 0.85) * 0.55;
      shininess = 38.0;
      atmoColor = vec3(0.24, 0.88, 0.96);
      atmoStrength = 0.82;
    } else if (u_planetType == 1) {
      // CS: Banded warm amber gas giant.
      float lat = tilted.y;
      float turb = fbm3(rotP * 3.4 + vec3(0.0, lat * 2.0, 0.0));
      float fineTurb = fbm3(rotP * 8.5 + vec3(turb * 1.5));
      float warpedLat = lat + (turb - 0.5) * 0.16 + (fineTurb - 0.5) * 0.05;

      float bands = sin(warpedLat * 18.0) * 0.5 + 0.5;
      float subBands = sin(warpedLat * 39.0 + turb * 3.0) * 0.5 + 0.5;

      vec3 cream = vec3(0.98, 0.86, 0.62);
      vec3 amber = vec3(0.88, 0.56, 0.22);
      vec3 rust  = vec3(0.58, 0.28, 0.12);
      vec3 gold  = vec3(0.94, 0.70, 0.34);

      surfCol = mix(amber, cream, smoothstep(0.25, 0.82, bands));
      surfCol = mix(surfCol, rust, smoothstep(0.55, 0.95, subBands) * 0.52);
      surfCol = mix(surfCol, gold, smoothstep(0.4, 0.7, fineTurb) * 0.35);

      // Great Amber Storm oval.
      vec3 stormCenter = normalize(vec3(0.62, -0.24, 0.74));
      float stormDist = length(rotP - stormCenter);
      float stormMask = 1.0 - smoothstep(0.10, 0.24, stormDist);
      surfCol = mix(surfCol, vec3(0.94, 0.44, 0.18), stormMask * 0.75);

      specStrength = 0.06;
      shininess = 12.0;
      atmoColor = vec3(1.0, 0.72, 0.34);
      atmoStrength = 0.62;
    } else {
      // SOCIAL: Violet cratered ice world.
      float iceNoise = fbm3(rotP * 3.0 + vec3(2.7, 5.1, -3.4));
      float ridge = abs(fbm3(rotP * 5.8 + vec3(iceNoise * 1.4)) - 0.5) * 2.0;
      float lineae = 1.0 - smoothstep(0.02, 0.12, ridge);

      vec2 cr = craterField(rotP);
      float eps = 0.025;
      float crX = craterField(normalize(rotP + vec3(eps, 0.0, 0.0))).x;
      float crY = craterField(normalize(rotP + vec3(0.0, eps, 0.0))).x;
      vec3 bump = vec3(cr.x - crX, cr.x - crY, 0.0) * 2.6;
      surfN = normalize(N + bump);

      vec3 deepViolet = vec3(0.24, 0.16, 0.42);
      vec3 frostViolet = vec3(0.56, 0.44, 0.78);
      vec3 iceRim = vec3(0.84, 0.78, 0.98);

      surfCol = mix(deepViolet, frostViolet, smoothstep(0.32, 0.72, iceNoise));
      surfCol = mix(surfCol, vec3(0.18, 0.11, 0.32), smoothstep(0.0, -0.25, cr.x) * 0.65);
      surfCol = mix(surfCol, iceRim, smoothstep(0.06, 0.22, cr.x) * 0.78);
      surfCol = mix(surfCol, vec3(0.74, 0.66, 0.96), lineae * 0.38);

      specStrength = 0.34;
      shininess = 32.0;
      atmoColor = vec3(0.70, 0.54, 1.0);
      atmoStrength = 0.78;
    }

    // Lighting: terminator, twilight wrap, specular, and rim atmosphere.
    float NdotL = dot(surfN, LIGHT_DIR);
    float diff = smoothstep(-0.08, 0.85, NdotL);
    float twilight = exp(-pow((NdotL + 0.04) * 5.0, 2.0)) * 0.24;

    // Ring shadow cast onto CS planet.
    float ringShadow = 1.0;
    if (hasRing) {
      float denom = dot(LIGHT_DIR, ringN);
      if (abs(denom) > 0.001) {
        float tSh = -dot(P, ringN) / denom;
        if (tSh > 0.0) {
          vec3 pHit = P + LIGHT_DIR * tSh;
          float rHit = length(pHit);
          vec4 rs = evalRing(rHit, 0.0);
          ringShadow = 1.0 - rs.a * 0.72;
        }
      }
    }

    vec3 H = normalize(LIGHT_DIR + VIEW_DIR);
    float spec = pow(max(dot(surfN, H), 0.0), shininess) * specStrength * smoothstep(0.0, 0.25, NdotL);

    float fresnel = pow(1.0 - max(dot(N, VIEW_DIR), 0.0), 3.2);
    float litRim = smoothstep(-0.30, 0.55, NdotL);

    vec3 litCol = surfCol * (0.045 + 0.98 * diff * ringShadow)
                + atmoColor * twilight * 0.55
                + vec3(1.0, 0.96, 0.88) * spec * ringShadow
                + atmoColor * fresnel * (0.14 + atmoStrength * litRim);

    // Anti-aliased sphere edge.
    float edgeAA = smoothstep(1.0, 0.978, r);
    finalRgb = mix(finalRgb, litCol, edgeAA);
    finalAlpha = max(finalAlpha, edgeAA);
  }

  // Front ring in front of the sphere.
  if (hitRing && (!hitSphere || zRing >= zSphere)) {
    finalRgb = ringSample.rgb * ringSample.a + finalRgb * (1.0 - ringSample.a);
    finalAlpha = ringSample.a + finalAlpha * (1.0 - ringSample.a);
  }

  // Soft outer atmospheric halo outside the sphere limb (r in [1.0, 1.18]).
  if (r > 0.97 && r < 1.18) {
    vec3 atmoColor = (u_planetType == 0)
      ? vec3(0.24, 0.88, 0.96)
      : (u_planetType == 1 ? vec3(1.0, 0.72, 0.34) : vec3(0.70, 0.54, 1.0));
    float dirLit = smoothstep(-0.35, 0.65, dot(normalize(vec3(v_local, 0.15)), LIGHT_DIR));
    float halo = exp(-(r - 0.98) * 14.0) * smoothstep(1.18, 0.99, r) * (0.16 + 0.42 * dirLit);
    finalRgb += atmoColor * halo;
  }

  if (finalAlpha <= 0.001 && dot(finalRgb, finalRgb) <= 0.0001) discard;
  gl_FragColor = vec4(finalRgb, finalAlpha);
}
`;const SATELLITE_FRAG=`
precision highp float;

varying vec2 v_local;
uniform vec3 u_tint;
uniform float u_time;
uniform float u_seed;

const vec3 LIGHT_DIR = normalize(vec3(-0.68, 0.56, 0.48));

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  float r2 = dot(v_local, v_local);
  float r = sqrt(r2);
  if (r > 1.75) discard;

  vec3 finalRgb = vec3(0.0);
  float finalAlpha = 0.0;

  if (r2 <= 1.0) {
    float z = sqrt(max(1.0 - r2, 0.0));
    vec3 N = normalize(vec3(v_local, z));
    float NdotL = dot(N, LIGHT_DIR);
    float diff = smoothstep(-0.15, 0.85, NdotL);

    // Subtle surface variation.
    float tex = 0.86 + 0.14 * sin(N.x * 7.0 + u_seed) * cos(N.y * 6.0 - u_seed);
    float fresnel = pow(1.0 - z, 2.6);

    vec3 col = u_tint * tex * (0.18 + 0.95 * diff) + u_tint * fresnel * 0.45;
    col += vec3(1.0, 0.98, 0.94) * pow(max(NdotL, 0.0), 12.0) * 0.35;

    float aa = smoothstep(1.0, 0.88, r);
    finalRgb = col * aa;
    finalAlpha = aa;
  }

  // Luminous moon aura.
  float pulse = 0.90 + 0.10 * sin(u_time * 2.2 + u_seed);
  float halo = exp(-max(r - 0.85, 0.0) * 3.4) * smoothstep(1.75, 0.90, r) * 0.42 * pulse;
  finalRgb += u_tint * halo;

  gl_FragColor = vec4(finalRgb, finalAlpha);
}
`;const SECRET_FRAG=`
precision highp float;

varying vec2 v_local;
uniform int u_secretType; // 0 = comet, 1 = signal
uniform float u_time;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (u_secretType == 0) {
    // COMET: Icy nucleus + coma + sweeping dual ion/dust tail away from upper-left sun.
    // Tail points toward lower-right: dir = normalize(vec2(0.76, -0.65)) in Y-up v_local.
    vec2 tailDir = normalize(vec2(0.76, -0.65));
    vec2 tailPerp = vec2(-tailDir.y, tailDir.x);

    float along = dot(v_local, tailDir);
    float across = dot(v_local, tailPerp);
    float dist = length(v_local);

    // Nucleus & bright coma.
    float coma = exp(-dist * 2.4) * 0.95;
    float core = smoothstep(0.32, 0.06, dist);

    // Streaming plasma wisps along tail with smooth edge fade inside quad bounds.
    float tMask = smoothstep(-0.15, 0.35, along) * smoothstep(3.1, 0.3, along);
    float quadFade = smoothstep(4.0, 2.4, dist);
    float spread = 0.22 + max(along, 0.0) * 0.25;
    float ionTail = exp(-pow(across / (spread * 0.65), 2.0)) * tMask * quadFade;
    float dustCurve = across - 0.06 * along * along;
    float dustTail = exp(-pow(dustCurve / (spread * 1.15), 2.0)) * tMask * quadFade;

    float wisps = 0.65 + 0.35 * vnoise(vec2(along * 3.5 - u_time * 3.2, across * 6.0));
    vec3 col = vec3(0.96, 0.99, 1.0) * core
             + vec3(0.45, 0.88, 1.0) * (coma * 0.7 + ionTail * wisps * 0.78)
             + vec3(1.0, 0.92, 0.76) * (dustTail * 0.42);

    float alpha = clamp(core * 0.95, 0.0, 1.0);
    if (dot(col, col) <= 0.0005) discard;
    gl_FragColor = vec4(col, alpha);
  } else {
    // SIGNAL: Cosmic radio beacon with expanding electromagnetic wavefronts.
    float r = length(v_local);
    if (r > 2.4) discard;

    float ang = atan(v_local.y, v_local.x);
    float core = exp(-r * 3.6);
    float innerRing = exp(-pow((r - 0.42) * 10.0, 2.0)) * 0.75;

    // Expanding concentric wave pulses.
    float wavePhase = fract(r * 1.15 - u_time * 0.65);
    float pulse = exp(-pow((wavePhase - 0.5) * 7.5, 2.0));
    float arcMask = 0.55 + 0.45 * sin(ang * 3.0 + u_time * 1.8);
    float fade = smoothstep(2.35, 0.25, r);

    // Rotating directional sweep beam.
    float sweepAng = mod(ang - u_time * 1.35 + 6.28318, 6.28318);
    float sweep = exp(-sweepAng * 3.2) * smoothstep(2.2, 0.2, r) * 0.45;

    vec3 teal = vec3(0.22, 0.96, 0.82);
    vec3 violet = vec3(0.58, 0.46, 1.0);
    vec3 col = mix(teal, violet, smoothstep(0.3, 1.9, r)) * (pulse * arcMask * fade * 0.9 + innerRing + sweep)
             + vec3(0.86, 1.0, 0.96) * core;

    float alpha = clamp(core * 0.85, 0.0, 1.0);
    if (dot(col, col) <= 0.0005) discard;
    gl_FragColor = vec4(col, alpha);
  }
}
`;function compileShader(gl,type,source){const shader=gl.createShader(type);if(!shader)throw new Error("Failed to allocate WebGL shader");gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(shader)||"Unknown shader compile error";gl.deleteShader(shader);throw new Error(`WebGL shader compile failed: ${log}`);}
return shader;}
function createProgram(gl,vertSrc,fragSrc,uniformNames){const vert=compileShader(gl,gl.VERTEX_SHADER,vertSrc);let frag;try{frag=compileShader(gl,gl.FRAGMENT_SHADER,fragSrc);}catch(err){gl.deleteShader(vert);throw err;}
const program=gl.createProgram();if(!program){gl.deleteShader(vert);gl.deleteShader(frag);throw new Error("Failed to allocate WebGL program");}
gl.attachShader(program,vert);gl.attachShader(program,frag);gl.linkProgram(program);gl.detachShader(program,vert);gl.detachShader(program,frag);gl.deleteShader(vert);gl.deleteShader(frag);if(!gl.getProgramParameter(program,gl.LINK_STATUS)){const log=gl.getProgramInfoLog(program)||"Unknown program link error";gl.deleteProgram(program);throw new Error(`WebGL program link failed: ${log}`);}
const uniforms=Object.create(null);for(const name of uniformNames){uniforms[name]=gl.getUniformLocation(program,name);}
const aPos=gl.getAttribLocation(program,"a_pos");return{program,uniforms,aPos};}
function hashString(str){let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619);}
return(h>>>0)/4294967295;}
function categoryTint(category){if(category==="math")return[0.46,0.92,0.96];if(category==="cs")return[1.0,0.80,0.46];if(category==="social")return[0.80,0.68,1.0];return[0.88,0.92,0.98];}
function planetTypeIndex(id){if(id==="math")return 0;if(id==="cs")return 1;if(id==="social")return 2;return 0;}
function createSolarRenderer(canvas){if(!canvas||typeof canvas.getContext!=="function"){throw new Error("createSolarRenderer requires a valid HTMLCanvasElement");}
const contextAttrs={alpha:true,antialias:true,depth:false,stencil:false,premultipliedAlpha:true,powerPreference:"high-performance",};const gl=canvas.getContext("webgl2",contextAttrs)||canvas.getContext("webgl",contextAttrs)||canvas.getContext("experimental-webgl",contextAttrs);if(!gl||(typeof gl.isContextLost==="function"&&gl.isContextLost())){throw new Error("WebGL is unavailable");}
let quadBuffer=null;const programs=[];try{quadBuffer=gl.createBuffer();if(!quadBuffer)throw new Error("Failed to create WebGL vertex buffer");gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);gl.bufferData(gl.ARRAY_BUFFER,QUAD_VERTICES,gl.STATIC_DRAW);const bgProg=createProgram(gl,BG_VERT,BG_FRAG,["u_resolution","u_time"]);programs.push(bgProg);const orbitProg=createProgram(gl,ORBIT_VERT,ORBIT_FRAG,["u_resolution","u_center","u_radii","u_angle","u_pad","u_time","u_phase",]);programs.push(orbitProg);const planetProg=createProgram(gl,SPRITE_VERT,PLANET_FRAG,["u_resolution","u_center","u_radius","u_quadScale","u_planetType","u_time",]);programs.push(planetProg);const satProg=createProgram(gl,SPRITE_VERT,SATELLITE_FRAG,["u_resolution","u_center","u_radius","u_quadScale","u_tint","u_time","u_seed",]);programs.push(satProg);const secretProg=createProgram(gl,SPRITE_VERT,SECRET_FRAG,["u_resolution","u_center","u_radius","u_quadScale","u_secretType","u_time",]);programs.push(secretProg);let destroyed=false;let currentWidth=0;let currentHeight=0;function bindQuad(aPosLoc){gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);gl.enableVertexAttribArray(aPosLoc);gl.vertexAttribPointer(aPosLoc,2,gl.FLOAT,false,0,0);}
function render(frame){if(destroyed)return;if(typeof gl.isContextLost==="function"&&gl.isContextLost())return;if(!frame||typeof frame!=="object")return;const cssW=Math.max(1,Number(frame.width)||canvas.clientWidth||1);const cssH=Math.max(1,Number(frame.height)||canvas.clientHeight||1);const rawDpr=Number(frame.dpr);const dpr=Math.min(Math.max(Number.isFinite(rawDpr)?rawDpr:1,1),MAX_DPR);const targetW=Math.max(1,Math.round(cssW*dpr));const targetH=Math.max(1,Math.round(cssH*dpr));if(canvas.width!==targetW||canvas.height!==targetH){canvas.width=targetW;canvas.height=targetH;}
if(currentWidth!==targetW||currentHeight!==targetH){currentWidth=targetW;currentHeight=targetH;}
gl.viewport(0,0,targetW,targetH);const time=Number.isFinite(frame.time)?frame.time:0;gl.disable(gl.BLEND);gl.useProgram(bgProg.program);bindQuad(bgProg.aPos);gl.uniform2f(bgProg.uniforms.u_resolution,cssW,cssH);gl.uniform1f(bgProg.uniforms.u_time,time);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);const orbits=Array.isArray(frame.orbits)?frame.orbits:[];if(orbits.length>0){gl.useProgram(orbitProg.program);bindQuad(orbitProg.aPos);gl.uniform2f(orbitProg.uniforms.u_resolution,cssW,cssH);gl.uniform1f(orbitProg.uniforms.u_pad,6.0);gl.uniform1f(orbitProg.uniforms.u_time,time);for(let i=0;i<orbits.length;i++){const o=orbits[i];if(!o||!Number.isFinite(o.x)||!Number.isFinite(o.y))continue;if(!Number.isFinite(o.rx)||!Number.isFinite(o.ry)||o.rx<=0||o.ry<=0)continue;const angle=Number.isFinite(o.angle)?o.angle:0;gl.uniform2f(orbitProg.uniforms.u_center,o.x,o.y);gl.uniform2f(orbitProg.uniforms.u_radii,o.rx,o.ry);gl.uniform1f(orbitProg.uniforms.u_angle,angle);gl.uniform1f(orbitProg.uniforms.u_phase,i*1.7);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}}
const drawList=[];const planets=Array.isArray(frame.planets)?frame.planets:[];for(let i=0;i<planets.length;i++){const p=planets[i];if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.r)||p.r<=0)continue;drawList.push({kind:0,z:Number.isFinite(p.z)?p.z:0,item:p});}
const satellites=Array.isArray(frame.satellites)?frame.satellites:[];for(let i=0;i<satellites.length;i++){const s=satellites[i];if(!s||!Number.isFinite(s.x)||!Number.isFinite(s.y)||!Number.isFinite(s.r)||s.r<=0)continue;drawList.push({kind:1,z:Number.isFinite(s.z)?s.z:0,item:s});}
const secrets=Array.isArray(frame.secrets)?frame.secrets:[];for(let i=0;i<secrets.length;i++){const sec=secrets[i];if(!sec||!Number.isFinite(sec.x)||!Number.isFinite(sec.y)||!Number.isFinite(sec.r)||sec.r<=0)continue;drawList.push({kind:2,z:Number.isFinite(sec.z)?sec.z:0,item:sec});}
drawList.sort((a,b)=>a.z-b.z);let activeKind=-1;for(let i=0;i<drawList.length;i++){const entry=drawList[i];const item=entry.item;if(entry.kind===0){if(activeKind!==0){gl.useProgram(planetProg.program);bindQuad(planetProg.aPos);gl.uniform2f(planetProg.uniforms.u_resolution,cssW,cssH);gl.uniform1f(planetProg.uniforms.u_time,time);activeKind=0;}
const type=planetTypeIndex(item.id);const quadScale=type===1?2.6:1.2;gl.uniform2f(planetProg.uniforms.u_center,item.x,item.y);gl.uniform1f(planetProg.uniforms.u_radius,item.r);gl.uniform1f(planetProg.uniforms.u_quadScale,quadScale);gl.uniform1i(planetProg.uniforms.u_planetType,type);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}else if(entry.kind===1){if(activeKind!==1){gl.useProgram(satProg.program);bindQuad(satProg.aPos);gl.uniform2f(satProg.uniforms.u_resolution,cssW,cssH);gl.uniform1f(satProg.uniforms.u_quadScale,1.8);gl.uniform1f(satProg.uniforms.u_time,time);activeKind=1;}
const tint=categoryTint(item.category);const seed=typeof item.id==="string"?hashString(item.id)*62.83:i*3.17;gl.uniform2f(satProg.uniforms.u_center,item.x,item.y);gl.uniform1f(satProg.uniforms.u_radius,item.r);gl.uniform3f(satProg.uniforms.u_tint,tint[0],tint[1],tint[2]);gl.uniform1f(satProg.uniforms.u_seed,seed);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}else{if(activeKind!==2){gl.useProgram(secretProg.program);bindQuad(secretProg.aPos);gl.uniform2f(secretProg.uniforms.u_resolution,cssW,cssH);gl.uniform1f(secretProg.uniforms.u_time,time);activeKind=2;}
const secType=item.id==="signal"?1:0;const quadScale=secType===0?4.2:2.6;gl.uniform2f(secretProg.uniforms.u_center,item.x,item.y);gl.uniform1f(secretProg.uniforms.u_radius,item.r);gl.uniform1f(secretProg.uniforms.u_quadScale,quadScale);gl.uniform1i(secretProg.uniforms.u_secretType,secType);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);}}}
function destroy(){if(destroyed)return;destroyed=true;for(const p of programs){gl.deleteProgram(p.program);}
programs.length=0;if(quadBuffer){gl.deleteBuffer(quadBuffer);quadBuffer=null;}}
return{render,destroy};}catch(err){for(const p of programs){gl.deleteProgram(p.program);}
if(quadBuffer){gl.deleteBuffer(quadBuffer);}
throw err;}}
Object.defineProperties(__exp,{"createSolarRenderer":{enumerable:true,get:()=>createSolarRenderer}});});
__cDef("apps/universe/universe-scene.js",(__exp,__cReq)=>{const{createSolarRenderer}=__cReq("apps/universe/universe-renderer.js");const DEFAULT_YAW=0.2;const DEFAULT_PITCH=0.3;const MIN_PITCH=-1.05;const MAX_PITCH=1.05;const MIN_ZOOM=0.65;const MAX_ZOOM=2.8;const FOV_DISTANCE=3.4;const PLANET_LAYOUT={math:{x:-0.56,y:-0.22,z:0.16,r:0.095},cs:{x:0.05,y:0.15,z:-0.1,r:0.11},social:{x:0.56,y:-0.15,z:0.06,r:0.09},};const FALLBACK_POSITIONS=[{x:-0.54,y:-0.2,z:0.14,r:0.095},{x:0.05,y:0.15,z:-0.1,r:0.105},{x:0.55,y:-0.14,z:0.06,r:0.09},];function clamp(value,min,max){return Math.max(min,Math.min(max,value));}
function lerp(a,b,t){return a+(b-a)*t;}
function rotatePoint3D(px,py,pz,yaw,pitch){const cy=Math.cos(yaw);const sy=Math.sin(yaw);const x1=px*cy+pz*sy;const z1=-px*sy+pz*cy;const cp=Math.cos(pitch);const sp=Math.sin(pitch);const y2=py*cp-z1*sp;const z2=py*sp+z1*cp;return{x:x1,y:y2,z:z2};}
function buildOrbitBasis(radius,inclination,nodeAngle){const ci=Math.cos(inclination);const si=Math.sin(inclination);const cn=Math.cos(nodeAngle);const sn=Math.sin(nodeAngle);const ux=radius*cn;const uy=0;const uz=-radius*sn;const vx0=0;const vy0=-radius*si;const vz0=radius*ci;const vx=vx0*cn+vz0*sn;const vy=vy0;const vz=-vx0*sn+vz0*cn;return{u:{x:ux,y:uy,z:uz},v:{x:vx,y:vy,z:vz},};}
function projectOrbitEllipse(centerScreen,u,v,yaw,pitch,scaleFactor){const uCam=rotatePoint3D(u.x,u.y,u.z,yaw,pitch);const vCam=rotatePoint3D(v.x,v.y,v.z,yaw,pitch);const u2x=uCam.x*scaleFactor;const u2y=uCam.y*scaleFactor;const v2x=vCam.x*scaleFactor;const v2y=vCam.y*scaleFactor;const A=u2x*u2x+v2x*v2x;const B=u2x*u2y+v2x*v2y;const C=u2y*u2y+v2y*v2y;const mid=0.5*(A+C);const diff=0.5*(A-C);const rad=Math.hypot(diff,B);return{x:centerScreen.x,y:centerScreen.y,rx:Math.sqrt(Math.max(0,mid+rad)),ry:Math.sqrt(Math.max(0,mid-rad)),angle:0.5*Math.atan2(2*B,A-C),};}
function getPlanetWorldBase(planet,index){if(planet&&Object.hasOwn(PLANET_LAYOUT,planet.id)){return PLANET_LAYOUT[planet.id];}
return FALLBACK_POSITIONS[index%FALLBACK_POSITIONS.length];}
function resolveFocusAnchorPositions(satellites,centerPlanet,width,height,otherPlanets=[],){const narrow=width<520;const padX=narrow?72:96;const padTop=narrow?28:30;const padBottom=narrow?32:74;const minX=Math.min(width*0.5,padX);const maxX=Math.max(width*0.5,width-padX);const minY=Math.min(height*0.5,padTop);const maxY=Math.max(height*0.5,height-padBottom);const boxW=narrow?138:162;const boxH=narrow?44:40;const minDistX=boxW+6;const minDistY=boxH+6;const planetR=centerPlanet?centerPlanet.r:48;const gap=narrow?10:14;const clearRx=planetR+boxW*0.5+gap;const clearRyTop=planetR+boxH*0.5+gap;const clearRyBottom=planetR+28+boxH*0.5+gap;const items=satellites.map((sat)=>({id:sat.id,x:clamp(sat.x,minX,maxX),y:clamp(sat.y,minY,maxY),}));for(let iter=0;iter<12;iter+=1){for(let i=0;i<items.length;i+=1){for(let j=i+1;j<items.length;j+=1){const a=items[i];const b=items[j];const dx=b.x-a.x;const dy=b.y-a.y;const overlapX=minDistX-Math.abs(dx);const overlapY=minDistY-Math.abs(dy);if(overlapX>0&&overlapY>0){if(overlapY<=overlapX){const push=overlapY*0.52*(dy>=0?1:-1);a.y=clamp(a.y-push,minY,maxY);b.y=clamp(b.y+push,minY,maxY);}else{const push=overlapX*0.52*(dx>=0?1:-1);a.x=clamp(a.x-push,minX,maxX);b.x=clamp(b.x+push,minX,maxX);}}}}
if(centerPlanet){for(const item of items){const dx=item.x-centerPlanet.x;const dy=item.y-centerPlanet.y;const ry=dy>=0?clearRyBottom:clearRyTop;const nx=dx/clearRx;const ny=dy/ry;const norm=Math.hypot(nx,ny);if(norm<1){if(norm>0.001){item.x=clamp(centerPlanet.x+(nx/norm)*clearRx,minX,maxX);item.y=clamp(centerPlanet.y+(ny/norm)*ry,minY,maxY);}else{item.x=clamp(centerPlanet.x,minX,maxX);item.y=clamp(centerPlanet.y-clearRyTop,minY,maxY);}}}}
for(const other of otherPlanets){if(!other||!Number.isFinite(other.x)||!Number.isFinite(other.y))continue;const otherR=Math.max(22,other.r||22);const oRx=otherR+boxW*0.45;const oRyTop=otherR+boxH*0.48;const oRyBottom=otherR+22+boxH*0.48;for(const item of items){const dx=item.x-other.x;const dy=item.y-other.y;const ry=dy>=0?oRyBottom:oRyTop;const nx=dx/oRx;const ny=dy/ry;const norm=Math.hypot(nx,ny);if(norm<1){if(norm>0.001){item.x=clamp(other.x+(nx/norm)*oRx,minX,maxX);item.y=clamp(other.y+(ny/norm)*ry,minY,maxY);}else{item.x=clamp(other.x,minX,maxX);item.y=clamp(other.y-oRyTop,minY,maxY);}}}}}
return new Map(items.map((item)=>[item.id,{x:item.x,y:item.y}]));}
function computeUniverseFrame({width,height,dpr,time,planets,selectedId,focusBlend,cameraTarget,yaw,pitch,zoom,}){const safeW=Math.max(1,width);const safeH=Math.max(1,height);const minDim=Math.min(safeW,safeH);const narrow=safeW<520;const baseScale=minDim*(narrow?0.52:0.62)*zoom;const spreadX=safeW/Math.max(1,minDim*1.15);const spreadY=safeH/Math.max(1,minDim*1.05);const centerX=safeW*0.5;const centerY=safeH*0.47;const projectedPlanets=[];const projectedSatellites=[];const projectedOrbits=[];planets.forEach((planet,pIdx)=>{const base=getPlanetWorldBase(planet,pIdx);const wx=base.x*spreadX-cameraTarget.x;const wy=base.y*spreadY-cameraTarget.y;const wz=base.z-cameraTarget.z;const camP=rotatePoint3D(wx,wy,wz,yaw,pitch);const perspP=FOV_DISTANCE/Math.max(0.75,FOV_DISTANCE-camP.z);const pScale=baseScale*perspP;const sx=centerX+camP.x*pScale;const sy=centerY+camP.y*pScale;const isSelected=planet.id===selectedId;const focusScale=isSelected?lerp(1,narrow?1.38:1.72,focusBlend):lerp(1,0.82,focusBlend);const maxRadius=Math.max(narrow?92:148,minDim*(narrow?0.22:0.27));const sr=clamp(base.r*minDim*0.88*zoom*perspP*focusScale,18,maxRadius);projectedPlanets.push({id:planet.id,x:sx,y:sy,r:sr,z:camP.z,});const sats=Array.isArray(planet.satellites)?planet.satellites:[];const satCount=sats.length;if(satCount===0)return;const ringCount=satCount>4?2:1;const minFocusOrbit=(sr*(narrow?1.55:1.78))/Math.max(1,pScale);const maxFocusFit=Math.max(minFocusOrbit,(Math.min(safeW-(narrow?96:168),safeH-(narrow?80:136))*0.47)/Math.max(1,pScale),);const focusOrbitFit=clamp(maxFocusFit,0.28,0.86);const ringRadii=[];for(let rIdx=0;rIdx<ringCount;rIdx+=1){const overviewR=base.r*(1.85+rIdx*0.65);const focusR=ringCount===1?focusOrbitFit:Math.max(minFocusOrbit*(1+rIdx*0.24),focusOrbitFit*(rIdx===0?0.8:1.08));const orbitR=isSelected?lerp(overviewR,focusR,focusBlend):overviewR;const inclination=isSelected?lerp(0.32+rIdx*0.16,0.4+rIdx*0.14,focusBlend):0.34+pIdx*0.14+rIdx*0.18;const nodeAngle=pIdx*0.9+rIdx*1.1;const basis=buildOrbitBasis(orbitR,inclination,nodeAngle);ringRadii.push({basis,inclination,nodeAngle,orbitR});if(!selectedId||isSelected){projectedOrbits.push(projectOrbitEllipse({x:sx,y:sy},basis.u,basis.v,yaw,pitch,pScale),);}}
sats.forEach((sat,sIdx)=>{const ringIdx=sIdx%ringCount;const ring=ringRadii[ringIdx];const indexInRing=Math.floor(sIdx/ringCount);const countInRing=Math.ceil((satCount-ringIdx)/ringCount);const phaseOffset=(2*Math.PI*indexInRing)/Math.max(1,countInRing)+ringIdx*0.55;const angularSpeed=(0.34-ringIdx*0.08)*(pIdx%2===0?1:-1);const theta=phaseOffset+time*angularSpeed;const cosT=Math.cos(theta);const sinT=Math.sin(theta);const localX=ring.basis.u.x*cosT+ring.basis.v.x*sinT;const localY=ring.basis.u.y*cosT+ring.basis.v.y*sinT;const localZ=ring.basis.u.z*cosT+ring.basis.v.z*sinT;const camS=rotatePoint3D(wx+localX,wy+localY,wz+localZ,yaw,pitch);const perspS=FOV_DISTANCE/Math.max(0.75,FOV_DISTANCE-camS.z);const sScale=baseScale*perspS;const satX=centerX+camS.x*sScale;const satY=centerY+camS.y*sScale;const satR=isSelected?lerp(7,narrow?10:13,focusBlend):clamp(minDim*0.013*perspS,4.5,9.5);projectedSatellites.push({id:sat.id,category:planet.id,x:satX,y:satY,r:satR,z:camS.z,});});});const cometAngle=0.55+time*0.16;const cometWorld={x:0.72*Math.cos(cometAngle)-cameraTarget.x*0.35,y:-0.46+0.18*Math.sin(cometAngle*2)-cameraTarget.y*0.35,z:0.32*Math.sin(cometAngle)-cameraTarget.z*0.35,};const camComet=rotatePoint3D(cometWorld.x,cometWorld.y,cometWorld.z,yaw,pitch);const perspComet=FOV_DISTANCE/Math.max(0.75,FOV_DISTANCE-camComet.z);const signalAngle=2.35-time*0.11;const signalWorld={x:-0.74*Math.cos(signalAngle*0.7)-cameraTarget.x*0.35,y:0.42+0.12*Math.sin(signalAngle)-cameraTarget.y*0.35,z:-0.22+0.25*Math.cos(signalAngle)-cameraTarget.z*0.35,};const camSignal=rotatePoint3D(signalWorld.x,signalWorld.y,signalWorld.z,yaw,pitch);const perspSignal=FOV_DISTANCE/Math.max(0.75,FOV_DISTANCE-camSignal.z);const secretMargin=36;const secretBottomMargin=narrow?secretMargin:76;const secrets=[{id:"comet",x:clamp(centerX+camComet.x*baseScale*perspComet,secretMargin,safeW-secretMargin),y:clamp(centerY+camComet.y*baseScale*perspComet,secretMargin,safeH-secretBottomMargin),r:clamp(minDim*0.026,11,18),z:camComet.z,},{id:"signal",x:clamp(centerX+camSignal.x*baseScale*perspSignal,secretMargin,safeW-secretMargin),y:clamp(centerY+camSignal.y*baseScale*perspSignal,secretMargin,safeH-secretBottomMargin),r:clamp(minDim*0.024,10,17),z:camSignal.z,},];return{width:safeW,height:safeH,dpr,time,planets:projectedPlanets,satellites:projectedSatellites,orbits:projectedOrbits,secrets,};}
function createControlButton({id,text,label,pressed}){const btn=document.createElement("button");btn.type="button";btn.className="universe-ctrl-btn";if(id)btn.id=id;btn.textContent=text;btn.setAttribute("aria-label",label);btn.title=label;if(typeof pressed==="boolean"){btn.setAttribute("aria-pressed",String(pressed));}
return btn;}
function createUniverseScene({root,planets=[],reducedMotion=false,onSelect,onSecret,onFailure,}={}){if(!root||typeof root.appendChild!=="function"){throw new TypeError("createUniverseScene requires a valid root DOM element");}
const planetList=Array.isArray(planets)?planets:[];const doc=root.ownerDocument||document;const win=doc.defaultView||window;root.innerHTML="";root.classList.add("universe-scene");const viewport=doc.createElement("div");viewport.className="universe-viewport";root.appendChild(viewport);const canvas=doc.createElement("canvas");canvas.className="universe-canvas";canvas.setAttribute("aria-hidden","true");viewport.appendChild(canvas);let renderer;try{renderer=createSolarRenderer(canvas);if(!renderer||typeof renderer.render!=="function"){throw new Error("createSolarRenderer did not return a valid renderer");}}catch(err){root.innerHTML="";root.classList.remove("universe-scene");throw err;}
const overlay=doc.createElement("div");overlay.className="universe-overlay";viewport.appendChild(overlay);const controls=doc.createElement("div");controls.className="universe-controls";controls.setAttribute("role","toolbar");controls.setAttribute("aria-label","Universe orbit controls");root.appendChild(controls);const zoomOutBtn=createControlButton({text:"−",label:"Zoom out"});const zoomInBtn=createControlButton({text:"+",label:"Zoom in"});const rotLeftBtn=createControlButton({text:"◀",label:"Rotate left"});const rotRightBtn=createControlButton({text:"▶",label:"Rotate right"});const pauseBtn=createControlButton({id:"universe-pause",text:"Pause",label:"Pause orbital motion",pressed:false,});const resetBtn=createControlButton({id:"universe-reset",text:"Overview",label:"Reset to universe overview",});const sep1=doc.createElement("span");sep1.className="universe-ctrl-sep";sep1.setAttribute("aria-hidden","true");const sep2=doc.createElement("span");sep2.className="universe-ctrl-sep";sep2.setAttribute("aria-hidden","true");controls.append(zoomOutBtn,zoomInBtn,sep1,rotLeftBtn,rotRightBtn,sep2,pauseBtn,resetBtn,);const planetButtons=new Map();const toolAnchors=new Map();const secretButtons=new Map();for(const planet of planetList){if(!planet||typeof planet.id!=="string")continue;const satCount=Array.isArray(planet.satellites)?planet.satellites.length:0;const btn=doc.createElement("button");btn.type="button";btn.className="universe-planet-btn";btn.dataset.universePlanet=planet.id;btn.setAttribute("aria-label",`${planet.name||planet.id} (${satCount} tools)`);btn.setAttribute("aria-pressed","false");const badge=doc.createElement("span");badge.className="universe-planet-badge";const nameSpan=doc.createElement("span");nameSpan.textContent=planet.name||planet.id;const countSpan=doc.createElement("span");countSpan.className="universe-planet-count";countSpan.textContent=String(satCount);badge.append(nameSpan,countSpan);btn.appendChild(badge);overlay.appendChild(btn);planetButtons.set(planet.id,btn);if(Array.isArray(planet.satellites)){for(const tool of planet.satellites){if(!tool||typeof tool.id!=="string")continue;const anchor=doc.createElement("a");anchor.className="universe-tool-anchor";anchor.dataset.universeTool=tool.id;anchor.dataset.universeCategory=planet.id;anchor.href=tool.href||"#";anchor.hidden=true;if(tool.icon){const icon=doc.createElement("img");icon.className="universe-tool-icon";icon.src=tool.icon;icon.alt="";icon.width=18;icon.height=18;anchor.appendChild(icon);}
const label=doc.createElement("span");label.className="universe-tool-name";label.textContent=tool.name||tool.id;anchor.appendChild(label);overlay.appendChild(anchor);toolAnchors.set(tool.id,anchor);}}}
for(const secretSpec of[{id:"comet",label:"Spot mysterious comet"},{id:"signal",label:"Decode deep-space signal"},]){const btn=doc.createElement("button");btn.type="button";btn.className="universe-secret";btn.dataset.universeSecret=secretSpec.id;btn.setAttribute("aria-label",secretSpec.label);overlay.appendChild(btn);secretButtons.set(secretSpec.id,btn);}
let destroyed=false;let contextLost=false;let isReducedMotion=Boolean(reducedMotion);let userPaused=false;let selectedId=null;let simTime=0;let lastTimestamp=null;let rafId=null;let userYaw=DEFAULT_YAW;let userPitch=DEFAULT_PITCH;let userZoom=1;let focusBlend=0;let targetFocusBlend=0;const cameraTarget={x:0,y:0,z:0};const desiredCameraTarget={x:0,y:0,z:0};let viewportWidth=viewport.clientWidth||root.clientWidth||640;let viewportHeight=Math.max(240,viewport.clientHeight||root.clientHeight||480);const hoveredTargets=new Set();let focusedTarget=null;function isTargetPaused(){return hoveredTargets.size>0||focusedTarget!==null;}
function updatePauseButtonUI(){pauseBtn.setAttribute("aria-pressed",String(userPaused));pauseBtn.textContent=userPaused?"Play":"Pause";pauseBtn.setAttribute("aria-label",userPaused?"Resume orbital motion":"Pause orbital motion");pauseBtn.title=userPaused?"Resume orbital motion":"Pause orbital motion";}
function syncSelectionTarget(){if(!selectedId){targetFocusBlend=0;desiredCameraTarget.x=0;desiredCameraTarget.y=0;desiredCameraTarget.z=0;return;}
const idx=planetList.findIndex((p)=>p&&p.id===selectedId);if(idx===-1){selectedId=null;targetFocusBlend=0;desiredCameraTarget.x=0;desiredCameraTarget.y=0;desiredCameraTarget.z=0;return;}
const base=getPlanetWorldBase(planetList[idx],idx);const minDim=Math.min(Math.max(1,viewportWidth),Math.max(1,viewportHeight));const spreadX=viewportWidth/Math.max(1,minDim*1.15);const spreadY=viewportHeight/Math.max(1,minDim*1.05);targetFocusBlend=1;desiredCameraTarget.x=base.x*spreadX;desiredCameraTarget.y=base.y*spreadY;desiredCameraTarget.z=base.z;}
function snapTransition(){focusBlend=targetFocusBlend;cameraTarget.x=desiredCameraTarget.x;cameraTarget.y=desiredCameraTarget.y;cameraTarget.z=desiredCameraTarget.z;}
function syncOverlayVisibility(){for(const[id,btn]of planetButtons){const pressed=id===selectedId;btn.setAttribute("aria-pressed",String(pressed));}
for(const[,anchor]of toolAnchors){const show=Boolean(selectedId&&anchor.dataset.universeCategory===selectedId);anchor.hidden=!show;if(!show){hoveredTargets.delete(anchor);if(focusedTarget===anchor)focusedTarget=null;}}}
function renderFrame(){if(destroyed||contextLost)return;if(viewportWidth<=0||viewportHeight<=0)return;const dpr=clamp(win.devicePixelRatio||1,1,2);const zoomFactor=lerp(userZoom,userZoom*1.28,focusBlend);const frame=computeUniverseFrame({width:viewportWidth,height:viewportHeight,dpr,time:simTime,planets:planetList,selectedId,focusBlend,cameraTarget,yaw:userYaw,pitch:userPitch,zoom:zoomFactor,});renderer.render(frame);let selectedPlanetProj=null;for(const p of frame.planets){const btn=planetButtons.get(p.id);if(!btn)continue;const hitSize=Math.max(44,Math.round(p.r*2));const halfHit=hitSize*0.5;const offscreen=!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x+halfHit<0||p.x-halfHit>frame.width||p.y+halfHit<0||p.y-halfHit>frame.height;btn.hidden=offscreen;if(offscreen){hoveredTargets.delete(btn);if(focusedTarget===btn)focusedTarget=null;continue;}
btn.style.left=`${p.x.toFixed(1)}px`;btn.style.top=`${p.y.toFixed(1)}px`;btn.style.width=`${hitSize}px`;btn.style.height=`${hitSize}px`;btn.style.zIndex=String(Math.round(10+p.z*10));btn.style.opacity=selectedId&&p.id!==selectedId?"0.72":"1";if(p.id===selectedId){selectedPlanetProj=p;}}
if(selectedId){const visibleSats=frame.satellites.filter((s)=>s.category===selectedId);const otherPlanets=frame.planets.filter((p)=>{if(p.id===selectedId)return false;const btn=planetButtons.get(p.id);return Boolean(btn&&!btn.hidden);});const resolvedPositions=resolveFocusAnchorPositions(visibleSats,selectedPlanetProj,frame.width,frame.height,otherPlanets,);for(const s of visibleSats){const anchor=toolAnchors.get(s.id);if(!anchor)continue;const pos=resolvedPositions.get(s.id)||{x:s.x,y:s.y};anchor.style.left=`${pos.x.toFixed(1)}px`;anchor.style.top=`${pos.y.toFixed(1)}px`;anchor.style.zIndex=String(Math.round(25+s.z*10));}}
for(const sec of frame.secrets){const btn=secretButtons.get(sec.id);if(!btn)continue;const size=Math.max(44,Math.round(sec.r*2.4));btn.style.left=`${sec.x.toFixed(1)}px`;btn.style.top=`${sec.y.toFixed(1)}px`;btn.style.width=`${size}px`;btn.style.height=`${size}px`;btn.style.zIndex=String(Math.round(15+sec.z*10));}}
function stopLoop(){if(rafId!==null){win.cancelAnimationFrame(rafId);rafId=null;}
lastTimestamp=null;}
function shouldAnimate(){if(destroyed||contextLost||isReducedMotion)return false;if(doc.hidden)return false;if(viewportWidth<=0||viewportHeight<=0)return false;return true;}
function tick(timestamp){rafId=null;if(!shouldAnimate())return;const dt=lastTimestamp===null?0:clamp((timestamp-lastTimestamp)/1000,0,0.1);lastTimestamp=timestamp;if(!userPaused&&!isTargetPaused()){simTime+=dt;}
const ease=1-Math.exp(-dt*8);focusBlend=lerp(focusBlend,targetFocusBlend,ease);cameraTarget.x=lerp(cameraTarget.x,desiredCameraTarget.x,ease);cameraTarget.y=lerp(cameraTarget.y,desiredCameraTarget.y,ease);cameraTarget.z=lerp(cameraTarget.z,desiredCameraTarget.z,ease);renderFrame();if(shouldAnimate()){rafId=win.requestAnimationFrame(tick);}}
function ensureLoop(){if(!shouldAnimate()){stopLoop();return;}
if(rafId===null){rafId=win.requestAnimationFrame(tick);}}
function updateSize(){const rect=viewport.getBoundingClientRect();viewportWidth=rect.width||viewport.clientWidth||0;viewportHeight=rect.height||viewport.clientHeight||0;syncSelectionTarget();if(isReducedMotion){snapTransition();}
renderFrame();ensureLoop();}
function handleOverlayClick(e){const planetBtn=e.target.closest("[data-universe-planet]");if(planetBtn&&overlay.contains(planetBtn)){const id=planetBtn.dataset.universePlanet;select(id);onSelect?.(selectedId);return;}
const secretBtn=e.target.closest("[data-universe-secret]");if(secretBtn&&overlay.contains(secretBtn)){onSecret?.(secretBtn.dataset.universeSecret);}}
const movingTargetSelector="[data-universe-planet], [data-universe-tool], [data-universe-secret]";function handlePointerOver(e){const target=e.target.closest(movingTargetSelector);if(target&&overlay.contains(target)){hoveredTargets.add(target);}}
function handlePointerOut(e){const target=e.target.closest(movingTargetSelector);if(target&&overlay.contains(target)){if(!e.relatedTarget||!target.contains(e.relatedTarget)){hoveredTargets.delete(target);}}}
function handleFocusIn(e){const target=e.target.closest(movingTargetSelector);if(target&&overlay.contains(target)){focusedTarget=target;}}
function handleFocusOut(e){const next=e.relatedTarget?.closest?.(movingTargetSelector);focusedTarget=next&&overlay.contains(next)?next:null;}
let dragState=null;function handleCanvasPointerDown(e){if(e.button!==undefined&&e.button!==0&&e.pointerType==="mouse")return;dragState={pointerId:e.pointerId,lastX:e.clientX,lastY:e.clientY,};canvas.classList.add("is-dragging");canvas.setPointerCapture?.(e.pointerId);}
function handleCanvasPointerMove(e){if(!dragState||e.pointerId!==dragState.pointerId)return;const dx=e.clientX-dragState.lastX;const dy=e.clientY-dragState.lastY;dragState.lastX=e.clientX;dragState.lastY=e.clientY;const yawPerPx=(Math.PI*1.6)/Math.max(240,viewportWidth);const pitchPerPx=Math.PI/Math.max(240,viewportHeight);userYaw+=dx*yawPerPx;userPitch=clamp(userPitch+dy*pitchPerPx,MIN_PITCH,MAX_PITCH);renderFrame();}
function handleCanvasPointerEnd(e){if(!dragState||e.pointerId!==dragState.pointerId)return;canvas.releasePointerCapture?.(e.pointerId);canvas.classList.remove("is-dragging");dragState=null;}
function handleWheel(e){e.preventDefault();userZoom=clamp(userZoom*Math.exp(-e.deltaY*0.0015),MIN_ZOOM,MAX_ZOOM);renderFrame();}
function handleKeyDown(e){if(e.key==="ArrowLeft"){e.preventDefault();userYaw-=0.18;renderFrame();}else if(e.key==="ArrowRight"){e.preventDefault();userYaw+=0.18;renderFrame();}else if(e.key==="ArrowUp"){e.preventDefault();userPitch=clamp(userPitch-0.14,MIN_PITCH,MAX_PITCH);renderFrame();}else if(e.key==="ArrowDown"){e.preventDefault();userPitch=clamp(userPitch+0.14,MIN_PITCH,MAX_PITCH);renderFrame();}else if(e.key==="+"||e.key==="="){e.preventDefault();userZoom=clamp(userZoom*1.18,MIN_ZOOM,MAX_ZOOM);renderFrame();}else if(e.key==="-"||e.key==="_"){e.preventDefault();userZoom=clamp(userZoom/1.18,MIN_ZOOM,MAX_ZOOM);renderFrame();}}
function handleZoomIn(){userZoom=clamp(userZoom*1.2,MIN_ZOOM,MAX_ZOOM);renderFrame();}
function handleZoomOut(){userZoom=clamp(userZoom/1.2,MIN_ZOOM,MAX_ZOOM);renderFrame();}
function handleRotateLeft(){userYaw-=0.28;renderFrame();}
function handleRotateRight(){userYaw+=0.28;renderFrame();}
function handlePauseToggle(){userPaused=!userPaused;updatePauseButtonUI();}
function handleReset(){userYaw=DEFAULT_YAW;userPitch=DEFAULT_PITCH;userZoom=1;userPaused=false;updatePauseButtonUI();select(null);onSelect?.(null);}
function handleVisibilityChange(){if(doc.hidden){stopLoop();}else{ensureLoop();}}
function handleContextLost(e){e?.preventDefault?.();contextLost=true;stopLoop();onFailure?.(new Error("WebGL context lost"));}
overlay.addEventListener("click",handleOverlayClick);overlay.addEventListener("pointerover",handlePointerOver);overlay.addEventListener("pointerout",handlePointerOut);overlay.addEventListener("focusin",handleFocusIn);overlay.addEventListener("focusout",handleFocusOut);canvas.addEventListener("pointerdown",handleCanvasPointerDown);canvas.addEventListener("pointermove",handleCanvasPointerMove);canvas.addEventListener("pointerup",handleCanvasPointerEnd);canvas.addEventListener("pointercancel",handleCanvasPointerEnd);viewport.addEventListener("wheel",handleWheel,{passive:false});root.addEventListener("keydown",handleKeyDown);zoomInBtn.addEventListener("click",handleZoomIn);zoomOutBtn.addEventListener("click",handleZoomOut);rotLeftBtn.addEventListener("click",handleRotateLeft);rotRightBtn.addEventListener("click",handleRotateRight);pauseBtn.addEventListener("click",handlePauseToggle);resetBtn.addEventListener("click",handleReset);doc.addEventListener("visibilitychange",handleVisibilityChange);canvas.addEventListener("webglcontextlost",handleContextLost);let resizeObserver=null;if(typeof win.ResizeObserver==="function"){resizeObserver=new win.ResizeObserver(()=>updateSize());resizeObserver.observe(viewport);resizeObserver.observe(root);}else{win.addEventListener("resize",updateSize);}
syncSelectionTarget();syncOverlayVisibility();updatePauseButtonUI();updateSize();function select(id){if(destroyed)return;selectedId=typeof id==="string"&&planetButtons.has(id)?id:null;syncSelectionTarget();syncOverlayVisibility();if(isReducedMotion){snapTransition();}
renderFrame();ensureLoop();}
function setReducedMotion(bool){if(destroyed)return;isReducedMotion=Boolean(bool);if(isReducedMotion){stopLoop();snapTransition();}
renderFrame();ensureLoop();}
function destroy(){if(destroyed)return;destroyed=true;stopLoop();if(resizeObserver){resizeObserver.disconnect();resizeObserver=null;}else{win.removeEventListener("resize",updateSize);}
doc.removeEventListener("visibilitychange",handleVisibilityChange);canvas.removeEventListener("webglcontextlost",handleContextLost);overlay.removeEventListener("click",handleOverlayClick);overlay.removeEventListener("pointerover",handlePointerOver);overlay.removeEventListener("pointerout",handlePointerOut);overlay.removeEventListener("focusin",handleFocusIn);overlay.removeEventListener("focusout",handleFocusOut);canvas.removeEventListener("pointerdown",handleCanvasPointerDown);canvas.removeEventListener("pointermove",handleCanvasPointerMove);canvas.removeEventListener("pointerup",handleCanvasPointerEnd);canvas.removeEventListener("pointercancel",handleCanvasPointerEnd);viewport.removeEventListener("wheel",handleWheel);root.removeEventListener("keydown",handleKeyDown);zoomInBtn.removeEventListener("click",handleZoomIn);zoomOutBtn.removeEventListener("click",handleZoomOut);rotLeftBtn.removeEventListener("click",handleRotateLeft);rotRightBtn.removeEventListener("click",handleRotateRight);pauseBtn.removeEventListener("click",handlePauseToggle);resetBtn.removeEventListener("click",handleReset);hoveredTargets.clear();focusedTarget=null;try{renderer.destroy?.();}finally{root.innerHTML="";root.classList.remove("universe-scene");}}
return{select,setReducedMotion,destroy,};}
Object.defineProperties(__exp,{"projectOrbitEllipse":{enumerable:true,get:()=>projectOrbitEllipse},"resolveFocusAnchorPositions":{enumerable:true,get:()=>resolveFocusAnchorPositions},"computeUniverseFrame":{enumerable:true,get:()=>computeUniverseFrame},"createUniverseScene":{enumerable:true,get:()=>createUniverseScene}});});
const __cEntry=__cReq("apps/universe/universe-scene.js");
export const computeUniverseFrame=__cEntry.computeUniverseFrame,createUniverseScene=__cEntry.createUniverseScene,projectOrbitEllipse=__cEntry.projectOrbitEllipse,resolveFocusAnchorPositions=__cEntry.resolveFocusAnchorPositions;
