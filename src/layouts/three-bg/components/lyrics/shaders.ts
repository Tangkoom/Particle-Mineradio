/** 歌词舞台用到的全部 GLSL 着色器 */

export const PARTICLE_VERTEX = /* glsl */ `
  attribute float kind;
  attribute float seed;
  uniform float uTime;
  uniform float uPixel;
  uniform float uBass;
  uniform float uBeat;
  varying float vKind;
  varying float vSeed;
  varying float vGlow;

  void main() {
    vec3 pos = position;
    float k = kind;
    float span = 40.0;
    float drift = k < 0.5 ? 0.16 : (k < 1.5 ? 1.0 : 0.42);
    float speed = 0.55 + seed * 1.45;
    pos.x = mod(pos.x + span * 0.5 + uTime * speed * drift, span) - span * 0.5;

    if (k > 0.5 && k < 1.5) {
      pos.y += sin(uTime * (0.32 + seed * 0.5) + pos.x * 0.17 + seed * 6.283) * 0.26;
      pos.z += sin(uTime * 0.42 + seed * 6.283) * 0.5;
    } else if (k > 1.5) {
      pos.y += mod(uTime * (0.45 + seed * 0.75) + seed * 9.0, 9.0);
      pos.x += sin(uTime * 0.55 + seed * 6.283) * 0.35;
    } else {
      pos.y += sin(uTime * 0.15 + seed * 6.283) * 0.42;
      pos.x += sin(uTime * 0.11 + seed * 3.0) * 0.32;
    }

    vKind = k;
    vSeed = seed;
    vGlow = 0.42 + 0.58 * sin(uTime * (0.55 + seed * 1.15) + seed * 18.0);

    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    float dist = max(0.8, -mv.z);
    float size = mix(0.075, 0.16, seed) * (k > 1.5 ? 1.7 : (k > 0.5 ? 1.12 : 0.95));
    gl_PointSize = clamp(
      size * uPixel * (240.0 / dist) * (1.0 + uBass * 0.55 + uBeat * 0.3),
      1.0,
      12.0
    );
    gl_Position = projectionMatrix * mv;
  }
`

export const PARTICLE_FRAGMENT = /* glsl */ `
  uniform float uOpacity;
  uniform float uBeat;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  varying float vKind;
  varying float vSeed;
  varying float vGlow;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p);
    if (d > 0.5) discard;
    float a = 1.0 - smoothstep(0.0, 0.5, d);
    a *= a;
    vec3 col = mix(uColorA, uColorB, clamp(vSeed * 0.75 + vGlow * 0.25, 0.0, 1.0));
    if (vKind > 1.5) {
      col = mix(col, vec3(1.0, 0.97, 0.88), 0.55);
    }
    float dust = vKind < 0.5 ? 0.45 : 1.0;
    float alpha = a * uOpacity * dust * (0.45 + vGlow * 0.65);
    gl_FragColor = vec4(col * (0.6 + vGlow * 0.65 + uBeat * 0.4), alpha);
  }
`

export const PLANE_VERTEX = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const LYRIC_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uProgress;
  uniform float uOpacity;
  uniform float uActive;
  uniform float uGlow;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.02) discard;
    // 卡拉 OK：已唱过的部分（x < progress）点亮
    float lit = 1.0 - smoothstep(uProgress - 0.06, uProgress + 0.06, vUv.x);
    float base = mix(0.5, 1.0, lit);
    vec3 col = uColor * base * mix(0.5, 1.0, uActive);
    col += uColor * uActive * lit * uGlow * 0.45;
    gl_FragColor = vec4(col, tex.a * uOpacity);
  }
`

/**
 * 封面：一张被打亮的圆角印刷品。
 * 圆角裁切 + 一圈发丝般的白色内边 + 轻微的边缘收光，不含扫描线与彩色泛光。
 */
export const POSTER_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uTime;
  uniform float uOpacity;
  uniform vec2 uSize;
  uniform float uRadius;
  uniform vec3 uAccent;
  varying vec2 vUv;

  float sdRoundBox(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.004) discard;

    // 极软的边：画面从星空里浮出来，而不是贴上去的一块板
    vec2 p = (vUv - 0.5) * uSize;
    float d = sdRoundBox(p, uSize * 0.5, uRadius);
    float shape = 1.0 - smoothstep(-0.014, 0.014, d);

    vec3 col = tex.rgb;

    // 向内收光：越靠边越暗，边缘自然溶进背景
    vec2 q = (vUv - 0.5) * 2.0;
    float edge = smoothstep(0.3, 1.0, length(q * vec2(0.94, 1.0)));
    col *= 1.0 - edge * 0.26;

    // 顶部一丝主题色，和背景粒子共享同一束光
    col += uAccent * smoothstep(0.55, 1.0, vUv.y) * 0.05;

    // 极缓慢的呼吸，让画面像被一束光轻轻扫过
    col *= 1.0 + (0.5 + 0.5 * sin(uTime * 0.17)) * 0.022;

    gl_FragColor = vec4(col, tex.a * shape * uOpacity);
  }
`
