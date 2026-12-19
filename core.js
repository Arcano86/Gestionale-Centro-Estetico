"use strict";
/* Logica di sincronizzazione con Turso (stesso protocollo del gestionale per PC).
   Nessun accesso alla pagina: si può provare anche da terminale con Node. */
(function (root) {
  const SCHEMA = "4";
  const TAB = ["operatrici", "clienti", "trattamenti", "appuntamenti", "pagamenti"];
  const COLS = {
    operatrici: ["nome"],
    clienti: ["nome", "cognome", "telefono", "email", "nascita", "indirizzo", "provenienza", "allergie"],
    trattamenti: ["nome", "durata", "prezzo", "prodotti", "attivo"],
    appuntamenti: ["cliente_id", "trattamento_id", "operatrice_id", "inizio", "durata", "stato",
                   "cliente_libero", "trattamento_libero", "prezzo", "serie_id", "personale", "saltato"],
    pagamenti: ["appuntamento_id", "cliente_id", "cliente", "trattamento", "importo_cent", "metodo", "data", "anno",
                "numero", "note", "annullato", "annullato_il"],
  };
  const PASSI = 300, PAGINA = 500;

  class TursoErr extends Error {}

  function urlBase(u) {
    u = (u || "").trim().replace(/\/+$/, "");
    if (u.startsWith("libsql://")) u = "https://" + u.slice(9);
    else if (u && !/^https?:\/\//.test(u)) u = "https://" + u;
    return u;
  }
  function arg(v) {
    if (v === null || v === undefined) return { type: "null" };
    if (typeof v === "number") return Number.isInteger(v) ? { type: "integer", value: String(v) } : { type: "float", value: v };
    return { type: "text", value: String(v) };
  }
  function val(x) {
    if (!x || x.type === "null") return null;
    if (x.type === "integer") return Number(x.value);
    if (x.type === "float") return Number(x.value);
    if (x.type === "text") return x.value;
    return null;
  }
  function righe(res) {
    const nomi = res.cols.map((c) => c.name);
    return res.rows.map((r) => Object.fromEntries(nomi.map((n, i) => [n, val(r[i])])));
  }
  const stmt = (sql, args) => (args && args.length ? { sql, args: args.map(arg) } : { sql });
  const q = (n) => '"' + n.replace(/"/g, '""') + '"';

  function sqlUpsert(t) {
    const c = COLS[t];
    const seq = "(SELECT CAST(valore AS INTEGER) FROM s_meta WHERE chiave='seq')";
    return `INSERT INTO ${q("s_" + t)} (uid, mod_ts, eliminato, seq, ${c.map(q).join(", ")}) ` +
      `VALUES (?, ?, 0, ${seq}, ${c.map(() => "?").join(", ")}) ` +
      `ON CONFLICT(uid) DO UPDATE SET mod_ts=excluded.mod_ts, eliminato=0, seq=excluded.seq, ` +
      c.map((x) => `${q(x)}=excluded.${q(x)}`).join(", ") + ` WHERE excluded.mod_ts >= ${q("s_" + t)}.mod_ts`;
  }

  function vuoti() { return { operatrici: {}, clienti: {}, trattamenti: {}, appuntamenti: {}, pagamenti: {} }; }

  function creaCore(opz) {
    const doFetch = opz.fetch;
    const memoria = opz.store;           // { get(chiave) -> Promise, set(chiave, valore) -> Promise }
    const S = { cfg: { url: "", token: "" }, epoca: null, ultimo: 0, dati: vuoti(), ultimoSync: null, backupPc: null };
    let occupato = null, colPers = false;

    async function carica() {
      const s = await memoria.get("stato");
      if (s) {
        S.epoca = s.epoca; S.ultimo = s.ultimo; S.dati = Object.assign(vuoti(), s.dati); S.ultimoSync = s.ultimoSync; S.backupPc = s.backupPc || null;
        if (s.schema !== SCHEMA) S.ultimo = 0;          // versione dell'app con nuove tabelle: riscarica tutto una volta
      }
    }
    const salva = () => memoria.set("stato", { schema: SCHEMA, epoca: S.epoca, ultimo: S.ultimo, dati: S.dati, ultimoSync: S.ultimoSync, backupPc: S.backupPc });
    async function dimentica() { S.epoca = null; S.ultimo = 0; S.dati = vuoti(); S.ultimoSync = null; S.backupPc = null; await memoria.set("stato", null); }

    async function pipeline(richieste) {
      const base = urlBase(S.cfg.url), token = (S.cfg.token || "").trim();
      if (!base || !token) throw new TursoErr("Inserisci l'indirizzo del database e il token.");
      let r;
      try {
        r = await doFetch(base + "/v2/pipeline", {
          method: "POST",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ requests: richieste.concat([{ type: "close" }]) }),
        });
      } catch (e) {
        throw new TursoErr("Impossibile raggiungere Turso: controlla internet e l'indirizzo del database.");
      }
      if (r.status === 401 || r.status === 403) throw new TursoErr("Token non valido o scaduto.");
      if (r.status === 404) throw new TursoErr("Database non trovato: controlla l'indirizzo.");
      if (!r.ok) throw new TursoErr("Turso ha risposto con l'errore " + r.status + ".");
      let d;
      try { d = await r.json(); } catch (e) { throw new TursoErr("Risposta di Turso non valida."); }
      return d.results || [];
    }
    async function esegui(lista) {
      const res = await pipeline(lista.map(([sql, a]) => ({ type: "execute", stmt: stmt(sql, a) })));
      return lista.map((_, i) => {
        const r = res[i];
        if (!r || r.type === "error") {
          const m = (r && r.error && r.error.message) || "errore";
          if (/no such table/i.test(m)) throw new TursoErr("Su Turso non ci sono ancora i dati: apri il gestionale sul PC e premi «Sincronizza».");
          throw new TursoErr(m);
        }
        return righe(r.response.result);
      });
    }
    async function transazione(lista) {
      const passi = [{ stmt: stmt("BEGIN") }];
      const aggiungi = (sql, a) => passi.push({ condition: { type: "ok", step: passi.length - 1 }, stmt: stmt(sql, a) });
      aggiungi("UPDATE s_meta SET valore = CAST(valore AS INTEGER) + 1 WHERE chiave='seq'");
      lista.forEach(([sql, a]) => aggiungi(sql, a));
      aggiungi("COMMIT");
      const commit = passi.length - 1;
      passi.push({ condition: { type: "not", cond: { type: "ok", step: commit } }, stmt: stmt("ROLLBACK") });
      const res = await pipeline([{ type: "batch", batch: { steps: passi } }]);
      const r = res[0];
      if (!r || r.type === "error") throw new TursoErr("Invio annullato: " + ((r && r.error && r.error.message) || "errore"));
      const errori = r.response.result.step_errors || [];
      for (let i = 0; i <= commit; i++) {
        if (errori[i]) throw new TursoErr("Invio annullato, i dati online non sono stati modificati: " + (errori[i].message || "errore"));
      }
    }

    function applica(t, r) {
      const loc = S.dati[t][r.uid];
      if (r.eliminato) {
        if (loc && !(loc._s && loc.mod_ts > r.mod_ts)) delete S.dati[t][r.uid];
        return;
      }
      if (loc && loc._s && loc.mod_ts > r.mod_ts) return;      // la mia modifica è più recente: la invierò
      const o = { uid: r.uid, mod_ts: r.mod_ts };
      COLS[t].forEach((c) => { o[c] = r[c] === undefined ? null : r[c]; });
      S.dati[t][r.uid] = o;
    }

    function daInviare() {
      let n = 0;
      TAB.forEach((t) => Object.values(S.dati[t]).forEach((r) => { if (r._s) n++; }));
      return n;
    }

    async function invia() {
      const lavori = [];
      TAB.forEach((t) => Object.values(S.dati[t]).forEach((r) => {
        if (r._s) lavori.push({ t, uid: r.uid, ts: r.mod_ts,
          sql: sqlUpsert(t), args: [r.uid, r.mod_ts].concat(COLS[t].map((c) => (r[c] === undefined ? null : r[c]))) });
      }));
      for (let i = 0; i < lavori.length; i += PASSI) {
        const gruppo = lavori.slice(i, i + PASSI);
        await transazione(gruppo.map((l) => [l.sql, l.args]));
        gruppo.forEach((l) => {
          const cur = S.dati[l.t][l.uid];
          if (cur && cur.mod_ts === l.ts) delete cur._s;
        });
        await salva();
      }
      return lavori.length;
    }

    /* Scarica le modifiche degli altri dispositivi, poi invia le proprie. */
    function sincronizza() {
      if (occupato) return occupato;
      occupato = (async () => {
        const [meta] = await esegui([["SELECT chiave, valore FROM s_meta"]]);
        const m = Object.fromEntries(meta.map((r) => [r.chiave, r.valore]));
        if (m.backup_pc && /^\d+$/.test(m.backup_pc)) S.backupPc = parseInt(m.backup_pc, 10);   // quando il PC ha fatto l'ultimo backup
        if (!colPers) {                                  // la colonna «non lavorativo» deve esistere anche online (se manca la crea)
          for (const col of ["personale", "saltato"]) {
            try { await esegui([["ALTER TABLE s_appuntamenti ADD COLUMN " + col + " INTEGER"]]); } catch (e) { /* esiste già */ }
          }
          colPers = true;
        }
        if (m.epoca === "in_corso") throw new TursoErr("Su Turso è in corso una sostituzione dei dati dal PC: riprova tra poco.");
        let persi = 0, azzerato = false;
        if (S.epoca === null) { S.epoca = m.epoca; S.ultimo = 0; }
        else if (S.epoca !== m.epoca) {
          persi = daInviare();
          S.dati = vuoti(); S.epoca = m.epoca; S.ultimo = 0; azzerato = true;
        }
        const smax = parseInt(m.seq || "0", 10);
        let ricevute = 0;
        if (smax > S.ultimo) {
          for (const t of TAB) {
            for (let off = 0; ; off += PAGINA) {
              const [rs] = await esegui([[`SELECT * FROM ${q("s_" + t)} WHERE seq > ? AND seq <= ? ORDER BY uid LIMIT ? OFFSET ?`,
                [S.ultimo, smax, PAGINA, off]]]);
              rs.forEach((r) => applica(t, r));
              ricevute += rs.length;
              if (rs.length < PAGINA) break;
            }
          }
        }
        await salva();
        const inviate = await invia();
        S.ultimo = smax;
        S.ultimoSync = Date.now();
        await salva();
        return { ricevute, inviate, azzerato, persi };
      })().finally(() => { occupato = null; });
      return occupato;
    }

    /* ---- modifiche locali (da inviare alla prossima sincronizzazione) */
    function nuovoUid() {
      const b = new Uint8Array(12);
      (root.crypto || require("crypto").webcrypto).getRandomValues(b);
      return "u" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
    }
    async function salvaRiga(t, riga) {
      const prec = S.dati[t][riga.uid];
      const adesso = Date.now();
      riga.mod_ts = prec && prec.mod_ts >= adesso ? prec.mod_ts + 1 : adesso;
      riga._s = 1;
      S.dati[t][riga.uid] = riga;
      await salva();
      return riga;
    }

    /* ---- regole dell'agenda (come nel gestionale) */
    const pad = (n) => String(n).padStart(2, "0");
    const fmtData = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    function leggiInizio(s) {
      const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(s || "");
      return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : null;
    }
    const fmtInizio = (d) => `${fmtData(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    const chiaveCliente = (cid, libero) => (cid ? "id:" + cid : "txt:" + (libero || "").trim().toLowerCase());
    function nomeCliente(a) {
      const c = S.dati.clienti[a.cliente_id];
      if (c) return `${c.cognome || ""} ${c.nome || ""}`.trim() || "(senza nome)";
      return a.cliente_libero || "(senza nome)";
    }
    function conflitti(opUid, cliKey, inizio, durata, escludi) {
      const fine = new Date(inizio.getTime() + durata * 60000), g = fmtData(inizio), msg = [];
      Object.values(S.dati.appuntamenti).forEach((a) => {
        if (a.uid === escludi || a.stato === "annullato" || !(a.inizio || "").startsWith(g)) return;
        const i2 = leggiInizio(a.inizio); if (!i2) return;
        const f2 = new Date(i2.getTime() + (a.durata || 0) * 60000);
        if (i2 < fine && f2 > inizio) {
          const hh = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
          const op = S.dati.operatrici[a.operatrice_id];
          if (a.operatrice_id === opUid) msg.push(`${op ? op.nome : "L'operatrice"} è già occupata dalle ${hh(i2)} alle ${hh(f2)} (${nomeCliente(a)}).`);
          if (chiaveCliente(a.cliente_id, a.cliente_libero) === cliKey) msg.push(`La cliente ha già un appuntamento dalle ${hh(i2)} alle ${hh(f2)}.`);
        }
      });
      return msg;
    }

    /* ---- incassi (il numero di ricevuta lo assegna il gestionale sul PC) */
    function prezzoCent(a) {
      const t = S.dati.trattamenti[a.trattamento_id];
      const p = a.prezzo !== null && a.prezzo !== undefined ? a.prezzo : t ? t.prezzo : null;
      return p === null || p === undefined ? null : Math.round(Number(p) * 100);
    }
    function pagatoCent(uid) {
      let n = 0;
      Object.values(S.dati.pagamenti).forEach((p) => { if (p.appuntamento_id === uid && !p.annullato) n += p.importo_cent || 0; });
      return n;
    }
    function statoIncasso(a) {
      const pc = prezzoCent(a), pag = pagatoCent(a.uid);
      const residuo = pc === null ? null : Math.max(0, pc - pag);
      return { prezzo: pc, pagato: pag, residuo, da: pc === null ? pag === 0 : residuo > 0 };
    }
    function daIncassare(giorni, oggi) {
      oggi = oggi || new Date();
      const fine = fmtData(oggi), inizio = fmtData(new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - giorni));
      return Object.values(S.dati.appuntamenti).filter((a) => a.stato !== "annullato" && Number(a.saltato) !== 1 && Number(a.personale) !== 1 && (a.inizio || "").slice(0, 10) >= inizio
        && (a.inizio || "").slice(0, 10) <= fine && statoIncasso(a).da)
        .sort((x, y) => y.inizio.slice(0, 10).localeCompare(x.inizio.slice(0, 10)) || x.inizio.localeCompare(y.inizio))
        .map((a) => Object.assign({ giorniFa: Math.round((new Date(fine) - new Date(a.inizio.slice(0, 10))) / 86400000), cliente: nomeCliente(a) }, a));
    }
    /* Da incassare nella giornata scelta (qualunque giorno), poi quelli di oggi e dei 7 giorni precedenti. */
    function candidatiIncasso(giorno) {
      const g = fmtData(giorno), oggi = new Date();
      const giorniFa = (iso) => Math.round((new Date(fmtData(oggi)) - new Date(iso.slice(0, 10))) / 86400000);
      const del = Object.values(S.dati.appuntamenti).filter((a) => a.stato !== "annullato" && Number(a.saltato) !== 1 && Number(a.personale) !== 1 && (a.inizio || "").slice(0, 10) === g && statoIncasso(a).da)
        .sort((x, y) => x.inizio.localeCompare(y.inizio)).map((a) => Object.assign({ giorniFa: giorniFa(a.inizio), cliente: nomeCliente(a) }, a));
      return del.concat(daIncassare(7, oggi).filter((a) => !del.some((x) => x.uid === a.uid)));
    }
    const incassiInCorso = new Map();          // (appuntamento, importo, metodo) -> istante: contro doppi tocchi e doppioni
    async function registraPagamento(a, cent, metodo, quando) {
      const chiave = a.uid + "|" + cent + "|" + metodo, ora = Date.now();
      const doppio = Object.values(S.dati.pagamenti).some((p) => p.appuntamento_id === a.uid && !p.annullato && p.importo_cent === cent
        && p.metodo === metodo && p.mod_ts && ora - p.mod_ts < 120000);
      if (doppio || ora - (incassiInCorso.get(chiave) || 0) < 120000) throw new Error("Questo stesso incasso è appena stato registrato: controlla l'elenco. Se è davvero un secondo pagamento uguale, riprova tra due minuti.");
      incassiInCorso.set(chiave, ora);
      if (!quando) {                                   // incasso di un giorno passato: resta nel giorno dell'appuntamento
        quando = new Date();
        const ini = leggiInizio(a.inizio);
        if (ini && ini.toDateString() !== quando.toDateString() && ini < quando) quando = ini;
      }
      const t = S.dati.trattamenti[a.trattamento_id];
      if (!Number.isInteger(cent) || cent <= 0 || cent > 100000000) throw new Error("Importo non valido");
      if (!["contanti", "carta", "bonifico"].includes(metodo)) throw new Error("Metodo non valido");
      return salvaRiga("pagamenti", { uid: nuovoUid(), appuntamento_id: a.uid, cliente_id: a.cliente_id || null, cliente: nomeCliente(a),
        trattamento: t ? t.nome : a.trattamento_libero || "", importo_cent: cent, metodo, data: fmtInizio(quando), anno: quando.getFullYear(),
        numero: null, note: "", annullato: 0, annullato_il: null });
    }

    return { S, prezzoCent, pagatoCent, statoIncasso, daIncassare, candidatiIncasso, registraPagamento, carica, salva, dimentica, sincronizza, salvaRiga, nuovoUid, daInviare, conflitti, nomeCliente,
             chiaveCliente, fmtData, fmtInizio, leggiInizio };
  }

  const out = { creaCore, TursoErr, urlBase, TAB, COLS };
  if (typeof module !== "undefined" && module.exports) module.exports = out; else root.GE = out;
})(typeof self !== "undefined" ? self : globalThis);
