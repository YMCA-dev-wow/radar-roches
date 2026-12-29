// Vent d'une séance : prévision AROME HD (Météo-France, via Open-Meteo, au quart d'heure) ou valeurs saisies à la main
// (relevés Holfuy, WindsUp, anémo perso…), et ce qu'on en tire : vent à l'instant, VMG, allures (jibes et tacks : manoeuvres.js).
// Stockage par séance dans localStorage « radar.vent.<id> » :
//   { arome: { lat, lon, t0, t1, pts: [[t, v, raf, dir]], tr? }, saisi: { type: 'unique'|'heures', pts: [[t, v, raf, dir]], source },
//     trace: { pts } (direction déduite des bords de près, vitesses prévues : Manoeuvres.ventTrace), mode: 'arome'|'saisi'|'trace', traceNon: proposition refusée }
// v, raf en m/s ; dir en degrés, d'où vient le vent ; t en ms.
// Traversées (trace qui s'éloigne de plus de 5 km de son milieu) : arome.tr = { ancres: [[t, k]], locs: [[lat, lon]],
// series: [pts par position] } ; le vent à l'instant t est pris aux repères de la trace qui encadrent t (position du rider).
'use strict';
const Vent = (() => {
  const lire = id => { try { return JSON.parse(localStorage.getItem('radar.vent.' + id)) || {}; } catch { return {}; } };
  const ecrire = (id, o) => { try { localStorage.setItem('radar.vent.' + id, JSON.stringify(o)); } catch {} };
  const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];
  const cardinal = d => POINTS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];
  // direction saisie : « 225 », « 225° », « SO », « sw »… → degrés (null si illisible)
  function lireDir(s) {
    s = String(s || '').trim().toUpperCase().replace('°', '').replace(/W/g, 'O');
    if (!s) return null;
    if (/^\d+([.,]\d+)?$/.test(s)) return (parseFloat(s.replace(',', '.')) % 360 + 360) % 360;
    const i = POINTS.indexOf(s); return i < 0 ? null : i * 22.5;
  }
  const rad = d => d * Math.PI / 180;
  // moyenne de directions (vecteurs unitaires pondérés)
  function dirMoy(l) { let x = 0, y = 0; for (const [d, w = 1] of l) { x += w * Math.sin(rad(d)); y += w * Math.cos(rad(d)); } return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360; }

  // ---------- AROME HD par Open-Meteo ----------
  // Prévisions des 3 derniers mois : API de prévision ; plus anciennes (depuis 2022) : archive des prévisions
  // Une seule requête pour toutes les positions (Open-Meteo accepte des listes de coordonnées et répond par un tableau)
  async function telechargerSeries(locs, t0, t1) {
    const j = t => new Date(t).toISOString().slice(0, 10);
    const base = Date.now() - t0 < 80 * 864e5 ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
    for (const modele of ['meteofrance_arome_france_hd', 'meteofrance_arome_france', 'meteofrance_seamless']) {
      const u = `${base}?latitude=${locs.map(l => l[0].toFixed(3)).join(',')}&longitude=${locs.map(l => l[1].toFixed(3)).join(',')}` +
        `&start_date=${j(t0 - 3600e3)}&end_date=${j(t1 + 3600e3)}` +
        `&minutely_15=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=${modele}&wind_speed_unit=ms&timezone=GMT`;
      const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) continue;
      let d = await r.json(); if (!Array.isArray(d)) d = [d];
      const series = d.map(x => {
        const m = x.minutely_15, pts = []; if (!m || !m.time) return pts;
        m.time.forEach((t, i) => {
          const tt = Date.parse(t + 'Z'), v = m.wind_speed_10m[i], dir = m.wind_direction_10m[i];
          if (tt >= t0 - 3600e3 && tt <= t1 + 3600e3 && v != null && dir != null) pts.push([tt, v, m.wind_gusts_10m[i], dir]);
        });
        return pts;
      });
      if (series.length === locs.length && series.every(s => s.length >= 2)) return { modele, series };
    }
    throw new Error('prévision indisponible');
  }
  // prévision d'un lieu pour préparer une sortie : AROME (2 jours environ), puis ARPEGE au-delà → [[t, v, raf, dir, 'AROME' | 'ARPEGE']], vide si rien
  async function prevision(lat, lon, t0, t1) {
    const j = t => new Date(t).toISOString().slice(0, 10), M = ['meteofrance_arome_france_hd', 'meteofrance_arome_france', 'meteofrance_seamless'];
    const base = Date.now() - t0 < 80 * 864e5 ? 'https://api.open-meteo.com/v1/forecast' : 'https://historical-forecast-api.open-meteo.com/v1/forecast';
    const r = await fetch(`${base}?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&start_date=${j(t0)}&end_date=${j(t1)}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=${M}&wind_speed_unit=ms&timezone=GMT`, { signal: AbortSignal.timeout(20000) });
    if (r.status === 400) return []; if (!r.ok) throw new Error('prévision indisponible');   // 400 : jour hors de la plage du service
    const h = (await r.json()).hourly || {}; const out = [];
    (h.time || []).forEach((t, i) => {
      const k = M.find(m => (h['wind_speed_10m_' + m] || [])[i] != null && (h['wind_direction_10m_' + m] || [])[i] != null); if (!k) return;
      out.push([Date.parse(t + 'Z'), h['wind_speed_10m_' + k][i], (h['wind_gusts_10m_' + k] || [])[i] ?? null, h['wind_direction_10m_' + k][i], k === M[2] ? 'ARPEGE' : 'AROME']);
    });
    return out;
  }
  // flèche dans un rond : où va le vent ; ondulée et bleue : où vont les vagues
  const rose = (deg, taille = 38, houle) => `<svg viewBox="0 0 38 38" width="${taille}" height="${taille}"><circle cx="19" cy="19" r="17" fill="#0b2024" stroke="#1f5a57"/><text x="19" y="8" fill="#7fb8b2" font-size="6" text-anchor="middle">N</text>
  <g transform="rotate(${deg} 19 19)">${houle ? '<path d="M19 7 q4.5 2.7 0 5.4 t0 5.4 t0 5.4" fill="none" stroke="#8fb4ff" stroke-width="2.4" stroke-linecap="round"/>' : '<line x1="19" y1="8" x2="19" y2="30" stroke="#5ee6d6" stroke-width="2.4"/>'}<path d="M19 31 L14 23 L24 23Z" fill="${houle ? '#8fb4ff' : '#5ee6d6'}"/></g></svg>`;
  async function telechargerArome(lat, lon, t0, t1) {
    const r = await telechargerSeries([[lat, lon]], t0, t1);
    return { lat, lon, t0, t1, modele: r.modele, pts: r.series[0] };
  }
  // Au spot (trace à moins de 5 km de son milieu), un seul point : le milieu de la trace. Au-delà (traversée), des repères
  // le long de la trace, tous les 5 km ou toutes les 30 min (40 de chaque au plus), chacun avec sa série AROME ; les repères
  // à moins de 1,5 km l'un de l'autre partagent la même position interrogée (arrêt, aller-retour).
  const RAYON_SPOT = 5000;
  const distM = (a, b) => Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos(rad((a.lat + b.lat) / 2))) * 111195;
  function reperes(P) {
    let la = 0, lo = 0; for (const p of P) { la += p.lat; lo += p.lon; }
    const c = { lat: la / P.length, lon: lo / P.length };
    if (P.length < 2 || !P.every(p => p.t != null) || !P.some(p => distM(c, p) > RAYON_SPOT)) return { c, ancres: null };
    let tot = 0; for (let i = 1; i < P.length; i++) tot += distM(P[i - 1], P[i]);
    const pas = Math.max(5000, tot / 40), pasT = Math.max(1800e3, (P[P.length - 1].t - P[0].t) / 40), A = [P[0]];
    for (let i = 1, acc = 0; i < P.length; i++) {
      acc += distM(P[i - 1], P[i]);
      if (acc >= pas || P[i].t - A[A.length - 1].t >= pasT || i === P.length - 1) { A.push(P[i]); acc = 0; }
    }
    const locs = [], ancres = [];
    for (const p of A) {
      let k = locs.findIndex(l => distM({ lat: l[0], lon: l[1] }, p) < 1500);
      if (k < 0) { locs.push([+p.lat.toFixed(3), +p.lon.toFixed(3)]); k = locs.length - 1; }
      ancres.push([p.t, k]);
    }
    return { c, ancres, locs };
  }
  // Prévision de la séance (gardée ; retéléchargée seulement si la séance ou sa position changent).
  // arome(id, lat, lon, t0, t1) : un point ; arome(id, trace [{ lat, lon, t }], t0, t1) : un point ou des repères selon
  // l'étendue de la trace.
  const arome = (id, ...a) => aromeP(false, id, ...a);
  // nouvelle demande à Open-Meteo, même si la prévision est connue (gardée en cas d'échec) ; le vent saisi n'est pas touché
  const recharger = (id, ...a) => aromeP(true, id, ...a);
  async function aromeP(force, id, a1, a2, a3, a4) {
    const [P, t0, t1] = typeof a1 === 'number' ? [[{ lat: a1, lon: a2 }], a3, a4] : [a1, a2, a3];
    const R = reperes(P), a = lire(id).arome;
    const couvre = !force && a && a.pts && a.pts.length && a.t0 <= t0 + 60e3 && a.t1 >= t1 - 60e3;
    let n;
    if (!R.ancres) {
      if (couvre && !a.tr && Math.abs(a.lat - R.c.lat) < 0.02 && Math.abs(a.lon - R.c.lon) < 0.02) return a;
      n = await telechargerArome(R.c.lat, R.c.lon, t0, t1);
    } else {
      const T = couvre && a.tr;
      if (T && T.ancres.length === R.ancres.length && T.locs.length === R.locs.length && R.locs.every((l, k) => distM({ lat: l[0], lon: l[1] }, { lat: T.locs[k][0], lon: T.locs[k][1] }) < 1500)) return a;
      const r = await telechargerSeries(R.locs, t0, t1);
      n = { lat: R.c.lat, lon: R.c.lon, t0, t1, modele: r.modele, pts: r.series[R.ancres[R.ancres.length >> 1][1]],
        tr: { ancres: R.ancres, locs: R.locs, series: r.series } };
    }
    const o2 = lire(id); o2.arome = n; if (!o2.mode) o2.mode = 'arome'; ecrire(id, o2);
    return n;
  }
  // vent retenu pour la séance : saisi s'il existe et choisi, sinon AROME (null si rien)
  function courant(id) {
    const o = lire(id);
    if (o.mode === 'saisi' && o.saisi && o.saisi.pts && o.saisi.pts.length) return { source: 'saisi', pts: o.saisi.pts, type: o.saisi.type, src: o.saisi.source || '' };
    if (o.mode === 'trace' && o.trace && o.trace.pts && o.trace.pts.length) return { source: 'trace', pts: o.trace.pts };
    if (o.arome && o.arome.pts && o.arome.pts.length) return { source: 'arome', pts: o.arome.pts, tr: o.arome.tr || null };
    return null;
  }
  function saisir(id, type, pts, source) { const o = lire(id); o.saisi = { type, pts, source: source || '' }; o.mode = 'saisi'; ecrire(id, o); }
  function utiliserTrace(id, pts) { const o = lire(id); o.trace = { pts }; o.mode = 'trace'; ecrire(id, o); }
  function refuserTrace(id) { const o = lire(id); o.traceNon = true; ecrire(id, o); }
  function revenirArome(id) { const o = lire(id); o.mode = 'arome'; ecrire(id, o); }

  // vent d'une série à l'instant t : interpolation linéaire (direction par le plus court chemin) ; constant si un seul point
  function aSerie(p, t) {
    if (!p || !p.length) return null;
    if (p.length === 1 || t <= p[0][0]) return { v: p[0][1], raf: p[0][2], dir: p[0][3] };
    if (t >= p[p.length - 1][0]) { const q = p[p.length - 1]; return { v: q[1], raf: q[2], dir: q[3] }; }
    let i = 0; while (i < p.length - 2 && p[i + 1][0] <= t) i++;
    const A = p[i], B = p[i + 1], f = (t - A[0]) / (B[0] - A[0]), dd = ((B[3] - A[3] + 540) % 360) - 180;
    return { v: A[1] + f * (B[1] - A[1]), raf: A[2] != null && B[2] != null ? A[2] + f * (B[2] - A[2]) : (A[2] ?? B[2]), dir: (A[3] + f * dd + 360) % 360 };
  }
  // mélange de deux vents (f = 0 : u, f = 1 : w)
  function melange(u, w, f) {
    if (!u || !w) return u || w;
    const dd = ((w.dir - u.dir + 540) % 360) - 180;
    return { v: u.v + f * (w.v - u.v), raf: u.raf != null && w.raf != null ? u.raf + f * (w.raf - u.raf) : (u.raf ?? w.raf), dir: (u.dir + f * dd + 360) % 360 };
  }
  // vent à l'instant t ; traversée : séries des deux repères qui encadrent t, mélangées selon le temps (la position du
  // rider entre ces repères)
  function a(W, t) {
    const T = W.tr; if (!T) return aSerie(W.pts, t);
    const A = T.ancres, S = k => aSerie(T.series[A[k][1]], t);
    if (t <= A[0][0]) return S(0);
    if (t >= A[A.length - 1][0]) return S(A.length - 1);
    let i = 0; while (i < A.length - 2 && A[i + 1][0] <= t) i++;
    return melange(S(i), S(i + 1), (t - A[i][0]) / (A[i + 1][0] - A[i][0]) || 0);
  }
  // résumé du vent sur [t0, t1] : moyenne, début, fin, direction moyenne
  function resume(W, t0, t1) {
    const n = 96, l = [];
    for (let k = 0; k <= n; k++) l.push(a(W, t0 + (t1 - t0) * k / n));
    return { v: l.reduce((s, x) => s + x.v, 0) / l.length, deb: l[0], fin: l[n], dir: dirMoy(l.map(x => [x.dir, x.v || 1])),
      raf: Math.max(...l.map(x => x.raf || 0)) || null };
  }

  // ---------- VMG, allures, manœuvres ----------
  // pts : [{ t, v (m/s), cap }] ; W : vent. Seuls comptent les points en mouvement (plus de 2,5 m/s, ≈ 5 nd).
  // Allures (angle au vent) : près < 70°, travers 70–110°, portant > 110°. VMG = v·cos(angle) ; meilleure VMG sur 10 s en ligne droite.
  const MOUV = 2.5, NOMS = ['près', 'travers', 'portant'];
  const allure = twa => twa < 70 ? 0 : twa <= 110 ? 1 : 2;
  // écart admis entre deux points (ms) : 5 s, ou 1,5 fois le pas habituel (12 s au plus) pour les montres qui n'enregistrent qu'un point toutes les 7 à 10 s
  const ecartMax = pts => { const l = pts.slice(1).map((p, i) => p.t - pts[i].t).sort((x, y) => x - y); return Math.max(5000, Math.min(12000, l[l.length >> 1] * 1.5)); };
  function analyse(pts, W) {
    const n = pts.length; if (n < 3 || !W) return null; const trou = ecartMax(pts), fin = 10000 + (trou > 5000 ? trou : 0);
    const twa = new Float32Array(n), rel = new Float32Array(n), up = new Float32Array(n), dt = new Float32Array(n), mouv = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const w = a(W, pts[i].t), r = ((w.dir - pts[i].cap + 540) % 360) - 180; // > 0 : vent par tribord
      rel[i] = r; twa[i] = Math.abs(r); up[i] = pts[i].v * Math.cos(rad(twa[i]));
      dt[i] = i < n - 1 ? Math.min(trou, pts[i + 1].t - pts[i].t) / 1000 : 0; mouv[i] = pts[i].v >= MOUV;
    }
    const temps = [0, 0, 0]; let sPres = 0, tPres = 0; const angP = { tribord: [0, 0], babord: [0, 0] };
    for (let i = 0; i < n; i++) {
      if (!mouv[i]) continue;
      const c = allure(twa[i]); temps[c] += dt[i];
      if (c === 0) { sPres += up[i] * dt[i]; tPres += dt[i]; const am = rel[i] > 0 ? angP.tribord : angP.babord; am[0] += twa[i] * dt[i]; am[1] += dt[i]; }
    }
    // meilleure VMG sur 10 s tenues en ligne droite, par amure, avec le cap tenu à ce moment-là ; un virage est écarté (cap à
    // plus de 20° de la moyenne) : jusqu'au 22/12/2026 l'élan d'un jibe comptait comme VMG au portant (10,7 nd au lieu de 7,0)
    const caps = { pres: { babord: null, tribord: null }, portant: { babord: null, tribord: null } }, ec = (x, y) => Math.abs(((x - y + 540) % 360) - 180);
    for (let i = 0, j = 0; i < n; i++) {
      if (j < i) j = i;
      while (j + 1 < n && pts[j + 1].t - pts[i].t <= fin) j++;
      const d = (pts[j].t - pts[i].t) / 1000; if (d < 9 || !mouv[i]) continue;
      let x = 0, y = 0, ok = true;
      for (let k = i; k < j; k++) {
        const e = pts[k + 1].t - pts[k].t; if (!mouv[k] || e > trou) { ok = false; break; }
        const c = rad(pts[k].cap), m = pts[k].v * e / 1000; x += m * Math.sin(c); y += m * Math.cos(c);
      }
      if (!ok) continue;
      const cap = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360, v = Math.hypot(x, y) / d;
      for (let k = i; k <= j; k++) if (ec(pts[k].cap, cap) > 20) { ok = false; break; }
      if (!ok) continue;
      const r = ((a(W, (pts[i].t + pts[j].t) / 2).dir - cap + 540) % 360) - 180, g = v * Math.cos(rad(Math.abs(r))), C = g > 0 ? caps.pres : caps.portant, am = r > 0 ? 'tribord' : 'babord';
      if (!C[am] || Math.abs(g) > C[am].vmg) C[am] = { vmg: Math.abs(g), cap, twa: Math.abs(r), v, t: pts[i].t };
    }
    const mieux = c => Math.max(c.babord ? c.babord.vmg : 0, c.tribord ? c.tribord.vmg : 0), bestUp = mieux(caps.pres), bestDown = mieux(caps.portant);
    const tot = temps[0] + temps[1] + temps[2];
    return { bestUp, bestDown, caps, vmgPres: tPres ? sPres / tPres : null, angTribord: angP.tribord[1] > 20 ? angP.tribord[0] / angP.tribord[1] : null,
      angBabord: angP.babord[1] > 20 ? angP.babord[0] / angP.babord[1] : null,
      allures: tot ? temps.map(x => x / tot) : [0, 0, 0], twa, rel };
  }
  // Meilleur angle au près : l'angle au vent le plus serré tenu 30 s en ligne droite (cap à moins de 20° de la moyenne), en mouvement.
  // Avec les deux amures : moyenne des deux = moitié de l'écart entre les deux bords ; une erreur sur la direction du vent s'annule.
  // Une seule amure : l'angle dépend de la direction prévue (approx). → { angle, approx, babord: {twa, t}, tribord } ou null
  function anglePres(pts, W) {
    const n = pts.length, R = { babord: null, tribord: null }; if (n < 10 || !W) return null;
    const ec = (x, y) => Math.abs(((x - y + 540) % 360) - 180), bon = p => p.v >= MOUV && !p.terre, trou = ecartMax(pts), fin = 30000 + (trou > 5000 ? trou : 3000);
    for (let i = 0, j = 0; i < n; i++) {
      if (j < i) j = i;
      while (j + 1 < n && pts[j].t - pts[i].t < 30000 && pts[j + 1].t - pts[i].t <= fin) j++;
      if (pts[j].t - pts[i].t < 29000 || !bon(pts[i])) continue;
      let x = 0, y = 0, ok = true;
      for (let k = i; k < j; k++) {
        const e = pts[k + 1].t - pts[k].t; if (!bon(pts[k]) || e > trou) { ok = false; i = k; break; }   // aucune fenêtre contenant k ne convient
        const c = rad(pts[k].cap), m = pts[k].v * e / 1000; x += m * Math.sin(c); y += m * Math.cos(c);
      }
      if (!ok) continue;
      const cap = (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
      for (let k = i; k <= j; k++) if (ec(pts[k].cap, cap) > 20) { ok = false; break; }
      if (!ok) continue;
      const r = ((a(W, (pts[i].t + pts[j].t) / 2).dir - cap + 540) % 360) - 180, am = r > 0 ? 'tribord' : 'babord', twa = Math.abs(r);
      if (twa < 90 && (!R[am] || twa < R[am].twa)) R[am] = { twa, t: pts[i].t };
    }
    if (!R.babord && !R.tribord) return null;
    const deux = !!(R.babord && R.tribord);
    return { angle: deux ? (R.babord.twa + R.tribord.twa) / 2 : (R.babord || R.tribord).twa, approx: !deux, ...R };
  }
  // ---------- relevés collés (page Holfuy, WindsUp…) ou fichier CSV ----------
  // Le texte est découpé en mots ; seuls comptent les relevés rattachés à une heure (14:15, 14h15), le reste (menus, titres,
  // publicités, code de page) est ignoré. Les relevés retenus ont tous la même forme (mêmes valeurs dans le même ordre),
  // les autres sont écartés. Colonnes : direction = points cardinaux ou degrés concordants ; vitesses rangées par dominance
  // (sur chaque ligne mini ≤ moyen ≤ rafale) ; température, pression, humidité écartées (unités ou plages).
  // Les en-têtes (CSV, ou libellés de lignes d'un tableau en colonnes comme Holfuy) priment sur ces déductions.
  const UNITES = { nd: 1 / 1.94384, kmh: 1 / 3.6, ms: 1 };
  const uniteDe = s => /(^|[^a-z])(nds?|n(?:oe|œ)uds?|kts?|knots?)([^a-z]|$)/i.test(s) ? 'nd' : /km\s?\/\s?h|\bkmh\b/i.test(s) ? 'kmh' : /\bm\s?\/\s?s\b/i.test(s) ? 'ms' : null;
  function mot(x) {
    const s = String(x).replace(/^[(\[]+|[)\],.:]+$/g, '');
    let m = /^(\d{1,2})(?::(\d{2})(?::\d{2})?|[hH](\d{2})?)$/.exec(s); // 14:15, 14h15, 14h
    if (m && +m[1] < 24 && +(m[2] || m[3] || 0) < 60) return { k: 't', h: +m[1], mi: +(m[2] || m[3] || 0) };
    if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) return { k: 'd', a: +m[1], mo: +m[2], j: +m[3] };
    if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) return { k: 'd', a: +m[3] < 100 ? 2000 + +m[3] : +m[3], mo: +m[2], j: +m[1] };
    if ((m = /^(-?\d+(?:[.,]\d+)?)(°c|°|nds?|kts?|km\/h|kmh|m\/s|%|hpa|mb)?$/i.exec(s))) return { k: 'n', v: parseFloat(m[1].replace(',', '.')), u: (m[2] || '').toLowerCase() };
    const c = POINTS.indexOf(s.toUpperCase().replace(/W/g, 'O'));
    if (c >= 0) return { k: 'c', v: c * 22.5 };
    if (/^(°c?|nds?|kts?|km\/h|kmh|m\/s|%|hpa|mb)$/i.test(s)) return { k: 'u', u: s.toLowerCase() };
    return { k: 'w', s };
  }
  const ecartDir = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  // rôle des colonnes : rows = relevés de même forme ({ k: 'n'|'c', v, u }) ; libs = en-têtes éventuels
  function attribuer(rows, libs = []) {
    const nc = rows[0].length, m = {}, pris = new Set();
    const prendre = (cle, j) => { if (m[cle] == null && !pris.has(j)) { m[cle] = j; pris.add(j); } };
    for (let j = 0; j < nc; j++) {
      const l = (libs[j] || '').toLowerCase(); if (!l) continue;
      if (/temp|°c|hum|press|hpa|pluie|rain|batt/.test(l)) pris.add(j);
      else if (/dir/.test(l)) prendre(rows[0][j].k === 'c' ? 'dirC' : 'dir', j);
      else if (/raf|gust|max|pointe/.test(l)) prendre('raf', j);
      else if (/min/.test(l)) prendre('min', j);
      else if (/moy|avg|aver|mean|vit|speed|vent|wind/.test(l)) prendre('v', j);
    }
    const col = j => rows.map(r => r[j]);
    for (let j = 0; j < nc; j++) if (rows[0][j].k === 'c') prendre('dirC', j);
    for (let j = 0; j < nc; j++) { // degrés : concordent avec les points cardinaux, ou marqués « ° »
      if (pris.has(j) || rows[0][j].k !== 'n') continue;
      const c = col(j);
      if (m.dirC != null ? c.filter((x, i) => x.v >= 0 && x.v <= 360 && ecartDir(x.v, rows[i][m.dirC].v) <= 50).length >= 0.8 * c.length : c.some(x => x.u === '°')) prendre('dir', j);
    }
    const cand = [];
    for (let j = 0; j < nc; j++) {
      if (pris.has(j) || rows[0][j].k !== 'n') continue;
      const c = col(j), u = (c.find(x => x.u) || {}).u || '', mx = Math.max(...c.map(x => x.v));
      if (/°c|%|hpa|mb/.test(u) || mx > 400) { pris.add(j); continue; }
      if (m.dir == null && m.dirC == null && mx > 90 && mx <= 360) { prendre('dir', j); continue; }
      cand.push(j);
    }
    const sous = (a, b) => rows.filter(r => r[a].v <= r[b].v + 1e-9).length >= 0.9 * rows.length; // a ≤ b sur presque toutes les lignes
    const moy = j => rows.reduce((s, r) => s + r[j].v, 0) / rows.length;
    if (m.v == null) {
      const s = cand.sort((a, b) => moy(a) - moy(b));
      if (s.length >= 3 && sous(s[0], s[1]) && sous(s[1], s[2])) { prendre('min', s[0]); prendre('v', s[1]); prendre('raf', s[2]); }
      else if (s.length >= 2 && sous(s[0], s[1])) { prendre('v', s[0]); prendre('raf', s[1]); }
      else if (s.length) prendre('v', s[0]);
    } else if (m.raf == null) { const r = cand.find(j => !pris.has(j) && sous(m.v, j)); if (r != null) prendre('raf', r); }
    const N = { min: 'mini (ignoré)', v: 'vent moyen', raf: 'rafales', dir: 'direction', dirC: m.dir != null ? 'direction en points (doublon)' : 'direction' };
    const noms = []; for (let j = 0; j < nc; j++) { const k = Object.keys(m).find(x => m[x] === j); noms.push(k ? N[k] : 'ignorée'); }
    return { m, noms };
  }
  // heure locale → instant : date lue dans le texte, sinon le jour (veille, jour même ou lendemain) le plus proche de la séance
  function instant(h, mi, d, t0, t1) {
    if (d) return +new Date(d.a, d.mo - 1, d.j, h, mi);
    let best = null;
    for (const k of [-1, 0, 1]) {
      const x = new Date(t0); x.setDate(x.getDate() + k); x.setHours(h, mi, 0, 0);
      const e = +x < t0 ? t0 - x : +x > t1 ? x - t1 : 0;
      if (!best || e < best.e) best = { t: +x, e };
    }
    return best.t;
  }
  function lireReleves(texte, t0, t1, opt = {}) {
    texte = String(texte || '').replace(/ /g, ' ');
    const lignes = texte.split(/\r?\n/).filter(l => l.trim()), tout = texte + ' ' + (opt.nom || '');
    const source = /winds-?up/i.test(tout) ? 'WindsUp' : /holfuy/i.test(tout) ? 'Holfuy' : '';
    const valeur = x => x.k === 'n' || x.k === 'c';
    let recs = [], ecartees = 0, libs = [], uniteTxt = null; // recs : { t, vals }
    const tete = lignes[0] || '', sep = [';', '\t', ','].find(s => tete.split(s).length >= 4 && /[a-z]/i.test(tete) && !tete.split(/[\s;,\t]+/).some(x => mot(x).k === 't'));
    if (sep) {
      // ---- CSV avec en-tête : colonne de temps (horodatage Unix, date et heure, ou heure seule) puis colonnes de valeurs
      const H = tete.split(sep).map(x => x.trim()), n = H.length; uniteTxt = uniteDe(tete);
      const L = lignes.slice(1).map(l => l.split(sep).map(x => x.trim()));
      let ok = L.filter(r => r.length === n || (r.length === n + 1 && r[n] === ''));
      const heureDe = s => s.split(/[\sT]+/).map(mot);
      const jt = H.findIndex((h, j) => /time|stamp|epoch|unix/i.test(h) && ok.filter(r => /^\d{9,13}$/.test(r[j])).length >= 0.5 * ok.length);
      const jd = H.findIndex((h, j) => j !== jt && ok.filter(r => heureDe(r[j]).some(x => x.k === 't')).length >= 0.5 * ok.length);
      if (jt < 0 && jd < 0) return { pts: [], erreur: "Aucune colonne d'heure reconnue dans le fichier." };
      ok = ok.filter(r => jt >= 0 ? /^\d{9,13}$/.test(r[jt]) : heureDe(r[jd]).some(x => x.k === 't'));
      ecartees = L.filter(r => r.length >= n - 1).length - ok.length; // lignes de données illisibles (le reste du fichier est ignoré sans le compter)
      const cols = [];
      for (let j = 0; j < n; j++) {
        if (j === jt || j === jd || /^id$|\bid\b|anemometer|station|spot/i.test(H[j])) continue;
        const ks = ok.map(r => mot(r[j]).k);
        if (ks.every(k => k === 'n') || ks.every(k => k === 'c')) cols.push(j);
      }
      libs = cols.map(j => H[j]);
      for (const r of ok) {
        let t;
        if (jt >= 0) { const x = +r[jt]; t = x > 1e12 ? x : x * 1000; }
        else { const ms = heureDe(r[jd]), h = ms.find(x => x.k === 't'), d = ms.find(x => x.k === 'd'); t = instant(h.h, h.mi, d, t0, t1); }
        recs.push({ t, vals: cols.map(j => mot(r[j])) });
      }
    } else {
      const parLigne = lignes.map(l => l.split(/[\s;|]+/).filter(Boolean).map(mot));
      const jT = parLigne.findIndex(l => l.filter(x => x.k === 't').length >= 3);
      if (jT >= 0) {
        // ---- tableau en colonnes (Holfuy) : une ligne d'heures, puis une ligne par mesure (autant de valeurs que d'heures),
        // son libellé (« Vitesse », « Rafales (nœud) », « Temp. (°C) »…) sur la même ligne ou sur la ligne d'avant
        const T = parLigne[jT].filter(x => x.k === 't'), d = parLigne.slice(0, jT + 1).flat().find(x => x.k === 'd'), rangs = [];
        const lib = l => l.filter(x => x.k === 'w' || x.k === 'u').map(x => x.k === 'u' ? x.u : x.s).join(' ');
        let attente = '';
        for (const l of parLigne.slice(jT + 1)) {
          const v = l.filter(valeur);
          if (l.filter(x => x.k === 't').length >= 3) break;
          if (v.length === T.length && v.every(x => x.k === v[0].k)) { rangs.push(v); libs.push((attente + ' ' + lib(l)).trim()); attente = ''; }
          else if (!v.length) attente += ' ' + lib(l);
          else attente = '';
        }
        if (!rangs.length) return { pts: [], erreur: 'Aucune ligne de valeurs sous les heures.' };
        T.forEach((h, i) => recs.push({ t: instant(h.h, h.mi, d, t0, t1), vals: rangs.map(r => r[i]) }));
        uniteTxt = uniteDe(libs.join(' ')) || uniteDe(texte);
      } else {
        // ---- relevés à la suite (WindsUp, tableau copié ligne à ligne) : heure puis valeurs ;
        // si le texte commence par des valeurs et finit par une heure, c'est que l'heure suit les valeurs
        const M = parLigne.flat();
        M.forEach((x, i) => { if (x.k === 'u' && i && M[i - 1].k === 'n' && !M[i - 1].u) M[i - 1].u = x.u; });
        const V = M.filter(x => x.k !== 'u'), iT = [];
        V.forEach((x, i) => { if (x.k === 't') iT.push(i); });
        if (!iT.length) return { pts: [], erreur: 'Aucune heure reconnue dans le texte.' };
        const finitParHeure = !V.slice(iT[iT.length - 1] + 1).some(valeur), commenceParValeur = V.slice(0, iT[0]).some(valeur);
        const avant = finitParHeure && commenceParValeur; // heure après les valeurs
        let d = null; const bruts = [];
        iT.forEach((it, q) => {
          const a = avant ? (q ? iT[q - 1] + 1 : 0) : it + 1, b = avant ? it : (iT[q + 1] ?? V.length);
          for (const x of V.slice(q ? iT[q - 1] : 0, it)) if (x.k === 'd') d = x;
          bruts.push({ h: V[it], d, vals: V.slice(a, b).filter(valeur) });
        });
        if (!avant && commenceParValeur) ecartees++;
        const forme = r => r.vals.map(x => x.k + (/°c|%|hpa|mb/.test(x.u) ? x.u : '')).join('');
        const nb = {}; bruts.forEach(r => { if (r.vals.length) { const f = forme(r); nb[f] = (nb[f] || 0) + 1; } });
        const dom = Object.keys(nb).sort((a, b) => nb[b] - nb[a])[0];
        if (!dom) return { pts: [], erreur: 'Aucune valeur de vent reconnue après les heures.' };
        // un relevé suivi de texte parasite (pied de page, publicité) garde ses premières valeurs s'il commence par la forme dominante
        const nd = nb[dom] && dom.match(/[a-z](°c|%|hpa|mb)?/g).length;
        for (const r of bruts) {
          const v = r.vals.length > nd && forme({ vals: r.vals.slice(0, nd) }) === dom ? r.vals.slice(0, nd) : r.vals;
          if (forme({ vals: v }) === dom) recs.push({ t: instant(r.h.h, r.h.mi, r.d, t0, t1), vals: v }); else ecartees++;
        }
        uniteTxt = uniteDe(texte);
      }
    }
    if (!recs.length || !recs[0].vals.length) return { pts: [], erreur: 'Aucune valeur de vent reconnue.' };
    const A = attribuer(recs.map(r => r.vals), libs), m = A.m;
    if (m.v == null || (m.dir == null && m.dirC == null)) return { pts: [], erreur: 'Colonnes de vent et de direction non reconnues.', colonnes: A.noms };
    const unite = opt.unite || uniteTxt || 'nd', k = UNITES[unite];
    const tous = recs.map(r => [r.t, r.vals[m.v].v * k, m.raf != null ? r.vals[m.raf].v * k : null, m.dir != null ? r.vals[m.dir].v % 360 : r.vals[m.dirC].v]);
    const dedans = tous.filter(p => p[0] >= t0 - 1800e3 && p[0] <= t1 + 1800e3).sort((a, b) => a[0] - b[0]).filter((p, i, l) => !i || p[0] !== l[i - 1][0]);
    const res = { pts: dedans, unite, uniteLue: !!(opt.unite || uniteTxt), colonnes: A.noms, ecartees, hors: tous.length - dedans.length, total: tous.length, source };
    if (!dedans.length) {
      const t = tous.map(p => p[0]), f = x => new Date(x).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
      res.erreur = `${tous.length} relevés lus, mais aucun pendant la séance (ils vont du ${f(Math.min(...t))} au ${f(Math.max(...t))}).`;
    }
    return res;
  }
  return { prevision, rose, serieA: aSerie, lire, cardinal, lireDir, arome, recharger, courant, saisir, utiliserTrace, refuserTrace, revenirArome, a, resume, analyse, anglePres, allure, NOMS, lireReleves, UNITES };
})();
