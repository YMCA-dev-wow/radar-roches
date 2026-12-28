// Parcours de régate d'une séance : manches (départ, arrivée), bouées et chiffres de chaque bord de parcours (page regate.html).
// Stockage par séance dans localStorage « radar.regate.<id> » : { manches: [{ t0, t1 (ms), axe (° saisi, null : bouées), marques: [{ type, lat, lon }] }] }
// Types de bouées : vent (au vent), deg (dégagement, juste après la bouée au vent), sous (sous le vent, ou milieu de la porte), autre.
// Dépend de manoeuvres.js pour proposer les bouées et compter les virements.
'use strict';
const Regate = (() => {
  const rad = Math.PI / 180, d180 = x => ((x % 360) + 540) % 360 - 180, CLE = 'radar.regate.';
  const NOMS = { vent: 'Au vent', deg: 'Dégagement', sous: 'Sous le vent', autre: 'Autre bouée' };
  const cap = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;
  const dist = (a, b) => Math.hypot((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) * 111195;
  const lire = id => { try { const o = JSON.parse(localStorage.getItem(CLE + id)); return o && Array.isArray(o.manches) ? o : { manches: [] }; } catch { return { manches: [] }; } };
  function ecrire(id, o) { if (o.manches.length) localStorage.setItem(CLE + id, JSON.stringify(o)); else localStorage.removeItem(CLE + id); }
  const moy = l => ({ lat: l.reduce((s, p) => s + p.lat, 0) / l.length, lon: l.reduce((s, p) => s + p.lon, 0) / l.length });

  // axe du parcours : de la bouée sous le vent à la bouée au vent, ou axe saisi → { cap, long (m, null sans bouées) } ou null
  function axe(m) {
    const v = m.marques.filter(b => b.type === 'vent'), s = m.marques.filter(b => b.type === 'sous'), deux = v.length && s.length, a = deux && moy(s), b = deux && moy(v);
    if (m.axe != null) return { cap: m.axe, long: deux ? dist(a, b) : null, saisi: true };
    return deux ? { cap: cap(a, b), long: dist(a, b) } : null;
  }

  // coins de la trace (Douglas-Peucker) : indices des points gardés, tol en mètres
  function coins(X, tol) {
    const out = [0], pile = [[0, X.length - 1]];
    while (pile.length) {
      const [a, b] = pile.pop(), [ax, ay] = X[a], [bx, by] = X[b], L = Math.hypot(bx - ax, by - ay); let m = 0, i = -1;
      for (let j = a + 1; j < b; j++) { const e = L > 1 ? Math.abs((bx - ax) * (ay - X[j][1]) - (ax - X[j][0]) * (by - ay)) / L : Math.hypot(X[j][0] - ax, X[j][1] - ay); if (e > m) { m = e; i = j; } }
      if (m < tol || i < 0) out.push(b); else pile.push([i, b], [a, i]);
    }
    return out;
  }
  // plus gros groupe de points à moins de r mètres les uns des autres → { p (milieu), n }
  function groupe(l, r) {
    let best = null; for (const c of l) { const g = l.filter(p => dist(p, c) < r); if (!best || g.length > best.n) best = { p: moy(g), n: g.length }; } return best;
  }

  // Proposition d'après la trace, entre a et b : départ, arrivée et bouées. W : vent (le plus sûr connu). → { t0, t1, marques } ou null
  // Les bouées sont les bouts de la zone de jeu dans l'axe du vent, là où la trace fait demi-tour.
  function proposer(pts, W, a, b) {
    const P = pts.filter(p => p.t >= a && p.t <= b && !p.terre); if (!W || P.length < 60) return null;
    let sx = 0, sy = 0; for (const p of P) { const d = Vent.a(W, p.t).dir * rad; sx += Math.sin(d); sy += Math.cos(d); } const D = Math.atan2(sx, sy);
    const k = Math.cos(P[0].lat * rad) * 111195, X = P.map(p => [(p.lon - P[0].lon) * k, (p.lat - P[0].lat) * 111195]), u = X.map(([x, y]) => x * Math.sin(D) + y * Math.cos(D));
    let mn = Infinity, mx = -Infinity; for (const x of u) { mn = Math.min(mn, x); mx = Math.max(mx, x); } const seuil = Math.max(120, .35 * (mx - mn));
    const E = []; let hi = 0, lo = 0, sens = 0;   // extrêmes alternés : { i, haut }
    for (let i = 1; i < u.length; i++) {
      if (u[i] > u[hi]) hi = i; if (u[i] < u[lo]) lo = i;
      if (sens >= 0 && u[hi] - u[i] > seuil && hi > lo - (sens ? 1e9 : 0)) { E.push({ i: hi, haut: true }); sens = -1; lo = i; }
      else if (sens <= 0 && u[i] - u[lo] > seuil) { E.push({ i: lo, haut: false }); sens = 1; hi = i; }
    }
    const H = E.filter(e => e.haut), B = E.filter((e, i) => !e.haut && i > 0); if (!H.length) return null;
    // en haut : un court bord de travers entre la bouée au vent et celle de dégagement
    const C = coins(X, 40), V = [], G = [], tv = [];
    for (const e of H) {
      let v = P[e.i], g = null, tV = e.i;
      for (let c = 1; c < C.length; c++) { const i = C[c - 1], j = C[c], l = dist(P[i], P[j]); if (Math.abs(P[i].t - P[e.i].t) > 180000 || u[i] < u[e.i] - 150 || u[j] < u[e.i] - 150 || l < 60 || l > 500) continue;
        const an = Math.abs(d180(cap(P[i], P[j]) - D / rad)); if (an > 60 && an < 130 && P[j].t >= P[e.i].t - 20000) { v = P[i]; g = P[j]; tV = i; break; } }
      V.push(v); tv.push(tV); if (g) G.push(g);
    }
    const marques = [], gv = groupe(V, 150), gg = G.length && G.length * 2 >= H.length ? groupe(G, 150) : null, gb = B.length ? groupe(B.map(e => P[e.i]), 150) : null;
    marques.push({ type: 'vent', ...gv.p }); if (gb && gg && dist(gg.p, gv.p) > 60) marques.push({ type: 'deg', ...gg.p }); if (gb) marques.push({ type: 'sous', ...gb.p });
    // départ : dernier creux avant le premier bord de près (attente derrière la ligne) ; arrivée : dernier passage de bouée
    let i0 = 0, m = tv[0]; for (let i = tv[0]; i >= 0; i--) { if (u[i] < u[m]) m = i; if (u[i] - u[m] > 60) { i0 = m; break; } if (!i) i0 = m; }
    const fin = E[E.length - 1], iF = fin.haut ? tv[tv.length - 1] : fin.i;
    return { t0: P[i0].t, t1: P[iF].t > P[i0].t ? P[iF].t : P[P.length - 1].t, axe: null, marques: marques.map(b => ({ type: b.type, lat: +b.lat.toFixed(6), lon: +b.lon.toFixed(6) })) };
  }

  // position à l'instant t
  function en(pts, t) {
    let lo = 0, hi = pts.length - 1; if (t <= pts[0].t) return { ...pts[0], t }; if (t >= pts[hi].t) return { ...pts[hi], t };
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t <= t) lo = m; else hi = m; } const a = pts[lo], b = pts[hi], f = (t - a.t) / (b.t - a.t);
    return { t, lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon), v: a.v + f * (b.v - a.v) };
  }
  // distance sous laquelle une bouée compte comme passée : 120 m, ou un cinquième du parcours (bouée placée à peu près, ou déplacée entre deux tours)
  const rayon = m => { const A = axe({ ...m, axe: null }); return Math.max(120, Math.min(350, A ? A.long / 5 : 0)); };
  // passages aux bouées dans l'ordre, au plus près de chacune. Au vent et sous le vent alternent ; le dégagement se cherche juste après la bouée au vent.
  function passages(pts, m) {
    const M = m.marques, R = rayon(m), Q = []; if (!M.length) return []; for (let t = m.t0; t <= m.t1; t += 1000) Q.push(en(pts, t));
    const aV = M.some(b => b.type === 'vent'), aS = M.some(b => b.type === 'sous'), L = [];
    M.forEach((b, k) => { if (b.type === 'deg' && aV) return; let v = null; for (const p of Q) { const d = dist(p, b); if (d >= R) { if (v) L.push(v); v = null; } else if (!v || d < v.d) v = { k, d, t: p.t, p }; } if (v) L.push(v); });
    L.sort((x, y) => x.t - y.t); const out = []; let extr = 'sous';   // parti d'en bas
    for (const x of L) {
      const ty = M[x.k].type, av = out[out.length - 1], alt = aV && aS && (ty === 'vent' || ty === 'sous');
      if (av && (av.k === x.k || alt && M[av.k].type === ty)) { if (x.d < av.d) out[out.length - 1] = x; continue; }
      if (alt) { if (extr === ty) continue; extr = ty; } out.push(x);
    }
    if (aV) for (let i = out.length - 1; i >= 0; i--) {
      if (M[out[i].k].type !== 'vent') continue; const fin = Math.min(out[i].t + 240000, out[i + 1] ? out[i + 1].t : m.t1); let v = null;
      M.forEach((b, k) => { if (b.type === 'deg') for (const p of Q) if (p.t > out[i].t + 10000 && p.t < fin) { const d = dist(p, b); if (d < R && (!v || d < v.d)) v = { k, d, t: p.t, p }; } });
      if (v && m.t1 - v.t > 20000) out.splice(i + 1, 0, v);
    }
    return out;
  }
  // Bords de parcours d'une manche → [{ nom, type, t0, t1, dist, direct, v, vmg (m/s), man (virements ou empannages) }] ; man : manœuvres de la séance
  // VMG parcours : progression dans l'axe du parcours ; hors de cet axe (dégagement, largue), vers la bouée suivante.
  function troncons(pts, m, man) {
    const A = axe(m), J = [{ t: m.t0, p: en(pts, m.t0), type: 'dep' }, ...passages(pts, m).map(x => ({ t: x.t, p: x.p, type: m.marques[x.k].type }))], f = en(pts, m.t1), der = J[J.length - 1];
    if (m.t1 - der.t > 60000 && dist(der.p, f) > rayon(m) || J.length === 1) J.push({ t: m.t1, p: f, type: 'arr' }); else { der.t = m.t1; der.p = f; }   // arrivée à la dernière bouée : le bord va jusqu'à l'heure d'arrivée
    const n = {}, L = [];
    for (let i = 1; i < J.length; i++) {
      const a = J[i - 1], b = J[i], T = (b.t - a.t) / 1000; if (T < 1) continue; let d = 0, q = a.p; for (const p of pts) if (p.t > a.t && p.t < b.t) { d += dist(q, p); q = p; } d += dist(q, b.p);
      const direct = dist(a.p, b.p), an = A ? Math.abs(d180(cap(a.p, b.p) - A.cap)) : null, type = a.type === 'vent' && b.type === 'deg' ? 'deg' : an == null ? 'bord' : an < 50 ? 'pres' : an > 130 ? 'portant' : 'largue';
      n[type] = (n[type] || 0) + 1; const prog = type === 'pres' || type === 'portant' ? direct * Math.abs(Math.cos(an * rad)) : direct;
      L.push({ nom: { deg: 'Dégagement', bord: 'Bord', pres: 'Près', portant: 'Portant', largue: 'Largue' }[type] + ' ' + n[type], type, t0: a.t, t1: b.t, dist: d, direct, v: d / T, vmg: prog / T, man: man ? man.filter(x => x.type !== 'droit' && x.t >= a.t && x.t < b.t).length : null });
    }
    return L;
  }
  // toute la manche : durée, distance, VMG moyennes au près et au portant (pondérées par le temps)
  function total(L) {
    const s = (l, f) => l.reduce((a, x) => a + f(x), 0), T = x => (x.t1 - x.t0) / 1000, V = k => { const l = L.filter(x => x.type === k), t = s(l, T); return t ? s(l, x => x.vmg * T(x)) / t : null; }, t = s(L, T), d = s(L, x => x.dist);
    return { t, dist: d, direct: s(L, x => x.direct), v: t ? d / t : 0, pres: V('pres'), portant: V('portant'), man: L.some(x => x.man != null) ? s(L, x => x.man || 0) : null };
  }
  // axe du parcours de la manche en cours à l'instant t (étiquettes du rejeu), null hors manche
  const axeA = (o, t) => { const m = o.manches.find(x => t >= x.t0 && t <= x.t1); return m ? axe(m) : null; };
  return { NOMS, lire, ecrire, axe, axeA, proposer, passages, troncons, total, en, dist, cap };
})();
