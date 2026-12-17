// Météo des séances (récap de l'année, stats du matos) : température de l'air, vent moyen et rafale max pendant la séance,
// à la position de départ arrondie à 0,01° (~1 km). Gardée dans le magasin des résumés (clé « meteo:<séance> »).
// Une requête à la fois (Open-Meteo refuse les requêtes simultanées et met plusieurs secondes à répondre), pour les séances
// d'un même lieu à moins de 3 jours d'écart ; un refus (429) arrête la série, reprise au prochain passage.
// Vent de la séance (vent.js : AROME au quart d'heure ou relevé saisi) s'il est connu.
// Dépend de seances.js (cacheLire, cacheEcrire) ; vent.js facultatif.
'use strict';
const MeteoSeances = (() => {
  const r2 = x => Math.round(x * 100) / 100, jour = t => new Date(t).toISOString().slice(0, 10);
  // séance réduite à ce qui sert : { id, t0, t1, trace: [premier point] }
  const pour = s => ({ id: s.id, t0: s.t0, t1: s.t1, trace: (s.trace || []).slice(0, 1) });
  let enCours = null;
  // progres(fait, total) : séances à récupérer traitées
  function serie(seances, progres) { return enCours || (enCours = serieP(seances.map(pour), progres).finally(() => { enCours = null; })); }
  async function serieP(seances, progres) {
    const res = new Map(), manquantes = [];
    for (const s of seances) {
      const c = await Seances.cacheLire('meteo:' + s.id);
      if (c && c.t0 === s.t0 && c.t1 === s.t1) res.set(s.id, c); else if (s.trace && s.trace.length) manquantes.push(s);
    }
    const lots = [];
    for (const s of manquantes.sort((a, b) => a.t0 - b.t0)) {
      const k = r2(s.trace[0][0]) + ',' + r2(s.trace[0][1]), l = lots.find(l => l.k === k && s.t0 - l.a < 3 * 864e5);
      if (l) { l.ss.push(s); l.b = Math.max(l.b, s.t1); } else lots.push({ k, a: s.t0, b: s.t1, ss: [s] });
    }
    let fait = 0; if (progres && manquantes.length) progres(0, manquantes.length);
    for (const { k, a, b, ss: l } of lots) {
      const [la, lo] = k.split(',').map(Number);
      const base = Date.now() - a < 80 * 864e5 ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
      const url = `${base}?latitude=${la}&longitude=${lo}&start_date=${jour(a - 864e5)}&end_date=${jour(b + 864e5)}`
        + '&hourly=temperature_2m,wind_speed_10m,wind_gusts_10m&wind_speed_unit=ms&timezone=GMT';
      let h = null, refus = false;
      for (let essai = 0; essai < 2 && !h; essai++) {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
          if (r.ok) h = (await r.json()).hourly; else if (r.status === 429) { refus = true; await new Promise(ok => setTimeout(ok, 15000)); } else break;
        } catch { break; }
      }
      if (!h && refus) break;
      fait += l.length; if (progres) progres(fait, manquantes.length);
      if (!h || !h.time) continue;
      const T = h.time.map(t => Date.parse(t + 'Z'));
      for (const s of l) {
        let n = 0, st = 0, sv = 0, raf = 0;
        for (let i = 0; i < T.length; i++) {
          if (T[i] < s.t0 - 1800e3 || T[i] > s.t1 + 1800e3) continue;
          if (h.temperature_2m[i] == null || h.wind_speed_10m[i] == null) continue;
          n++; st += h.temperature_2m[i]; sv += h.wind_speed_10m[i]; raf = Math.max(raf, h.wind_gusts_10m[i] || 0);
        }
        if (!n) continue;
        const m = { t0: s.t0, t1: s.t1, temp: Math.round(st / n * 10) / 10, vent: sv / n, raf: raf || null, source: 'Open-Meteo' };
        // vent déjà connu de la séance (AROME HD au quart d'heure, téléchargé par la liste, ou relevé saisi) : plus fin
        try { const W = typeof Vent !== 'undefined' && Vent.courant(s.id); if (W) { const r = Vent.resume(W, s.t0, s.t1); m.vent = r.v; m.raf = r.raf; m.source = W.source; } } catch {}
        res.set(s.id, m); await Seances.cacheEcrire('meteo:' + s.id, m);
      }
    }
    return res;
  }
  // météo déjà gardée (sans requête)
  async function lue(seances) {
    const res = new Map();
    for (const s of seances) { const c = await Seances.cacheLire('meteo:' + s.id); if (c && c.t0 === s.t0 && c.t1 === s.t1) res.set(s.id, c); }
    return res;
  }
  return { serie, lue, pour };
})();
