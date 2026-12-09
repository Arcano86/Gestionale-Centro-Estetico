"use strict";
/* Incasso vocale: interpreta una frase («Lucia ha pagato cinquanta euro in contanti»).
   Stesse regole del gestionale per PC. Il testo che può uscire dal telefono verso Gemini è RIDOTTO:
   solo numeri e parole dei pagamenti, tutto il resto diventa «…». */
(function (root) {
  const norm = (t) => (t || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const U = { zero: 0, uno: 1, un: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10,
    undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19 };
  const T = { venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90 };
  const TOK = Object.assign({}, U, T);
  Object.entries(T).forEach(([k, v]) => { TOK[k.slice(0, -1)] = v; });
  Object.assign(TOK, { cento: "C", mille: "M", mila: "M" });
  const ORD = Object.keys(TOK).sort((a, b) => b.length - a.length);

  function itNum(parola) {
    let s = parola.replace(/-/g, "");
    if (!s) return null;
    let totale = 0, cur = 0, ok = false;
    while (s) {
      let trovato = false;
      for (const k of ORD) {
        if (s.startsWith(k)) {
          const v = TOK[k];
          if (v === "C") { if (cur === 0) cur = 100; else if (cur >= 1 && cur <= 9) cur *= 100; else return null; }
          else if (v === "M") { totale += (cur || 1) * 1000; cur = 0; }
          else cur += v;
          s = s.slice(k.length); ok = true; trovato = true; break;
        }
      }
      if (!trovato) return null;
    }
    return ok ? totale + cur : null;
  }

  const METODI_P = { contanti: "contanti", contante: "contanti", cash: "contanti", carta: "carta", carte: "carta", bancomat: "carta",
    pos: "carta", visa: "carta", mastercard: "carta", bonifico: "bonifico", bonifici: "bonifico" };
  const LESSICO = new Set(["euro", "euri", "eur", "e", "virgola", "centesimi", "centesimo", "pagato", "pagata", "pagamento", "paga",
    "incassa", "incasso", "incassato", "ha", "in", "con", "il", "la", "di", "per", "su", "sulla", "sul", "totale", "saldo", "saldato",
    "ricevuto", "lascia", "lasciato", "metti", "segna", "registra", "segnare", "registrare", "un", "una", "uno", "a", "da", "ho", "mi",
    "dato", "pagare", ...Object.keys(METODI_P)]);
  const PRIMA_ORA = new Set(["alle", "ore", "le", "dalle", "delle", "h", "ora", "alla", "all"]);
  const MAX_CENT = 100000000;

  function token(testo) {
    const t = norm(testo).replace(/€/g, " euro ").replace(/'/g, " ");
    return t.match(/\d+(?:[.,]\d+)*|[a-z]+/g) || [];
  }
  const eNum = (t) => /^\d/.test(t);

  function riduciTesto(testo) {
    const out = [];
    token(testo).forEach((t) => {
      if (eNum(t) || LESSICO.has(t) || itNum(t) !== null) out.push(t);
      else if (!out.length || out[out.length - 1] !== "…") out.push("…");
    });
    return out.join(" ");
  }

  function valoreCifre(t) {
    if (t.includes(",")) return parseFloat(t.replace(/\./g, "").replace(",", "."));
    if ((t.match(/\./g) || []).length > 1 || /^\d{1,3}\.\d{3}$/.test(t)) return parseFloat(t.replace(/\./g, ""));
    return parseFloat(t);
  }

  function gruppiImporti(tk) {
    let gruppi = [], i = 0;
    while (i < tk.length) {
      const t = tk[i];
      if (eNum(t)) {
        const v = valoreCifre(t);
        if (!isNaN(v)) gruppi.push([i, i + 1, v]);
        i++;
      } else if (itNum(t) !== null && !["un", "una", "e"].includes(t)) {
        let j = i, tot = 0;
        while (j < tk.length && !["un", "una"].includes(tk[j]) && itNum(tk[j]) !== null) { tot += itNum(tk[j]); j++; }
        gruppi.push([i, j, tot]); i = j;
      } else if (["un", "una", "uno"].includes(t) && i + 1 < tk.length && ["euro", "euri", "eur"].includes(tk[i + 1])) {
        gruppi.push([i, i + 1, 1]); i++;
      } else i++;
    }
    for (let k = 0; k + 1 < gruppi.length;) {
      const g = gruppi[k], h = gruppi[k + 1];
      if (g[1] < tk.length && tk[g[1]] === "virgola" && h[0] === g[1] + 1 && Number.isInteger(h[2]) && h[2] >= 0 && h[2] < 100) {
        const txt = tk[h[0]];
        const frac = /^\d+$/.test(txt) ? parseFloat("0." + txt) : h[2] / (h[2] < 10 ? 10 : 100);
        gruppi[k] = [g[0], h[1], g[2] + frac]; gruppi.splice(k + 1, 1);
      } else k++;
    }
    const cand = [];
    gruppi.forEach(([a, b, v]) => {
      const prima = a ? tk[a - 1] : "", dopo = b < tk.length ? tk[b] : "";
      if (PRIMA_ORA.has(prima) || ["minuti", "minuto", "mezza", "mezzo", "giugno", "dicembre", "gennaio"].includes(dopo)) return;
      cand.push([a, b, v, ["euro", "euri", "eur"].includes(dopo)]);
    });
    return { gruppi, cand };
  }

  function interpretaLocale(testo) {
    const tk = token(testo);
    const metodi = new Set(tk.filter((t) => METODI_P[t]).map((t) => METODI_P[t]));
    const metodo = metodi.size === 1 ? [...metodi][0] : null;
    const { gruppi, cand } = gruppiImporti(tk);
    const conEuro = cand.filter((c) => c[3]);
    const scelti = conEuro.length ? conEuro : (cand.length === 1 ? cand : []);
    if (scelti.length !== 1) return { cent: null, metodo, dubbio: cand.length > 1 };
    const [a, b, v, euro] = scelti[0];
    let cent = Math.round(v * 100);
    let r = euro ? b + 1 : b;
    if (r < tk.length && tk[r] === "e" && r + 1 < tk.length) r++;
    if (r < tk.length && euro && Number.isInteger(v)) {
      const g = gruppi.find((x) => x[0] === r && Number.isInteger(x[2]) && x[2] >= 0 && x[2] < 100);
      if (g) cent = v * 100 + g[2];
    }
    if (cent <= 0 || cent > MAX_CENT) return { cent: null, metodo, dubbio: true };
    return { cent, metodo, dubbio: false };
  }

  const ISTRUZIONI = "Sei un estrattore di dati. Ricevi una frase italiana detta in un centro estetico per registrare un pagamento. " +
    "Le parti non rilevanti sono sostituite da '…'. Estrai SOLO l'importo in euro e il metodo di pagamento. Se l'importo non è chiaro " +
    "o ci sono più importi diversi, importo_euro = null e chiaro = false. Se il metodo non è detto, metodo = 'non_detto'. " +
    "Non inventare nulla. Rispondi solo con il JSON richiesto.";

  async function chiediGemini(conf, ridotto, doFetch) {
    const chiave = (conf.chiave || "").trim();
    if (!chiave) throw new Error("Chiave Gemini mancante.");
    const modello = (conf.modello || "gemini-3.5-flash-lite").trim();
    const base = conf.indirizzo || "https://generativelanguage.googleapis.com/v1beta/models/";
    const corpo = {
      systemInstruction: { parts: [{ text: ISTRUZIONI }] },
      contents: [{ role: "user", parts: [{ text: ridotto }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: { type: "OBJECT", properties: {
        importo_euro: { type: "NUMBER", nullable: true }, metodo: { type: "STRING", enum: ["contanti", "carta", "bonifico", "non_detto"] },
        chiaro: { type: "BOOLEAN" } }, required: ["importo_euro", "metodo", "chiaro"] } },
    };
    let r;
    try {
      r = await (doFetch || fetch)(base + modello + ":generateContent", { method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": chiave }, body: JSON.stringify(corpo) });
    } catch (e) { throw new Error("Impossibile raggiungere Gemini (internet o permessi del browser)."); }
    if ([400, 401, 403].includes(r.status)) throw new Error("Gemini ha rifiutato la richiesta: controlla la chiave e il nome del modello.");
    if (r.status === 429) throw new Error("Gemini: limite di richieste raggiunto, riprova tra poco.");
    if (!r.ok) throw new Error("Gemini ha risposto con l'errore " + r.status + ".");
    try {
      const d = await r.json();
      const o = JSON.parse(d.candidates[0].content.parts[0].text);
      let cent = null;
      if (typeof o.importo_euro === "number" && o.importo_euro > 0) {
        cent = Math.round(o.importo_euro * 100);
        if (cent > MAX_CENT) cent = null;
      }
      const m = ["contanti", "carta", "bonifico"].includes(o.metodo) ? o.metodo : null;
      return { cent, metodo: m, chiaro: !!o.chiaro && cent !== null };
    } catch (e) { throw new Error("Gemini non ha restituito un risultato utilizzabile."); }
  }

  const euroC = (c) => "€ " + Math.floor(c / 100).toLocaleString("it-IT") + "," + String(c % 100).padStart(2, "0");

  async function interpretaFrase(testo, conf, doFetch) {
    const loc = interpretaLocale(testo);
    const res = { cent: loc.cent, metodo: loc.metodo, avvisi: [], usatoGemini: false, ridotto: riduciTesto(testo) };
    if (conf && conf.attivo && (conf.chiave || "").trim()) {
      try {
        const g = await chiediGemini(conf, res.ridotto, doFetch);
        res.usatoGemini = true;
        if (g.cent !== null && loc.cent !== null && g.cent !== loc.cent) {
          res.avvisi.push(`Importi diversi: riconoscimento locale ${euroC(loc.cent)}, Gemini ${euroC(g.cent)}. Controlla bene.`);
          res.cent = null;
        } else if (res.cent === null) res.cent = g.cent;
        if (g.metodo && loc.metodo && g.metodo !== loc.metodo) { res.avvisi.push("Metodo di pagamento non concorde: scegli tu."); res.metodo = null; }
        else if (res.metodo === null) res.metodo = g.metodo;
      } catch (e) { res.avvisi.push(e.message + " Uso solo il riconoscimento locale."); }
    }
    if (res.cent === null && !res.avvisi.length) res.avvisi.push("Non ho capito l'importo: scrivilo qui sotto.");
    return res;
  }

  /* Appuntamenti i cui nomi compaiono nella frase: ritorna i più probabili (può essere vuoto). */
  function trovaCandidati(testo, candidati) {
    const parole = new Set(token(testo));
    const punti = candidati.map((c) => [token(c.cliente).filter((t) => t.length > 1).filter((t) => parole.has(t)).length, c]);
    const best = Math.max(0, ...punti.map((p) => p[0]));
    return best ? punti.filter((p) => p[0] === best).map((p) => p[1]) : [];
  }


  const SEP = /(?<!\d)[,;.\n]|[,;.\n](?!\d)|\b(?:e poi|poi|inoltre|invece)\b/i;
  const CODA = new Set([...Object.keys(METODI_P), "in", "con", "il", "la", "su", "sulla", "sul", "di", "per", "a", "da"]);

  function fineCentesimi(tk, gruppi, iniziEuro, b) {
    let e = b + 1;
    if (e < tk.length && tk[e] === "e") e++;
    const g = gruppi.find((x) => x[0] === e && !iniziEuro.has(x[0]) && Number.isInteger(x[2]) && x[2] >= 0 && x[2] < 100);
    return g ? [g[1], g[0]] : [b + 1, null];
  }

  function spezzaPerImporti(frase) {
    const tk = token(frase), { gruppi, cand } = gruppiImporti(tk);
    const iniziEuro = new Set(cand.filter((c) => c[3]).map((c) => c[0]));
    const cents = new Set(), fini = {};
    cand.forEach(([a, b, v, euro]) => {
      if (euro) { const [fine, ic] = fineCentesimi(tk, gruppi, iniziEuro, b); fini[a] = fine; if (ic !== null) cents.add(ic); }
      else fini[a] = b;
    });
    const importi = cand.filter((c) => !cents.has(c[0]));
    if (importi.length < 2) return [frase];
    const ends = importi.map((c) => { let e = fini[c[0]]; while (e < tk.length && CODA.has(tk[e])) e++; return e; });
    const out = []; let inizio = 0;
    ends.forEach((e, k) => { const fine = k < ends.length - 1 ? e : tk.length; out.push(tk.slice(inizio, fine).join(" ")); inizio = fine; });
    return out;
  }

  function dividiFrase(testo) {
    const pezzi = (testo || "").split(SEP).map((p) => (p || "").trim()).filter(Boolean);
    let clausole = [], coda = "";
    pezzi.forEach((p) => {
      if (gruppiImporti(token(p)).cand.length) { clausole.push((coda + " " + p).trim()); coda = ""; }
      else coda = (coda + " " + p).trim();
    });
    if (coda) { if (clausole.length) clausole[clausole.length - 1] += " " + coda; else clausole = [coda]; }
    return clausole.flatMap(spezzaPerImporti);
  }

  /* Elenco di incassi proposti, uno per cliente nominata. */
  async function interpretaMultipla(testo, conf, candidati, doFetch) {
    const righe = [], usati = new Set();
    let cl = dividiFrase(testo);
    if (!cl.length && (testo || "").trim()) cl = [testo];
    for (const fr of cl) {
      const r = await interpretaFrase(fr, conf, doFetch);
      const migliori = trovaCandidati(fr, candidati || []);
      r.frase = fr; r.migliori = migliori; r.scelto = migliori.length === 1 ? migliori[0] : null;
      if (r.scelto) {
        if (usati.has(r.scelto.uid)) { r.scelto = null; r.avvisi.push("Stessa cliente indicata due volte: scegli."); }
        else usati.add(r.scelto.uid);
      }
      righe.push(r);
    }
    return righe;
  }

  const out = { dividiFrase, interpretaMultipla, riduciTesto, interpretaLocale, interpretaFrase, chiediGemini, trovaCandidati, euroC, itNum };
  if (typeof module !== "undefined" && module.exports) module.exports = out; else root.GEVoce = out;
})(typeof self !== "undefined" ? self : globalThis);
