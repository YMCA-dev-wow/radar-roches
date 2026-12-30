// Jibes et tacks d'une séance de sport à vent, d'après la trace et le vent (vent.js).
// Une manœuvre se lit entre deux bords stables. Son type vient de la trajectoire AU DÉBUT, tant que le rider avance encore :
//   il abat (s'éloigne du vent) → jibe ; il lofe (vient vers le vent) → tack ;
//   il tombe en fin de virage et met plus de 2 min à repartir, ou ne repart pas → jibe ou tack raté, si l'axe du vent était passé ;
//   il s'arrête dans le virage et ne navigue presque plus ensuite → fin de session, pas comptée ;
//   il s'arrête sans avoir tourné, puis repart de l'autre côté → « droit » : chute en ligne droite, comptée ni l'un ni l'autre.
// Deux vitesses mini par manœuvre, comparées au seuil du sport (Plus → Sports) à l'affichage, pas ici :
//   vir  : jusqu'à ce que le nouveau bord soit pris (cap à 60° au-delà du vent arrière en jibe, à 40° du vent en tack), puis 8 s de plus → « réussi » ;
//   vmin : relance comprise, jusqu'au bord stable suivant → « enchaîné ». Une chute plus de 8 s après la prise du nouveau bord ne fait donc pas rater la manœuvre.
'use strict';
const Manoeuvres = (() => {
  const VERSION = 6;            // à augmenter quand la détection change (résultats en cache recalculés)
  const ROT_MIN = 30;           // virage (°) à partir duquel la manœuvre est engagée
  const TROU_MAX = 120;         // s entre les deux bords ; au-delà c'est une pause (la fin du premier est quand même examinée : chutes)
  const FIN = 30;               // s : arrêté dans le virage, puis moins que ça de navigation jusqu'à la fin de la trace → descente de la planche, pas une manœuvre
  const TENIR = 8;              // s après la prise du nouveau bord où la vitesse compte encore pour « réussi »
  const AXE = 25;               // ° : bord presque face au vent ou plein vent arrière, amure incertaine
  const rad = Math.PI / 180, d180 = x => ((x % 360) + 540) % 360 - 180;
  const cap = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;
  const dist = (a, b) => Math.hypot((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) * 111195;

  // trace à 1 point par seconde (at) et bords stables G [{ a, b (s, fenêtres de 10 s), c0 (cap au début), c (cap à la fin) }] ; null : trop court
  function stables(pts) {
    // trace à 1 point par seconde (positions interpolées) ; coupures de plus de 15 s : pas de bord à cheval dessus
    const T0 = pts[0].t, n = Math.floor((pts[pts.length - 1].t - T0) / 1000), at = new Array(n + 1);
    for (let s = 0, i = 0; s <= n; s++) {
      const t = T0 + s * 1000; while (i < pts.length - 2 && pts[i + 1].t <= t) i++;
      const a = pts[i], b = pts[i + 1], f = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
      at[s] = { t, lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon), v: a.v + f * (b.v - a.v), trou: b.t - a.t > 15000 };
    }
    // vitesse minimale d'un bord : moitié de la vitesse habituelle, entre 3 et 5 nd (dériveur ou planche lente ≠ foil)
    const vs = pts.map(p => p.v).filter(v => v > 1.5).sort((a, b) => a - b); if (vs.length < 30) return null;
    const vB = Math.max(1.5, Math.min(2.5, vs[vs.length >> 1] / 2));
    // bords : cap constant sur 10 s, prolongé tant qu'il ne s'écarte pas de plus de 45° du cap du bord ; 15 s au moins
    const L = [];
    for (let s = 0; s + 10 <= n; s++) {
      const a = at[s], m = at[s + 5], b = at[s + 10];
      if (a.trou || m.trou || b.trou || dist(a, b) < 10 * vB || dist(a, b) > 300 || dist(a, m) < 3.5 * vB || dist(m, b) < 3.5 * vB || Math.abs(d180(cap(m, b) - cap(a, m))) > 30) continue;
      const c = cap(a, b), l = L[L.length - 1];
      if (l && s - l.b <= 2 && Math.abs(d180(c - l.c)) < 45) { l.b = s; l.c = (l.c + d180(c - l.c) * .3 + 360) % 360; l.h.push(l.c); } else L.push({ a: s, b: s, c0: c, c, h: [c] });
    }
    const G = L.filter(l => l.b - l.a >= 5);
    for (const l of G) l.c = l.h[Math.max(0, l.h.length - 5)];   // cap du bord 4 s avant sa fin : le début du virage n'y est pas
    return { at, n, G };
  }

  // Empannage en douceur (dériveur, planche au portant) : le cap tourne lentement sans perte de vitesse, le bord stable le traverse sans s'arrêter.
  // Bord coupé là où deux caps tenus 15 s au moins, écartés de JIBE_DOUX au moins, encadrent le vent arrière.
  const JIBE_DOUX = 45;
  const capMed = l => { const r = l[l.length >> 1], q = l.map(c => d180(c - r)).sort((x, y) => x - y); return (r + q[q.length >> 1] + 360) % 360; };
  function separer({ at, n, G }, W) {
    const L = [];
    for (const g of G) {
      if (g.b - g.a < 30) { L.push(g); continue; }
      const C = [], R = [], runs = []; for (let s = g.a; s <= g.b; s++) { const c = cap(at[s], at[Math.min(n, s + 10)]); C.push(c); R.push(d180(Vent.a(W, at[s].t).dir - c)); }
      for (let i = 0, j; i < R.length; i = j) { for (j = i; j < R.length && R[j] > 0 === R[i] > 0; j++); if (j - i < 15) continue; const p = runs[runs.length - 1]; if (p && p.s === R[i] > 0) p.j = j; else runs.push({ i, j, s: R[i] > 0 }); }
      let deb = 0, p = runs[0]; const morceau = (i, j) => L.push({ doux: i > 0, a: g.a + i, b: g.a + j, c0: C[i], c: C[Math.max(i, j - 4)] });
      for (let k = 1; k < runs.length; k++) {
        const q = runs[k], c1 = capMed(C.slice(Math.max(p.i, p.j - 60), p.j)), c2 = capMed(C.slice(q.i, Math.min(q.j, q.i + 60)));
        let arr = true; for (let i = p.j - 1; i <= q.i; i++) if (Math.abs(R[i]) < 90) arr = false;
        if (!arr || p.s === q.s || Math.abs(d180(c2 - c1)) < JIBE_DOUX) { p = { i: p.i, j: q.j, s: q.s }; continue; }
        let e = p.j - 1, d = q.i; while (e > p.i && Math.abs(d180(C[e] - c1)) > 15) e--; while (d < q.j - 1 && Math.abs(d180(C[d] - c2)) > 15) d++;
        if (e - deb >= 5) morceau(deb, e); deb = d; p = { i: d, j: q.j, s: q.s };
      }
      if (!deb) L.push(g); else if (C.length - 1 - deb >= 5) morceau(deb, C.length - 1);
    }
    return { at, n, G: L };
  }

  // Changement de cap durable sans changer d'amure (abattée à la bouée au vent, lofée à la bouée sous le vent) : le virage est trop progressif pour
  // arrêter un bord stable. Bord coupé là où deux caps tenus 15 s au moins sont écartés de VIRAGE_BORD au moins ; le virage n'est dans aucun des deux.
  const VIRAGE_BORD = 35;
  function couper(at, l) {
    const N = l.b - l.a - 10; if (N < 30) return [l];
    const C = []; for (let s = l.a; s <= l.b - 10; s++) { const c = cap(at[s], at[s + 10]), p = C[C.length - 1]; C.push(p == null ? c : p + d180(c - p)); }   // cap continu
    const S = [0], S2 = [0]; for (const c of C) { S.push(S[S.length - 1] + c); S2.push(S2[S2.length - 1] + c * c); }
    const err = (i, j) => S2[j] - S2[i] - (S[j] - S[i]) ** 2 / (j - i); let k = 0, mx = Infinity;
    for (let i = 15; i <= C.length - 15; i++) { const x = err(0, i) + err(i, C.length); if (x < mx) { mx = x; k = i; } }
    const c1 = capMed(C.slice(Math.max(0, k - 60), k)), c2 = capMed(C.slice(k, k + 60)); if (Math.abs(d180(c2 - c1)) < VIRAGE_BORD) return [l];
    let e = k - 1, d = k; while (e > 0 && Math.abs(d180(C[e] - c1)) > 15) e--; while (d < C.length - 1 && Math.abs(d180(C[d] - c2)) > 15) d++;
    const f = Math.min(e + 10, Math.max(e, (e + 10 + d) >> 1)), g = Math.max(d, f);   // caps mesurés sur 10 s : les deux morceaux ne se recouvrent pas
    return [...(e >= 5 ? couper(at, { a: l.a, b: l.a + f }) : []), ...(C.length - 1 - d >= 5 ? couper(at, { a: l.a + g, b: l.b }) : [])];
  }

  // Bords pour l'affichage → [{ t0, t1, lat, lon (milieu), cap (de bout en bout, °), ang (au vent, 0-180), v (moyenne, m/s) }]
  // entiers : bords non coupés aux empannages en douceur (direction du vent d'après la trace : le vent n'y est pas encore sûr).
  // Deux bords stables qui se suivent sans virage n'en font qu'un ; un bord qui change durablement de cap en fait plusieurs (couper).
  function bords(pts, W, entiers) {
    const z = W && pts && pts.length >= 30 ? stables(pts) : null; if (!z) return [];
    const { at, n, G } = entiers ? z : separer(z, W), capB = l => cap(at[l.a], at[l.b]), L = [];
    for (const g of G) { const l = { a: g.a, b: Math.min(n, g.b + 10) }, p = L[L.length - 1]; if (p && l.a - p.b < 5 && Math.abs(d180(capB(l) - capB(p))) < 25) p.b = l.b; else L.push(l); }
    return (entiers ? L : L.flatMap(l => couper(at, l))).map(l => {
      let v = 0; for (let s = l.a; s <= l.b; s++) v += at[s].v; const m = at[(l.a + l.b) >> 1], c = capB(l);
      return { t0: at[l.a].t, t1: at[l.b].t, t: m.t, lat: m.lat, lon: m.lon, cap: c, ang: Math.abs(d180(Vent.a(W, m.t).dir - c)), v: v / (l.b - l.a + 1) };
    });
  }
  // Direction du vent d'après la trace : deux bords de près qui se suivent, un sur chaque amure, encadrent le vent ; il vient du milieu des deux caps.
  // Suppose le même angle au vent sur les deux amures (faux avec un fort courant). W : vent prévu, qui départage le près du portant (juste à 80° près)
  // et garde ses vitesses. → { pts: [[t, v, raf, dir]], dir (moyenne), ecart (avec W, °, signé), n (paires), disp (dispersion, °) } ou null
  function ventTrace(pts, W) {
    const B = bords(pts, W, true).filter(b => b.t1 - b.t0 >= 25000), L = [];
    for (let i = 1; i < B.length; i++) {
      const a = B[i - 1], b = B[i], ec = d180(b.cap - a.cap); if (b.t0 - a.t1 > 120000 || Math.abs(ec) < 65 || Math.abs(ec) > 130) continue;
      const t = (a.t1 + b.t0) / 2, d = (a.cap + ec / 2 + 360) % 360; if (Math.abs(d180(d - Vent.a(W, t).dir)) > 80) continue;
      L.push({ t, d, p: Math.min(300000, a.t1 - a.t0, b.t1 - b.t0) / 1000 });
    }
    const med = (l, r) => { const q = l.map(x => [d180(x.d - r), x.p]).sort((x, y) => x[0] - y[0]), T = q.reduce((s, x) => s + x[1], 0); let s = 0; for (const x of q) if ((s += x[1]) >= T / 2) return (r + x[0] + 360) % 360; };
    if (L.length < 2) return null;
    // paires isolées écartées : virage de bouée, bord de largue
    const loc = x => med(L.filter(y => Math.abs(y.t - x.t) < 30 * 60000), x.d), G = L.filter(x => { const l = L.filter(y => Math.abs(y.t - x.t) < 30 * 60000); return l.length < 3 ? Math.abs(d180(x.d - med(L, x.d))) < 25 : Math.abs(d180(x.d - loc(x))) < 20; });
    if (G.length < 2 || G.length < L.length / 2) return null;
    const lis = t => { let x = 0, y = 0; for (const g of G) { const w = g.p * Math.exp(-(((g.t - t) / 600000) ** 2) / 2) + 1e-9; x += w * Math.sin(g.d * rad); y += w * Math.cos(g.d * rad); } return (Math.atan2(x, y) / rad + 360) % 360; };
    const ts = [pts[0].t, ...G.map(g => g.t), pts[pts.length - 1].t].filter((t, i, l) => !i || t - l[i - 1] > 1000), P = ts.map(t => { const w = Vent.a(W, t), g = t <= G[0].t ? G[0].t : t >= G[G.length - 1].t ? G[G.length - 1].t : t; return [Math.round(t), w.v, w.raf, Math.round(lis(g) * 10) / 10]; });
    const ec = G.map(g => d180(g.d - Vent.a(W, g.t).dir)).sort((x, y) => x - y), disp = G.map(g => Math.abs(d180(g.d - lis(g.t)))).sort((x, y) => x - y);
    let x = 0, y = 0; for (const g of G) { x += g.p * Math.sin(g.d * rad); y += g.p * Math.cos(g.d * rad); }
    return { pts: P, dir: (Math.atan2(x, y) / rad + 360) % 360, ecart: ec[ec.length >> 1], ecartMax: Math.max(...ec.map(Math.abs)), n: G.length, sur: L.length, disp: disp[disp.length >> 1] };
  }
  const reussi = (m, seuil) => m.vir >= seuil, enchaine = (m, seuil) => m.vmin >= seuil;
  // angles autour d'une manœuvre → { avant, apres (au vent, °), entre (entre les deux caps, 0-180) } ou null. B : bords()
  function angles(B, m) {
    const a = B.filter(b => b.t0 < m.t0 && b.t1 >= m.t0 - 1000).pop(), p = B.find(b => b.t0 > m.t0 && b.t0 <= m.t1 && b.t1 >= m.t1 - 1000);
    return a && p ? { avant: Math.round(a.ang), apres: Math.round(p.ang), entre: Math.round(Math.abs(d180(a.cap - p.cap))) } : null;
  }

  // pts : [{ t (ms), lat, lon, v (m/s) }] ; W : vent. → [{ t, type: 'jibe'|'tack'|'droit', ve, vmin, vs (m/s), rot (°), amure: 'babord'|'tribord', lat, lon, t0, t1 }]
  function detecter(pts, W) {
    if (!W || !pts || pts.length < 30) return [];
    const z = stables(pts); if (!z) return []; const { at, n, G } = separer(z, W), R = [];
    // bord suivi d'une longue pause ou de rien : virage engagé au-delà de l'axe du vent, puis arrêt → manœuvre ratée ; sinon rien.
    // Moins de 3 min de trace après l'arrêt : retour au bord, pas une chute.
    // vitesse la plus basse entre la seconde a et la prise du nouveau bord : cap atteint sans saut (une chute fait sauter le cap du GPS)
    // et tenu à la seconde suivante ; bord jamais pris avant fin : jusqu'à fin
    const virage = (a, fin, type, rx) => {
      let v = at[a].v, tenu = false, r0 = Math.abs(rx); for (let s = a + 1; s < fin; s++) {
        v = Math.min(v, at[s].v); if (type === 'droit') continue; const r = d180(Vent.a(W, at[s].t).dir - cap(at[s - 1], at[s + 1])) * Math.sign(rx);
        const pris = r < 0 && (type === 'jibe' ? r >= -120 : r <= -40 && r > -120); if (pris && tenu) { for (const q = Math.min(n, s + TENIR); s < q;) v = Math.min(v, at[++s].v); return v; } tenu = pris && Math.abs(d180(r - r0)) < 90; r0 = r;
      }
      return Math.min(v, at[fin].v);
    };
    const chute = x => {
      const rx = d180(Vent.a(W, at[x.b].t).dir - x.c); if (Math.abs(rx) < AXE || Math.abs(rx) > 180 - AXE) return;
      let ve = 0; for (let s = x.b; s < x.b + 10; s++) ve += at[s].v / 10;
      const lent = ve * .4, stop = Math.max(.8, ve * .2); let rot = 0, c = x.c, s = x.b, bas = false;
      for (; s + 2 <= n && s < x.b + 45; s++) {
        if (at[s].trou || at[s + 2].trou) return;
        if (s > x.b + 2 && (at[s].v + at[s + 1].v + at[s + 2].v) / 3 < lent) { bas = true; break; }
        const q = cap(at[s], at[s + 2]); if (Math.abs(rot) < 180) rot += d180(q - c); c = q;
      }
      if (!bas || n - s < 180) return;
      const versVent = rot > 0 === rx > 0, r = Math.abs(rot), fin = Math.min(n, s + 12); if (r < (versVent ? Math.abs(rx) : 180 - Math.abs(rx)) + 10) return;
      let e = s; for (let i = x.b; i <= fin; i++) if (at[i].v < at[e].v) e = i; if (at[e].v > stop) return;   // seulement ralenti
      R.push({ t: at[e].t, type: versVent ? 'tack' : 'jibe', ve, vmin: at[e].v, vir: Math.max(at[e].v, virage(x.b, fin, versVent ? 'tack' : 'jibe', rx)), vs: at[fin].v, rot: Math.round(rot), amure: rx > 0 ? 'tribord' : 'babord', arret: true, lat: at[e].lat, lon: at[e].lon, t0: at[x.b].t, t1: at[fin].t });
    };
    for (let k = 1; k <= G.length; k++) {
      const x = G[k - 1], y = G[k]; if (!y || y.a - (x.b + 10) > TROU_MAX) { chute(x); continue; }
      const dir = Vent.a(W, at[x.b].t).dir, rx = d180(dir - x.c), ry = d180(dir - y.c0), ch = Math.abs(d180(y.c0 - x.c)); // > 0 : vent par tribord
      // caps tenus de part et d'autre du vent arrière : jibe même si le virage est faible ou déjà commencé au début du bord suivant
      const tenu = (a, b) => { const l = []; for (let s = a; s <= b; s++) l.push(cap(at[s], at[Math.min(n, s + 10)])); return capMed(l); }, cx = tenu(Math.max(x.a, x.b - 60), x.b), cy = tenu(y.a, Math.min(y.b, y.a + 60)), sx = d180(dir - cx), sy = d180(dir - cy);
      const doux = sx > 0 !== sy > 0 && Math.abs(sx) > 90 && Math.abs(sy) > 90 && Math.abs(d180(cy - cx)) >= JIBE_DOUX;
      const flou = r => Math.abs(r) < AXE || Math.abs(r) > 180 - AXE;
      const autreAmure = ch >= 60 && (rx > 0 !== ry > 0) || ch >= 100 && (flou(rx) || flou(ry)) || doux;
      const fin = Math.min(n, y.a + 10);
      let ve = 0; for (let s = x.b; s < x.b + 10; s++) ve += at[s].v / 10;
      // virage suivi depuis la fin du bord ; arrêté dès que le rider n'avance plus (le cap du GPS ne veut plus rien dire)
      const stop = Math.max(0.8, ve * 0.2); let rot = 0, c = x.c, arret = false;
      for (let s = x.b; s + 2 <= fin; s++) {
        const d = dist(at[s], at[s + 2]);
        if (at[s + 2].trou || at[s].trou) continue;
        if (d < 2 * stop || (at[s].v + at[s + 1].v + at[s + 2].v) / 3 < stop) { if (s > x.b + 2) { arret = true; break; } continue; }
        const q = cap(at[s], at[s + 2]); rot += d180(q - c); c = q;
      }
      const versVent = rot > 0 === rx > 0, r = Math.abs(rot);
      if (!autreAmure) {
        // reparti sur le même bord : ratée seulement si le virage avait déjà passé l'axe du vent (tack) ou du vent arrière (jibe)
        if (!arret || r < (versVent ? Math.abs(rx) : 180 - Math.abs(rx)) + 10 || flou(rx)) continue;
      }
      const type = y.doux || doux && !arret && r >= ROT_MIN && r < 100 ? 'jibe' : r < ROT_MIN ? 'droit' : versVent ? 'tack' : 'jibe';
      let e = x.b, vmin = Infinity; for (let s = x.b; s <= fin; s++) if (at[s].v < vmin) { vmin = at[s].v; e = s; }
      let vsr = 0; for (let s = y.a; s < y.a + 10; s++) vsr += at[Math.min(n, s)].v / 10;
      R.push({ t: at[e].t, type, ve, vmin, vir: Math.max(vmin, virage(x.b, fin, type, rx)), vs: vsr, rot: Math.round(rot), amure: rx > 0 ? 'tribord' : 'babord', arret, lat: at[e].lat, lon: at[e].lon, t0: at[x.b].t, t1: at[fin].t });
    }
    const navApres = t => G.reduce((z, g) => z + Math.max(0, g.b + 10 - Math.max(g.a, (t - at[0].t) / 1000)), 0);
    return R.filter(m => m.vmin >= 1 || navApres(m.t) >= FIN);
  }

  // Pointe du virage : point de la manœuvre le plus loin en travers du vent, côté du bord d'entrée (la trace y est dans l'axe du vent).
  // Le long de cet axe, il n'y a souvent pas de maximum : le rider continue à descendre après un jibe, à remonter après un tack.
  // → { t, lat, lon } ; pas de pointe nette (chute, demi-tour) : point de vitesse la plus basse. P : trace, W : vent
  function pointe(P, m, W) {
    const Q = P.filter(p => p.t >= m.t0 && p.t <= m.t1), bas = { t: m.t, lat: m.lat, lon: m.lon }; if (Q.length < 5 || m.type === 'droit') return bas;
    const d = Vent.a(W, m.t).dir * rad, k = Math.cos(m.lat * rad), s = m.amure === 'tribord' ? -1 : 1; let b = 0, mx = -Infinity;
    Q.forEach((p, i) => { const x = s * ((p.lon - m.lon) * k * Math.cos(d) - (p.lat - m.lat) * Math.sin(d)); if (x > mx) { mx = x; b = i; } });
    return b < 2 || b > Q.length - 3 ? bas : { t: Q[b].t, lat: Q[b].lat, lon: Q[b].lon };
  }

  // manœuvres d'une séance, gardées en cache tant que les fichiers et le vent ne changent pas.
  // P : trace déjà lue (facultatif). null : sport sans vent, séance manuelle ou vent inconnu.
  const empreinte = W => { let h = 0; const t = JSON.stringify([W.source, W.pts, W.tr ? W.tr.locs : 0]); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  const cle = (s, W) => [VERSION, s.sources.join('|'), s.t0, s.t1, Math.round(s.dist), empreinte(W)].join(';');
  async function deSeance(s, P) { const c = await complet(s, P, { angle: false }); return c && c.l; }
  // { l : manœuvres, ang : Vent.anglePres } ; angle: false : pas de relecture de la trace pour le seul angle ; reseau: false : vent déjà connu seulement
  async function complet(s, P, { angle = true, reseau = true } = {}) {
    const S = Seances; if (!s || s.manuel || !S.aVent(s.sport)) return null;
    const lire = async () => { if (P) return P; const R = []; for (const x of s.sources) R.push(S.corriger(x, Traces.lire(await S.contenu(x), await S.nomSource(x)))); return P = Traces.fusionner(R).pts; };
    let W = Vent.courant(s.id);
    if (!W && !reseau) return null;
    if (!W) { const p = await lire(); if (p.length < 30) return null; try { await Vent.arome(s.id, p.map(q => ({ lat: q.lat, lon: q.lon, t: q.t })), p[0].t, p[p.length - 1].t); } catch { return null; } W = Vent.courant(s.id); if (!W) return null; }
    const k = 'man:' + s.id, cl = cle(s, W);
    const c = await S.cacheLire(k); if (c && c.cle === cl && (!angle || c.ang !== undefined)) return c;
    const Q = await lire(), sec = t => Q.some(p => p.terre && Math.abs(p.t - t) < 5000), l = detecter(Q, W).filter(m => !sec(m.t)); const r = { cle: cl, l, ang: Vent.anglePres(Q, W) }; await S.cacheEcrire(k, r); return r;
  }
  // l : manœuvres, seuil (m/s) → jibes, tacks { l, n, ok (réussis), ench (dont enchaînés), garde (vitesse mini moyenne dans le virage des réussis) }, droits (chutes en ligne droite)
  function bilan(l, seuil) {
    const un = type => { const x = l.filter(m => m.type === type), ok = x.filter(m => reussi(m, seuil)); return { l: x, n: x.length, ok: ok.length, ench: x.filter(m => enchaine(m, seuil)).length, garde: ok.length ? ok.reduce((a, m) => a + m.vir, 0) / ok.length : 0 }; };
    return { jibe: un('jibe'), tack: un('tack'), droits: l.filter(m => m.type === 'droit') };
  }

  // une barre par manœuvre (vitesse la plus basse du virage), pâle si réussie sans être enchaînée ; pointillé : seuil. Couleurs : theme.css, sinon celles du rejeu
  function barres(man, seuil) {
    const l = man.filter(m => m.type !== 'droit'); if (!l.length) return '';
    const mx = Math.max(seuil * 1.5, ...l.map(m => m.vir)), w = 300 / l.length, y = v => 50 - v / mx * 46, s = y(seuil).toFixed(1);
    return `<svg style="display:block;width:100%;height:52px;margin:8px 0 4px" viewBox="0 0 300 52" preserveAspectRatio="none">${l.map((m, i) => `<rect x="${(i * w + w * .12).toFixed(1)}" width="${(w * .76).toFixed(1)}" y="${Math.min(47, y(m.vir)).toFixed(1)}" height="${Math.max(3, 50 - y(m.vir)).toFixed(1)}" fill="${m.vir >= seuil ? 'var(--ac, #5ee6d6)' : 'var(--warn, #ff9f0a)'}"${m.vir >= seuil && m.vmin < seuil ? ' opacity=".45"' : ''}/>`).join('')}<line x1="0" x2="300" y1="${s}" y2="${s}" stroke="var(--mu, #7fa7ae)" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/></svg>`;
  }

  return { VERSION, reussi, enchaine, cle, detecter, pointe, bords, angles, ventTrace, deSeance, complet, bilan, barres };
})();
