// Post-processing: custom depth+normal SSAO -> beauty multiply -> bloom ->
// SMAA -> output (ACES tonemap). AO can be toggled at runtime (key O).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const AO_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    tNormal: { value: null },
    tDepth: { value: null },
    cameraNear: { value: 0.1 },
    cameraFar: { value: 2000 },
    resolution: { value: new THREE.Vector2() },
    projMatrix: { value: new THREE.Matrix4() },
    radius: { value: 1.6 },
    intensity: { value: 1.15 },
    bias: { value: 0.025 },
    aoEnabled: { value: 1 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform float cameraNear, cameraFar, radius, intensity, bias, aoEnabled;
    uniform vec2 resolution;
    uniform mat4 projMatrix;
    varying vec2 vUv;

    float linDepth(vec2 uv){
      float z = texture2D(tDepth, uv).x;
      float ndc = z * 2.0 - 1.0;
      return (2.0 * cameraNear * cameraFar) / (cameraFar + cameraNear - ndc * (cameraFar - cameraNear));
    }
    vec3 viewPos(vec2 uv){
      float d = linDepth(uv);
      vec4 r = inverse(projMatrix) * vec4(uv * 2.0 - 1.0, 0.0, 1.0);
      r /= r.w;
      // view-space rays are linear: scale the ray point so -z equals linear depth
      return r.xyz * (d / max(-r.z, 1e-4));
    }

    void main(){
      vec4 color = texture2D(tDiffuse, vUv);
      if (aoEnabled < 0.5) { gl_FragColor = color; return; }

      vec3 P = viewPos(vUv);
      vec3 N = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
      float depth = linDepth(vUv);
      if (depth > cameraFar * 0.98) { gl_FragColor = color; return; }

      float occ = 0.0;
      const int N_SAMP = 12;
      for (int i = 0; i < N_SAMP; i++) {
        float ang = float(i) * 2.399963 + fract(sin(dot(vUv, vec2(12.9898,78.233))) * 43758.5453);
        float rad = (float(i) + 0.5) / float(N_SAMP);
        vec2 off = vec2(cos(ang), sin(ang)) * rad * radius;
        // world-space radius -> screen space (scaled by projection + depth)
        vec2 suv = vUv + off * projMatrix[1][1] / depth * 0.5;
        if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
        float sd = linDepth(suv);
        if (sd > cameraFar * 0.98) continue;
        vec3 SP = viewPos(suv);
        vec3 vdir = SP - P;
        float dist = length(vdir);
        if (dist < 1e-4) continue;
        float ndv = dot(N, vdir / dist);
        // range check: ignore samples much farther than radius
        float rangeCheck = smoothstep(0.0, 1.0, radius / max(dist, 1e-4));
        occ += (ndv - bias > 0.0 ? 1.0 : 0.0) * step(dist, radius) * rangeCheck * (1.0 - abs(ndv));
      }
      float ao = 1.0 - (occ / float(N_SAMP)) * intensity;
      ao = clamp(ao, 0.25, 1.0);
      if (isnan(ao)) ao = 1.0;
      vec3 base = color.rgb;
      color.rgb *= ao;
      // never let a bad AO sample white-out the frame
      if (any(isnan(color.rgb)) || any(isinf(color.rgb))) color.rgb = base;
      gl_FragColor = color;
    }
  `,
};

export class PostFX {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = true;
    this.aoEnabled = true;

    const size = renderer.getSize(new THREE.Vector2());
    const dpr = renderer.getPixelRatio();
    const w = Math.floor(size.x * dpr), h = Math.floor(size.y * dpr);

    // --- AO prepass targets ---
    this.normalMat = new THREE.MeshNormalMaterial();
    this.depthTexture = new THREE.DepthTexture(w, h);
    this.depthTexture.type = THREE.UnsignedIntType;
    this.normalRT = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      depthTexture: this.depthTexture, depthBuffer: true,
    });

    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    this.aoPass = new ShaderPass(AO_SHADER);
    this.aoPass.uniforms.resolution.value.set(w, h);
    this.composer.addPass(this.aoPass);

    // threshold well above daylight levels: only the sun disc and emissive
    // lamps should bloom — a bright sky over the threshold whites out the frame
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.5, 2.0);
    this.composer.addPass(this.bloom);

    this.smaa = new SMAAPass();
    this.composer.addPass(this.smaa);

    this.output = new OutputPass();
    this.composer.addPass(this.output);

    this._hidden = [];
  }

  setAO(on) {
    this.aoEnabled = on;
    this.aoPass.uniforms.aoEnabled.value = on ? 1 : 0;
  }

  resize(w, h, dpr) {
    const pw = Math.floor(w * dpr), ph = Math.floor(h * dpr);
    this.normalRT.setSize(pw, ph);
    this.aoPass.uniforms.resolution.value.set(pw, ph);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio?.(dpr);
  }

  /** render normal+depth prepass (skips transparent objects), then the main chain */
  render(dt) {
    const cam = this.camera;
    if (this.aoEnabled) {
      // hide transparent/masked meshes for the prepass
      const hidden = this._hidden;
      hidden.length = 0;
      this.scene.traverse((o) => {
        if (o.isMesh && (o.material?.transparent || o.isPoints || o.isLine || o.userData?.noAO)) {
          if (o.visible) { o.visible = false; hidden.push(o); }
        }
      });
      const prevOverride = this.scene.overrideMaterial;
      const prevBg = this.scene.background;
      this.scene.overrideMaterial = this.normalMat;
      this.scene.background = null;
      const prevTarget = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(this.normalRT);
      this.renderer.clear();
      this.renderer.render(this.scene, cam);
      this.renderer.setRenderTarget(prevTarget);
      this.scene.overrideMaterial = prevOverride;
      this.scene.background = prevBg;
      for (const o of hidden) o.visible = true;

      const u = this.aoPass.uniforms;
      u.tNormal.value = this.normalRT.texture;
      u.tDepth.value = this.depthTexture;
      u.cameraNear.value = cam.near;
      u.cameraFar.value = cam.far;
      u.projMatrix.value.copy(cam.projectionMatrix);
      // radius in world units scaled with distance is handled in shader via depth
      u.radius.value = 2.2;
      u.intensity.value = 1.05;
    }
    this.composer.render(dt);
  }
}
