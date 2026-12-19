// GLSL for the plates, the dust and the pointer glow.
export const plateVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const plateFrag = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uTexB;
uniform sampler2D uDepth;
uniform float uLoaded;
uniform float uHasB;
uniform float uHasDepth;
uniform float uSplit;
uniform float uHandle;
uniform float uOpacity;
uniform float uCh;
uniform float uMark;
uniform float uFog;
uniform float uSheen;
uniform float uLight;
uniform vec2 uSize;
uniform vec2 uOuter;
uniform vec2 uImg;
uniform vec2 uPar;
uniform vec2 uLightPos;
uniform vec3 uBg;
uniform vec3 uBg2;
uniform vec3 uInk;
uniform vec3 uAccent;
varying vec2 vUv;

// Rectangle with two opposite corners cut.
float cutBox(vec2 p, vec2 halfSize, float c) {
  vec2 q = abs(p) - halfSize;
  float box = max(q.x, q.y);
  float cut = (abs(p.x) + abs(p.y) - (halfSize.x + halfSize.y - c)) * 0.70710678;
  return p.x * p.y > 0.0 ? max(box, cut) : box;
}

void main() {
  vec2 p = (vUv - 0.5) * uOuter;
  float border = (uOuter.x - uSize.x) * 0.5;
  float sdImg = cutBox(p, uSize * 0.5, uCh);
  float sdOut = cutBox(p, uOuter * 0.5, uCh + border * 0.586);
  float aa = max(fwidth(sdOut), 1e-4);
  float aOut = clamp(0.5 - sdOut / aa, 0.0, 1.0);
  float aImg = clamp(0.5 - sdImg / aa, 0.0, 1.0);

  vec2 q = p / uSize + 0.5;
  float planeAspect = uSize.x / uSize.y;
  float imgAspect = uImg.x / uImg.y;
  vec2 fit = planeAspect > imgAspect ? vec2(1.0, imgAspect / planeAspect) : vec2(planeAspect / imgAspect, 1.0);
  vec2 uv = (q - 0.5) * fit + 0.5;

  // Depth: near and far parts slide apart by a few pixels. Held to zero at the frame edge.
  float depth = texture2D(uDepth, uv).r * uHasDepth;
  float edge = smoothstep(0.0, 0.07, q.x) * smoothstep(0.0, 0.07, 1.0 - q.x)
             * smoothstep(0.0, 0.07, q.y) * smoothstep(0.0, 0.07, 1.0 - q.y);
  vec2 shift = uPar * (depth - 0.3) * edge * uHasDepth;
  shift.y *= imgAspect;
  uv -= shift;

  vec3 col = texture2D(uTex, uv).rgb;
  if (uHasB > 0.5) {
    vec3 colB = texture2D(uTexB, uv).rgb;
    col = mix(colB, col, step(q.x, uSplit));
  }
  col = mix(uBg2, col, uLoaded);

  // Light that follows the pointer: a soft lift in brightness, hue untouched.
  vec2 lp = (q - uLightPos) * vec2(planeAspect, 1.0);
  col *= 1.0 + uLight * exp(-dot(lp, lp) * 4.5) * (0.3 + 0.7 * depth);

  // A band of light crosses the plate only while it turns. Zero when it rests.
  float band = exp(-pow((q.x - 0.5 - uSheen * 1.4) * 3.2, 2.0));
  col += band * min(1.0, abs(uSheen) * 3.0) * 0.07;

  // Compare handle.
  if (uHandle > 0.0) {
    float dx = abs(q.x - uSplit) * uSize.x;
    float line = 1.0 - smoothstep(0.5, 1.5, dx);
    vec2 kp = vec2((q.x - uSplit) * uSize.x, (q.y - 0.5) * uSize.y);
    float knob = max(abs(kp.x) - 5.0, abs(kp.y) - 22.0);
    float fill = 1.0 - smoothstep(-0.5, 0.5, knob);
    float ring = 1.0 - smoothstep(0.5, 1.5, abs(knob));
    col = mix(col, uAccent, line * uHandle);
    col = mix(col, uBg, fill * uHandle);
    col = mix(col, uAccent, ring * uHandle);
  }

  // Plates far back sink into the dark.
  col = mix(col, uBg, uFog);

  vec3 rim = mix(mix(uBg, uInk, 0.24), uAccent, uMark);
  rim = mix(rim, uBg, uFog);
  col = mix(rim, col, aImg);

  float a = aOut * uOpacity;
  gl_FragColor = vec4(col * a, a);
}`;

export const dustVert = /* glsl */ `
attribute vec3 seed;
uniform float uTime;
uniform float uScroll;
uniform vec3 uBox;
uniform float uPx;
varying float vAlpha;
void main() {
  vec3 pos = position;
  float par = 0.25 + seed.x * 0.9;
  pos.y = mod(pos.y + uScroll * par + uTime * (4.0 + seed.y * 9.0) + uBox.y * 0.5, uBox.y) - uBox.y * 0.5;
  pos.x += sin(uTime * 0.2 + seed.z * 6.283) * 18.0;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mv;
  float blur = clamp(abs(pos.z) / uBox.z, 0.0, 1.0);
  gl_PointSize = uPx * (1.6 + seed.y * 2.2 + blur * 7.0) * (uBox.z * 2.0 / -mv.z);
  vAlpha = mix(0.5, 0.07, blur) * (0.55 + 0.45 * sin(uTime * (0.4 + seed.x) + seed.z * 40.0));
}`;

export const dustFrag = /* glsl */ `
precision highp float;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * vAlpha;
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.88) * a, 0.0);
}`;

export const glowVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;

export const glowFrag = /* glsl */ `
precision highp float;
uniform vec2 uPointer;
uniform float uAspect;
uniform float uTime;
uniform float uAmount;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 d = (vUv - uPointer) * vec2(uAspect, 1.0);
  float fog = noise(vUv * vec2(uAspect, 1.0) * 2.2 + uTime * 0.03) * 0.6 + noise(vUv * vec2(uAspect, 1.0) * 5.0 - uTime * 0.02) * 0.4;
  float g = exp(-dot(d, d) * 5.0) * (0.35 + 0.65 * fog);
  gl_FragColor = vec4(vec3(1.0, 0.93, 0.85) * g * 0.07 * uAmount, 0.0);
}`;
