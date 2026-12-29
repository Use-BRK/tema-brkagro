/*
  BRK Provador Virtual: corpo 3D em WebGL, sem biblioteca.
  Carregado só quando o cliente abre o provador. Malha: assets/brk-provador-corpo-m.js e -f.js
  (derivada do MakeHuman, licença CC0).
  Tórax, cintura e quadril seguem os centímetros pedidos, cada um por conta própria. Tudo que muda
  (corpo, giro, câmera, cor das faixas) persegue o alvo com amortecimento, então nunca dá tranco.
*/
(function () {
  if (window.BRKCorpo3D) return;

  const VS = `attribute vec3 p;attribute vec3 n;attribute vec2 e;
    uniform mat4 m;uniform vec4 r;uniform vec3 o;varying vec3 vn;varying float vy;varying vec2 ve;
    vec3 t(vec3 q){q=vec3(q.x*r.x+q.z*r.y,q.y,-q.x*r.y+q.z*r.x);return vec3(q.x,q.y*r.z-q.z*r.w,q.y*r.w+q.z*r.z);}
    void main(){vn=t(n);ve=e;vy=p.y;gl_Position=m*vec4(t(p-o),1.);}`;
  const FS = `precision highp float;varying vec3 vn;varying float vy;varying vec2 ve;
    uniform vec3 by;uniform vec3 c0;uniform vec3 c1;uniform vec3 c2;uniform vec3 on;uniform vec2 cut;
    float line(float d,float w){return smoothstep(w,w*.3,abs(d));}
    float band(float d){return max(line(d,.85),.4*max(max(line(d-2.2,.42),line(d+2.2,.42)),max(line(d-3.9,.42),line(d+3.9,.42))));}
    // Reflexo de estúdio: duas softboxes altas e uma luz de teto, como em foto de manequim de vitrine.
    float box(vec2 p,vec2 c,vec2 s,float b){vec2 d=abs(p-c)-s;return smoothstep(b,-b,max(d.x,d.y));}
    float studio(vec3 r){vec2 a=vec2(atan(r.x,r.z),asin(clamp(r.y,-1.,1.)));
      return .95*box(a,vec2(-1.05,.22),vec2(.24,.80),.16)+.60*box(a,vec2(1.30,.15),vec2(.20,.75),.18)+.40*smoothstep(.75,1.30,a.y);}
    void main(){vec3 n=normalize(vn);float ao=smoothstep(.10,1.,ve.x);float front=max(n.z,0.);
      float d=dot(n,normalize(vec3(-.55,.52,.65)));float key=max((d+.22)/1.22,0.);
      vec3 l=vec3(.50,.505,.515)*key*mix(.55,1.,ao)+vec3(.10,.105,.11)*front*ao;
      l+=mix(vec3(.08,.085,.095),vec3(.21,.215,.225),n.y*.5+.5)*mix(.40,1.,ao);
      float fr=.045+.55*pow(1.-front,3.5);
      l=l*(1.-fr*.75)+studio(reflect(vec3(0.,0.,-1.),n))*(.16+fr*.55)*ao;
      float t=smoothstep(.45,.8,ve.y);
      vec3 q=pow(l,vec3(.4545));float s=.78+.22*clamp(d*.6+.6,0.,1.);
      q=mix(q,c2*s,band(vy-by.z)*t*on.z);q=mix(q,c1*s,band(vy-by.y)*t*on.y);q=mix(q,c0*s,band(vy-by.x)*t*on.x);
      float f=smoothstep(cut.x,cut.y,vy);gl_FragColor=vec4(q*f,f);}`;

  const K = ["chest", "waist", "hip"];
  const VIEW = { chest: [-0.55, 1.03], waist: [-0.8, 1.03], hip: [-0.7, 1.03] }; // giro e zoom de cada medida
  const bytes = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const meshes = {};

  // Monta o corpo inteiro a partir da metade direita.
  function mesh(g) {
    if (meshes[g]) return meshes[g];
    const d = window.BRKCorpo[g], N = d.n;
    const P = new Int16Array(bytes(d.p).buffer), M = new Int8Array(bytes(d.m).buffer), O = bytes(d.o), B = bytes(d.k), I = new Uint16Array(bytes(d.i).buffer);
    const twin = new Uint16Array(N), src = [];
    for (let i = 0; i < N; i++) src.push(i);
    for (let i = 0; i < N; i++) { if (P[i * 3] === 0) twin[i] = i; else { twin[i] = src.length; src.push(i); } }
    const T = src.length, base = new Float32Array(T * 3), morph = d.s.map(() => new Float32Array(T * 3)), extra = new Uint8Array(T * 2);
    for (let j = 0; j < T; j++) {
      const i = src[j], s = j < N ? 1 : -1;
      extra[j * 2] = O[i]; extra[j * 2 + 1] = B[i];
      for (let a = 0; a < 3; a++) {
        const f = a ? 1 : s;
        base[j * 3 + a] = (P[i * 3 + a] / 100) * f;
        for (let q = 0; q < d.s.length; q++) morph[q][j * 3 + a] = M[(q * N + i) * 3 + a] * d.s[q] * f;
      }
    }
    const L = I.length, idx = new Uint16Array(L * 2);
    idx.set(I);
    for (let i = 0; i < L; i += 3) { idx[L + i] = twin[I[i]]; idx[L + i + 1] = twin[I[i + 2]]; idx[L + i + 2] = twin[I[i + 1]]; }
    return (meshes[g] = { d, T, base, morph, extra, idx });
  }

  // Quanto aplicar de cada forma para o corpo medir exatamente o que foi pedido (sistema 3x3).
  function solve(c, want, limb) {
    const A = K.map((r) => [...K.map((j) => c[r][j]), want[r] - c[r].base - c[r].limb * limb]);
    for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let q = i; q < 4; q++) A[r][q] -= f * A[i][q]; }
    return A.map((r, i) => r[3] / r[i]);
  }

  class Corpo {
    constructor(canvas) {
      this.c = canvas;
      const gl = (this.gl = canvas.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true }));
      if (!gl) throw new Error("sem webgl");
      const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); return o; };
      const pr = (this.pr = gl.createProgram());
      gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
      this.u = {}; ["m", "r", "o", "by", "c0", "c1", "c2", "on", "cut"].forEach((n) => (this.u[n] = gl.getUniformLocation(pr, n)));
      this.b = {}; ["p", "n", "e", "i"].forEach((n) => (this.b[n] = gl.createBuffer()));
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.yaw = -1.5; this.yawTo = -0.42; this.spin = 0;      // entra girando até a posição de 3/4
      this.zoom = 1; this.zoomTo = 1; this.look = 0; this.lookTo = 0;
      this.band = K.map(() => ({ c: [0.6, 0.63, 0.66], to: [0.6, 0.63, 0.66], a: 0, aTo: 0 }));
      this.tick = this.tick.bind(this);
      this.bind();
      new ResizeObserver(() => { this.dirty = true; this.wake(); }).observe(canvas);
    }

    bind() {
      const c = this.c;
      let x = null, t = 0;
      c.addEventListener("pointerdown", (e) => { x = e.clientX; t = e.timeStamp; this.spin = 0; this.hold = true; this.touched = true; this.yawTo = this.yaw; c.setPointerCapture(e.pointerId); c.dispatchEvent(new CustomEvent("girou", { bubbles: true })); });
      c.addEventListener("pointermove", (e) => {
        if (x == null) return;
        const d = (e.clientX - x) * (Math.PI / Math.max(180, c.clientWidth)) * 1.25, dt = Math.max(4, e.timeStamp - t);
        this.yawTo += d;
        this.spin = this.spin * 0.6 + (d / dt) * 1000 * 0.4; // rad/s, suavizado
        x = e.clientX; t = e.timeStamp;
        this.wake();
      });
      const up = (e) => { if (x == null) return; x = null; this.hold = false; if (e.timeStamp - t > 80) this.spin = 0; this.spin = Math.max(-9, Math.min(9, this.spin)); this.wake(); };
      ["pointerup", "pointercancel", "lostpointercapture"].forEach((n) => c.addEventListener(n, up));
    }

    // o: { gender, height, chest, waist, hip, bust }; bands: { chest: "#hex" | null, ... }; focus: medida em ajuste
    set(o, bands, focus) {
      if (this.g !== o.gender) { this.g = o.gender; this.upload(); this.cur = null; }
      const D = this.me.d, sy = o.height / D.H, w = Math.pow(sy, 0.6);
      // O peso vem de uma forma só, do corpo inteiro (rosto, pescoço, braços, costas, barriga e coxas juntos). As três
      // medidas entram depois, só para acertar os centímetros. O busto é à parte: engordar não vira só busto.
      const bust = o.bust ? o.bust / w / D.c.chest.bust : 0;
      const want = { chest: o.chest / w, waist: o.waist / w, hip: o.hip / w };
      K.forEach((k) => { want[k] -= bust * (D.c[k].bust || 0); });
      const part = { chest: 0.3, waist: 0.4, hip: 0.3 };
      const limb = Math.max(-0.35, Math.min(1.4, K.reduce((t, k) => t + (part[k] * (want[k] - D.c[k].base)) / D.c[k].limb, 0)));
      const f = solve(D.c, want, limb).map((v) => Math.max(-0.8, Math.min(1.6, v)));
      this.goal = [...f, limb, w, sy, Math.max(-0.9, Math.min(1.5, bust))];
      if (!this.cur || calm()) { this.cur = this.goal.slice(); this.morphing = true; }
      K.forEach((k, i) => { const b = this.band[i]; b.aTo = bands[k] ? 1 : 0; if (bands[k]) { b.to = rgb(bands[k]); if (b.a < 0.02) b.c = b.to.slice(); } });
      if (focus !== this.focus) {
        this.focus = focus; this.touched = false;
        this.zoomTo = focus ? VIEW[focus][1] : 1;
        this.lookTo = focus ? (D.c[focus].y / D.H - 0.70) * 0.22 : 0;
        const turn = Math.round(this.yawTo / (2 * Math.PI)) * 2 * Math.PI;
        this.spin = 0; this.yawTo = turn + (focus ? VIEW[focus][0] : -0.42);
      }
      this.wake();
    }

    upload() {
      const gl = this.gl, me = (this.me = mesh(this.g)), A = gl.ARRAY_BUFFER;
      this.pos = new Float32Array(me.T * 3); this.nor = new Float32Array(me.T * 3); this.soft = new Float32Array(me.T * 3);
      gl.bindBuffer(A, this.b.p); gl.bufferData(A, this.pos, gl.DYNAMIC_DRAW); this.attr("p", 3, gl.FLOAT, false);
      gl.bindBuffer(A, this.b.n); gl.bufferData(A, this.nor, gl.DYNAMIC_DRAW); this.attr("n", 3, gl.FLOAT, false);
      gl.bindBuffer(A, this.b.e); gl.bufferData(A, me.extra, gl.STATIC_DRAW); this.attr("e", 2, gl.UNSIGNED_BYTE, true);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.b.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, me.idx, gl.STATIC_DRAW);
    }
    attr(n, s, type, norm) { const gl = this.gl, l = gl.getAttribLocation(this.pr, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, s, type, norm, 0, 0); }

    wake() { if (!this.raf && this.cur) { this.last = 0; this.raf = requestAnimationFrame(this.tick); } }

    tick(now) {
      this.raf = 0;
      const dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0.016), still = calm();
      this.last = now;
      const ease = (k) => (still ? 1 : 1 - Math.exp(-dt * k));
      let go = false;
      const chase = (a, b, k, eps) => { const v = a + (b - a) * ease(k); if (Math.abs(b - v) < eps) return b; go = true; return v; };

      if (!this.hold && this.spin) { this.yawTo += this.spin * dt; this.spin *= Math.exp(-dt * 4.6); if (Math.abs(this.spin) < 0.02) this.spin = 0; else go = true; }
      this.yaw = chase(this.yaw, this.yawTo, this.hold ? 26 : this.touched ? 16 : 4.2, 0.0006);
      this.zoom = chase(this.zoom, this.zoomTo, 5, 0.0006);
      this.look = chase(this.look, this.lookTo, 5, 0.0002);
      for (const b of this.band) { b.a = chase(b.a, b.aTo, 9, 0.004); for (let i = 0; i < 3; i++) b.c[i] = chase(b.c[i], b.to[i], 9, 0.003); }
      let moved = this.morphing;
      for (let i = 0; i < 7; i++) if (this.cur[i] !== this.goal[i]) { this.cur[i] = chase(this.cur[i], this.goal[i], 9, 0.0008); moved = true; }
      if (moved) { this.shape(); this.morphing = false; }
      this.draw();
      if (go) this.raf = requestAnimationFrame(this.tick);
    }

    shape() {
      const gl = this.gl, { base, morph, idx } = this.me, [a, b, c, l, w, h, u] = this.cur, P = this.pos, N = this.nor.fill(0), [m0, m1, m2, m3, m4 = m3] = morph, k4 = morph[4] ? u : 0;
      let half = 0;
      for (let i = 0; i < P.length; i += 3) {
        const x = (base[i] + m0[i] * a + m1[i] * b + m2[i] * c + m3[i] * l + m4[i] * k4) * w;
        P[i] = x; if (x > half) half = x;
        P[i + 1] = (base[i + 1] + m0[i + 1] * a + m1[i + 1] * b + m2[i + 1] * c + m3[i + 1] * l + m4[i + 1] * k4) * h;
        P[i + 2] = (base[i + 2] + m0[i + 2] * a + m1[i + 2] * b + m2[i + 2] * c + m3[i + 2] * l + m4[i + 2] * k4) * w;
      }
      for (let i = 0; i < idx.length; i += 3) {
        const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3, X = P[A], Y = P[A + 1], Z = P[A + 2];
        const x1 = P[B] - X, y1 = P[B + 1] - Y, z1 = P[B + 2] - Z, x2 = P[C] - X, y2 = P[C + 1] - Y, z2 = P[C + 2] - Z;
        const x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2;
        N[A] += x; N[A + 1] += y; N[A + 2] += z; N[B] += x; N[B + 1] += y; N[B + 2] += z; N[C] += x; N[C + 1] += y; N[C + 2] += z;
      }
      this.half = half;
      // Alisa as normais entre vizinhos: sem isso o brilho mostra os triângulos.
      const S = this.soft;
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < N.length; i += 3) { const q = 1 / (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1); N[i] *= q; N[i + 1] *= q; N[i + 2] *= q; }
        S.set(N);
        for (let i = 0; i < idx.length; i += 3) {
          const A = idx[i] * 3, B = idx[i + 1] * 3, C = idx[i + 2] * 3;
          for (let q = 0; q < 3; q++) { const t = (S[A + q] + S[B + q] + S[C + q]) * 0.5; N[A + q] += t; N[B + q] += t; N[C + q] += t; }
        }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.p); gl.bufferSubData(gl.ARRAY_BUFFER, 0, P);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.b.n); gl.bufferSubData(gl.ARRAY_BUFFER, 0, N);
    }

    draw() {
      const gl = this.gl, c = this.c, dpr = Math.min(2, window.devicePixelRatio || 1);
      const W = Math.round(c.clientWidth * dpr), H = Math.round(c.clientHeight * dpr);
      if (!W || !H) return;
      if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
      const h = this.me.d.H * this.cur[5], y0 = h * 0.43, y1 = h * 1.02, cy = (y0 + y1) / 2 + h * this.look;
      // Enquadra pela altura; se a tela for estreita, afasta até caberem os braços.
      const fov = 0.3, f = 1 / Math.tan(fov / 2), need = Math.max((y1 - y0) / 2, (this.half * 1.06) / (W / H)) / this.zoom, dist = need * f + 12, n = 60, far = 2600;
      gl.uniformMatrix4fv(this.u.m, false, [f / (W / H), 0, 0, 0, 0, f, 0, 0, 0, 0, (far + n) / (n - far), -1, 0, 0, (dist * (far + n)) / (far - n) - (2 * far * n) / (far - n), dist]);
      gl.uniform4f(this.u.r, Math.cos(this.yaw), Math.sin(this.yaw), 0.9945, 0.1045);
      gl.uniform3f(this.u.o, 0, cy, 0);
      gl.uniform3fv(this.u.by, K.map((q) => this.me.d.c[q].y * this.cur[5]));
      this.band.forEach((b, i) => gl.uniform3fv(this.u["c" + i], b.c));
      gl.uniform3fv(this.u.on, this.band.map((b) => b.a));
      const base = Math.max(cy - need, h * 0.31);
      gl.uniform2f(this.u.cut, base, base + h * 0.06);
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, this.me.idx.length, gl.UNSIGNED_SHORT, 0);
    }
  }
  window.BRKCorpo3D = Corpo;
})();
