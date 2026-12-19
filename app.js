"use strict";
(function () {
  const { creaCore, TursoErr } = GE;

  /* ---------- memoria sul telefono (IndexedDB, con ripiego su localStorage) */
  const store = {
    _db: null,
    async _apri() {
      if (this._db) return this._db;
      this._db = await new Promise((ok, ko) => {
        const r = indexedDB.open("agenda", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("kv");
        r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
      });
      return this._db;
    },
    async get(k) {
      try {
        const db = await this._apri();
        return await new Promise((ok, ko) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => ok(r.result || null); r.onerror = () => ko(r.error); });
      } catch (e) { try { return JSON.parse(localStorage.getItem("kv_" + k)); } catch (e2) { return null; } }
    },
    async set(k, v) {
      try {
        const db = await this._apri();
        await new Promise((ok, ko) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = ok; t.onerror = () => ko(t.error); });
      } catch (e) { try { localStorage.setItem("kv_" + k, JSON.stringify(v)); } catch (e2) { /* spazio esaurito */ } }
    },
  };
  const C = creaCore({ fetch: (u, o) => fetch(u, o), store });
  const S = C.S;
  const CFG = "ge_cfg";
  function leggiCfg() { try { return JSON.parse(localStorage.getItem(CFG)) || {}; } catch (e) { return {}; } }
  const configurato = () => !!(S.cfg.url && S.cfg.token);

  /* ---------- piccoli attrezzi */
  function h(tag, a, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(a || {})) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v);
    }
    kids.flat(9).forEach((c) => { if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : String(c)); });
    return e;
  }
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, "0");
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const lunedi = (d) => addDays(midnight(d), -((d.getDay() + 6) % 7));
  const titolo = (d) => d.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  const lista = (t) => Object.values(S.dati[t]);
  const nomeC = (c) => `${c.cognome || ""} ${c.nome || ""}`.trim() || "(senza nome)";
  const COLORI = ["#b5547a", "#3b82a0", "#6a9a3c", "#d98a1e", "#7b5cb8", "#2e8b7a"];
  const VIOLA = "#8e24aa";
  const AZZURRO = "#039be5";                    // appuntamenti saltati (la cliente non è venuta)
  const salt1 = (a) => Number(a && a.saltato) === 1;
  const pers1 = (a) => Number(a && a.personale) === 1;   // online può arrivare come testo "0"/"1": solo 1 vale                      // appuntamenti non lavorativi
  function coloreOp(uid) {
    const ids = lista("operatrici").map((o) => o.uid).sort();
    return COLORI[Math.max(0, ids.indexOf(uid)) % COLORI.length];
  }
  let tAvviso = null;
  function avviso(testo, errore) {
    const e = $("avviso"); e.textContent = testo; e.className = errore ? "ko" : ""; e.hidden = false;
    clearTimeout(tAvviso); tAvviso = setTimeout(() => { e.hidden = true; }, errore ? 7000 : 3000);
  }

  /* ---------- stato della schermata */
  const V = { vista: "agenda", modo: "giorno", giorno: midnight(new Date()), cerca: "", sync: "", errore: "" };

  /* ---------- sincronizzazione */
  let tDeb = null;
  async function sincro(manuale) {
    if (!configurato()) return;
    V.sync = "…"; intestazione();
    try {
      const r = await C.sincronizza();
      V.errore = "";
      if (r.azzerato) avviso("I dati online sono stati sostituiti dal PC: ricaricati." + (r.persi ? ` ${r.persi} modifiche del telefono non ancora inviate sono andate perse.` : ""), true);
      else if (manuale) avviso(`Sincronizzato: ${r.ricevute} ricevute, ${r.inviate} inviate.`);
    } catch (e) {
      V.errore = navigator.onLine === false ? "Sei offline." : e instanceof TursoErr ? e.message : "Errore imprevisto: " + e.message;
      if (manuale) avviso(V.errore, true);
    }
    V.sync = ""; disegna();
  }
  const sincroDopo = () => {
    clearTimeout(tDeb); tDeb = setTimeout(() => sincro(false), 1500);
    if (navigator.onLine === false) avviso("Sei offline: salvato su questo telefono, verrà inviato appena c'è connessione.");
  };

  /* ---------- cornice: testa, barra, pulsante + */
  function intestazione() {
    const n = C.daInviare();
    const ultimo = S.ultimoSync ? new Date(S.ultimoSync) : null;
    let st = V.sync ? "Sincronizzo…" : navigator.onLine === false ? "📴 offline" : V.errore ? "⚠ non sincronizzato" : ultimo ? `✓ ${hhmm(ultimo)}` : "";
    if (n) st += (st ? " · " : "") + `${n} da inviare`;
    $("testa").replaceChildren(
      h("h1", {}, { agenda: "Agenda", clienti: "Clienti", altro: "Impostazioni" }[V.vista]),
      h("div", { class: "stato" }, st),
      configurato() ? h("button", { onclick: () => sincro(true), "aria-label": "Sincronizza" }, "⟳") : null);
  }
  function barra() {
    $("barra").replaceChildren(...[["agenda", "📅", "Agenda"], ["clienti", "👤", "Clienti"], ["altro", "⚙", "Impostazioni"]].map(([k, i, t]) =>
      h("button", { class: V.vista === k ? "on" : "", onclick: () => { V.vista = k; disegna(); } }, h("b", {}, i), t)));
    $("piu").hidden = !configurato() || V.vista === "altro";
    $("mic").hidden = $("piu").hidden;
  }

  /* ---------- agenda */
  function appDelGiorno(d) {
    const g = C.fmtData(d);
    return lista("appuntamenti").filter((a) => (a.inizio || "").startsWith(g) && a.stato !== "annullato")
      .sort((x, y) => x.inizio.localeCompare(y.inizio));
  }
  function badgeIncasso(a) {
    if (pers1(a) || salt1(a) || a.stato === "annullato" || (a.inizio || "").slice(0, 10) > C.fmtData(new Date())) return null;
    const st = C.statoIncasso(a);
    if (st.da) return h("div", { class: "inc" }, "€ da incassare" + (st.residuo ? " " + GEVoce.euroC(st.residuo) : ""));
    return h("div", { class: "pag" }, "✓ pagato " + GEVoce.euroC(st.pagato));
  }
  /* il nome dell'operatrice si vede solo se non è quella predefinita (o se ce n'è più d'una e non è stata scelta) */
  function mostraOperatrice(a) {
    let def = ""; try { def = localStorage.getItem("ge_op_def") || ""; } catch (e) { /* niente */ }
    if (def && S.dati.operatrici[def]) return a.operatrice_id !== def;
    return Object.keys(S.dati.operatrici).length > 1;
  }
  /* eseguito: già segnato dal PC oppure fascia oraria finita (il PC lo registra da solo quando è acceso) */
  function finito(a, fine) {
    if (pers1(a) || salt1(a)) return false;              // non lavorativo o saltato: niente eseguito né incasso
    if (a.stato === "eseguito") return true;
    return (a.stato === "attivo" || !a.stato) && !!fine && fine.getTime() <= Date.now();
  }
  function cardApp(a, conGiorno) {
    const i = C.leggiInizio(a.inizio), f = i ? new Date(i.getTime() + (a.durata || 0) * 60000) : null;
    const cli = S.dati.clienti[a.cliente_id], tr = S.dati.trattamenti[a.trattamento_id], op = S.dati.operatrici[a.operatrice_id];
    const e = h("button", { class: "card " + (a.stato || ""), onclick: () => formAppuntamento(a) },
      h("div", { class: "ora" }, i ? hhmm(i) : "?", h("small", {}, f ? hhmm(f) : "")),
      h("div", {}, h("div", { class: "nm" }, (a.serie_id ? "↻ " : "") + C.nomeCliente(a),
        cli && cli.allergie ? h("span", { class: "all" }, "⚠ allergie") : null),
      h("div", { class: "dt" }, h("span", { class: "tt" }, tr ? tr.nome : a.trattamento_libero || ""),
        op && mostraOperatrice(a) ? h("span", {}, " · " + op.nome) : null,
        salt1(a) ? h("span", { class: "sal" }, " ⤼ saltato") : finito(a, f) ? h("span", { class: "esg" }, " ✓ eseguito") : null),
      badgeIncasso(a)));
    e.style.borderLeftColor = salt1(a) ? AZZURRO : pers1(a) ? VIOLA : coloreOp(a.operatrice_id);
    if (salt1(a)) { e.style.background = "#e3f3fc"; e.style.borderColor = AZZURRO; e.style.borderLeftColor = AZZURRO; }
    if (pers1(a)) { const t = e.querySelector(".tt"); if (t) t.style.color = VIOLA; }
    return e;
  }
  /* mini calendario del mese: un tocco su un giorno porta alla vista Giorno */
  function vistaMese() {
    if (!V.mese) V.mese = new Date(V.giorno.getFullYear(), V.giorno.getMonth(), 1);
    const m = V.mese, oggiS = C.fmtData(new Date()), selS = C.fmtData(V.giorno);
    const conta = {}, aperti = {};
    lista("appuntamenti").forEach((a) => {
      if (a.stato === "annullato") return;
      const g = (a.inizio || "").slice(0, 10);
      conta[g] = (conta[g] || 0) + 1;
      if (g <= oggiS && Number(a.saltato) !== 1 && Number(a.personale) !== 1 && C.statoIncasso(a).da) aperti[g] = true;
    });
    const nomiMese = m.toLocaleDateString("it-IT", { month: "long", year: "numeric" });
    const nav = h("div", { class: "giorno" },
      h("button", { onclick: () => { V.mese = new Date(m.getFullYear(), m.getMonth() - 1, 1); disegna(); } }, "‹"),
      h("div", { class: "tit" }, nomiMese),
      h("button", { onclick: () => { V.mese = new Date(m.getFullYear(), m.getMonth() + 1, 1); disegna(); } }, "›"),
      h("button", { onclick: () => { V.mese = new Date(new Date().getFullYear(), new Date().getMonth(), 1); V.giorno = midnight(new Date()); disegna(); } }, "Oggi"));
    const griglia = h("div", { class: "mese" }, ["L", "M", "M", "G", "V", "S", "D"].map((x) => h("div", { class: "gs" }, x)));
    const inizio = lunedi(m), ultimo = new Date(m.getFullYear(), m.getMonth() + 1, 0);
    const righe = Math.ceil(((ultimo - inizio) / 86400000 + 1) / 7);
    for (let k = 0; k < righe * 7; k++) {
      const g = addDays(inizio, k), gs = C.fmtData(g), n = conta[gs] || 0;
      griglia.append(h("button", { class: "cella" + (g.getMonth() !== m.getMonth() ? " fuori" : "") + (gs === oggiS ? " oggi" : "") + (gs === selS ? " sel" : ""),
        "aria-label": titolo(g) + (n ? `, ${n} appuntamenti` : ""), onclick: () => { V.giorno = g; V.modo = "giorno"; disegna(); } },
        h("span", { class: "dn" }, String(g.getDate())), n ? h("span", { class: "nn" }, String(n)) : null, aperti[gs] ? h("span", { class: "pt" }, "") : null));
    }
    return [nav, griglia, h("p", { class: "ruolo" }, "Il numero indica gli appuntamenti del giorno; il punto rosso i giorni con incassi ancora da registrare.")];
  }

  function vistaAgenda() {
    const d = V.giorno, sett = V.modo === "settimana";
    const passo = sett ? 7 : 1;
    const inp = h("input", { type: "date", value: C.fmtData(d), onchange: (ev) => { if (ev.target.value) { const [y, m, g] = ev.target.value.split("-").map(Number); V.giorno = new Date(y, m - 1, g); disegna(); } } });
    const modi = [["giorno", "Giorno"], ["settimana", "Settimana"], ["mese", "Mese"]];
    const sw = h("div", { class: "sw" }, modi.map(([m, t]) => h("button", { class: "btn" + (V.modo === m ? " on" : ""), onclick: () => { V.modo = m; if (m === "mese") V.mese = new Date(V.giorno.getFullYear(), V.giorno.getMonth(), 1); disegna(); } }, t)));
    if (V.modo === "mese") return [sw, vistaMese()];
    const out = [sw,
      h("div", { class: "giorno" }, h("button", { onclick: () => { V.giorno = addDays(d, -passo); disegna(); } }, "‹"), inp,
        h("button", { onclick: () => { V.giorno = addDays(d, passo); disegna(); } }, "›"),
        h("button", { onclick: () => { V.giorno = midnight(new Date()); disegna(); } }, "Oggi")),
    ];
    if (!sett) {
      out.push(h("div", { class: "giorno" }, h("div", { class: "tit" }, titolo(d))));
      const l = appDelGiorno(d);
      out.push(l.length ? l.map((a) => cardApp(a)) : h("div", { class: "vuoto" }, "Nessun appuntamento"));
    } else {
      const l0 = lunedi(d), box = h("div", { class: "sett" });
      for (let k = 0; k < 7; k++) {
        const g = addDays(l0, k), l = appDelGiorno(g);
        box.append(h("h3", {}, h("span", { onclick: () => { V.giorno = g; V.modo = "giorno"; disegna(); } }, titolo(g)), h("span", {}, l.length ? String(l.length) : "")),
          ...(l.length ? l.map((a) => cardApp(a)) : [h("div", { class: "ruolo" }, "—")]));
      }
      out.push(box);
    }
    return out;
  }

  /* ---------- "+": linea del tempo come sul PC. Un tocco su giorno e ora apre il modulo già compilato. */
  function apriTimeline(pre) {
    pre = pre || {};
    let g = midnight(V.giorno);
    const PX = 80;                                        // pixel per ora (più alto = più spazio tra gli orari)
    const cont = h("div", {});
    const foglio = apriFoglio("Scegli giorno e ora", cont);
    const vaiForm = (extra) => { chiudiFoglio(); setTimeout(() => formAppuntamento(null, Object.assign({}, pre, { data: C.fmtData(g) }, extra)), 80); };
    function disegnaTl() {
      let ops = lista("operatrici").sort((x, y) => (x.nome || "").localeCompare(y.nome || "", "it"));
      let fissa = null;                                   // operatrice predefinita: se c'è, è l'unica colonna
      try { fissa = ops.find((o) => o.uid === localStorage.getItem("ge_op_def")) || null; } catch (e) { /* niente */ }
      if (fissa) ops = [fissa];
      const apps = appDelGiorno(g).filter((a) => !fissa || a.operatrice_id === fissa.uid || !S.dati.operatrici[a.operatrice_id]);
      let ini = 8 * 60, fin = 20 * 60;
      apps.forEach((a) => { const i = C.leggiInizio(a.inizio); if (!i) return; const m = i.getHours() * 60 + i.getMinutes();
        ini = Math.min(ini, Math.floor(m / 60) * 60); fin = Math.max(fin, Math.ceil((m + (a.durata || 0)) / 60) * 60); });
      fin = Math.min(Math.max(fin, ini + 60), 24 * 60);
      const alt = ((fin - ini) * PX) / 60;
      const colonne = ops.length ? ops : [{ uid: "", nome: "" }];
      const inp = h("input", { type: "date", value: C.fmtData(g), onchange: (ev) => { if (ev.target.value) { const [y, m, d] = ev.target.value.split("-").map(Number); g = new Date(y, m - 1, d); disegnaTl(); } } });
      const testa = h("div", { class: "tl-testa" }, h("div", { class: "tl-ore-v" }), colonne.map((o) => h("div", { class: "tl-nome" }, o.nome)));
      const ore = h("div", { class: "tl-ore", "aria-label": "Orari: tocca per aggiungere un appuntamento" });
      ore.style.height = alt + "px";
      const minutoDa = (el, ev) => ini + Math.floor((((ev.clientY - el.getBoundingClientRect().top) * 60) / PX) / 15) * 15;
      const oraDa = (min) => pad(Math.floor(min / 60)) + ":" + pad(min % 60);
      ore.addEventListener("click", (ev) => vaiForm({ ora: oraDa(minutoDa(ore, ev)), op: ops.length === 1 ? ops[0].uid : undefined }));
      for (let m = ini; m < fin; m += 60) { const e = h("div", { class: "tl-ora" }, pad(m / 60) + ":00"); e.style.top = ((m - ini) * PX) / 60 + "px"; ore.append(e); }
      const cols = h("div", { class: "tl-cols" });
      let rif = null;
      const adesso = new Date(), mAdesso = adesso.getHours() * 60 + adesso.getMinutes(), eOggi = C.fmtData(adesso) === C.fmtData(g);
      colonne.forEach((o, idx) => {
        const col = h("div", { class: "tl-col", "aria-label": "Colonna " + (o.nome || "agenda") });
        col.style.height = alt + "px";
        col.style.backgroundSize = "100% " + PX / 2 + "px";
        col.addEventListener("click", (ev) => {
          if (ev.target !== col) return;                  // un appuntamento esistente si apre solo toccando proprio lui
          vaiForm({ ora: oraDa(minutoDa(col, ev)), op: o.uid || undefined });
        });
        // appuntamenti che si sovrappongono: affiancati; a destra resta una striscia libera per aggiungerne un altro
        const mie = apps.filter((a) => (S.dati.operatrici[a.operatrice_id] ? a.operatrice_id === o.uid : idx === 0))
          .map((a) => { const i = C.leggiInizio(a.inizio); if (!i) return null; const m = i.getHours() * 60 + i.getMinutes(); return { a, i, m, f: m + Math.max(a.durata || 30, 20) }; })
          .filter(Boolean).sort((x, y) => x.m - y.m || x.f - y.f);
        const corsie = []; let gruppoFine = -1, gruppo = [];
        const chiudiGruppo = () => { const n = Math.max(1, ...gruppo.map((e) => e.c + 1)); gruppo.forEach((e) => { e.n = n; }); gruppo = []; corsie.length = 0; };
        mie.forEach((e) => {
          if (gruppo.length && e.m >= gruppoFine) chiudiGruppo();
          let c = 0; while (corsie[c] !== undefined && corsie[c] > e.m) c++;
          corsie[c] = e.f; e.c = c; gruppo.push(e); gruppoFine = Math.max(gruppo.length > 1 ? gruppoFine : -1, e.f);
        });
        chiudiGruppo();
        const striscia = colonne.length === 1 ? 52 : 0;
        mie.forEach(({ a, i, m, c, n }) => {
          const b = h("button", { class: "tl-blk", onclick: (ev) => { ev.stopPropagation(); chiudiFoglio(); setTimeout(() => formAppuntamento(a), 80); } },
            h("b", {}, hhmm(i)), " " + C.nomeCliente(a));
          b.style.top = ((m - ini) * PX) / 60 + "px"; b.style.height = Math.max(((a.durata || 30) * PX) / 60, 24) + "px";
          b.style.left = `calc((100% - ${striscia + 4}px) * ${c / n} + 2px)`;
          b.style.width = `calc((100% - ${striscia + 4}px) / ${n} - 2px)`;
          b.style.right = "auto";
          b.style.borderLeftColor = salt1(a) ? AZZURRO : pers1(a) ? VIOLA : coloreOp(a.operatrice_id);
          if (pers1(a)) b.style.background = "#f1e1f8";
          if (salt1(a)) { b.style.background = "#e3f3fc"; b.style.borderColor = AZZURRO; }
          col.append(b);
          if (!rif) { rif = b; }
        });
        if (eOggi && mAdesso >= ini && mAdesso <= fin) { const l = h("div", { class: "tl-adesso" }); l.style.top = ((mAdesso - ini) * PX) / 60 + "px"; col.append(l); if (idx === 0) rif = l; }
        cols.append(col);
      });
      cont.replaceChildren(
        h("div", { class: "giorno" }, h("button", { onclick: () => { g = addDays(g, -1); disegnaTl(); } }, "‹"), inp,
          h("button", { onclick: () => { g = addDays(g, 1); disegnaTl(); } }, "›"), h("button", { onclick: () => { g = midnight(new Date()); disegnaTl(); } }, "Oggi")),
        h("div", { class: "giorno" }, h("div", { class: "tit" }, titolo(g))),
        h("button", { class: "btn pri larga", onclick: () => vaiForm({}) }, "Continua senza scegliere l'orario"),
        h("p", { class: "ruolo" }, (fissa ? `Operatrice: ${fissa.nome} (si cambia in Impostazioni). ` : "")
          + "Tocca uno spazio libero, oppure l'ora a sinistra o la striscia libera a destra: il modulo si apre già con giorno e ora, anche accanto a un appuntamento già presente."),
        h("div", { class: "tl-scroll" }, testa, h("div", { class: "tl-corpo" }, ore, cols)));
      if (rif) setTimeout(() => { try { rif.scrollIntoView({ block: "center" }); } catch (e) { /* niente */ } }, 30);
    }
    disegnaTl();
  }

  /* ---------- clienti */
  function vistaClienti() {
    const t = V.cerca.trim().toLowerCase();
    const cerca = h("input", { type: "search", placeholder: "Cerca per nome o telefono", value: V.cerca, autocomplete: "off",
      oninput: (ev) => { V.cerca = ev.target.value; const p = ev.target.selectionStart; disegnaLista(); } });
    const box = h("div", { id: "listacli" });
    function disegnaLista() {
      const q = V.cerca.trim().toLowerCase();
      const l = lista("clienti").filter((c) => !q || (nomeC(c) + " " + (c.nome || "") + " " + (c.telefono || "")).toLowerCase().includes(q))
        .sort((a, b) => nomeC(a).localeCompare(nomeC(b), "it")).slice(0, 80);
      box.replaceChildren(...(l.length ? l.map((c) => h("button", { class: "card", onclick: () => schedaCliente(c) },
        h("div", {}, h("div", { class: "nm" }, nomeC(c), c.allergie ? h("span", { class: "all" }, "⚠ " + c.allergie) : null),
          h("div", { class: "dt" }, c.telefono || "")))) : [h("div", { class: "vuoto" }, "Nessuna cliente")]));
    }
    disegnaLista();
    return [cerca, h("div", { style: null }, ""), box, h("button", { class: "btn", onclick: () => formCliente(null) }, "+ Nuova cliente")];
  }

  /* ---------- fogli (schermate a tutto schermo) */
  const fogli = [];
  function apriFoglio(titolo2, contenuto) {
    const el = h("div", { class: "foglio" }, h("div", { class: "top" }, h("button", { class: "btn", onclick: chiudiFoglio }, "‹"), h("h2", {}, titolo2)), contenuto);
    document.body.append(el); fogli.push(el); history.pushState({ f: fogli.length }, "");
    return el;
  }
  function chiudiFoglio() { if (fogli.length) history.back(); }
  addEventListener("popstate", () => { const el = fogli.pop(); if (el) el.remove(); disegna(); });

  function banner(c) { return c && c.allergie ? h("div", { class: "avv" }, "⚠ Allergie: " + c.allergie) : null; }

  function schedaCliente(c) {
    const apps = lista("appuntamenti").filter((a) => a.cliente_id === c.uid && a.stato !== "annullato").sort((x, y) => y.inizio.localeCompare(x.inizio)).slice(0, 20);
    apriFoglio(nomeC(c), h("div", {},
      banner(c),
      c.telefono ? h("p", {}, "📞 ", h("a", { class: "tel", href: "tel:" + c.telefono.replace(/[^\d+]/g, "") }, c.telefono)) : null,
      c.email ? h("p", { class: "ruolo" }, c.email) : null,
      c.nascita ? h("p", { class: "ruolo" }, "Nata il " + c.nascita) : null,
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: () => { chiudiFoglio(); setTimeout(() => apriTimeline({ cliente: c.uid }), 80); } }, "Nuovo appuntamento"),
        h("button", { class: "btn", onclick: () => { chiudiFoglio(); setTimeout(() => formCliente(c), 50); } }, "Modifica")),
      h("h3", {}, "Ultimi appuntamenti"),
      apps.length ? apps.map((a) => { const i = C.leggiInizio(a.inizio); const tr = S.dati.trattamenti[a.trattamento_id];
        return h("button", { class: "card", onclick: () => formAppuntamento(a) }, h("div", { class: "ora" }, i ? i.toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "", h("small", {}, i ? hhmm(i) : "")),
          h("div", { class: "dt" }, tr ? tr.nome : a.trattamento_libero || "")); }) : h("div", { class: "vuoto" }, "Nessuno")));
  }

  function formCliente(c, dopo) {
    const f = {
      cognome: h("input", { value: c ? c.cognome || "" : "", autocomplete: "off" }), nome: h("input", { value: c ? c.nome || "" : "", autocomplete: "off" }),
      telefono: h("input", { type: "tel", value: c ? c.telefono || "" : "" }), allergie: h("textarea", { rows: 3 }, c ? c.allergie || "" : ""),
    };
    const salva = async () => {
      if (!f.cognome.value.trim() && !f.nome.value.trim()) { avviso("Scrivi almeno il nome o il cognome.", true); return; }
      const r = c ? Object.assign({}, c) : { uid: C.nuovoUid(), email: null, nascita: null, indirizzo: null, provenienza: null };
      r.cognome = f.cognome.value.trim(); r.nome = f.nome.value.trim(); r.telefono = f.telefono.value.trim() || null; r.allergie = f.allergie.value.trim() || null;
      await C.salvaRiga("clienti", r);
      chiudiFoglio(); if (dopo) dopo(r); sincroDopo();
    };
    apriFoglio(c ? "Modifica cliente" : "Nuova cliente", h("div", {},
      h("label", {}, "Cognome"), f.cognome, h("label", {}, "Nome"), f.nome, h("label", {}, "Telefono"), f.telefono,
      h("label", {}, "Allergie / controindicazioni"), f.allergie,
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: salva }, "Salva"))));
  }

  /* ---------- appuntamento: nuovo / modifica / sposta */
  function formAppuntamento(a, pre) {
    pre = pre || {};
    const nuovo = !a;
    let cid = a ? a.cliente_id : pre.cliente || null;
    const inizio0 = a ? C.leggiInizio(a.inizio) : null;
    const trAttivi = lista("trattamenti").filter((t) => t.attivo !== 0 || (a && a.trattamento_id === t.uid)).sort((x, y) => (x.nome || "").localeCompare(y.nome || "", "it"));
    const ops = lista("operatrici").sort((x, y) => (x.nome || "").localeCompare(y.nome || "", "it"));
    const nomeIniz = cid && S.dati.clienti[cid] ? nomeC(S.dati.clienti[cid]) : a ? a.cliente_libero || "" : "";
    const selOp = h("select", {}, h("option", { value: "" }, "— scegli —"), ops.map((o) => h("option", { value: o.uid }, o.nome)));
    const selTr = h("select", {}, h("option", { value: "" }, "— scegli —"), trAttivi.map((t) => h("option", { value: t.uid }, t.nome + (t.durata ? ` (${t.durata} min)` : ""))), h("option", { value: "__altro" }, "Altro (scrivi)"));
    const trLib = h("input", { placeholder: "Nome del trattamento", value: a ? a.trattamento_libero || "" : "" });
    const cli = h("input", { placeholder: "Cerca o scrivi il nome della cliente", value: nomeIniz, autocomplete: "off" });
    const sugg = h("div", {}), alle = h("div", {});
    const data = h("input", { type: "date", value: inizio0 ? C.fmtData(inizio0) : pre.data || C.fmtData(V.giorno) });
    const ora = h("input", { type: "time", step: "300", value: inizio0 ? hhmm(inizio0) : pre.ora || "09:00" });
    const dur = h("input", { type: "number", inputmode: "numeric", min: "5", max: "600", step: "5", value: a ? a.durata || "" : "" });
    const prz = h("input", { inputmode: "decimal", placeholder: "come da listino", value: a && a.prezzo != null ? String(a.prezzo).replace(".", ",") : "" });
    const pers = h("input", { type: "checkbox" });
    pers.checked = !!(a && pers1(a));
    if (a) { selOp.value = a.operatrice_id || ""; selTr.value = a.trattamento_id || (a.trattamento_libero ? "__altro" : ""); }
    else { try { selOp.value = localStorage.getItem("ge_op_def") || localStorage.getItem("ge_ultima_op") || ""; } catch (e) { /* niente */ } if (!selOp.value) { try { selOp.value = localStorage.getItem("ge_ultima_op") || ""; } catch (e) { /* niente */ } } if (ops.length === 1) selOp.value = ops[0].uid; if (pre.op) selOp.value = pre.op; }
    const mostraAll = () => alle.replaceChildren(...[banner(S.dati.clienti[cid])].filter(Boolean));
    const mostraTr = () => { trLib.hidden = selTr.value !== "__altro"; };
    selTr.addEventListener("change", () => { mostraTr(); const t = S.dati.trattamenti[selTr.value]; if (t && t.durata) dur.value = t.durata; });
    cli.addEventListener("input", () => {
      cid = null; mostraAll();
      const q = cli.value.trim().toLowerCase();
      const l = q.length < 1 ? [] : lista("clienti").filter((c) => (nomeC(c) + " " + (c.nome || "") + " " + (c.telefono || "")).toLowerCase().includes(q)).sort((x, y) => nomeC(x).localeCompare(nomeC(y), "it")).slice(0, 6);
      sugg.replaceChildren(...(l.length ? [h("div", { class: "sugg" }, l.map((c) => h("button", { type: "button", onclick: () => { cid = c.uid; cli.value = nomeC(c); sugg.replaceChildren(); mostraAll(); } }, nomeC(c) + (c.telefono ? "  ·  " + c.telefono : "") + (c.allergie ? "  ⚠" : ""))))] : []));
    });
    mostraAll(); mostraTr();
    const salva = async () => {
      const [y, m, g] = (data.value || "").split("-").map(Number), [hh, mm] = (ora.value || "").split(":").map(Number);
      if (!y || isNaN(hh)) { avviso("Scegli data e ora.", true); return; }
      const inizio = new Date(y, m - 1, g, hh, mm), d = parseInt(dur.value, 10);
      if (!selOp.value) { avviso("Scegli l'operatrice.", true); return; }
      if (!(d >= 5 && d <= 600)) { avviso("Durata non valida (5–600 minuti).", true); return; }
      if (!cid && !cli.value.trim()) { avviso("Scegli la cliente o scrivi un nome.", true); return; }
      if (!selTr.value && !pers.checked) { avviso("Scegli il trattamento.", true); return; }
      if (selTr.value === "__altro" && !trLib.value.trim()) { avviso("Scrivi il nome del trattamento.", true); return; }
      let prezzo = null;
      if (prz.value.trim()) {
        const t = prz.value.trim().replace(",", ".");
        if (!/^\d+(\.\d{1,2})?$/.test(t)) { avviso("Prezzo non valido.", true); return; }
        prezzo = parseFloat(t);
      }
      const libero = cid ? null : cli.value.trim();
      const msg = C.conflitti(selOp.value, C.chiaveCliente(cid, libero), inizio, d, a ? a.uid : null);
      if (msg.length && !confirm(msg.join("\n") + "\n\nSalvare comunque?")) return;
      const r = a ? Object.assign({}, a) : { uid: C.nuovoUid(), stato: "attivo", serie_id: null };
      Object.assign(r, { cliente_id: cid, cliente_libero: libero, operatrice_id: selOp.value, inizio: C.fmtInizio(inizio), durata: d, prezzo,
        trattamento_id: selTr.value === "__altro" ? null : (selTr.value || null), trattamento_libero: selTr.value === "__altro" ? trLib.value.trim() : null, personale: pers.checked ? 1 : 0 });
      await C.salvaRiga("appuntamenti", r);
      try { localStorage.setItem("ge_ultima_op", selOp.value); } catch (e) { /* niente */ }
      V.giorno = midnight(inizio);
      chiudiFoglio(); sincroDopo();
    };
    const annulla = async () => {
      if (!confirm("Annullare questo appuntamento?" + (a.serie_id ? "\n(Solo questo: la serie ripetuta resta com'è.)" : ""))) return;
      const r = Object.assign({}, a, { stato: "annullato" });
      await C.salvaRiga("appuntamenti", r); chiudiFoglio(); sincroDopo();
    };
    const salta = async () => {
      const r = Object.assign({}, a, { saltato: salt1(a) ? 0 : 1 });
      await C.salvaRiga("appuntamenti", r); chiudiFoglio(); sincroDopo();
    };
    apriFoglio(nuovo ? "Nuovo appuntamento" : "Appuntamento", h("div", {},
      a && a.serie_id ? h("div", { class: "nota" }, "↻ Fa parte di una serie ripetuta. Le modifiche dal telefono valgono solo per questo appuntamento (per cambiare tutta la serie usa il gestionale sul PC).") : null,
      h("div", { class: "riga-pers" }, h("label", {}, "Cliente"), h("label", { class: "pers" }, h("span", {}, "Non lavorativo "), pers)), cli, sugg, alle,
      h("label", {}, "Trattamento"), selTr, trLib,
      h("label", {}, "Operatrice"), selOp,
      h("div", { class: "riga2" }, h("div", {}, h("label", {}, "Data"), data), h("div", {}, h("label", {}, "Ora"), ora)),
      h("div", { class: "riga2" }, h("div", {}, h("label", {}, "Durata (min)"), dur), h("div", {}, h("label", {}, "Prezzo (€)"), prz)),
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: salva }, nuovo ? "Salva" : "Salva / sposta")),
      nuovo ? null : h("div", { class: "azioni" }, h("button", { class: "btn", onclick: () => formIncasso(a) }, "€ Incassa")),
      h("div", { class: "azioni" }, h("button", { class: "btn", type: "button", onclick: () => formCliente(null, (nc) => { cid = nc.uid; cli.value = nomeC(nc); sugg.replaceChildren(); mostraAll(); }) }, "+ Nuova cliente"),
        nuovo ? null : h("button", { class: "btn ko", onclick: annulla }, "Annulla appuntamento")),
      nuovo ? null : h("div", { class: "azioni" }, h("button", { class: "btn salt", onclick: salta }, salt1(a) ? "Togli «saltato»" : "⤼ Segna come saltato"))));
  }


  /* ---------- incassi */
  const METODI = { contanti: "Contanti", carta: "Carta", bonifico: "Bonifico" };
  const euroC = GEVoce.euroC;
  function selettoreMetodo(iniziale) {
    let cur = iniziale || null;
    const bs = Object.entries(METODI).map(([k, t]) => h("button", { type: "button", class: "btn" + (k === cur ? " on" : ""), onclick: () => { cur = k; bs.forEach((b, i) => b.classList.toggle("on", Object.keys(METODI)[i] === k)); } }, t));
    return { el: h("div", { class: "sw" }, bs), get: () => cur };
  }
  function leggiEuro(t) {
    t = (t || "").trim().replace("€", "").replace(/\s/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", "."); else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    const c = Math.round(parseFloat(t) * 100);
    return c > 0 && c <= 100000000 ? c : null;
  }
  async function conferma(a, cent, metodo) {
    const st = C.statoIncasso(a);
    if (st.residuo !== null && cent > st.residuo && !confirm(st.residuo === 0 ? `Questo appuntamento risulta GIÀ PAGATO per intero (${euroC(st.pagato)}). Registrare un altro incasso di ${euroC(cent)}?` : `${euroC(cent)} supera quanto resta da pagare (${euroC(st.residuo)}). Registrare comunque?`)) return false;
    if (cent > 50000 && !confirm(`Importo elevato: ${euroC(cent)}. Registrare?`)) return false;
    try { await C.registraPagamento(a, cent, metodo); } catch (e) { avviso(e.message || "Registrazione non riuscita.", true); return false; }
    sincroDopo();
    avviso(`Registrato ${euroC(cent)} – ${C.nomeCliente(a)}`);
    return true;
  }
  function formIncasso(a) {
    const st = C.statoIncasso(a), tr = S.dati.trattamenti[a.trattamento_id];
    const prop = st.residuo ? st.residuo : st.prezzo || 0;
    const imp = h("input", { inputmode: "decimal", value: prop ? `${Math.floor(prop / 100)},${String(prop % 100).padStart(2, "0")}` : "" });
    const met = selettoreMetodo(null);
    apriFoglio("Incasso", h("div", {},
      h("div", { class: "nota" }, `${C.nomeCliente(a)} – ${tr ? tr.nome : a.trattamento_libero || "trattamento"}`,
        h("br"), st.prezzo !== null ? `Prezzo ${euroC(st.prezzo)} · già pagato ${euroC(st.pagato)} · da pagare ${euroC(st.residuo)}` : `Prezzo non indicato · già pagato ${euroC(st.pagato)}`),
      h("label", {}, "Importo (€)"), imp, h("label", {}, "Metodo"), met.el,
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: async () => {
        const cent = leggiEuro(imp.value);
        if (!cent) { avviso("Importo non valido (es. 35,50).", true); return; }
        if (!met.get()) { avviso("Scegli il metodo di pagamento.", true); return; }
        if (await conferma(a, cent, met.get())) { chiudiFoglio(); }
      } }, "Registra incasso"))));
  }

  function leggiGemini() { try { return JSON.parse(localStorage.getItem("ge_gemini")) || {}; } catch (e) { return {}; } }
  function incassoVocale() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (V.vista !== "agenda") { V.vista = "agenda"; disegna(); }          // sotto il foglio c'è la giornata, da consultare mentre si parla
    const testo = h("textarea", { rows: 3, placeholder: "Es. «Lucia ha pagato 50 euro in contanti, Anna 35 euro con la carta»" });
    const stato = h("div", {}), elenco = h("div", {}), riepilogo = h("div", {}), totale = h("p", { class: "ruolo" });
    const fatti = [];
    let righe = [];
    const trova = () => righe.map((r) => ({ r, a: S.dati.appuntamenti[r.sel.value], cent: leggiEuro(r.imp.value), met: r.met.get() }));
    function aggiornaTotale() {
      const t = trova().reduce((n, x) => n + (x.cent || 0), 0);
      totale.textContent = righe.length ? `${righe.length} incass${righe.length === 1 ? "o" : "i"} · totale ${euroC(t)}` : "";
    }
    function creaRiga(r, cand) {
      const ordine = r.migliori.concat(cand.filter((c) => !r.migliori.includes(c)));
      const sel = h("select", {}, h("option", { value: "" }, "— scegli l'appuntamento —"),
        ordine.map((c) => { const i = C.leggiInizio(c.inizio); const st = C.statoIncasso(c);
          return h("option", { value: c.uid }, `${c.cliente} (${c.giorniFa === 0 ? "oggi" : pad(i.getDate()) + "/" + pad(i.getMonth() + 1)} ${hhmm(i)}${st.residuo ? ", da pagare " + euroC(st.residuo) : ""})`); }));
      if (r.scelto) sel.value = r.scelto.uid;
      const imp = h("input", { inputmode: "decimal", value: r.cent ? `${Math.floor(r.cent / 100)},${String(r.cent % 100).padStart(2, "0")}` : "" });
      const met = selettoreMetodo(r.metodo);
      const msg = r.avvisi.slice();
      if (!r.scelto && !r.avvisi.some((x) => x.includes("Stessa"))) msg.push(r.migliori.length ? "Più clienti con quel nome: scegli." : "Cliente non riconosciuta: scegli.");
      if (!r.metodo) msg.push("Metodo non detto: sceglilo.");
      imp.addEventListener("input", aggiornaTotale);
      const riga = { r, sel, imp, met };
      riga.el = h("div", { class: "riga-inc" },
        h("div", { class: "tt" }, h("span", {}, "« " + r.frase + " »"), h("button", { class: "btn ko", type: "button", "aria-label": "Togli", onclick: () => { righe = righe.filter((x) => x !== riga); disegnaElenco(); } }, "✕")),
        sel, h("div", { class: "riga2" }, h("div", {}, h("label", {}, "Importo (€)"), imp), h("div", {}, h("label", {}, "Metodo"), met.el)),
        msg.length ? h("div", { class: "avv" }, msg.join(" ")) : null,
        h("p", { class: "ruolo" }, r.usatoGemini ? "Letto anche da Gemini. Inviato (ridotto): " + r.ridotto : "Interpretato solo sul telefono."));
      return riga;
    }
    function disegnaElenco() {
      aggiornaTotale();
      elenco.replaceChildren(...righe.map((x) => x.el),
        righe.length ? h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: registraTutti }, "Registra tutti")) : null);
    }
    async function interpreta() {
      const frase = testo.value.trim();
      if (!frase) { avviso("Detta o scrivi una frase.", true); return; }
      stato.replaceChildren(h("div", { class: "nota" }, "Interpreto…"));
      const cand = C.candidatiIncasso(V.giorno);
      const rs = await GEVoce.interpretaMultipla(frase, leggiGemini(), cand);
      righe = rs.map((r) => creaRiga(r, cand));
      stato.replaceChildren(righe.length ? h("div", { class: "nota" }, `Ho trovato ${righe.length} incass${righe.length === 1 ? "o" : "i"}. Controlla l'elenco, correggi se serve e premi «Registra tutti».`) : h("div", { class: "avv" }, "Non ho trovato nessun incasso nella frase."));
      disegnaElenco();
    }
    async function registraTutti() {
      const l = trova();
      for (const x of l) {
        const nome = x.a ? C.nomeCliente(x.a) : "una riga";
        if (!x.a) { avviso("Scegli l'appuntamento in ogni riga.", true); return; }
        if (!x.cent) { avviso(`Importo non valido per ${nome} (es. 35,50).`, true); return; }
        if (!x.met) { avviso(`Scegli il metodo per ${nome}.`, true); return; }
      }
      if (new Set(l.map((x) => x.a.uid)).size < l.length) { avviso("La stessa cliente compare due volte: togli una riga.", true); return; }
      const righeTesto = l.map((x) => `• ${C.nomeCliente(x.a)} – ${euroC(x.cent)} (${METODI[x.met]})`);
      const avvisi = [];
      l.forEach((x) => { const st = C.statoIncasso(x.a);
        if (st.residuo !== null && x.cent > st.residuo) avvisi.push(`${C.nomeCliente(x.a)}: ${euroC(x.cent)} supera quanto resta da pagare (${euroC(st.residuo)}).`);
        if (x.cent > 50000) avvisi.push(`${C.nomeCliente(x.a)}: importo elevato.`); });
      const tot = l.reduce((n, x) => n + x.cent, 0);
      if (!confirm(`Registrare ${l.length} incass${l.length === 1 ? "o" : "i"} per ${euroC(tot)}?\n\n${righeTesto.join("\n")}${avvisi.length ? "\n\nAttenzione:\n" + avvisi.join("\n") : ""}`)) return;
      for (const x of l) { try { await C.registraPagamento(x.a, x.cent, x.met); } catch (e) { avviso(`${C.nomeCliente(x.a)}: ${e.message}`, true); continue; } fatti.push(`✓ ${C.nomeCliente(x.a)} – ${euroC(x.cent)} (${METODI[x.met]})`); }
      sincroDopo();
      riepilogo.replaceChildren(h("div", { class: "nota" }, h("b", {}, "Registrati ora:"), ...fatti.flatMap((t) => [h("br"), t])));
      testo.value = ""; righe = []; stato.replaceChildren(); disegnaElenco(); disegna();
      avviso(`Registrat${l.length === 1 ? "o" : "i"} ${l.length} incass${l.length === 1 ? "o" : "i"}.`);
    }
    let rec = null, foglio = null;
    const mic = h("button", { class: "btn", type: "button", onclick: () => {
      if (!SR) { avviso("Il riconoscimento vocale non è disponibile in questo browser: usa il microfono della tastiera.", true); return; }
      if (rec) return;
      let finale = "";
      const msg = h("span", {}, "Parla ora…");
      const stop = h("button", { class: "btn pri", type: "button", onclick: () => { try { rec.stop(); } catch (e) { /* già fermo */ } } }, "Fatto");
      const pillola = h("div", { class: "ascolto" }, h("span", {}, "🎤"), msg, stop);
      document.body.append(pillola);
      foglio.classList.add("giu");                                         // resta solo la pillola: si vede e si scorre la giornata
      rec = new SR(); rec.lang = "it-IT"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let provv = "";
        for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) finale += " " + t; else provv += t; }
        msg.textContent = (finale + " " + provv).trim() || "Parla ora…";
      };
      rec.onerror = (e) => avviso(e.error === "not-allowed" ? "Permesso microfono negato." : e.error === "no-speech" ? "Non ho sentito nulla: riprova." : "Non ho sentito bene: riprova o scrivi.", true);
      rec.onend = () => {
        pillola.remove(); rec = null;
        if (!document.body.contains(foglio)) return;
        foglio.classList.remove("giu");
        if (finale.trim()) { testo.value = (testo.value + " " + finale).trim(); interpreta(); }
      };
      try { rec.start(); } catch (e) { pillola.remove(); foglio.classList.remove("giu"); rec = null; }
    } }, "🎤 Detta");
    foglio = apriFoglio("Incasso vocale", h("div", {},
      h("div", { class: "nota" }, "Premi «Detta» e di' ad esempio: «Lucia ha pagato 50 euro in contanti, Anna 35 euro con la carta». Mentre parli resta solo il microfono, così puoi guardare la giornata. Per ogni cliente di' prima il nome, poi l'importo e il metodo."),
      h("p", { class: "ruolo" }, "Giornata: " + titolo(V.giorno) + " (si può cambiare con le frecce dell'agenda)"),
      h("label", {}, "Frase"), testo,
      h("div", { class: "azioni" }, mic, h("button", { class: "btn pri", onclick: interpreta }, "Interpreta")),
      riepilogo, stato, elenco, totale));
  }

  /* ---------- modifiche rimaste solo sul telefono (offline o server non raggiungibile) */
  function bannerOffline() {
    const n = C.daInviare();
    if (!configurato() || !n || !(navigator.onLine === false || V.errore)) return null;
    return h("div", { class: "avv" }, `${navigator.onLine === false ? "Sei offline" : "Turso non raggiungibile"}: ${n} ${n === 1 ? "modifica è" : "modifiche sono"} solo su questo telefono. Riapri l'app appena hai connessione: le invia da sola. Nel frattempo non cancellare i dati dell'app.`);
  }

  /* ---------- promemoria backup dal PC (non bloccante: una barra in cima all'agenda) */
  const giorniBackup = () => { try { const v = localStorage.getItem("ge_bk_giorni"); return v === null ? 7 : parseInt(v, 10) || 0; } catch (e) { return 7; } };
  function bannerBackup() {
    const g = giorniBackup();
    if (!configurato() || g <= 0) return null;
    let rif = C.S.backupPc, sn = 0;
    try {
      if (!rif) { rif = parseInt(localStorage.getItem("ge_bk_visto") || "0", 10); if (!rif) { rif = Date.now(); localStorage.setItem("ge_bk_visto", String(rif)); } }
      sn = parseInt(localStorage.getItem("ge_bk_snooze") || "0", 10);
    } catch (e) { return null; }
    const gg = Math.floor((Date.now() - rif) / 864e5);
    if (gg < g || Date.now() < sn) return null;
    const testo = C.S.backupPc ? `Da ${gg} giorni il PC non fa un backup.` : `Il PC non ha ancora segnalato un backup (da ${gg} giorni).`;
    return h("div", { class: "nota bk" }, h("span", {}, `${testo} Accendi il PC e apri il programma: salva una copia dei dati.`),
      h("button", { class: "btn", onclick: () => { try { localStorage.setItem("ge_bk_snooze", String(Date.now() + 864e5)); } catch (e) { /* niente */ } disegna(); } }, "Domani"));
  }

  /* ---------- impostazioni */
  function vistaImpostazioni() {
    const url = h("input", { placeholder: "libsql://nome-database.turso.io", value: S.cfg.url || "", autocapitalize: "off", autocomplete: "off", spellcheck: "false" });
    const tok = h("input", { type: "password", placeholder: S.cfg.token ? "•••••••• (già salvato)" : "Incolla qui il token", autocomplete: "off" });
    const connetti = async () => {
      const nuovoTok = tok.value.trim() || S.cfg.token;
      if (!url.value.trim() || !nuovoTok) { avviso("Inserisci indirizzo e token.", true); return; }
      S.cfg = { url: url.value.trim(), token: nuovoTok };
      localStorage.setItem(CFG, JSON.stringify(S.cfg));
      navigator.storage && navigator.storage.persist && navigator.storage.persist();
      await sincro(true); if (!V.errore) { V.vista = "agenda"; disegna(); }
    };
    const ultimo = S.ultimoSync ? new Date(S.ultimoSync).toLocaleString("it-IT") : "mai";
    const gm = leggiGemini();
    const gAtt = h("input", { type: "checkbox", style: null }), gKey = h("input", { type: "password", placeholder: gm.chiave ? "•••••••• (già salvata)" : "Chiave API Gemini", autocomplete: "off" });
    const gMod = h("input", { value: gm.modello || "gemini-3.5-flash-lite", autocapitalize: "off", spellcheck: "false" });
    gAtt.checked = !!gm.attivo;
    const confG = () => ({ attivo: gAtt.checked, chiave: gKey.value.trim() || gm.chiave || "", modello: gMod.value.trim() || "gemini-3.5-flash-lite" });
    const sezioneGemini = h("div", {}, h("h3", {}, "Assistente vocale (Gemini) – facoltativo"),
      h("div", { class: "nota" }, "L'incasso vocale funziona anche senza Gemini. Se lo attivi, a Google arriva solo il testo ridotto (numeri e parole dei pagamenti): nomi, trattamenti e note restano sul telefono. Usa una chiave di un progetto con fatturazione attiva e limita la chiave a questo sito."),
      h("label", {}, h("span", {}, "Usa Gemini come secondo parere "), gAtt), h("label", {}, "Chiave API"), gKey, h("label", {}, "Modello"), gMod,
      h("div", { class: "azioni" }, h("button", { class: "btn", onclick: async () => {
        try { const r = await GEVoce.chiediGemini(confG(), "… ha pagato cinquanta euro in contanti"); avviso(r.cent === 5000 ? "Gemini collegato." : "Risposta inattesa da Gemini.", r.cent !== 5000); }
        catch (e) { avviso(e.message, true); } } }, "Prova"),
        h("button", { class: "btn pri", onclick: () => { const c = confG(); if (c.attivo && !c.chiave) { avviso("Inserisci la chiave oppure togli la spunta.", true); return; }
          localStorage.setItem("ge_gemini", JSON.stringify(c)); avviso("Salvato."); } }, "Salva")));
    const opsImp = lista("operatrici").sort((x, y) => (x.nome || "").localeCompare(y.nome || "", "it"));
    let opDef = ""; try { opDef = localStorage.getItem("ge_op_def") || ""; } catch (e) { /* niente */ }
    const selDef = h("select", {}, h("option", { value: "" }, "Nessuna: ricorda l'ultima usata"), opsImp.map((o) => h("option", { value: o.uid }, o.nome)));
    selDef.value = opsImp.some((o) => o.uid === opDef) ? opDef : "";
    selDef.addEventListener("change", () => { try { selDef.value ? localStorage.setItem("ge_op_def", selDef.value) : localStorage.removeItem("ge_op_def"); } catch (e) { /* niente */ } avviso(selDef.value ? "Operatrice predefinita salvata." : "Userò l'ultima operatrice scelta."); });
    const sezioneOp = h("div", {}, h("h3", {}, "Operatrice predefinita"),
      h("div", { class: "nota" }, "È quella che trovi già scelta quando crei un appuntamento. Nel modulo, e toccando una colonna della linea del tempo, puoi sempre cambiarla."), selDef);
    const selBk = h("select", {}, [["3", "dopo 3 giorni"], ["7", "dopo 7 giorni"], ["14", "dopo 14 giorni"], ["30", "dopo 30 giorni"], ["0", "mai"]].map(([v, t]) => h("option", { value: v }, t)));
    selBk.value = String(giorniBackup()); if (!selBk.value) selBk.value = "7";
    selBk.addEventListener("change", () => { try { localStorage.setItem("ge_bk_giorni", selBk.value); localStorage.removeItem("ge_bk_snooze"); } catch (e) { /* niente */ } avviso("Salvato."); disegna(); });
    const ultBk = C.S.backupPc ? new Date(C.S.backupPc).toLocaleString("it-IT") : "non ancora segnalato";
    const sezioneBk = h("div", {}, h("h3", {}, "Promemoria backup dal PC"),
      h("div", { class: "nota" }, "Questo telefono non fa backup: la copia di sicurezza la fa il PC. Se il PC resta spento troppo a lungo, in cima all'agenda compare un promemoria (si può rimandare a domani)."),
      h("p", { class: "ruolo" }, `Ultimo backup dal PC: ${ultBk}`), h("label", {}, "Avvisami"), selBk);
    return [
      configurato() ? sezioneOp : null,
      configurato() ? sezioneBk : null,
      h("div", { class: "nota" }, "Il token resta salvato solo su questo telefono. Tieni attivo il blocco schermo e non condividere questa schermata."),
      h("label", {}, "Indirizzo del database Turso"), url,
      h("label", {}, "Token di accesso"), tok,
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: connetti }, configurato() ? "Salva e sincronizza" : "Collega")),
      configurato() ? h("div", {}, h("p", { class: "ruolo" }, `Ultima sincronizzazione: ${ultimo}`),
        h("p", { class: "ruolo" }, `Sul telefono: ${lista("clienti").length} clienti, ${lista("appuntamenti").length} appuntamenti, ${C.daInviare()} modifiche da inviare.`),
        V.errore ? h("div", { class: "avv" }, V.errore) : null,
        h("p", { class: "ruolo" }, "Controlla che data e ora del telefono siano impostate in automatico: servono per decidere quale modifica è la più recente."),
        h("div", { class: "azioni" }, h("button", { class: "btn ko", onclick: async () => {
          if (C.daInviare() && !confirm(`Ci sono ${C.daInviare()} modifiche non ancora inviate: andranno perse. Continuare?`)) return;
          if (!confirm("Cancellare token e dati da questo telefono?")) return;
          localStorage.removeItem(CFG); localStorage.removeItem("ge_gemini"); S.cfg = { url: "", token: "" }; await C.dimentica(); V.vista = "altro"; disegna();
        } }, "Esci e cancella i dati dal telefono"))) : null,
      configurato() ? sezioneGemini : null,
    ];
  }

  /* ---------- disegno generale */
  function disegna() {
    if (!configurato()) V.vista = "altro";
    intestazione(); barra();
    const c = V.vista === "agenda" ? [bannerOffline(), bannerBackup(), vistaAgenda()] : V.vista === "clienti" ? vistaClienti() : vistaImpostazioni();
    const corpo = $("corpo");
    if (V.vista === "clienti" && document.activeElement && document.activeElement.type === "search") return;
    corpo.replaceChildren(...[].concat(c).flat(9).filter(Boolean).map((x) => (x.nodeType ? x : document.createTextNode(String(x)))));
  }

  addEventListener("unhandledrejection", (ev) => avviso("Errore: " + ((ev.reason && ev.reason.message) || ev.reason), true));
  addEventListener("error", (ev) => avviso("Errore: " + ev.message, true));

  /* ---------- avvio */
  async function avvia() {
    S.cfg = Object.assign({ url: "", token: "" }, leggiCfg());
    await C.carica();
    $("piu").addEventListener("click", () => apriTimeline({}));
    $("mic").addEventListener("click", incassoVocale);
    disegna();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    sincro(false);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sincro(false); });
    addEventListener("online", () => sincro(false));
    addEventListener("offline", () => disegna());
    setInterval(() => { if (document.visibilityState === "visible") sincro(false); }, 5 * 60 * 1000);
  }
  avvia();
})();
