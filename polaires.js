// Polaires : vitesse soutenue selon l'angle au vent, sur chaque amure, par matos (page polaires.html).
// Une séance est réduite à ses lignes droites de 10 s : [angle signé, vitesse]. Angle = cap − direction du vent :
//   > 0 : le vent vient de la gauche (bâbord amures, à droite du graphique) ; < 0 : de la droite (tribord amures).
// La direction prévue se trompe souvent de 10° : elle est recalée séance par séance pour rendre les deux amures symétriques, moins
// le décalage médian du sport. Ce décalage commun n'est pas une erreur de prévision d'un jour : il est gardé, sinon une vraie
// différence entre les deux côtés du rider serait effacée. Vent saisi à la main : pas de recalage.
// La force du vent n'est pas utilisée : prévue, elle n'explique presque pas la vitesse (essai du 25/12/2026 sur 74 séances).
// Dépend de traces.js, seances.js, vent.js, manoeuvres.js.
'use strict';
const Polaires = (() => {
  const S = Seances, R = Math.PI / 180, VERSION = 1, ec = (a, b) => ((a - b + 540) % 360 + 360) % 360 - 180;
  const VMIN = 11 / 3.6, PAS = 15, ANGLES = Array.from({ length: 10 }, (_, i) => 30 + i * PAS);   // 30 à 165°
  const MIN_SEANCES = 3, MIN_LIGNES = 3, NET = 5;   // séances par point ; lignes droites par séance et par angle ; séances pour conclure sur un écart
  const ECART = .3 / 1.94384, TIRAGES = 2000, AMURES = ['tribord', 'babord'];
  const ALLURES = [{ id: 'pres', nom: 'Près', au: 'au près', k: [0, 1, 2] }, { id: 'travers', nom: 'Travers', au: 'au travers', k: [3, 4, 5] }, { id: 'portant', nom: 'Portant', au: 'au portant', k: [6, 7, 8, 9] }];   // 30-60°, 75-105°, 120-165°
  const med = (l, q = .5) => { const a = l.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(q * a.length))]; }, moy = l => l.reduce((a, b) => a + b, 0) / l.length;

  // lignes droites : 10 s au même cap (20° près), en mer, sans trou ni passage retiré, à plus de 6 nd
  function lignes(P, W) {
    const out = [];
    for (let i = 0, j = 0; i < P.length - 1; i = Math.max(j, i + 1)) {
      let x = 0, y = 0, ok = true; j = i;
      while (j + 1 < P.length && P[j].t - P[i].t < 10000) {
        const e = (P[j + 1].t - P[j].t) / 1000, p = P[j]; if (e > 5 || p.terre || p.faux || p.cap == null) { ok = false; j++; break; }
        x += p.v * e * Math.sin(p.cap * R); y += p.v * e * Math.cos(p.cap * R); j++;
      }
      const dt = (P[j].t - P[i].t) / 1000; if (!ok || dt < 8) continue;
      const v = Math.hypot(x, y) / dt, cap = (Math.atan2(x, y) / R + 360) % 360; if (v < VMIN) continue;
      for (let k = i; k < j && ok; k++) if (Math.abs(ec(P[k].cap, cap)) > 20) ok = false;
      if (ok) out.push([Math.round(ec(cap, Vent.a(W, (P[i].t + P[j].t) / 2).dir) * 10) / 10, Math.round(v * 100) / 100]);
    }
    return out;
  }
  // rotation (°) qui rend la répartition des angles identique sur les deux amures ; null : une seule amure ou presque
  function decalage(l) {
    let best = [Infinity, null];
    for (let o = -60; o <= 60; o++) {
      const a = new Float64Array(37), b = new Float64Array(37); let na = 0, nb = 0, ca = 0, cb = 0, c = 0;
      for (const [r] of l) { const x = ec(r, o), k = Math.round(Math.abs(x) / 5); if (x > 0) { a[k]++; na++; } else { b[k]++; nb++; } }
      if (na < 15 || nb < 15) continue;
      for (let k = 0; k < 37; k++) { ca += a[k] / na; cb += b[k] / nb; c += Math.abs(ca - cb); }
      if (c < best[0]) best = [c, o];
    }
    return best[1];
  }
  // { l, o, saisi } gardé en cache ; null : pas de vent connu ou trace illisible
  async function deSeance(s) {
    const W = Vent.courant(s.id); if (!W) return null;
    const k = 'pol:' + s.id, cle = VERSION + ';' + Manoeuvres.cle(s, W), c = await S.cacheLire(k); if (c && c.cle === cle) return c;
    const F = []; for (const x of s.sources) F.push(S.corriger(x, Traces.lire(await S.contenu(x), await S.nomSource(x))));
    const l = lignes(Traces.fusionner(F).pts, W), r = { cle, l, saisi: W.source === 'saisi', o: decalage(l) };
    await S.cacheEcrire(k, r); return r;
  }
  // PP : Map id → deSeance ; → [{ s, l }] angles corrigés. Rotation de plus de 45° : vent prévu incohérent, séance écartée
  function corriger(ss, PP) {
    const par = new Map(), out = [], ecartees = [];
    for (const s of ss) { const p = PP.get(s.id); if (p && !p.saisi && p.o != null && Math.abs(p.o) <= 45) par.set(s.sport, [...(par.get(s.sport) || []), p.o]); }
    const commun = sp => { const l = par.get(sp) || []; return l.length >= 8 ? med(l) : 0; };
    for (const s of ss) {
      const p = PP.get(s.id); if (!p || p.l.length < 10) continue;
      if (!p.saisi && p.o != null && Math.abs(p.o) > 45) { ecartees.push(s); continue; }
      const d = p.saisi || p.o == null ? 0 : p.o - commun(s.sport); out.push({ s, l: p.l.map(([r, v]) => [ec(r, d), v]) });
    }
    return { L: out, ecartees };
  }
  const iA = r => { const k = Math.round((Math.abs(r) - ANGLES[0]) / PAS); return k >= 0 && k < ANGLES.length && Math.abs(Math.abs(r) - ANGLES[k]) <= PAS / 2 ? k : -1; };
  // quantile sans biais quand il y a peu de valeurs (3 lignes ou 30 : même vitesse attendue)
  const quant = (l, p) => { const a = l.slice().sort((x, y) => x - y), k = Math.min(a.length - 1, Math.max(0, p * (a.length + 1) - 1)), i = Math.floor(k); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (k - i); };
  // modes : ql : niveau retenu dans la séance (part de ses lignes droites plus lentes), minL lignes au moins ; qs : niveau retenu entre les séances, minS au moins
  // type : séance habituelle ; pot : meilleures séances (une sur cinq fait mieux) ; prof : % de la vitesse du jour, peu sensible au vent
  const MODES = { type: { ql: .75, minL: MIN_LIGNES, qs: .5, minS: MIN_SEANCES }, pot: { ql: .9, minL: 5, qs: .8, minS: 4 }, prof: { ql: .75, minL: MIN_LIGNES, qs: .5, minS: MIN_SEANCES, pct: true } };
  // une séance → { tribord, babord : par angle { v, n } ou null }
  function vitesses(x, mode = 'type') {
    x.vit = x.vit || {}; if (x.vit[mode]) return x.vit[mode]; const m = MODES[mode], ref = m.pct ? quant(x.l.map(y => y[1]), m.ql) / 100 : 1, R = {};
    const T = { tribord: ANGLES.map(() => []), babord: ANGLES.map(() => []) };
    for (const [r, v] of x.l) { const k = iA(r); if (k >= 0) T[r > 0 ? 'babord' : 'tribord'][k].push(v); }
    for (const am of AMURES) R[am] = T[am].map(l => l.length >= m.minL ? { v: quant(l, m.ql) / ref, n: l.length } : null);
    return x.vit[mode] = R;
  }
  // L : séances d'un groupe → { tribord, babord : [vitesse selon le mode (m/s, ou % en mode prof), ou null], de : séances de chaque point }
  // Chaque séance compte pour une, quel que soit son nombre de lignes : quelques séances très rapides ne créent plus de pointe.
  function courbe(L, mode = 'type', minS = MODES[mode].minS) {
    const C = { n: L.length, de: {} };
    for (const am of AMURES) {
      C.de[am] = ANGLES.map((_, k) => L.map(x => { const q = vitesses(x, mode)[am][k]; return q && { s: x.s, v: q.v, n: q.n }; }).filter(Boolean));
      C[am] = C.de[am].map(l => l.length >= minS ? quant(l.map(x => x.v), MODES[mode].qs) : null);
    }
    return C;
  }
  // tirages reproductibles : le verdict ne change pas d'un affichage à l'autre
  const hasard = () => { let x = 12345; return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; };
  const rangs = l => { const o = l.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), r = []; for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j + 1) / 2; i = j; } return r; };
  // net : l'écart type atteint 0,3 nd et le hasard en donnerait un aussi régulier moins d'une fois sur 100 (rangs : une séance extrême ne décide pas)
  const verdict = (d, k) => ({ d, net: Math.abs(d) >= ECART && k / TIRAGES < .01 });
  // deux groupes de séances à une allure, à angles et amures égaux → { d, net, peu, a, b : [{ s, v }] }
  function comparer(A, B, allure) {
    const ref = new Map(), cases = []; for (const am of AMURES) for (const k of allure.k) {
      const v = L => L.map(x => vitesses(x)[am][k]).filter(Boolean).map(q => q.v), a = v(A), b = v(B); if (a.length && b.length) { cases.push([am, k]); ref.set(am + k, (moy(a) + moy(b)) / 2); }
    }
    const base = ref.size ? moy([...ref.values()]) : 0, note = L => L.map(x => { const e = []; for (const [am, k] of cases) { const q = vitesses(x)[am][k]; if (q) e.push(q.v - ref.get(am + k)); } return e.length ? { s: x.s, v: base + moy(e) } : null; }).filter(Boolean);
    const a = note(A), b = note(B), r = { a, b, d: 0 }; if (a.length < NET || b.length < NET) return Object.assign(r, { peu: true });
    const R0 = rangs([...a, ...b].map(x => x.v)), n = R0.length, na = a.length, att = na * (n + 1) / 2, som = R => { let t = 0; for (let i = 0; i < na; i++) t += R[i]; return Math.abs(t - att); }, o = som(R0), h = hasard(); let k = 0;
    for (let t = 0; t < TIRAGES; t++) { for (let i = 0; i < na; i++) { const j = i + Math.floor(h() * (n - i)); [R0[i], R0[j]] = [R0[j], R0[i]]; } if (som(R0) >= o - 1e-9) k++; }
    return Object.assign(r, verdict(quant(a.map(x => x.v), .5) - quant(b.map(x => x.v), .5), k));
  }
  // bâbord − tribord à une allure, à angles égaux, séance par séance → { d, net, peu, l : [{ s, d, b, t }], bab, trib : nombre de séances plus rapides de ce côté }
  function amures(L, allure) {
    const l = [];
    for (const x of L) { const q = vitesses(x), b = [], t = []; for (const k of allure.k) if (q.babord[k] && q.tribord[k]) { b.push(q.babord[k].v); t.push(q.tribord[k].v); } if (b.length) l.push({ s: x.s, b: moy(b), t: moy(t), d: moy(b) - moy(t) }); }
    const r = { l, bab: l.filter(x => x.d > 0).length, trib: l.filter(x => x.d < 0).length, d: 0 }; if (l.length < NET) return Object.assign(r, { peu: true });
    const g = rangs(l.map(x => Math.abs(x.d))), som = f => Math.abs(g.reduce((a, v, i) => a + v * f(i), 0)), o = som(i => Math.sign(l[i].d)), h = hasard(); let k = 0;
    for (let t = 0; t < TIRAGES; t++) if (som(() => h() < .5 ? -1 : 1) >= o - 1e-9) k++;
    return Object.assign(r, verdict(quant(l.map(x => x.d), .5), k));
  }
  // G : [{ coul, c : courbe }] → SVG (styles des textes : page) ; pct : courbes du mode prof, cercle pointillé à 100 %
  function graphe(G, pct = false) {
    const X = 175, Y = 172, Rm = 146, u = S.vit(1).u, V = v => pct ? v : +S.vit(v, 3).n.replace(',', '.'), tout = G.flatMap(g => [...g.c.tribord, ...g.c.babord]).filter(v => v != null).map(V);
    if (!tout.length) return '';
    const mx = Math.max(...tout), pas = pct ? 20 : [1, 2, 5, 10].find(p => mx * .5 / p <= 4) || 10, v0 = pct ? Math.min(60, Math.floor(Math.min(...tout) / 20 - .5) * 20) : Math.floor(Math.min(...tout) * .6 / pas) * pas, v1 = pct ? Math.max(120, Math.ceil(mx / 20) * 20) : Math.ceil(mx / pas) * pas;
    const r = v => 18 + (v - v0) / (v1 - v0) * (Rm - 18), pt = (a, d) => [(X + d * Math.sin(a * R)).toFixed(1), (Y - d * Math.cos(a * R)).toFixed(1)]; let h = '', z = '';
    for (let v = v0 + pas; v <= v1; v += pas) { const e = pt(14, r(v)); h += `<circle cx="${X}" cy="${Y}" r="${r(v).toFixed(1)}" fill="none" stroke="${pct && v === 100 ? 'var(--mu)" stroke-dasharray="4 3' : 'var(--ln2)'}" stroke-width=".8"/><text x="${e[0]}" y="${+e[1] + 10}" text-anchor="middle">${v}${pct ? ' %' : ''}</text>`; }
    for (const a of [45, 90, 135, -45, -90, -135]) { const e = pt(a, Rm), f = pt(a, Rm + 13); h += `<path d="M${X} ${Y}L${e}" stroke="var(--ln)"/><text x="${f[0]}" y="${+f[1] + 4}" text-anchor="middle">${Math.abs(a)}°</text>`; }
    h += `<path d="M${X} 2v17m-5-6l5 7l5-7" stroke="var(--tx)" stroke-width="1.6" fill="none"/><text x="${X + 10}" y="11">vent</text><text x="4" y="14">Tribord amures</text><text x="4" y="27">vent de droite</text><text x="346" y="14" text-anchor="end">Bâbord amures</text><text x="346" y="27" text-anchor="end">vent de gauche</text><text x="346" y="338" text-anchor="end">${pct ? '% de la vitesse du jour' : 'vitesse en ' + u}</text>`;
    for (const g of G) for (const [am, sg] of [['tribord', -1], ['babord', 1]]) {
      let d = '', trou = 9; g.c[am].forEach((v, k) => { if (v == null) { trou++; return; } const p = pt(sg * ANGLES[k], r(V(v))); d += (trou > 1 ? 'M' : 'L') + p.join(' '); trou = 0; h += `<circle cx="${p[0]}" cy="${p[1]}" r="2.8" fill="${g.coul}"/>`; if (g.id != null) z += `<circle cx="${p[0]}" cy="${p[1]}" r="11" fill="transparent" data-pt="${G.indexOf(g)},${am},${k}"/>`; });
      h += `<path d="${d}" fill="none" stroke="${g.coul}" stroke-width="2.4" stroke-linejoin="round"/>`;
    }
    return `<svg viewBox="0 0 350 342" role="img" aria-label="Polaire">${h}${z}</svg>`;
  }
  return { graphe, ANGLES, ALLURES, MODES, MIN_SEANCES, MIN_LIGNES, NET, quant, deSeance, corriger, courbe, comparer, amures, lignes, decalage };
})();
