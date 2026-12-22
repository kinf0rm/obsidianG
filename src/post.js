import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Final display-space pass: FXAA, lens aberration, damage tint, vignette, grain, subtle grade. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
    uLowHp: { value: 0 },
    uTexel: { value: new THREE.Vector2(1 / 1600, 1 / 900) },
    uFxaa: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDamage;
    uniform float uFlash;
    uniform float uLowHp;
    uniform vec2 uTexel;
    uniform float uFxaa;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

    // Display-space color with the subtle radial chromatic aberration baked in.
    vec3 sceneColor(vec2 uv) {
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      vec2 dir = normalize(c + 1e-6);
      float ca = (0.0011 + r2 * 0.0022 + uDamage * 0.0075) * smoothstep(0.05, 0.65, sqrt(r2));
      vec3 col;
      col.r = texture2D(tDiffuse, uv + dir * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - dir * ca).b;
      return col;
    }

    // Compact FXAA (luma edge blend). Replaces 4x MSAA, which costs far more fill rate.
    vec3 fxaa(vec2 uv) {
      vec3 cM = sceneColor(uv);
      float lM = luma(cM);
      vec2 t = uTexel;
      float lNW = luma(texture2D(tDiffuse, uv + vec2(-1.0, -1.0) * t).rgb);
      float lNE = luma(texture2D(tDiffuse, uv + vec2( 1.0, -1.0) * t).rgb);
      float lSW = luma(texture2D(tDiffuse, uv + vec2(-1.0,  1.0) * t).rgb);
      float lSE = luma(texture2D(tDiffuse, uv + vec2( 1.0,  1.0) * t).rgb);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      // Flat area: skip the directional blend entirely.
      if (lMax - lMin < 0.035) return cM;
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), ((lNW + lSW) - (lNE + lSE)));
      float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * t;
      vec3 rgbA = 0.5 * (sceneColor(uv + dir * (1.0 / 3.0 - 0.5)) + sceneColor(uv + dir * (2.0 / 3.0 - 0.5)));
      vec3 rgbB = rgbA * 0.5 + 0.25 * (sceneColor(uv + dir * -0.5) + sceneColor(uv + dir * 0.5));
      float lB = luma(rgbB);
      return (lB < lMin || lB > lMax) ? rgbA : rgbB;
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      float r = sqrt(r2);

      vec3 col = uFxaa > 0.5 ? fxaa(vUv) : sceneColor(vUv);

      // cinematic grade: desaturate slightly, cool shadows, warm highlights, gentle contrast
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, 0.94);
      col *= vec3(1.02, 1.0, 0.965);
      float shadowMask = 1.0 - smoothstep(0.0, 0.5, lum);
      col += vec3(-0.012, 0.004, 0.02) * shadowMask;
      col = (col - 0.5) * 1.055 + 0.5;

      // optical vignette
      float vig = smoothstep(0.86, 0.28, r * 1.12);
      col *= mix(0.48, 1.0, vig);

      // damage / low health edges
      float edge = smoothstep(0.16, 0.56, r2 * 1.9);
      col += vec3(0.42, 0.022, 0.008) * (uDamage * 0.95 + uLowHp * (0.16 + 0.1 * sin(uTime * 3.2))) * edge;
      col += vec3(1.0, 0.95, 0.85) * uFlash * (0.4 + edge * 0.6);

      // film grain (luma weighted)
      float n = hash(floor(vUv * vec2(1920.0, 1080.0)) + fract(uTime * 7.13) * 91.7) - 0.5;
      col += n * (0.028 + 0.012 * (1.0 - lum));
      // faint scan structure for a monitor-like finish
      col *= 1.0 - 0.012 * sin(vUv.y * 1400.0);

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export function createPost(renderer, scene, camera, width, height, pixelRatio, opts = {}) {
  /* No MSAA on the HDR buffer: at 4x it dominated frame time on integrated GPUs.
     Anti-aliasing is handled by the FXAA stage in the final grade pass instead. */
  const rt = new THREE.WebGLRenderTarget(Math.floor(width * pixelRatio), Math.floor(height * pixelRatio), {
    type: THREE.HalfFloatType, samples: 0,
  });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);

  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.36, 0.62, 0.82);
  const output = new OutputPass();
  const grade = new ShaderPass(GradeShader);

  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(grade);

  // UnrealBloomPass.setSize() expects the full-resolution viewport and halves it internally for the first mip.
  // Feeding it half of the effective resolution runs every bloom render target at half resolution
  // (1/4 the pixels), which is visually near-identical for a soft glow and much cheaper to fill.
  const fitBloom = (w, h, pr) => {
    bloom.setSize(Math.max(2, w * pr * 0.5), Math.max(2, h * pr * 0.5));
  };
  const fitTexel = (w, h, pr) => {
    grade.uniforms.uTexel.value.set(1 / Math.max(2, w * pr), 1 / Math.max(2, h * pr));
    grade.uniforms.uFxaa.value = (pr > 0 && !opts.lowFx) ? 1 : 0;
  };
  fitBloom(width, height, pixelRatio);
  fitTexel(width, height, pixelRatio);

  // Half-res targets double each blur mip's texel size (setSize writes 1/resx into invSize). Halve the
  // per-tap gaussian pixel offsets once so the screen-space blur radius stays close to the full-res look.
  for (const mat of bloom.separableBlurMaterials) {
    const offs = mat.uniforms.gaussianOffsets.value;
    for (let i = 0; i < offs.length; i++) offs[i] *= 0.5;
  }

  return {
    composer, bloom, grade, output,
    render() { composer.render(); },
    setSize(w, h, pr) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      fitBloom(w, h, pr);
      fitTexel(w, h, pr);
    },
  };
}
