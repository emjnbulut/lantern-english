/* Lantern night: the 3D scene on #play. A dark sea, a lighthouse and one paper lantern per story ending.
   Found endings glow; the lighthouse turns on once any "best" ending is found.
   Loaded on demand as a module by app.js; exposes window.LanternNight.mount(el, opts) -> { dispose() }. */
import * as THREE from "../vendor/three.module.min.js";

const KIND_COLOR = { best: 0xffcf6e, good: 0xf3a25a, bad: 0xd0705f, strange: 0xb58cf2 };
const MAX_REFLECT = 32;

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,255,255,.55)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function stripeTexture() {
  const c = document.createElement("canvas");
  c.width = 8; c.height = 64;
  const g = c.getContext("2d");
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? "#b9433a" : "#e9e2d3"; g.fillRect(0, i * 16, 8, 16); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Small deterministic random so lanterns keep their places between visits.
function rand(seed) { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

function mount(el, opts) {
  const lanterns = opts.lanterns || [];
  const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" }); }
  catch (e) { return null; }
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.className = "night-canvas";
  canvas.setAttribute("aria-hidden", "true");
  el.appendChild(canvas);

  const FOG = new THREE.Color(0x0b1020);
  const scene = new THREE.Scene();
  scene.background = FOG;
  const camera = new THREE.PerspectiveCamera(42, 2, 0.1, 220);
  const lookAt = new THREE.Vector3(0, 1.1, 0);

  // sky dome: deep blue above, a faint warm haze at the horizon
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(110, 32, 16)), keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uTop: { value: new THREE.Color(0x03050b) }, uMid: { value: new THREE.Color(0x0d1426) }, uHorizon: { value: new THREE.Color(0x2a2a3a) } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHorizon; varying vec3 vP; void main(){ float h = clamp(vP.y, -0.2, 1.0); vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.12, h)); c = mix(c, uTop, smoothstep(0.12, 0.7, h)); gl_FragColor = vec4(c, 1.0); }",
  })));
  scene.add(sky);

  // stars
  const starGeo = keep(new THREE.BufferGeometry());
  const starPos = [];
  for (let i = 0; i < 700; i++) {
    const a = rand(i) * Math.PI * 2, h = 0.08 + Math.pow(rand(i + 999), 0.7) * 0.9;
    const r = 100;
    starPos.push(Math.cos(a) * r * Math.sqrt(1 - h * h), h * r, Math.sin(a) * r * Math.sqrt(1 - h * h));
  }
  starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
  const starMat = keep(new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.8, depthWrite: false }));
  scene.add(new THREE.Points(starGeo, starMat));

  // moon
  const glow = keep(glowTexture());
  const moonPos = new THREE.Vector3(-22, 15, -70);
  const moon = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow, color: 0xe8ecff, transparent: true, depthWrite: false })));
  moon.position.copy(moonPos); moon.scale.set(9, 9, 1);
  const moonCore = new THREE.Mesh(keep(new THREE.CircleGeometry(1.6, 32)), keep(new THREE.MeshBasicMaterial({ color: 0xf4f1e6, fog: false })));
  moonCore.position.copy(moonPos); moonCore.lookAt(0, 0, 0);
  scene.add(moon, moonCore);

  scene.add(new THREE.HemisphereLight(0x7080b0, 0x0a0d16, 2.0));
  const moonLight = new THREE.DirectionalLight(0xc9d6ff, 2.0);
  moonLight.position.copy(moonPos).normalize().multiplyScalar(20);
  scene.add(moonLight);

  // lanterns on the water
  const n = lanterns.length;
  const items = lanterns.map((l, i) => {
    const t = n > 1 ? i / (n - 1) : 0.5;
    // Spread along the bay; the golden-ratio step keeps neighbours at different depths.
    const x = -7.5 + t * 13.5 + (rand(i + 7) - 0.5) * 0.5;
    const z = 0.4 + ((i * 0.618034) % 1) * 4.2;
    const color = new THREE.Color(l.found ? KIND_COLOR[l.kind] || 0xffcf6e : 0x2b3244);
    const group = new THREE.Group();
    const body = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.2, 0.25, 0.42, 14)),
      keep(l.found ? new THREE.MeshBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xfff6dc), 0.35) }) : new THREE.MeshLambertMaterial({ color: 0x55607a, emissive: 0x141a26 })));
    const cap = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.09, 0.2, 0.09, 14)), keep(new THREE.MeshLambertMaterial({ color: 0x3a2a22 })));
    cap.position.y = 0.25;
    const base = cap.clone(); base.position.y = -0.25; base.rotation.x = Math.PI;
    group.add(body, cap, base);
    let halo = null;
    if (l.found) {
      halo = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 })));
      halo.scale.set(1.7, 1.7, 1);
      group.add(halo);
    }
    const hit = new THREE.Mesh(keep(new THREE.SphereGeometry(0.55, 8, 6)), keep(new THREE.MeshBasicMaterial({ visible: false })));
    group.add(hit);
    hit.userData.index = i;
    group.position.set(x, 0.3, z);
    scene.add(group);
    return { l, group, halo, body, hit, x, z, phase: rand(i + 77) * Math.PI * 2, color: l.found ? color : null };
  });

  // lighthouse on a rock, right side of the bay
  const lit = !!opts.lighthouseLit;
  const lh = new THREE.Group();
  lh.position.set(7.5, 0, -6.5);
  const rock = new THREE.Mesh(keep(new THREE.DodecahedronGeometry(2.4, 0)), keep(new THREE.MeshLambertMaterial({ color: 0x1b1f29, flatShading: true })));
  rock.scale.set(1.5, 0.55, 1.2); rock.position.y = -0.2;
  const stripes = keep(stripeTexture());
  stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
  const tower = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 0.85, 4.4, 28)), keep(new THREE.MeshLambertMaterial({ map: stripes })));
  tower.position.y = 2.6;
  const deck = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.85, 0.85, 0.12, 28)), keep(new THREE.MeshLambertMaterial({ color: 0x23262e })));
  deck.position.y = 4.85;
  const lampColor = lit ? 0xffe3a0 : 0x3a4050;
  const lamp = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.45, 0.45, 0.65, 20)), keep(new THREE.MeshBasicMaterial({ color: lampColor })));
  lamp.position.y = 5.25;
  const roof = new THREE.Mesh(keep(new THREE.ConeGeometry(0.62, 0.6, 20)), keep(new THREE.MeshLambertMaterial({ color: 0x8a2f2a })));
  roof.position.y = 5.88;
  lh.add(rock, tower, deck, lamp, roof);
  let beams = null, lampHalo = null;
  if (lit) {
    const H = 18;
    const beamGeo = keep(new THREE.ConeGeometry(2.4, H, 32, 1, true));
    beamGeo.rotateZ(-Math.PI / 2); beamGeo.translate(-H / 2, 0, 0);
    const beamMat = keep(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(0xffe2a0) }, uLen: { value: H } },
      vertexShader: "uniform float uLen; varying float vT; void main(){ vT = clamp(-position.x / uLen, 0.0, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "uniform vec3 uColor; varying float vT; void main(){ float a = pow(1.0 - vT, 2.2) * 0.28; gl_FragColor = vec4(uColor * a, a); }",
    }));
    beams = new THREE.Group();
    const b1 = new THREE.Mesh(beamGeo, beamMat), b2 = new THREE.Mesh(beamGeo, beamMat);
    b2.rotation.y = Math.PI;
    beams.add(b1, b2);
    beams.position.y = 5.25;
    lampHalo = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glow, color: 0xffd98a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    lampHalo.scale.set(4, 4, 1); lampHalo.position.y = 5.25;
    const pl = new THREE.PointLight(0xffd58a, 18, 14, 1.6);
    pl.position.y = 5.25;
    lh.add(beams, lampHalo, pl);
  }
  scene.add(lh);

  // sea: waves in the vertex shader, lantern and moon reflections in the fragment shader
  const reflectPos = [], reflectCol = [];
  for (let i = 0; i < MAX_REFLECT; i++) { reflectPos.push(new THREE.Vector3()); reflectCol.push(new THREE.Color(0, 0, 0)); }
  let rc = 0;
  items.filter((it) => it.color).slice(0, MAX_REFLECT - 1).forEach((it) => { reflectPos[rc].set(it.x, 0, it.z); reflectCol[rc].copy(it.color).multiplyScalar(0.9); rc++; });
  if (lit) { reflectPos[rc].set(lh.position.x, 0, lh.position.z + 1.5); reflectCol[rc].set(0xffd98a).multiplyScalar(0.7); rc++; }
  const seaGeo = keep(new THREE.PlaneGeometry(160, 160, 140, 140));
  seaGeo.rotateX(-Math.PI / 2);
  const seaMat = keep(new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uFog: { value: FOG },
      uCount: { value: rc }, uLPos: { value: reflectPos }, uLCol: { value: reflectCol },
      uMoonX: { value: -7.0 },
    },
    vertexShader: `uniform float uTime; varying vec3 vW; varying float vH;
      void main(){ vec3 p = position;
        float h = sin(p.x*0.55 + uTime*0.8)*0.07 + sin(p.z*0.8 - uTime*1.05)*0.055 + sin((p.x+p.z)*1.9 + uTime*1.6)*0.02;
        p.y += h; vH = h; vec4 w = modelMatrix * vec4(p,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uCam; uniform vec3 uFog; uniform int uCount; uniform vec3 uLPos[${MAX_REFLECT}]; uniform vec3 uLCol[${MAX_REFLECT}]; uniform float uMoonX;
      varying vec3 vW; varying float vH;
      void main(){
        vec3 col = vec3(0.018, 0.03, 0.06) + vH * 0.35;
        float shimmer = 0.6 + 0.4 * sin(vW.z * 13.0 + uTime * 2.6 + sin(vW.x * 4.0 + uTime));
        for (int i = 0; i < ${MAX_REFLECT}; i++) {
          if (i >= uCount) break;
          vec2 d = vW.xz - uLPos[i].xz;
          float stretch = d.y > 0.0 ? 2.8 : 0.35;
          float g = exp(-d.x * d.x * 7.0 - d.y * d.y / stretch);
          col += uLCol[i] * g * shimmer * 0.55;
        }
        // moonlight path on the water toward the viewer
        float mx = vW.x - (uMoonX + (vW.z + 40.0) * 0.18);
        float moon = exp(-mx * mx * 0.35) * smoothstep(-60.0, -5.0, vW.z) * (0.5 + 0.5 * sin(vW.z * 3.0 + vW.x * 2.0 + uTime * 1.7));
        col += vec3(0.55, 0.62, 0.8) * moon * 0.12;
        float dist = length(vW - uCam);
        col = mix(col, uFog, clamp(1.0 - exp(-dist * dist * 0.0009), 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  const sea = new THREE.Mesh(seaGeo, seaMat);
  scene.add(sea);

  // embers drifting up from lit lanterns
  const lit_items = items.filter((it) => it.color);
  let embers = null, emberData = [];
  if (lit_items.length) {
    const count = Math.min(90, lit_items.length * 12);
    const eg = keep(new THREE.BufferGeometry());
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) emberData.push({ it: lit_items[i % lit_items.length], age: rand(i + 5), speed: 0.12 + rand(i + 9) * 0.18, dx: (rand(i + 13) - 0.5) * 0.6, dz: (rand(i + 17) - 0.5) * 0.6 });
    eg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    embers = new THREE.Points(eg, keep(new THREE.PointsMaterial({ map: glow, color: 0xffcf8a, size: 0.13, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending })));
    scene.add(embers);
  }

  // sizing
  function resize() {
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    camera.fov = aspect < 1 ? 58 : 42;
    camera.updateProjectionMatrix();
    baseCam.set(aspect < 1.6 ? 0.4 : 0, 3.1 + Math.max(0, 1.6 - aspect) * 0.8, 13.5 + Math.max(0, 1.9 - aspect) * 4.5);
    if (reduced) draw(0);
  }
  const baseCam = new THREE.Vector3(0, 3.1, 13.5);
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  // interaction
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const hits = items.map((it) => it.hit);
  let hovered = null;
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(hits, false)[0];
    return h ? items[h.object.userData.index] : null;
  }
  function onMove(ev) {
    const r = canvas.getBoundingClientRect();
    pointer.tx = ((ev.clientX - r.left) / r.width - 0.5) * 2;
    pointer.ty = ((ev.clientY - r.top) / r.height - 0.5) * 2;
    const it = pick(ev);
    if (it !== hovered) { hovered = it; canvas.style.cursor = it ? "pointer" : ""; }
    if (opts.onHover) opts.onHover(it ? it.l : null, ev.clientX, ev.clientY);
  }
  function onLeave() { hovered = null; pointer.tx = pointer.ty = 0; if (opts.onHover) opts.onHover(null); }
  function onClick(ev) { const it = pick(ev); if (it && opts.onPick) opts.onPick(it.l); }
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("click", onClick);

  // animation
  let raf = 0, running = false, visible = true, last = performance.now(), time = 0;
  function draw(dt) {
    time += dt;
    seaMat.uniforms.uTime.value = time;
    pointer.x += (pointer.tx - pointer.x) * 0.04; pointer.y += (pointer.ty - pointer.y) * 0.04;
    camera.position.set(baseCam.x + pointer.x * 0.9 + Math.sin(time * 0.12) * 0.4, baseCam.y - pointer.y * 0.35, baseCam.z);
    camera.lookAt(lookAt);
    seaMat.uniforms.uCam.value.copy(camera.position);
    items.forEach((it) => {
      const bob = Math.sin(time * 1.25 + it.phase) * 0.07;
      it.group.position.set(it.x + Math.sin(time * 0.2 + it.phase) * 0.12, 0.32 + bob, it.z + Math.cos(time * 0.17 + it.phase) * 0.1);
      it.group.rotation.z = Math.sin(time * 0.9 + it.phase) * 0.08;
      const s = it === hovered ? 1.25 : 1;
      it.group.scale.setScalar(it.group.scale.x + (s - it.group.scale.x) * 0.2);
      if (it.halo) { const f = 1.6 + Math.sin(time * 7.3 + it.phase) * 0.05 + Math.sin(time * 3.1 + it.phase * 2) * 0.07; it.halo.scale.set(f, f, 1); }
    });
    if (beams) beams.rotation.y = time * 0.45;
    if (lampHalo) { const f = 4 + Math.sin(time * 0.9) * 0.3; lampHalo.scale.set(f, f, 1); }
    starMat.opacity = 0.7 + Math.sin(time * 0.7) * 0.08;
    if (embers) {
      const pos = embers.geometry.attributes.position.array;
      emberData.forEach((e, i) => {
        e.age += dt * e.speed;
        if (e.age > 1) e.age -= 1;
        const g = e.it.group.position;
        pos[i * 3] = g.x + e.dx * e.age + Math.sin(time * 1.3 + i) * 0.05;
        pos[i * 3 + 1] = g.y + 0.25 + e.age * 2.4;
        pos[i * 3 + 2] = g.z + e.dz * e.age;
      });
      embers.geometry.attributes.position.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }
  function frame(now) {
    raf = 0;
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    draw(dt);
    raf = requestAnimationFrame(frame);
  }
  function start() { if (running || reduced || !visible || document.hidden) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
  const io = "IntersectionObserver" in window ? new IntersectionObserver((es) => { visible = es[0].isIntersecting; if (visible) start(); else stop(); }) : null;
  if (io) io.observe(el);
  const ro = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
  if (ro) ro.observe(el); else window.addEventListener("resize", resize);
  const onVis = () => { if (document.hidden) stop(); else start(); };
  document.addEventListener("visibilitychange", onVis);
  resize();
  draw(reduced ? 2 : 0);
  start();

  return {
    dispose() {
      stop();
      if (io) io.disconnect();
      if (ro) ro.disconnect(); else window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
      disposables.forEach((d) => d.dispose && d.dispose());
      renderer.dispose();
      if (renderer.forceContextLoss) renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

window.LanternNight = { mount };
window.dispatchEvent(new Event("lantern-night-ready"));
