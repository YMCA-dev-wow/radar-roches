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
  const MIN_SEANCES = 3, MIN_LIGNES = 10, NET = 5;   // par point ; séances par groupe pour conclure sur un écart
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
  // L : séances d'un groupe → { tribord, babord : [vitesse dépassée 10 % du temps, ou null], n }
  function courbe(L, minS = MIN_SEANCES, minL = MIN_LIGNES) {
    const C = { n: L.length };
    for (const [am, sg] of [['tribord', -1], ['babord', 1]]) C[am] = ANGLES.map((_, k) => {
      const v = []; let n = 0; for (const x of L) { let vu = false; for (const [r, w] of x.l) if (r * sg > 0 && iA(r) === k) { v.push(w); vu = true; } if (vu) n++; }
      return n >= minS && v.length >= minL ? med(v, .9) : null;
    });
    return C;
  }
  // tirages reproductibles : le verdict ne change pas d'un affichage à l'autre
  const hasard = () => { let x = 12345; return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648; };
  // écart de vitesse médiane entre deux groupes de séances ; net : moins de 1 chance sur 100 de l'obtenir en mélangeant les séances
  function comparer(A, B) {
    const m = L => L.map(x => med(x.l.map(y => y[1]))), a = m(A), b = m(B); if (a.length < NET || b.length < NET) return { d: a.length && b.length ? moy(a) - moy(b) : 0, peu: true };
    const d = moy(a) - moy(b), T = a.concat(b), h = hasard(); let k = 0;
    for (let n = 0; n < 2000; n++) { for (let i = T.length - 1; i > 0; i--) { const j = Math.floor(h() * (i + 1)); [T[i], T[j]] = [T[j], T[i]]; } if (Math.abs(moy(T.slice(0, a.length)) - moy(T.slice(a.length))) >= Math.abs(d)) k++; }
    return { d, net: k / 2000 < .01 };
  }
  // tribord − bâbord, à angles égaux, séance par séance
  function amures(L) {
    const D = [];
    for (const x of L) {
      const T = ANGLES.map(() => [[], []]), e = []; for (const [r, v] of x.l) { const k = iA(r); if (k >= 0) T[k][r > 0 ? 1 : 0].push(v); }
      for (const [t, b] of T) if (t.length >= 3 && b.length >= 3) e.push(med(t) - med(b)); if (e.length) D.push(moy(e));
    }
    if (D.length < NET) return { peu: true };
    const d = moy(D), h = hasard(); let k = 0; for (let n = 0; n < 2000; n++) if (Math.abs(moy(D.map(x => h() < .5 ? -x : x))) >= Math.abs(d)) k++;
    return { d, net: k / 2000 < .01 };
  }
  // G : [{ coul, c : courbe }] → SVG (styles des textes : page)
  function graphe(G) {
    const X = 175, Y = 172, Rm = 146, u = S.vit(1).u, V = v => +S.vit(v, 3).n.replace(',', '.'), tout = G.flatMap(g => [...g.c.tribord, ...g.c.babord]).filter(v => v != null).map(V);
    if (!tout.length) return '';
    const mx = Math.max(...tout), pas = [1, 2, 5, 10].find(p => mx * .5 / p <= 4) || 10, v0 = Math.floor(Math.min(...tout) * .6 / pas) * pas, v1 = Math.ceil(mx / pas) * pas;
    const r = v => 18 + (v - v0) / (v1 - v0) * (Rm - 18), pt = (a, d) => [(X + d * Math.sin(a * R)).toFixed(1), (Y - d * Math.cos(a * R)).toFixed(1)]; let h = '';
    for (let v = v0 + pas; v <= v1; v += pas) { const e = pt(14, r(v)); h += `<circle cx="${X}" cy="${Y}" r="${r(v).toFixed(1)}" fill="none" stroke="var(--ln2)" stroke-width=".8"/><text x="${e[0]}" y="${+e[1] + 10}" text-anchor="middle">${v}</text>`; }
    for (const a of [45, 90, 135, -45, -90, -135]) { const e = pt(a, Rm), f = pt(a, Rm + 13); h += `<path d="M${X} ${Y}L${e}" stroke="var(--ln)"/><text x="${f[0]}" y="${+f[1] + 4}" text-anchor="middle">${Math.abs(a)}°</text>`; }
    h += `<path d="M${X} 2v17m-5-6l5 7l5-7" stroke="var(--tx)" stroke-width="1.6" fill="none"/><text x="${X + 10}" y="11">vent</text><text x="4" y="14">Tribord amures</text><text x="4" y="27">vent de droite</text><text x="346" y="14" text-anchor="end">Bâbord amures</text><text x="346" y="27" text-anchor="end">vent de gauche</text><text x="346" y="338" text-anchor="end">vitesse en ${u}</text>`;
    for (const g of G) for (const [am, sg] of [['tribord', -1], ['babord', 1]]) {
      let d = '', trou = 9; g.c[am].forEach((v, k) => { if (v == null) { trou++; return; } const p = pt(sg * ANGLES[k], r(V(v))); d += (trou > 1 ? 'M' : 'L') + p.join(' '); trou = 0; h += `<circle cx="${p[0]}" cy="${p[1]}" r="2.8" fill="${g.coul}"/>`; });
      h += `<path d="${d}" fill="none" stroke="${g.coul}" stroke-width="2.4" stroke-linejoin="round"/>`;
    }
    return `<svg viewBox="0 0 350 342" role="img" aria-label="Polaire">${h}</svg>`;
  }
  return { graphe, ANGLES, MIN_SEANCES, NET, deSeance, corriger, courbe, comparer, amures, lignes, decalage };
})();
