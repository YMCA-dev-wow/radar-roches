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
  async function serieP(seances, progres, force) {
    const res = new Map(), manquantes = [];
    for (const s of seances) {
      const c = !force && await Seances.cacheLire('meteo:' + s.id);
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

  // ---------- état de la mer : mer du vent (levée par le vent du jour) et houle (venue du large) ----------
  // Open-Meteo Marine, modèle de vagues de Météo-France : grille de 8 km environ, au large, depuis l'automne 2021. Clé
  // « houle:<séance> » : { id, t0, t1, mv: { h, p, d }, ho: { h, p, d } } (hauteur m, période s, d'où viennent les vagues en °),
  // ou rien: true là où le modèle ne donne rien (Rance, lacs, séance trop ancienne) : plus redemandé.
  const VARS = ['wind_wave', 'swell_wave'].flatMap(x => ['height', 'period', 'direction'].map(y => x + '_' + y));
  const memeH = (c, s) => c && c.t0 === s.t0 && c.t1 === s.t1;
  let suite = Promise.resolve();
  // une série à la fois ; progres(fait, total) ; force : redemande même si la valeur est connue
  function houle(seances, progres, force) { const l = seances.map(pour), r = suite.then(() => houleP(l, progres, force)); suite = r.catch(() => {}); return r; }
  async function houleP(seances, progres, force) {
    const C = new Map(force ? [] : (await Seances.cachePrefixe('houle:')).map(c => [c.id, c])), res = new Map(), lots = []; let n = 0, fait = 0;
    for (const s of [...seances].sort((a, b) => a.t0 - b.t0)) {
      if (memeH(C.get(s.id), s)) { res.set(s.id, C.get(s.id)); continue; }
      if (!s.trace.length) continue; n++;
      const k = r2(s.trace[0][0]) + ',' + r2(s.trace[0][1]), l = lots.find(l => l.k === k && s.t0 - l.a < 12 * 864e5);
      if (l) { l.ss.push(s); l.b = Math.max(l.b, s.t1); } else lots.push({ k, a: s.t0, b: s.t1, ss: [s] });
    }
    if (progres && n) progres(0, n);
    for (const { k, a, b, ss } of lots.reverse()) {   // les plus récentes d'abord
      const [la, lo] = k.split(',').map(Number); let r = null;
      try {
        r = await fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=${la}&longitude=${lo}&start_date=${jour(a - 1800e3)}&end_date=${jour(b + 1800e3)}&hourly=${VARS}&models=meteofrance_wave&timezone=GMT`, { signal: AbortSignal.timeout(30000), cache: force ? 'reload' : 'default' });
      } catch { break; }   // plus de réseau : reprise au prochain passage
      if (r.status === 429) break;
      let h = null; try { h = r.ok ? (await r.json()).hourly : null; } catch {}
      if (h && h.time) for (const s of ss) {
        const T = h.time.map(t => Date.parse(t + 'Z')), I = T.map((t, i) => i).filter(i => T[i] >= s.t0 - 1800e3 && T[i] <= s.t1 + 1800e3);
        const moy = x => {   // période et direction pondérées par la hauteur
          let q = 0, st = 0, sh = 0, sp = 0, sx = 0, sy = 0;
          for (const i of I) { const H = h[x + '_height'][i], P = h[x + '_period'][i], D = h[x + '_direction'][i]; if (H == null) continue; q++; sh += H; if (P == null || D == null || !H) continue; st += H; sp += H * P; sx += H * Math.sin(D * Math.PI / 180); sy += H * Math.cos(D * Math.PI / 180); }
          return q ? { h: Math.round(sh / q * 100) / 100, p: st ? Math.round(sp / st * 10) / 10 : null, d: st ? Math.round((Math.atan2(sx, sy) * 180 / Math.PI + 360) % 360) : null } : null;
        };
        const m = { id: s.id, t0: s.t0, t1: s.t1, mv: moy('wind_wave'), ho: moy('swell_wave') };
        if (!m.mv && !m.ho) { if (Date.now() - s.t1 < 2 * 864e5) continue; m.rien = true; }   // séance du jour : le modèle peut arriver plus tard
        res.set(s.id, m); await Seances.cacheEcrire('houle:' + s.id, m);
      }
      fait += ss.length; if (progres) progres(fait, n);
      await new Promise(ok => setTimeout(ok, 300));
    }
    return res;
  }
  // prévision des vagues d'un lieu, heure par heure : [{ t, mv, ho }] (mêmes champs qu'une séance) ; vide si rien
  async function prevision(lat, lon, t0, t1) {
    const r = await fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=${r2(lat)}&longitude=${r2(lon)}&start_date=${jour(t0)}&end_date=${jour(t1)}&hourly=${VARS}&models=meteofrance_wave&timezone=GMT`, { signal: AbortSignal.timeout(20000) });
    if (r.status === 400) return []; if (!r.ok) throw new Error('prévision indisponible');
    const h = (await r.json()).hourly || {}, x = (k, i) => h[k + '_height'][i] == null ? null : { h: h[k + '_height'][i], p: h[k + '_period'][i], d: h[k + '_direction'][i] };
    return (h.time || []).map((t, i) => ({ t: Date.parse(t + 'Z'), mv: x('wind_wave', i), ho: x('swell_wave', i) })).filter(m => m.mv || m.ho);
  }
  // s.houle : valeurs gardées, sans requête (tri, filtres, comparaison)
  async function attacher(seances) { const C = new Map((await Seances.cachePrefixe('houle:')).map(c => [c.id, c])); for (const s of seances) s.houle = memeH(C.get(s.id), s) ? C.get(s.id) : null; return seances; }
  // tout redemander pour une séance : P : trace [{ lat, lon, t }] ; faux si rien n'a pu être rechargé
  async function recharger(s, P) {
    let ok = false;
    try { await Vent.recharger(s.id, P, s.t0, s.t1); ok = true; } catch (e) { console.warn('vent', e); }
    if (enCours) await enCours.catch(() => {});
    if ((await serieP([pour(s)], null, true)).size) ok = true;
    if ((await houle([s], null, true)).size) ok = true;
    return ok;
  }
  // vagues d'une séance, la plus haute d'abord : [{ nom, info, h, p, d }] ; vide si inconnues ou mer plate
  const vagues = m => !m || m.rien ? [] : [['Mer du vent', 'levée par le vent du jour', m.mv], ['Houle', 'venue du large', m.ho]].filter(x => x[2] && x[2].h >= .05).map(([nom, info, x]) => ({ nom, info, ...x })).sort((a, b) => b.h - a.h);
  const fleche = d => '↑↗→↘↓↙←↖'[Math.round(((d + 180) % 360) / 45) % 8];   // où vont les vagues
  const court = x => Seances.fr(x.h, 1) + ' m' + (x.p ? ' · ' + Math.round(x.p) + ' s' : '');
  // lignes du bloc Météo : la plus haute d'abord, en couleur
  function lignes(m) {
    if (!m) return ''; if (m.rien) return '<div class="mer0">Pas de prévision de vagues pour ce lieu ou cette date.</div>';
    const l = vagues(m);
    if (!l.length) return '<div class="mer0">Mer plate au large.</div>';
    const f = x => Seances.fr(x, 1);
    return l.map((x, i) => `<div class="mer${i ? '' : ' p'}"><span>${x.nom}<small>${x.info}</small></span><b>${f(x.h)}<u>m</u></b><span>${x.p ? f(x.p) + '<u>s</u>' : ''}</span><span>${x.d != null ? fleche(x.d) + ' ' + Vent.cardinal(x.d) : ''}</span></div>`).join('') + '<div class="mer0">Prévision au large : au bord, les vagues peuvent être différentes.</div>';
  }
  return { prevision, serie, lue, pour, houle, attacher, recharger, lignes, vagues, fleche, court };
})();
