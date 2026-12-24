// Dynamic physical sky, sun/moon lighting, IBL (PMREM from the sky),
// fog + exposure driven by time of day, plus a star field at night.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// r188's sky shader outputs very large radiance (LinBase^1.5 * 0.04 can reach
// ~30-50), which made every surface clip to pure white through the PMREM env.
// Scale the final color by 1/16 so both the direct view and the baked env land
// in a controllable range. Tunable via the injected skyScale uniform.
function patchSkyScale(sky) {
  const m = sky.material;
  m.uniforms.skyScale = { value: 0.0625 };
  m.fragmentShader = 'uniform float skyScale;\n' + m.fragmentShader.replace(
    'gl_FragColor = vec4( texColor, 1.0 );',
    'gl_FragColor = vec4( texColor * skyScale, 1.0 );',
  );
}

export class SkyEnv {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;

    this.sky = new Sky();
    this.sky.scale.setScalar(45000);
    scene.add(this.sky);
    patchSkyScale(this.sky);
    this.u = this.sky.material.uniforms;
    this.u.turbidity.value = 4;
    this.u.rayleigh.value = 1.6;
    this.u.mieCoefficient.value = 0.005;
    this.u.mieDirectionalG.value = 0.8;

    this.sunDir = new THREE.Vector3(0, 1, 0);

    this.sun = new THREE.DirectionalLight(0xffffff, 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 420;
    const S = 90;
    this.sun.shadow.camera.left = -S;
    this.sun.shadow.camera.right = S;
    this.sun.shadow.camera.top = S;
    this.sun.shadow.camera.bottom = -S;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    scene.add(this.sun, this.sun.target);

    this.hemi = new THREE.HemisphereLight(0xbcd7ff, 0x5c5a4a, 0.55);
    scene.add(this.hemi);

    // moon (dim cool fill at night)
    this.moon = new THREE.DirectionalLight(0x9db4ff, 0.0);
    scene.add(this.moon, this.moon.target);

    scene.fog = new THREE.Fog(0xa8bcc9, 420, 1750);

    // stars
    const starGeo = new THREE.BufferGeometry();
    const N = 1400;
    const pos = new Float32Array(N * 3);
    const rnd = (i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); };
    for (let i = 0; i < N; i++) {
      const th = rnd(i) * Math.PI * 2;
      const ph = Math.acos(2 * rnd(i + 999) - 1);
      const r = 40000;
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = Math.abs(r * Math.cos(ph)) * 0.95 + 500;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starMat = new THREE.PointsMaterial({
      color: 0xdfe8ff, size: 90, sizeAttenuation: true, transparent: true, opacity: 0,
      depthWrite: false, fog: false,
    });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.stars.frustumCulled = false;
    scene.add(this.stars);

    // PMREM env from the sky
    this.pmrem = new THREE.PMREMGenerator(renderer);
    if (this.pmrem.compileEquirectangularShader) this.pmrem.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(45000);
    patchSkyScale(this.envSky);
    this.envScene.add(this.envSky);
    this.envRT = null;
    this.lastEnvTime = -999;

    this.time = 10.5;         // hours
    this.night = 0;
    this.exposure = 1.0;

    this.setTime(10.5, true);
  }

  /** sun direction from hour angle (northern-hemisphere-ish path, azimuth swings east->west) */
  sunFromTime(h) {
    // elevation: peaks at13:00 at 62 deg; below horizon20:00-5:30
    const t = (h - 13) / 12 * Math.PI;      // -PI..PI around noon
    const elev = Math.cos(t) * (Math.PI / 2 * 0.86) - 0.06;
    const az = Math.PI * 0.62 + (h - 13) / 12 * Math.PI * 1.05; // swings across the sky
    const ce = Math.cos(elev);
    this.sunDir.set(Math.cos(az) * ce, Math.sin(elev), Math.sin(az) * ce).normalize();
    return this.sunDir;
  }

