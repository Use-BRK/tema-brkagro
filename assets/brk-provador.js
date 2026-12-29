/*
  BRK Provador Virtual. Marcação e configurações: blocks/_brk-provador.liquid.

  Como recomenda:
  1. Estima tórax e cintura do corpo por sexo, altura, peso e idade (ou usa as medidas que o cliente ajustar).
  2. Folga = circunferência da peça (tórax da tabela x 2) - tórax do corpo.
  3. Escolhe, entre TODOS os tamanhos da tabela, o de folga mais perto da ideal da linha
     (configuração "Folga ideal por tabela"). Faltar folga pesa mais que sobrar; quem é mais alto ganha um
     pouco de folga, por causa do comprimento.
  4. Se o tamanho ideal não estiver disponível no produto (comum no envio imediato), diz isso e oferece: a mesma
     estampa sob encomenda (busca pelo SKU sem _FULL), o tamanho vizinho que ainda serve e a coleção filtrada.

  Perfis: ficam no aparelho (localStorage). Ligar à conta depende do app (app proxy); ponto de troca: load() e save().
*/
(function () {
  if (customElements.get("brk-provador")) return;

  // Médias corporais de adultos e quanto cada kg / cm / ano muda a medida.
  const BODY = {
    m: { h: 175.6, w: 85.5, age: 30, chest: [105.9, 0.618, -0.345, 0], waist: [94.1, 0.84, -0.57, 0.25], hip: [102, 0.525, -0.12, 0], refH: 174, perCm: 0.4 },
    f: { h: 162.8, w: 67.8, age: 29, chest: [94.7, 0.755, -0.39, 0], waist: [86.1, 0.93, -0.55, 0.2], hip: [102, 0.695, -0.2, 0], refH: 162, perCm: 0.3 },
  };
  const LIMITS = { height: [140, 215], weight: [35, 200], age: [14, 99], chest: [70, 160], waist: [55, 170], hip: [70, 170] };
  const TIGHT_WEIGHT = 1.5; // faltar 1 cm pesa como sobrar 1,5 cm
  const STORE = "brk_provador_v3";
  const PARTS = [["chest", "Tórax"], ["waist", "Cintura"], ["hip", "Quadril"]];
  const partName = (k, gender) => (k === "chest" && gender === "f" ? "Busto" : PARTS.find((p) => p[0] === k)[1]);
  // Ajuste do formato: passos em volta do corpo estimado. n = passos para cada lado, cm = quanto vale cada um.
  // É de propósito: preso à estimativa, o corpo nunca fica irreal. O busto feminino varia mais, então tem mais passos.
  const STEP = {
    m: { chest: { n: 2, cm: 3 }, waist: { n: 2, cm: 4 }, hip: { n: 2, cm: 3 } },
    f: { chest: { n: 4, cm: 3.5 }, waist: { n: 2, cm: 4 }, hip: { n: 2, cm: 3 } },
  };
  const stepWord = (v, n) => {
    if (!v) return "Na média";
    const w = v > 0 ? "maior" : "menor", a = Math.abs(v) / n;
    return a <= 0.3 ? "Pouco " + w : a < 0.8 ? w[0].toUpperCase() + w.slice(1) : "Bem " + w;
  };
  const num = (v) => {
    const n = parseFloat(String(v == null ? "" : v).replace(",", ".").replace(/[^\d.-]/g, ""));
    return isFinite(n) ? n : null;
  };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const plain = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const sizeKey = (s) => plain(s).replace(/BABY\s*LOOK/g, "").replace(/[^A-Z0-9]/g, "");
  const clamp = (v, [a, b]) => Math.min(b, Math.max(a, v));
  const track = (name) => { try { if (typeof window.clarity === "function") window.clarity("event", "provador_" + name); } catch (_) {} };

  function estimate(p) {
    const b = BODY[p.gender];
    const age = clamp(p.age || b.age, [18, 65]);
    const out = {};
    PARTS.forEach(([k]) => {
      const c = b[k];
      out[k] = Math.round(clamp(c[0] + c[1] * (p.weight - b.w) + c[2] * (p.height - b.h) + c[3] * (age - b.age), LIMITS[k]));
    });
    return out;
  }

  function parseTable(rows) {
    const head = rows.findIndex((r) => r.some((c) => plain(c).includes("TORAX")));
    if (head < 0) return [];
    const find = (t) => rows[head].findIndex((c) => plain(c).includes(t));
    const iChest = find("TORAX"), iWaist = find("CINTURA"), iHip = find("QUADRIL"), iLen = find("ALTURA");
    return rows.slice(head + 1).map((r) => ({
      key: sizeKey(r[0]),
      chest: (num(r[iChest]) || 0) * 2,
      waist: iWaist > 0 ? (num(r[iWaist]) || 0) * 2 : 0,
      hip: iHip > 0 ? (num(r[iHip]) || 0) * 2 : 0,
      length: iLen > 0 ? num(r[iLen]) : null,
    })).filter((s) => s.key && s.chest > 0 && !/ANO/.test(s.key));
  }

  function idealEase(cfg) {
    const line = String(cfg.eases || "").split("\n").map((l) => l.split("|")).find((l) => l.length === 2 && l[0].trim() && cfg.page.includes(l[0].trim()));
    const v = line ? num(line[1]) : null;
    return v != null ? v : cfg.gender === "f" ? 3 : 7;
  }

  function fitLabel(diff) {
    if (diff < -6) return ["Apertado", "bad", "apertado"];
    if (diff < -3) return ["Levemente justo", "warn", "justo"];
    if (diff <= 3.5) return ["Ideal", "good", "serve"];
    if (diff <= 7.5) return ["Levemente folgado", "good", "folgado"];
    return ["Folgado", "warn", "largo"];
  }

  function recommend(sizes, person, body, ease) {
    const b = BODY[person.gender];
    const target = ease + clamp((person.height - b.refH) * b.perCm, [-6, 6]);
    const list = sizes.map((s) => {
      const dChest = s.chest - body.chest - target;
      // Sem CINTURA na tabela a peça é reta: a barra acompanha o tórax.
      // Folga ideal negativa = tabela de peça que veste esticando; a cintura ganha a mesma tolerância.
      const waistRoom = (s.waist || s.chest) - body.waist - Math.min(0, ease);
      const hipRoom = s.hip ? s.hip - body.hip : null; // só quando a tabela traz QUADRIL
      const short = Math.max(0, 4 - waistRoom) + (hipRoom == null ? 0 : Math.max(0, -hipRoom));
      return {
        ...s, dChest, waistRoom, hipRoom,
        score: (dChest < 0 ? -dChest * TIGHT_WEIGHT : dChest) + short * 3,
        fitChest: fitLabel(dChest),
        fitWaist: waistRoom < 0 ? ["Apertado", "bad"] : waistRoom < 4 ? ["Justo", "warn"] : waistRoom <= 28 ? ["Confortável", "good"] : ["Folgado", "warn"],
      };
    });
    const best = list.reduce((a, c) => (c.score < a.score ? c : a), list[0]);
    return { list, best, outside: best.dChest < -7 || best.waistRoom < 0 };
  }

  const COLOR = { good: "#2f9e74", warn: "#e8930c", bad: "#d64541", on: "#23272b" };
  const ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
  // Curva padrão das animações: sai rápido e assenta devagar.
  const EASE = "cubic-bezier(.22,.8,.24,1)";
  const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const anim = (el, frames, ms, delay) => (el && el.animate && !calm() ? el.animate(frames, { duration: ms, delay: delay || 0, easing: EASE, fill: "backwards" }) : null);
  const PENCIL = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19 4 20ZM14.5 6l3.5 3.5"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>';
  const scripts = {};
  const script = (src) => (scripts[src] = scripts[src] || new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => { delete scripts[src]; no(new Error(src)); };
    document.head.append(s);
  }));

  class BrkProvador extends HTMLElement {
    connectedCallback() {
      if (this.ready) return;
      this.ready = true;
      const c = (this.cfg = JSON.parse(this.querySelector("[data-pv-data]").textContent));
      this.dialog = this.querySelector("dialog");
      const variants = new Map();
      c.variants.forEach(([opts, available, sku]) => {
        const value = opts[c.optionIndex], key = sizeKey(value), cur = variants.get(key);
        variants.set(key, { value, sku, available: available || !!(cur && cur.available) });
      });
      const table = parseTable(c.rows);
      if (!table.some((s) => variants.has(s.key))) { this.hidden = true; return; }
      this.sizes = table.map((s) => ({ ...s, value: s.key, available: false, ...variants.get(s.key) }));
      this.skus = [...variants].map(([key, v]) => [key, v.sku || ""]);

      this.load();
      this.addEventListener("click", (e) => this.onClick(e));
      this.addEventListener("keydown", (e) => {
        const id = e.target.dataset.pvRename, editing = this.dialog.querySelector(".is-editing");
        if (e.key === "Escape" && editing) { this.escAt = e.timeStamp; e.preventDefault(); e.stopPropagation(); this.render("profiles"); }
        if (e.key !== "Enter") return;
        if (id) { e.preventDefault(); this.saveName(id); }
        // Enter na altura vai para o peso, em vez de reclamar que falta preencher.
        const weight = e.target.name === "pv_height" && this.dialog.querySelector('[name="pv_weight"]');
        if (weight && e.target.value && !weight.value) { e.preventDefault(); weight.focus(); }
      });
      this.addEventListener("submit", (e) => { e.preventDefault(); this.onSubmit(); });
      this.addEventListener("input", (e) => this.onInput(e));
      // O seletor de variantes do tema escuta "change" acima deste bloco.
      this.addEventListener("change", (e) => e.stopPropagation());
      this.dialog.addEventListener("click", (e) => { if (e.target === this.dialog) this.close(); });
      this.dialog.addEventListener("cancel", (e) => { e.preventDefault(); if (!this.escAt || e.timeStamp - this.escAt > 80) this.close(); });
      this.dialog.addEventListener("close", () => { clearTimeout(this.focusTimer); if (!this.dialog.open) document.documentElement.classList.remove("brk-pv-lock"); });
      this.dialog.addEventListener("girou", () => this.dialog.querySelector(".brk-pv__hint").classList.add("is-off"));
      if (this.p) this.compute();
      this.updateTrigger();
    }

    disconnectedCallback() { document.documentElement.classList.remove("brk-pv-lock"); }

    /* ---------- perfis ---------- */
    load(memory) {
      let d = null;
      try { d = JSON.parse(localStorage.getItem(STORE)); } catch (_) {}
      if (!memory) this.store = d && Array.isArray(d.list) ? { active: d.active, list: d.list.filter((p) => p && p.id && p.height && p.weight && p.body && p.steps && STEP[p.gender]) } : { active: null, list: [] };
      // Abre com quem usou por último, desde que o sexo combine com a peça; senão, o mais recente que combine.
      const list = this.store.list.filter((p) => p.gender === this.cfg.gender);
      this.p = list.find((p) => p.id === this.store.active) || list.sort((a, b) => b.t - a.t)[0] || null;
      if (memory && this.p) this.compute();
    }
    save() {
      if (this.p) { this.p.t = Date.now(); this.store.active = this.p.id; }
      try { localStorage.setItem(STORE, JSON.stringify(this.store)); } catch (_) {}
    }
    blank(gender) {
      return { gender: gender || this.cfg.gender, name: "", height: null, weight: null, age: null };
    }

    compute() {
      this.result = recommend(this.sizes, this.p, this.p.body, idealEase(this.cfg));
      this.view = this.result.best.key;
    }
    label(r) { return r.best.available ? this.cfg.text.used : this.cfg.text.usedOut; }
    updateTrigger() {
      const el = this.querySelector("[data-pv-trigger-text]");
      this.initial = this.initial || el.textContent;
      const show = this.p && this.result && !this.result.outside;
      el.textContent = show ? this.label(this.result).replace("[tamanho]", this.result.best.value) : this.initial;
      const badge = this.querySelector(".brk-pv__badge");
      if (badge) badge.hidden = !!show;
    }

    /* ---------- ações ---------- */
    onClick(e) {
      const t = e.target.closest("[data-pv]");
      if (!t) return;
      const v = t.dataset.v, typing = this.dialog.querySelector("[data-pv-rename]");
      if (typing && t.dataset.pv !== "named") this.keepName(typing); // tocou em outra coisa: guarda o nome digitado
      const act = {
        open: () => {
          track("abrir");
          this.endClose(); // reabriu antes de terminar de fechar
          if (!this.p) this.draft = this.blank();
          this.dialog.showModal();
          document.documentElement.classList.add("brk-pv-lock");
          this.step = null;
          this.render(this.p ? "result" : this.store.list.length ? "profiles" : "form");
          const sheet = matchMedia("(max-width: 749px)").matches;
          anim(this.dialog, sheet ? [{ transform: "translateY(100%)" }, { transform: "none" }] : [{ opacity: 0, transform: "translateY(18px) scale(.97)" }, { opacity: 1, transform: "none" }], sheet ? 460 : 380);
        },
        close: () => this.close(),
        gender: () => {
          this.draft.gender = v;
          this.dialog.querySelectorAll('[data-pv="gender"]').forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
        },
        form: () => { this.draft = { ...this.p }; this.render("form"); },
        shape: () => this.render("shape"),
        minus: () => this.nudge(v, -1),
        plus: () => this.nudge(v, 1),
        manual: () => {
          this.p.manual = this.p.manual ? null : { chest: this.p.body.chest, waist: this.p.body.waist };
          this.fitBody();
          this.save();
          this.render("shape");
        },
        result: () => { this.save(); this.compute(); this.done(); this.render("result"); },
        size: () => this.setView(v),
        prev: () => this.stepView(-1),
        next: () => this.stepView(1),
        choose: () => this.choose(v),
        profiles: () => this.render("profiles"),
        rename: () => {
          const p = this.store.list.find((x) => x.id === v), li = t.closest("li");
          li.classList.add("is-editing");
          li.innerHTML = `<input class="brk-pv__rename" data-pv-rename="${p.id}" autocomplete="off" maxlength="24" aria-label="Nome do perfil" value="${esc(p.name)}">
            <button type="button" class="brk-pv__round is-ok" data-pv="named" data-v="${p.id}" aria-label="Salvar nome">${CHECK}</button>`;
          anim(li, [{ opacity: 0.4 }, { opacity: 1 }], 240);
          const input = li.querySelector("input");
          input.focus();
          input.select();
        },
        named: () => this.saveName(v),
        back: () => this.render(this.p ? "result" : "profiles"),
        add: () => { this.draft = this.blank(); this.render("form"); },
        use: () => { this.p = this.store.list.find((p) => p.id === v) || this.p; if (!this.p) return this.render("profiles"); this.save(); this.compute(); this.done(); this.render("result"); },
        ask: () => {
          const p = this.store.list.find((x) => x.id === v), li = t.closest("li");
          li.classList.add("is-editing");
          li.innerHTML = `<p class="brk-pv__ask">Remover <b>${esc(p.name)}</b>?</p><button type="button" class="brk-pv__mini" data-pv="profiles">Não</button><button type="button" class="brk-pv__mini is-bad" data-pv="remove" data-v="${p.id}">Remover</button>`;
          anim(li, [{ opacity: 0.4 }, { opacity: 1 }], 240);
          li.querySelector("button").focus();
        },
        remove: () => {
          this.store.list = this.store.list.filter((p) => p.id !== v);
          if (this.p && this.p.id === v) { this.p = null; this.result = null; this.store.active = null; }
          this.save();
          this.updateTrigger();
          if (!this.p) this.load(true);
          this.updateTrigger();
          if (this.store.list.length) this.render("profiles"); else { this.draft = this.blank(); this.render("form"); }
        },
      }[t.dataset.pv];
      if (act) act();
    }

    keepName(input) {
      const p = this.store.list.find((x) => x.id === input.dataset.pvRename);
      if (!p) return;
      p.name = input.value.trim().slice(0, 24) || p.name; // vazio: mantém o nome atual
      try { localStorage.setItem(STORE, JSON.stringify(this.store)); } catch (_) {}
    }
    saveName(id) {
      const input = this.dialog.querySelector(`[data-pv-rename="${id}"]`);
      if (input) this.keepName(input);
      this.render("profiles");
    }
    readForm() {
      const el = (n) => this.dialog.querySelector(`[name="pv_${n}"]`);
      if (!el("height")) return;
      ["height", "weight", "age"].forEach((n) => { this.draft[n] = num(el(n).value); });
      if (el("name")) this.draft.name = el("name").value.trim().slice(0, 24);
    }

    onSubmit() {
      this.readForm();
      const p = this.draft;
      if (p.height && p.height < 3) p.height = Math.round(p.height * 100); // aceita "1,75"
      const out = (k) => !p[k] || p[k] < LIMITS[k][0] || p[k] > LIMITS[k][1];
      const bad = out("height") ? "height" : out("weight") ? "weight" : p.age && out("age") ? "age" : null;
      if (bad) {
        this.dialog.querySelector("[data-pv-error]").textContent = {
          height: "Altura em cm, de 140 a 215.",
          weight: "Peso em kg, de 35 a 200.",
          age: "Idade a partir de 14 anos.",
        }[bad];
        this.dialog.querySelector(`[name="pv_${bad}"]`).focus();
        return;
      }
      const old = this.store.list.find((x) => x.id === p.id);
      const same = old && ["gender", "height", "weight", "age"].every((k) => old[k] === p[k]);
      if (!same) { p.steps = { chest: 0, waist: 0, hip: 0 }; p.manual = null; p.body = estimate(p); }
      if (old) Object.assign(old, p);
      else {
        p.id = Date.now().toString(36);
        let n = this.store.list.length + 1;
        while (!p.name && this.store.list.some((x) => x.name === "Perfil " + n)) n++;
        p.name = p.name || "Perfil " + n;
        this.store.list.push(p);
      }
      this.p = old || p;
      this.save();
      this.compute();
      this.updateTrigger();
      this.render("shape");
    }

    done() {
      track("resultado");
      this.updateTrigger();
      if (this.result.outside) return;
      if (!this.result.best.available) track("tamanho_indisponivel");
      const root = (window.Shopify && Shopify.routes && Shopify.routes.root) || "/";
      fetch(root + "cart/update.js", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ attributes: { _provador: "rec " + this.result.best.value } }),
      }).catch(() => {});
    }

    // Corpo = estimativa + passos do formato; se o cliente digitou centímetros, eles valem.
    fitBody() {
      const p = this.p, base = estimate(p);
      p.body = {};
      PARTS.forEach(([k]) => { p.body[k] = clamp(Math.round(base[k] + p.steps[k] * STEP[p.gender][k].cm), LIMITS[k]); });
      if (p.manual) Object.assign(p.body, p.manual);
    }
    // O boneco nunca passa de um limite natural, mesmo se alguém digitar uma medida fora do comum.
    looks() {
      const p = this.p, base = estimate(p), max = { chest: p.gender === "f" ? 15 : 12, waist: 16, hip: 10 }, out = {};
      PARTS.forEach(([k]) => { out[k] = clamp(p.body[k], [base[k] - max[k], base[k] + max[k]]); });
      // No feminino, o que passa da estimativa é busto; o resto do tórax vem do peso.
      out.bust = p.gender === "f" ? out.chest - base.chest : 0;
      return out;
    }
    nudge(k, d) { const { n } = STEP[this.p.gender][k]; this.setStep(k, clamp(this.p.steps[k] + d, [-n, n])); }
    setStep(k, v) {
      if (this.p.steps[k] === v) return;
      this.p.steps[k] = v;
      this.fitBody();
      this.save();
      this.look3d(k);
      const row = this.dialog.querySelector(`[data-k="${k}"]`), word = row.querySelector("small");
      const { n } = STEP[this.p.gender][k];
      row.style.setProperty("--p", ((v + n) / (2 * n)) * 100 + "%");
      row.querySelector("input").value = v;
      row.querySelector("input").setAttribute("aria-valuetext", stepWord(v, n));
      word.textContent = stepWord(v, n);
      anim(word, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], 260);
      row.querySelector('[data-pv="minus"]').disabled = v === -n;
      row.querySelector('[data-pv="plus"]').disabled = v === n;
    }
    // Vira o boneco para a parte em ajuste e volta sozinho depois.
    look3d(k) {
      this.focus3d = k;
      this.stage();
      clearTimeout(this.focusTimer);
      this.focusTimer = setTimeout(() => { this.focus3d = null; this.stage(); }, 2200);
    }
    onInput(e) {
      const { pvStep, pvCm } = e.target.dataset, v = num(e.target.value), err = this.dialog.querySelector("[data-pv-error]");
      if (err) err.textContent = "";
      if (pvStep) this.setStep(pvStep, v);
      else if (pvCm && v >= LIMITS[pvCm][0] && v <= LIMITS[pvCm][1]) { this.p.manual[pvCm] = v; this.fitBody(); this.save(); this.look3d(pvCm); }
    }

    // Fechar nunca depende da animação: a página destrava na hora e um tempo limite garante o fim.
    close() {
      if (this.closing || !this.dialog.open) return;
      document.documentElement.classList.remove("brk-pv-lock");
      const sheet = matchMedia("(max-width: 749px)").matches;
      this.closing = anim(this.dialog, sheet ? [{ transform: "none" }, { transform: "translateY(100%)" }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(12px) scale(.98)" }], 220);
      if (!this.closing) return this.dialog.close();
      this.dialog.classList.add("is-closing");
      this.closeTimer = setTimeout(() => this.endClose(), 230);
    }
    endClose() {
      if (!this.closing) return;
      clearTimeout(this.closeTimer);
      this.dialog.close();
      this.closing.cancel();
      this.closing = null;
      this.dialog.classList.remove("is-closing");
    }

    choose(key) {
      const s = this.sizes.find((x) => x.key === key);
      const input = Array.from(document.querySelectorAll('input[type="radio"]')).find((i) =>
        i.getAttribute("form") === this.cfg.form && i.name === this.cfg.option && i.value === s.value);
      if (input && !input.checked) input.click();
      track("escolher");
      this.close();
    }

    /* ---------- tamanho em falta ---------- */
    // Mesma estampa sob encomenda: mesmo SKU sem _FULL, no tamanho ideal.
    async findTwin(size) {
      const [key, sku] = this.skus.find(([, s]) => /_FULL$/i.test(s)) || [];
      if (!sku) return null;
      const stem = sku.replace(/_FULL$/i, "");
      if (!stem.toUpperCase().endsWith(key)) return null;
      const want = (stem.slice(0, stem.length - key.length) + size.key).toUpperCase();
      const root = (window.Shopify && Shopify.routes && Shopify.routes.root) || "/";
      const get = (u) => fetch(u, { headers: { Accept: "application/json" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const q = new URLSearchParams({ q: want, "resources[type]": "product", "resources[limit]": "6", "resources[options][fields]": "variants.sku" });
      const found = await get(`${root}search/suggest.json?${q}`);
      const handles = ((found && found.resources.results.products) || []).map((p) => p.handle).filter((h) => h !== this.cfg.handle).slice(0, 3);
      for (const h of handles) {
        const p = await get(`${root}products/${h}.js`);
        const v = p && p.variants.find((x) => String(x.sku).toUpperCase() === want && x.available);
        if (v) return `${root}products/${h}?variant=${v.id}`;
      }
      return null;
    }
    async loadTwin(size) {
      this.twins = this.twins || {};
      if (!(size.key in this.twins)) {
        this.twins[size.key] = null; // procurando
        this.twins[size.key] = { url: await this.findTwin(size) };
      }
      const slot = this.dialog.querySelector(`[data-pv-twin="${size.key}"]`);
      if (slot && this.twins[size.key]) { slot.innerHTML = this.twinHtml(size); anim(slot, [{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], 300); }
    }
    twinHtml(size) {
      const t = this.twins && this.twins[size.key];
      if (!t) return '<p class="brk-pv__wait">Procurando no seu tamanho…</p>';
      return t.url ? `<a class="brk-pv__btn" href="${esc(t.url)}">${esc(this.cfg.text.twin.replace("[tamanho]", size.value))}</a>` : "";
    }
    // Vizinho disponível que ainda veste: nem apertado, nem sobrando demais.
    neighbor(r) {
      return r.list.filter((s) => s.available && s.dChest >= -5 && s.dChest <= 9 && s.waistRoom >= 2).sort((a, b) => a.score - b.score)[0];
    }

    /* ---------- boneco 3D ---------- */
    async stage() {
      if (!this.p || !(this.step === "shape" || this.step === "result")) return;
      const p = this.p, a = this.cfg.assets, box = this.dialog.querySelector(".brk-pv__stage");
      try {
        await Promise.all([script(a.viewer), script(p.gender === "f" ? a.bodyF : a.bodyM)]);
        if (this.p !== p) return;
        if (!this.body3d) {
          const cv = this.dialog.querySelector("canvas");
          this.body3d = new window.BRKCorpo3D(cv);
          cv.addEventListener("webglcontextlost", (e) => { // o celular pode derrubar o 3D ao trocar de aba: refaz
            e.preventDefault();
            cv.replaceWith(Object.assign(document.createElement("canvas"), { className: cv.className }));
            this.body3d = null;
            setTimeout(() => this.stage(), 300);
          }, { once: true });
        }
        const main = getComputedStyle(this).getPropertyValue("--pv-main").trim();
        let bands;
        if (this.step === "shape") {
          bands = Object.fromEntries(PARTS.map(([k]) => [k, k === this.focus3d ? (/^#[0-9a-f]{6}$/i.test(main) ? main : COLOR.on) : null]));
        } else {
          const s = this.result.list.find((x) => x.key === this.view);
          bands = { chest: COLOR[s.fitChest[1]], waist: COLOR[s.fitWaist[1]], hip: null };
        }
        this.body3d.set({ gender: p.gender, height: p.height, ...this.looks() }, bands, this.step === "shape" ? this.focus3d : null);
        box.classList.add("is-ready");
      } catch (_) {
        box.hidden = true; // sem WebGL: o provador segue funcionando, só sem o boneco
      }
    }

    /* ---------- telas ---------- */
    // A moldura é criada uma vez; entre telas só o conteúdo muda, então o boneco nunca pisca.
    shell() {
      const c = this.cfg;
      this.dialog.innerHTML = `<div class="brk-pv__box"><div class="brk-pv__top"></div>
        <div class="brk-pv__side"><img src="${esc(c.image)}" alt="${esc(c.title)}">
          <div class="brk-pv__stage"><canvas class="brk-pv__canvas" role="img" aria-label="Boneco com as suas medidas"></canvas><span class="brk-pv__hint">Arraste para girar</span></div></div>
        <div class="brk-pv__main"></div></div>`;
      this.box = this.dialog.querySelector(".brk-pv__box");
    }
    render(step) {
      if (!this.box) this.shell();
      const order = ["profiles", "form", "shape", "result"], dir = this.step ? Math.sign(order.indexOf(step) - order.indexOf(this.step)) : 0;
      const box = this.box, main = box.querySelector(".brk-pv__main"), before = this.step ? box.offsetHeight : 0;
      this.step = step;
      this.focus3d = null;
      clearTimeout(this.focusTimer);
      box.className = `brk-pv__box brk-pv__box--${step}`;
      const chip = this.store.list.length && step !== "profiles"
        ? `<button type="button" class="brk-pv__chip" data-pv="profiles" aria-label="Trocar de perfil">${ICON}<span>${esc((step === "form" ? this.draft.name : this.p && this.p.name) || "Novo perfil")}</span></button>` : "";
      box.querySelector(".brk-pv__top").innerHTML = `${chip}<button type="button" class="brk-pv__close" data-pv="close" aria-label="Fechar">&times;</button>`;
      main.innerHTML = { form: () => this.formView(), shape: () => this.shapeView(), result: () => this.resultView(), profiles: () => this.profilesView() }[step]();
      box.scrollTop = 0;
      const kids = [...(step === "form" ? main.firstElementChild : main).children].slice(0, 10);
      kids.forEach((el, i) => anim(el, [{ opacity: 0, transform: `translate(${dir * 18}px, ${dir ? 0 : 10}px)` }, { opacity: 1, transform: "none" }], 420, 40 + i * 28));
      const after = box.offsetHeight;
      if (before && Math.abs(before - after) > 2) { const a = anim(box, [{ height: before + "px", overflow: "hidden" }, { height: after + "px", overflow: "hidden" }], 420); if (a) a.effect.updateTiming({ fill: "none" }); }
      if (step === "result") this.paintSize(true);
      if (step === "form" && matchMedia("(hover: hover) and (pointer: fine)").matches) { const first = [...main.querySelectorAll('[name="pv_height"], [name="pv_weight"]')].find((x) => !x.value); if (first) first.focus({ preventScroll: true }); }
      this.stage();
    }

    steps(n) { return `<div class="brk-pv__steps" aria-label="Etapa ${n} de 2"><i class="is-on"></i><i class="${n === 2 ? "is-on" : ""}"></i></div>`; }

    formView() {
      const p = this.draft, t = this.cfg.text, showName = p.id || this.store.list.length;
      const field = (n, label, unit, hint) => `<label class="brk-pv__field"><span>${label}${hint ? ` <small>${hint}</small>` : ""}</span>
        <span class="brk-pv__inp"><input name="pv_${n}" inputmode="decimal" enterkeyhint="${n === "height" ? "next" : "go"}" autocomplete="off" maxlength="5" value="${p[n] || ""}"><em>${unit}</em></span></label>`;
      return `<form novalidate><h2 class="brk-pv__title">${esc(t.title)}</h2><p class="brk-pv__sub">${esc(t.subtitle)}</p>
        ${showName ? `<label class="brk-pv__name"><span>Nome do perfil</span><input name="pv_name" autocomplete="off" maxlength="24" placeholder="Ex.: Ana" value="${esc(p.name)}"></label>` : ""}
        <div class="brk-pv__genders" role="group" aria-label="Sexo">
          ${[["f", "Feminino"], ["m", "Masculino"]].map(([g, l]) => `<button type="button" data-pv="gender" data-v="${g}" aria-pressed="${p.gender === g}">${l}</button>`).join("")}
        </div>
        ${field("height", "Altura", "cm")}${field("weight", "Peso", "kg")}${field("age", "Idade", "anos", "(opcional)")}
        <p class="brk-pv__error" data-pv-error role="alert"></p>
        <div class="brk-pv__actions">${this.steps(1)}${this.store.list.length ? '<button type="button" class="brk-pv__btn brk-pv__btn--ghost" data-pv="back">Voltar</button>' : ""}<button type="submit" class="brk-pv__btn">Próximo</button></div></form>`;
    }

    shapeView() {
      const p = this.p;
      const rows = p.manual
        ? PARTS.slice(0, 2).map(([k]) => `<label class="brk-pv__field"><span>${partName(k, p.gender)}</span><span class="brk-pv__inp"><input inputmode="numeric" enterkeyhint="done" autocomplete="off" maxlength="3" value="${p.manual[k]}" data-pv-cm="${k}"><em>cm</em></span></label>`).join("") +
          `<p class="brk-pv__tip">${partName("chest", p.gender)}: na parte mais larga. Cintura: no umbigo.</p>`
        : PARTS.map(([k]) => {
          const v = p.steps[k], { n } = STEP[p.gender][k], l = partName(k, p.gender);
          return `<div class="brk-pv__step" data-k="${k}" style="--p:${((v + n) / (2 * n)) * 100}%"><span class="brk-pv__stepname"><b>${l}</b><small>${stepWord(v, n)}</small></span>
            <button type="button" data-pv="minus" data-v="${k}" aria-label="Diminuir ${l.toLowerCase()}"${v === -n ? " disabled" : ""}>&minus;</button>
            <span class="brk-pv__dots">${"<i></i>".repeat(2 * n + 1)}<span class="brk-pv__knob"></span><input type="range" min="${-n}" max="${n}" step="1" value="${v}" data-pv-step="${k}" aria-label="${l}" aria-valuetext="${stepWord(v, n)}"></span>
            <button type="button" data-pv="plus" data-v="${k}" aria-label="Aumentar ${l.toLowerCase()}"${v === n ? " disabled" : ""}>+</button></div>`;
        }).join("");
      return `<h2 class="brk-pv__title">${p.manual ? "Suas medidas" : "Este é o seu corpo?"}</h2>
        <p class="brk-pv__sub">${p.manual ? "Digite as medidas do corpo" : "Ajuste só se precisar"}</p>
        <div class="brk-pv__rows">${rows}</div>
        <div class="brk-pv__links"><button type="button" data-pv="manual">${p.manual ? "Voltar para o formato" : "Sei minhas medidas em cm"}</button></div>
        <div class="brk-pv__actions">${this.steps(2)}<button type="button" class="brk-pv__btn brk-pv__btn--ghost" data-pv="form">Voltar</button>
        <button type="button" class="brk-pv__btn" data-pv="result">Ver meu tamanho</button></div>`;
    }

    resultView() {
      const r = this.result, t = this.cfg.text;
      const warn = r.outside ? t.outside : this.p.gender === this.cfg.gender ? "" : this.cfg.gender === "f" ? "Esta peça tem modelagem feminina" : "Esta peça tem modelagem masculina";
      return `${warn ? `<p class="brk-pv__alert brk-pv__alert--top">${esc(warn)}</p>` : ""}
        <div class="brk-pv__head"><div class="brk-pv__best"><small data-s="tag"></small><strong data-s="size"></strong><span class="brk-pv__check" aria-hidden="true">✓</span></div>
          <div class="brk-pv__gauges">${["chest", "waist"].map((k) => partName(k, this.p.gender)).map((n, i) => `<div class="brk-pv__gauge" data-g="${i}"><p><b>${n}</b><span></span></p><div class="brk-pv__bar"><i></i></div></div>`).join("")}<p class="brk-pv__ends"><span>Apertado</span><span>Largo</span></p></div></div>
        <p class="brk-pv__piece" data-s="piece"></p>
        <p class="brk-pv__versus" data-s="versus" aria-live="polite"></p>
        <p class="brk-pv__near">Prove outro tamanho</p>
        <div class="brk-pv__rail"><button type="button" class="brk-pv__arrow" data-pv="prev" aria-label="Tamanho menor">${ARROW}</button>
          <div class="brk-pv__sizes">${r.list.map((n) => `<button type="button" data-pv="size" data-v="${n.key}" class="${n.available ? "" : "is-out"}">${esc(n.value)}<small>${!n.available ? "esgotado" : n.key === r.best.key && !r.outside ? "ideal" : esc(n.fitChest[2])}</small></button>`).join("")}</div>
          <button type="button" class="brk-pv__arrow brk-pv__arrow--next" data-pv="next" aria-label="Tamanho maior">${ARROW}</button></div>
        <div class="brk-pv__actions" data-s="actions"></div>
        <div class="brk-pv__links"><button type="button" data-pv="shape">Ajustar formato</button><button type="button" data-pv="form">Altura e peso</button></div>
        <p class="brk-pv__note">${esc(t.note)}</p>`;
    }

    stepView(d) {
      const l = this.result.list, n = l[l.findIndex((x) => x.key === this.view) + d];
      if (n) this.setView(n.key);
    }
    setView(key) {
      if (key === this.view) return;
      this.view = key;
      this.paintSize();
      this.stage();
    }

    // Detalhes do tamanho escolhido, sem redesenhar a tela.
    paintSize(first) {
      const r = this.result, t = this.cfg.text, list = r.list, i = list.findIndex((x) => x.key === this.view), s = list[i], b = r.best, isBest = s.key === b.key;
      const at = (n) => this.dialog.querySelector(`[data-s="${n}"]`);
      const cm = (v) => String(Math.round(v * 10) / 10).replace(".", ",") + " cm";
      const body = this.p.body;
      // Posição na régua: a faixa do meio é onde a peça veste bem.
      const place = (v, x) => { const y = [4, 27, 50, 73, 96]; let j = 0; while (j < 3 && v > x[j + 1]) j++; return clamp(y[j] + ((v - x[j]) / (x[j + 1] - x[j])) * (y[j + 1] - y[j]), [4, 96]); };

      at("tag").textContent = isBest && !r.outside ? "Melhor opção" : "Provando";
      at("size").textContent = s.value;
      this.dialog.querySelector(".brk-pv__best").classList.toggle("is-best", isBest && !r.outside && s.available);
      [[s.fitChest, place(s.dChest, [-12, -3, 0.5, 7.5, 18])], [s.fitWaist, place(s.waistRoom, [-6, 4, 15, 28, 44])]].forEach(([f, x], n) => {
        const g = this.dialog.querySelector(`[data-g="${n}"]`), word = g.querySelector("span");
        g.style.setProperty("--x", x + "%");
        g.style.setProperty("--c", COLOR[f[1]]);
        if (word.textContent !== f[0]) { word.textContent = f[0]; if (!first) anim(word, [{ opacity: 0 }, { opacity: 1 }], 300); }
      });
      at("piece").textContent = `Peça: ${partName("chest", this.cfg.gender).toLowerCase()} ${cm(s.chest)}${s.length ? `, comprimento ${cm(s.length)}` : ""}`;

      const dw = s.chest - b.chest, dl = (s.length || 0) - (b.length || 0), say = [];
      if (dw) say.push(`${cm(Math.abs(dw))} mais ${dw > 0 ? "largo" : "justo"}`);
      if (dl) say.push(`${cm(Math.abs(dl))} mais ${dl > 0 ? "longo" : "curto"}`);
      at("versus").textContent = r.outside ? `Seu corpo: ${partName("chest", this.p.gender).toLowerCase()} ${body.chest}, cintura ${body.waist} cm` : isBest ? "É o que melhor combina com o seu corpo" : say.length ? `Que o ${b.value}: ${say.join(", ")}` : `Mesmas medidas do ${b.value}`;

      this.dialog.querySelectorAll('[data-pv="size"]').forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === s.key)));
      this.dialog.querySelector('[data-pv="prev"]').disabled = i === 0;
      this.dialog.querySelector('[data-pv="next"]').disabled = i === list.length - 1;
      const rail = this.dialog.querySelector(".brk-pv__sizes"), btn = rail.children[i];
      rail.scrollTo({ left: btn.offsetLeft - (rail.clientWidth - btn.offsetWidth) / 2, behavior: first || calm() ? "auto" : "smooth" });

      at("actions").innerHTML = this.actionsHtml(r, s, isBest);
      if (!s.available && this.cfg.immediate) this.loadTwin(s);
      if (first) return;
      anim(at("size"), [{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }], 360);
      [at("piece"), at("versus"), at("actions")].forEach((el, n) => anim(el, [{ opacity: 0, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], 320, n * 25));
    }

    actionsHtml(r, s, isBest) {
      const t = this.cfg.text;
      if (s.available) return `<button type="button" class="brk-pv__btn" data-pv="choose" data-v="${s.key}">Escolher tamanho ${esc(s.value)}</button>`;
      const n = isBest && !r.outside ? this.neighbor(r) : null, g = this.cfg.gender === "f" ? "Feminino" : "Masculino";
      const url = this.cfg.immediate && this.cfg.collection
        ? `${this.cfg.collection}?${new URLSearchParams({ "filter.v.availability": "1", "filter.v.option.tamanho": s.value, "filter.p.m.custom.genero": g })}` : "";
      return `<div class="brk-pv__missing"><p class="brk-pv__alert">${esc((this.cfg.immediate ? t.outImmediate : t.outNormal).replace("[tamanho]", s.value))}</p>
        ${this.cfg.immediate ? `<div data-pv-twin="${s.key}">${this.twinHtml(s)}</div>` : ""}
        ${n ? `<button type="button" class="brk-pv__btn brk-pv__btn--ghost" data-pv="choose" data-v="${n.key}">Levar o ${esc(n.value)} (${n.fitChest[0].toLowerCase()})</button>` : ""}
        ${url ? `<a class="brk-pv__link" href="${esc(url)}">${esc(t.outCollection.replace("[tamanho]", s.value))}</a>` : ""}</div>`;
    }

    profilesView() {
      const list = this.store.list.map((p) => `<li class="${this.p && p.id === this.p.id ? "is-on" : ""}">
          <button type="button" class="brk-pv__use" data-pv="use" data-v="${p.id}">${ICON}<span><b>${esc(p.name)}</b>${p.gender === "f" ? "Feminino" : "Masculino"} · ${p.height} cm · ${p.weight} kg</span></button>
          <button type="button" class="brk-pv__round" data-pv="rename" data-v="${p.id}" aria-label="Mudar o nome de ${esc(p.name)}">${PENCIL}</button>
          <button type="button" class="brk-pv__del" data-pv="ask" data-v="${p.id}" aria-label="Remover ${esc(p.name)}">&times;</button></li>`).join("");
      return `<h2 class="brk-pv__title">Para quem é a peça?</h2><p class="brk-pv__sub">Escolha ou adicione uma pessoa</p>
        <ul class="brk-pv__profiles">${list}</ul>
        <div class="brk-pv__actions"><button type="button" class="brk-pv__btn" data-pv="add">Adicionar perfil</button></div>`;
    }
  }

  customElements.define("brk-provador", BrkProvador);
  window.BRKProvador = { estimate, recommend, parseTable, idealEase };
})();
