// Prototype (annoter.html et annotation_vagues/) : vagues d'une séance de surf, surfoil, SUP foil ou beachstart, d'après la trace seule.
//   glisse  = portion continue au-dessus de la vitesse de take-off : un take-off (ou un départ de plage) ;
//   vague   = portion d'une glisse qui avance dans le sens des vagues ; retour au large = portion qui recule ;
//   essai   = glisse trop lente ou trop courte pour compter (champ « courte »).
// Seuils réglés sur les annotations du 28/12/2026 : 3 séances de surf, 9 en surfoil et beachstart.
// Le découpage suit la distance parcourue le long de l'axe des vagues : un virage sur la vague ne la coupe pas,
// un retour d'au moins RECUL mètres, si.
'use strict';
const Vagues = (() => {
  const VERSION = 2;
  const DEF = { debut: 10, fin: 7, finS: 3, dureeMin: 5, avance: 10, recul: 12, vagueS: 4,   // km/h, km/h, s, s, m, m, s
    rapide: 13, rapideS: 20, derive: 60,                        // foil : au moins 20 s au-dessus de 13 km/h ; dérive retirée à partir de 60 s
    depart: 4, departS: 6, finP: 5, distMin: 20 };              // surf : voir bornesSurf (km/h, s, s, m)
  const rad = Math.PI / 180, d180 = x => ((x % 360) + 540) % 360 - 180;
  const FOIL = /foil|beach|dock|prone/i, PLAGE = /beach|dock/i;

  // 1 point par seconde, en mètres autour du départ ; trou : plus de 10 s sans mesure
  function secondes(P) {
    const T0 = P[0].t, n = Math.floor((P[P.length - 1].t - T0) / 1000), k = Math.cos(P[0].lat * rad) * 111195, A = new Array(n + 1);
    for (let s = 0, i = 0; s <= n; s++) {
      const t = T0 + s * 1000; while (i < P.length - 2 && P[i + 1].t <= t) i++;
      const a = P[i], b = P[i + 1], f = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
      A[s] = { t, x: (a.lon + f * (b.lon - a.lon) - P[0].lon) * k, y: (a.lat + f * (b.lat - a.lat) - P[0].lat) * 111195, v: (a.v + f * (b.v - a.v)) * 3.6, trou: b.t - a.t > 10000 };
    }
    const v = A.map(p => p.v); for (let s = 1; s < n; s++) A[s].v = (v[s - 1] + v[s] + v[s + 1]) / 3;
    return A;
  }

  function glisses(A, o) {
    const G = []; let a = -1, bas = 0;
    const clore = b => { if (b - a >= o.dureeMin) G.push([a, b]); a = -1; bas = 0; };
    for (let s = 0; s < A.length; s++) {
      if (a < 0) { if (!A[s].trou && A[s].v > o.debut) { a = s; while (a > 0 && a > s - 4 && !A[a - 1].trou && A[a - 1].v > o.fin && A[a - 1].v < A[a].v) a--; } continue; }
      if (A[s].trou) { clore(s - 1 - bas); continue; }
      if (A[s].v < o.fin) { if (++bas >= o.finS) clore(s - bas); } else bas = 0;
    }
    if (a >= 0) clore(A.length - 1 - bas);
    return G;
  }

  // Cap le plus fréquent (± 30°) des caps donnés [[cap, poids]] : { cap, net } ; net = part des caps à moins de 60°
  function dominant(C) {
    let tot = 0, best = -1, c0 = 0; for (const [, w] of C) tot += w; if (!tot) return null;
    for (let c = 0; c < 360; c += 5) { let q = 0; for (const [x, w] of C) q += w * Math.max(0, 1 - Math.abs(d180(x - c)) / 45); if (q > best) { best = q; c0 = c; } }
    let x = 0, y = 0, pr = 0; for (const [c, w] of C) if (Math.abs(d180(c - c0)) < 60) { pr += w; x += w * Math.sin(c * rad); y += w * Math.cos(c * rad); }
    return { cap: (Math.atan2(x, y) / rad + 360) % 360, net: pr / tot };
  }

  // Surf : la vague commence quand la planche démarre, et finit au dernier point GPS qui avance vers la plage :
  // dès qu'un segment repart vers le large, il est exclu. min : fin de la vague d'avant. → [début, fin (indices de A), heure exacte de fin]
  function bornesSurf(P, A, a, b, ux, uy, o, min) {
    const lim = Math.max(min + 1, a - o.departS); while (a > lim && !A[a - 1].trou && A[a - 1].v > o.depart && A[a - 1].v <= A[a].v + .3) a--;
    const T0 = A[0].t, k = Math.cos(P[0].lat * rad), z = i => P[i].lon * k * ux + P[i].lat * uy, der = A[b].t + o.finP * 1000;
    let i = P.findIndex(p => p.t >= A[a].t - 500), f = i; for (let j = i; j < P.length && P[j].t <= A[b].t; j++) if (P[j].v > P[f].v) f = j;   // du pic de vitesse…
    while (f > i && z(f) <= z(f - 1)) f--;
    while (f + 1 < P.length && P[f + 1].t <= der && P[f + 1].t - P[f].t <= 15000 && z(f + 1) > z(f)) f++;   // … tant que le segment suivant va vers la plage
    return [a, Math.max(a, Math.min(A.length - 1, Math.round((P[f].t - T0) / 1000))), P[f].t, f > i];
  }

  function sens(A, G, plage) {
    // surf : caps des 2 à 7 premières secondes. Départ de plage ou de ponton : on part vers le large, sens opposé.
    const C = []; for (const [a, b] of G) { const i = a + 1, j = Math.min(b, a + (plage ? 9 : 7)), x = A[j].x - A[i].x, y = A[j].y - A[i].y, d = Math.hypot(x, y); if (d > 6) C.push([(Math.atan2(x, y) / rad + 360 + (plage ? 180 : 0)) % 360, 1]); }
    return dominant(C);
  }

  // → { cap, net, glisses: [{ t0, t1, plage, vagues: [{ t0, t1, n, dist, vmax }] }] , total… }
  function detecter(P, sport, opt) {
    const o = { ...DEF, ...opt }, foil = FOIL.test(sport || ''), plage = o.plage ?? PLAGE.test(sport || '');
    const vide = { version: VERSION, cap: null, net: 0, glisses: [], takeoffs: 0, vagues: 0, reconnectees: 0, courtes: 0, chaine: 0 };
    if (!P || P.length < 30) return vide;
    const A = secondes(P), G = glisses(A, foil ? o : { ...o, dureeMin: Math.min(3, o.dureeMin) }); if (!G.length) return vide;
    const S = o.cap != null ? { cap: o.cap, net: 1 } : sens(A, G, plage); if (!S) return vide;
    const ux = Math.sin(S.cap * rad), uy = Math.cos(S.cap * rad), R = [], portion = (i, j, n) => { let d = 0, m = 0; for (let s = i; s <= j; s++) { m = Math.max(m, A[s].v); if (s > i) d += Math.hypot(A[s].x - A[s - 1].x, A[s].y - A[s - 1].y); } return { t0: A[i].t, t1: A[j].t, n, dist: d, vmax: m }; };
    if (!foil) {   // surf : une seule vague par glisse
      let min = -1; for (const [a0, b0] of G) { const [a, b, fin, avance] = bornesSurf(P, A, a0, b0, ux, uy, o, min); min = b; if (avance && b - a >= 2) R.push({ t0: A[a].t, t1: fin, courte: Math.hypot(A[b].x - A[a].x, A[b].y - A[a].y) < o.distMin, large: false, vagues: [{ ...portion(a, b, 1), t1: fin }] }); }
    } else for (const [a, b] of G) {
      const z = []; let vite = 0; for (let s = a; s <= b; s++) { z.push(A[s].x * ux + A[s].y * uy); if (A[s].v > o.rapide) vite++; }
      const z0 = z.slice(), nz = z.length;
      if (nz >= o.derive) {   // vol long : on retire l'avancée régulière. Avec des vagues de biais, on surfe longtemps parallèle à la côte : une reconnexion se voit à l'écart, pas à un vrai recul
        let sx = 0, sy = 0, sxy = 0, sxx = 0; z.forEach((v, i) => { sx += i; sy += v; sxy += i * v; sxx += i * i; }); const p = (nz * sxy - sx * sy) / (nz * sxx - sx * sx); for (let i = 0; i < nz; i++) z[i] -= p * i;
      }
      // points de retournement de l'avancée
      const V = []; let bas = 0, haut = 0, monte = null;
      const ajoute = (i, j) => { if (z[j] - z[i] >= o.avance && j - i >= o.vagueS) V.push([a + i, a + j]); };
      for (let i = 1; i < z.length; i++) {
        if (monte !== false && z[i] > z[haut]) haut = i;
        if (monte !== true && z[i] < z[bas]) bas = i;
        if (monte !== true && z[i] - z[bas] >= o.recul) { monte = true; haut = i; }
        else if (monte !== false && z[haut] - z[i] >= o.recul) { if (monte) ajoute(bas, haut); monte = false; bas = i; }
      }
      if (monte) ajoute(bas, haut);
      R.push({ t0: A[a].t, t1: A[b].t, courte: vite < o.rapideS, large: !!V.length && z0[V[0][0] - a] < z0[0] - o.recul, vagues: V.map(([i, j], n) => portion(i, j, n + 1)) });
    }
    const av = R.filter(g => g.vagues.length && !g.courte), nb = av.reduce((q, g) => q + g.vagues.length, 0);
    return { version: VERSION, cap: S.cap, net: S.net, glisses: R, takeoffs: av.length, vagues: nb, reconnectees: nb - av.length, courtes: R.filter(g => g.courte).length, chaine: Math.max(0, ...av.map(g => g.vagues.length)) };
  }
  // Sports à voile légère (wing, parawing) : bords au portant assez longs pour être un surf. ventA(t) → { dir } (d'où vient le vent).
  // Seuils tirés des annotations de fin 2026 : 80 % des surfs retrouvés, 7 détections sur 10 justes, à confirmer à la main.
  function portants(P, ventA, opt) {
    const o = { angle: 115, vit: 15, trouS: 3, dureeMin: 15, ...opt }; if (!P || P.length < 30) return [];
    const A = secondes(P), n = A.length - 1, R = []; let a = -1, z = -1;
    const clore = () => { if (a >= 0 && z - a >= o.dureeMin) R.push({ t0: A[a].t, t1: A[z].t }); a = -1; };
    for (let s = 0; s <= n; s++) {
      const u = A[Math.max(0, s - 3)], w = A[Math.min(n, s + 3)], W = A[s].v > o.vit && !A[s].trou ? ventA(A[s].t) : null;
      if (W && Math.abs(d180(Math.atan2(w.x - u.x, w.y - u.y) / rad - W.dir)) > o.angle) { if (a < 0) a = s; z = s; } else if (a >= 0 && s - z > o.trouS) clore();
    }
    clore(); return R;
  }
  return { VERSION, DEF, detecter, portants };
})();
if (typeof module !== 'undefined') module.exports = Vagues;