  setTime(h, forceEnv = false) {
    this.time = ((h % 24) + 24) % 24;
    const sun = this.sunFromTime(this.time);
    const elev = sun.y; // sin(elevation)

    // sky params
    const day = THREE.MathUtils.clamp((elev + 0.06) / 0.25, 0, 1);       // 0 night -> 1 day
    const golden = THREE.MathUtils.clamp(1 - Math.abs(elev - 0.08) / 0.16, 0, 1); // sunset/sunrise band
    this.u.sunPosition.value.copy(sun);
    this.u.rayleigh.value = 1.2 + golden * 3.4 + day * 0.6;
    this.u.turbidity.value = 3.2 + golden * 5.5;
    this.u.mieCoefficient.value = 0.004 + golden * 0.02;
    this.u.mieDirectionalG.value = 0.78 + golden * 0.12;

    // night factor
    const night = THREE.MathUtils.clamp(1 - THREE.MathUtils.smoothstep(elev, -0.14, 0.04), 0, 1);
    this.night = night;
    this.day = day;

    // sun light — kept at realistic levels: sky IBL already contributes a lot,
    // and blowing past ACES turns the whole frame white.
    if (elev > -0.06) {
      const warm = new THREE.Color().setHSL(
        THREE.MathUtils.lerp(0.09, 0.13, THREE.MathUtils.clamp(elev * 3, 0, 1)),
        THREE.MathUtils.lerp(0.85, 0.28, THREE.MathUtils.clamp(elev * 2.4, 0, 1)),
        THREE.MathUtils.lerp(0.58, 0.72, THREE.MathUtils.clamp(elev * 3, 0, 1)),
      );
      this.sun.color.copy(warm);
      this.sun.intensity = Math.max(0, elev + 0.06) * 2.1;
      this.sun.visible = this.sun.intensity > 0.02;
    } else {
      this.sun.visible = false;
    }
    // sun target follows player-ish (updated externally via setSunTarget)
    this.sun.position.copy(this.sunDir).multiplyScalar(260);

    // moon
    this.moon.intensity = night * 0.22;
    this.moonDir = new THREE.Vector3(-sun.x, Math.max(0.35, -sun.y), -sun.z).normalize();

    // ambient hemisphere
    this.hemi.intensity = 0.08 + day * 0.22 + night * 0.05;
    this.hemi.color.setHSL(0.6, 0.35, 0.55 + day * 0.35);
    this.hemi.groundColor.setHSL(0.09, 0.3, 0.16 + day * 0.2);

    // fog color: horizon-ish
    const fogDay = new THREE.Color(0xa9bfcc);
    const fogDusk = new THREE.Color(0xc79a78);
    const fogNight = new THREE.Color(0x0a0e18);
    const fc = fogNight.clone().lerp(fogDusk, THREE.MathUtils.clamp(day * 2.2, 0, 1)).lerp(fogDay, THREE.MathUtils.clamp((day - 0.45) * 2.4, 0, 1));
    this.scene.fog.color.copy(fc);
    this.scene.fog.near = 380 + day * 120;
    this.scene.fog.far = 1400 + day * 600;

    // exposure
    this.exposure = 0.85 + night * 0.45 + golden * 0.06;

    // stars
    this.starMat.opacity = night * 0.9;

    // env map refresh (throttled)
    if (forceEnv || Math.abs(this.time - this.lastEnvTime) > 0.25) {
      this.refreshEnv();
      this.lastEnvTime = this.time;
    }
  }

  refreshEnv() {
    // mirror sky params into env sky
    this.envSky.material.uniforms.turbidity.value = this.u.turbidity.value;
    this.envSky.material.uniforms.rayleigh.value = this.u.rayleigh.value;
    this.envSky.material.uniforms.mieCoefficient.value = this.u.mieCoefficient.value;
    this.envSky.material.uniforms.mieDirectionalG.value = this.u.mieDirectionalG.value;
    this.envSky.material.uniforms.sunPosition.value.copy(this.u.sunPosition.value);
    const prev = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02);
    this.scene.environment = this.envRT.texture;
    // sky IBL is bright (it contains the sun disc) — keep its weight modest
    this.scene.environmentIntensity = 0.16 + this.day * 0.18 + this.night * 0.05;
    if (prev) prev.dispose();
  }

  /** keep shadow frustum centred on the player */
  setSunTarget(pos) {
    this.sun.target.position.copy(pos);
    this.sun.position.copy(pos).addScaledVector(this.sunDir, 260);
    this.sun.target.updateMatrixWorld();
    if (this.moonDir) {
      this.moon.target.position.copy(pos);
      this.moon.position.copy(pos).addScaledVector(this.moonDir, 200);
      this.moon.target.updateMatrixWorld();
    }
  }
}
