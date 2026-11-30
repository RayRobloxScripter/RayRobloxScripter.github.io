// A drifting cloud layer high above the world. Clouds are shaped by layered noise in the shader, lit by
// the sun (bright, sun-coloured tops; darker grey undersides where they're thick), glow at sunset, go
// dark at night, and thin out towards the horizon. They appear in water and floor reflections too.
import * as THREE from 'three';

export class Clouds {
  constructor(scene, { coverage = 0.45, height = 700, quality = 'high' } = {}) {
    this.height = height;
    const u = this.u = {
      uTime: { value: 0 }, uCoverage: { value: coverage }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) }, uSkyColor: { value: new THREE.Color(0.6, 0.7, 0.85) }, uNight: { value: 0 },
      uOffset: { value: new THREE.Vector2() },
    };
    const octaves = quality === 'low' ? 3 : quality === 'medium' ? 4 : 5;
    this.mat = new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: `varying vec3 vW; varying vec2 vXZ;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime, uCoverage, uNight; uniform vec3 uSunDir, uSunColor, uSkyColor; uniform vec2 uOffset;
        varying vec3 vW; varying vec2 vXZ;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < ${octaves}; i++) { s += a * n(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
        float density(vec2 p){
          vec2 q = p * 0.0011 + uOffset;
          float warp = fbm(q * 0.6 + uTime * 0.004);
          float d = fbm(q + warp * 0.8);
          return smoothstep(1.0 - uCoverage - 0.08, 1.0 - uCoverage + 0.28, d);
        }
        void main(){
          float d = density(vXZ);
          if (d < 0.03) discard;
          // light: thinner towards the sun = brighter (cheap self-shadowing)
          vec2 toSun = normalize(uSunDir.xz + 1e-4) * 90.0;
          float lit = clamp(1.0 - (density(vXZ + toSun) - d * 0.4) * 1.2, 0.0, 1.0);
          float sunUp = smoothstep(-0.08, 0.25, uSunDir.y);
          vec3 bright = uSunColor * 1.2 + uSkyColor * 0.3;
          vec3 shade = mix(uSkyColor * 0.75, vec3(0.55, 0.58, 0.64), 0.5);
          // thin wisps stay bright; only thick parts facing away from the sun turn grey
          vec3 col = mix(bright, shade, clamp(d * 1.3, 0.0, 1.0) * (1.0 - lit) * 0.85);
          col = mix(shade * 0.8, col, sunUp);
          col += uSunColor * pow(max(dot(normalize(vW - cameraPosition), uSunDir), 0.0), 12.0) * (1.0 - d) * 1.5 * sunUp;   // silver lining
          col = mix(col, vec3(0.05, 0.06, 0.09), uNight * 0.85);
          float dist = length(vW.xz - cameraPosition.xz);
          float fade = 1.0 - smoothstep(2500.0, 5200.0, dist);                                           // thin out at the horizon
          gl_FragColor = vec4(col * 2.0, smoothstep(0.03, 0.55, d) * fade * mix(0.95, 0.75, uNight));
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000, 1, 1).rotateX(-Math.PI / 2), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -0.5; this.mesh.name = 'Clouds';
    scene.add(this.mesh);
  }
  update(dt, cam, env) {
    const u = this.u;
    u.uTime.value += dt;
    u.uOffset.value.x += dt * 0.0016; u.uOffset.value.y += dt * 0.0007;       // wind drift
    this.mesh.position.set(cam.x, this.height + Math.max(0, cam.y * 0.3), cam.z);
    u.uSunDir.value.copy(env.lightDir.y > 0 && env.night < 0.5 ? env.sunDir : env.lightDir);
    u.uSunColor.value.copy(env.sun.color).multiplyScalar(Math.min(1.4, 0.35 + env.sun.intensity * 0.3));
    u.uSkyColor.value.copy(env.fogColor);
    u.uNight.value = env.night;
  }
  set visible(v) { this.mesh.visible = v; }
}
