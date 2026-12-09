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
      V.errore = e instanceof TursoErr ? e.message : "Errore imprevisto: " + e.message;
      if (manuale) avviso(V.errore, true);
    }
    V.sync = ""; disegna();
  }
  const sincroDopo = () => { clearTimeout(tDeb); tDeb = setTimeout(() => sincro(false), 1500); };

  /* ---------- cornice: testa, barra, pulsante + */
  function intestazione() {
    const n = C.daInviare();
    const ultimo = S.ultimoSync ? new Date(S.ultimoSync) : null;
    let st = V.sync ? "Sincronizzo…" : V.errore ? "⚠ non sincronizzato" : ultimo ? `✓ ${hhmm(ultimo)}` : "";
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
    if (a.stato === "annullato" || (a.inizio || "").slice(0, 10) > C.fmtData(new Date())) return null;
    const st = C.statoIncasso(a);
    if (st.da) return h("div", { class: "inc" }, "€ da incassare" + (st.residuo ? " " + GEVoce.euroC(st.residuo) : ""));
    return h("div", { class: "pag" }, "✓ pagato " + GEVoce.euroC(st.pagato));
  }
  function cardApp(a, conGiorno) {
    const i = C.leggiInizio(a.inizio), f = i ? new Date(i.getTime() + (a.durata || 0) * 60000) : null;
    const cli = S.dati.clienti[a.cliente_id], tr = S.dati.trattamenti[a.trattamento_id], op = S.dati.operatrici[a.operatrice_id];
    const e = h("button", { class: "card " + (a.stato || ""), onclick: () => formAppuntamento(a) },
      h("div", { class: "ora" }, i ? hhmm(i) : "?", h("small", {}, f ? hhmm(f) : "")),
      h("div", {}, h("div", { class: "nm" }, (a.serie_id ? "↻ " : "") + C.nomeCliente(a),
        cli && cli.allergie ? h("span", { class: "all" }, "⚠ allergie") : null),
      h("div", { class: "dt" }, [tr ? tr.nome : a.trattamento_libero, op ? op.nome : "", a.stato === "eseguito" ? "✓ eseguito" : ""].filter(Boolean).join(" · ")),
      badgeIncasso(a)));
    e.style.borderLeftColor = coloreOp(a.operatrice_id);
    return e;
  }
  function vistaAgenda() {
    const d = V.giorno, sett = V.modo === "settimana";
    const passo = sett ? 7 : 1;
    const inp = h("input", { type: "date", value: C.fmtData(d), onchange: (ev) => { if (ev.target.value) { const [y, m, g] = ev.target.value.split("-").map(Number); V.giorno = new Date(y, m - 1, g); disegna(); } } });
    const out = [
      h("div", { class: "sw" }, ["giorno", "settimana"].map((m) => h("button", { class: "btn" + (V.modo === m ? " on" : ""), onclick: () => { V.modo = m; disegna(); } }, m === "giorno" ? "Giorno" : "Settimana"))),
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
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: () => { chiudiFoglio(); setTimeout(() => formAppuntamento(null, { cliente: c.uid }), 50); } }, "Nuovo appuntamento"),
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
    const ora = h("input", { type: "time", step: "300", value: inizio0 ? hhmm(inizio0) : "09:00" });
    const dur = h("input", { type: "number", inputmode: "numeric", min: "5", max: "600", step: "5", value: a ? a.durata || "" : "" });
    const prz = h("input", { inputmode: "decimal", placeholder: "come da listino", value: a && a.prezzo != null ? String(a.prezzo).replace(".", ",") : "" });
    if (a) { selOp.value = a.operatrice_id || ""; selTr.value = a.trattamento_id || (a.trattamento_libero ? "__altro" : ""); }
    else { try { selOp.value = localStorage.getItem("ge_ultima_op") || ""; } catch (e) { /* niente */ } if (ops.length === 1) selOp.value = ops[0].uid; }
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
      if (!selTr.value) { avviso("Scegli il trattamento.", true); return; }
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
        trattamento_id: selTr.value === "__altro" ? null : selTr.value, trattamento_libero: selTr.value === "__altro" ? trLib.value.trim() : null });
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
    apriFoglio(nuovo ? "Nuovo appuntamento" : "Appuntamento", h("div", {},
      a && a.serie_id ? h("div", { class: "nota" }, "↻ Fa parte di una serie ripetuta. Le modifiche dal telefono valgono solo per questo appuntamento (per cambiare tutta la serie usa il gestionale sul PC).") : null,
      h("label", {}, "Cliente"), cli, sugg, alle,
      h("label", {}, "Trattamento"), selTr, trLib,
      h("label", {}, "Operatrice"), selOp,
      h("div", { class: "riga2" }, h("div", {}, h("label", {}, "Data"), data), h("div", {}, h("label", {}, "Ora"), ora)),
      h("div", { class: "riga2" }, h("div", {}, h("label", {}, "Durata (min)"), dur), h("div", {}, h("label", {}, "Prezzo (€)"), prz)),
      h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: salva }, nuovo ? "Salva" : "Salva / sposta")),
      nuovo ? null : h("div", { class: "azioni" }, h("button", { class: "btn", onclick: () => formIncasso(a) }, "€ Incassa")),
      h("div", { class: "azioni" }, h("button", { class: "btn", type: "button", onclick: () => formCliente(null, (nc) => { cid = nc.uid; cli.value = nomeC(nc); sugg.replaceChildren(); mostraAll(); }) }, "+ Nuova cliente"),
        nuovo ? null : h("button", { class: "btn ko", onclick: annulla }, "Annulla appuntamento"))));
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
    if (st.residuo !== null && cent > st.residuo && !confirm(`${euroC(cent)} supera quanto resta da pagare (${euroC(st.residuo)}). Registrare comunque?`)) return false;
    if (cent > 50000 && !confirm(`Importo elevato: ${euroC(cent)}. Registrare?`)) return false;
    if (!confirm(`Registrare ${euroC(cent)} (${METODI[metodo]}) per ${C.nomeCliente(a)}?`)) return false;
    await C.registraPagamento(a, cent, metodo);
    sincroDopo();
    avviso("Incasso registrato. Il numero di ricevuta lo assegna il gestionale sul PC.");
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
    const testo = h("textarea", { rows: 3, placeholder: "Es. «Lucia ha pagato cinquanta euro in contanti»" });
    const stato = h("div", {}), area = h("div", {});
    let cand = [], scelta = null, imp = null, met = null;
    async function interpreta() {
      const frase = testo.value.trim();
      if (!frase) { avviso("Detta o scrivi una frase.", true); return; }
      stato.replaceChildren(h("div", { class: "nota" }, "Interpreto…"));
      cand = C.daIncassare(7);
      const r = await GEVoce.interpretaFrase(frase, leggiGemini());
      const migliori = GEVoce.trovaCandidati(frase, cand);
      const ordine = migliori.concat(cand.filter((c) => !migliori.includes(c)));
      const msg = r.avvisi.slice();
      const sel = h("select", {}, h("option", { value: "" }, "— scegli l'appuntamento —"),
        ordine.map((c) => { const i = C.leggiInizio(c.inizio); const st = C.statoIncasso(c);
          return h("option", { value: c.uid }, `${c.cliente} (${c.giorniFa === 0 ? "oggi" : pad(i.getDate()) + "/" + pad(i.getMonth() + 1)} ${hhmm(i)}${st.residuo ? ", da pagare " + euroC(st.residuo) : ""})`); }));
      if (migliori.length === 1) sel.value = migliori[0].uid;
      else msg.push(migliori.length ? "Più clienti con quel nome: scegli l'appuntamento." : "Non so a quale cliente si riferisce: scegli l'appuntamento.");
      imp = h("input", { inputmode: "decimal", value: r.cent ? `${Math.floor(r.cent / 100)},${String(r.cent % 100).padStart(2, "0")}` : "" });
      met = selettoreMetodo(r.metodo);
      if (!r.metodo) msg.push("Metodo di pagamento non detto: sceglilo.");
      scelta = sel;
      stato.replaceChildren(msg.length ? h("div", { class: "avv" }, msg.join(" ")) : h("div", { class: "nota" }, "Controlla i dati e premi «Registra»."));
      area.replaceChildren(h("label", {}, "Appuntamento"), sel, h("label", {}, "Importo (€)"), imp, h("label", {}, "Metodo"), met.el,
        h("p", { class: "ruolo" }, r.usatoGemini ? "Letto anche da Gemini. Testo inviato (ridotto): " + r.ridotto : "Interpretato solo sul telefono: nulla è stato inviato a Gemini."),
        h("div", { class: "azioni" }, h("button", { class: "btn pri", onclick: async () => {
          const a = S.dati.appuntamenti[scelta.value];
          if (!a) { avviso("Scegli l'appuntamento.", true); return; }
          const cent = leggiEuro(imp.value);
          if (!cent) { avviso("Importo non valido (es. 35,50).", true); return; }
          if (!met.get()) { avviso("Scegli il metodo di pagamento.", true); return; }
          if (await conferma(a, cent, met.get())) chiudiFoglio();
        } }, "Registra incasso")));
    }
    let rec = null;
    const mic = h("button", { class: "btn", type: "button", onclick: () => {
      if (!SR) { avviso("Il riconoscimento vocale non è disponibile in questo browser: usa il microfono della tastiera.", true); return; }
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "it-IT"; rec.interimResults = false; rec.maxAlternatives = 1;
      rec.onresult = (e) => { testo.value = (testo.value + " " + e.results[0][0].transcript).trim(); interpreta(); };
      rec.onerror = (e) => { avviso(e.error === "not-allowed" ? "Permesso microfono negato." : "Non ho sentito bene: riprova o scrivi.", true); };
      rec.onend = () => { rec = null; mic.textContent = "🎤 Detta"; };
      mic.textContent = "⏹ Sto ascoltando…"; try { rec.start(); } catch (e) { rec = null; mic.textContent = "🎤 Detta"; }
    } }, "🎤 Detta");
    apriFoglio("Incasso vocale", h("div", {},
      h("div", { class: "nota" }, "Premi «Detta» e di' ad esempio: «Lucia ha pagato cinquanta euro in contanti». Il riconoscimento della voce lo fa il servizio vocale del telefono (Google); poi la frase viene interpretata qui."),
      h("label", {}, "Frase"), testo,
      h("div", { class: "azioni" }, mic, h("button", { class: "btn pri", onclick: interpreta }, "Interpreta")),
      stato, area));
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
    return [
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
    const c = V.vista === "agenda" ? vistaAgenda() : V.vista === "clienti" ? vistaClienti() : vistaImpostazioni();
    const corpo = $("corpo");
    if (V.vista === "clienti" && document.activeElement && document.activeElement.type === "search") return;
    corpo.replaceChildren(...[].concat(c).flat(9).filter(Boolean).map((x) => (x.nodeType ? x : document.createTextNode(String(x)))));
  }

  /* ---------- avvio */
  async function avvia() {
    S.cfg = Object.assign({ url: "", token: "" }, leggiCfg());
    await C.carica();
    $("piu").addEventListener("click", () => formAppuntamento(null));
    $("mic").addEventListener("click", incassoVocale);
    disegna();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    sincro(false);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") sincro(false); });
    addEventListener("online", () => sincro(false));
    setInterval(() => { if (document.visibilityState === "visible") sincro(false); }, 5 * 60 * 1000);
  }
  avvia();
})();
