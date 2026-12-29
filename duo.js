// Traces de collègues comparées à la séance : lecture, période commune, tableau des chiffres.
// Commun à duo.html (page complète) et au panneau « Comparaison » du détail (rejeu.html).
// Dépend de traces.js, seances.js, vent.js, manoeuvres.js.
'use strict';
const Duo = (() => {
  const S = Seances, C = ['#5ee6d6', '#ffb454', '#b79bff', '#ff7ab6'], NMAX = 3;
  const esc = x => String(x ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const lirePts = c => Traces.completer(JSON.parse(c.data).map(([t, lat, lon, vDev]) => ({ t, lat, lon, vDev })));
  // moi puis les collègues : { nom, coul, P (heures déjà décalées), B (heures d'origine), co (fiche, null : moi), W (vent utilisable) }
  async function traces(s, moi, L) {
    L = L || await S.collegues(s); const W = S.aVent(s.sport) ? Vent.courant(s.id) : null, G = [{ nom: 'Moi', coul: C[0], P: moi, co: null, W }];
    for (const co of L.slice(0, NMAX)) try {
      const B = lirePts(co), P = co.decal ? B.map(p => ({ ...p, t: p.t + co.decal })) : B;
      // même vent pour les deux seulement s'ils naviguaient vraiment en même temps
      G.push({ nom: co.qui, coul: C[G.length], P, B, co, W: !co.sansHeure && Math.abs(co.decal) <= 1800e3 ? W : null });
    } catch (e) { console.warn('trace collègue', e); }
    return G;
  }
  // période commune ; vide : aucun moment commun, tout est pris
  function commun(G) {
    const a = Math.max(...G.map(g => g.P[0].t)), b = Math.min(...G.map(g => g.P[g.P.length - 1].t));
    return b - a < 60000 ? { a: Math.min(...G.map(g => g.P[0].t)), b: Math.max(...G.map(g => g.P[g.P.length - 1].t)), vide: true } : { a, b, vide: false };
  }
  const tete = G => `<tr><th></th>${G.map(g => `<th style="color:${g.coul}">${esc(g.nom)}</th>`).join('')}</tr>`;
  function table(G, s, f0, f1) {   // s : ma séance (son seuil de réussite sert pour tous)
    const R = G.map(g => {
      const P = g.P.filter(p => p.t >= f0 && p.t <= f1); if (P.length < 10) return null; const c = Traces.chiffres(P, S.seuilDepl()), r = { c, man: null, ang: null, vmg: null, pos: !P.some(p => p.vDev != null) };
      if (g.W) { r.man = Manoeuvres.bilan(Manoeuvres.detecter(P, g.W).filter(m => !P.some(p => p.terre && Math.abs(p.t - m.t) < 5000)), S.seuilMan(s)); r.ang = Vent.anglePres(P, g.W); r.vmg = Vent.analyse(P.filter(p => !p.terre), g.W); }
      return r;
    });
    const vt = x => { const v = S.vit(x); return [v.n, v.u]; }, pos = x => x > 0 ? x : null, man = k => r => r.man && r.man[k].n ? r.man[k].ok : null, ench = k => r => r.man && r.man[k].n ? r.man[k].ench : null;
    // [nom, valeur, affichage, sens : 1 le plus grand est mis en avant, -1 le plus petit]
    const L = [['Distance', r => r.c.dist, x => { const d = S.dist(x); return [d.n, d.u]; }, 1], ['Max 2 s', r => pos(r.c.v2s), (x, r) => [(r.pos ? '≈ ' : '') + S.vit(x).n, S.vit(x).u], 1, r => r.pos], ['Max 100 m', r => pos(r.c.v100), vt, 1], ['Max 500 m', r => pos(r.c.v500), vt, 1], ['Moy. en déplacement', r => pos(r.c.vDepl), vt, 1],
      ['En déplacement', r => 100 * Math.min(1, r.c.tDepl / Math.max(1, r.c.tMer)), x => [Math.round(x), '%'], 1], ['Jibes réussis', man('jibe'), (x, r) => [x, '/ ' + r.man.jibe.n], 1], ['Dont enchaînés', ench('jibe'), (x, r) => [x, '/ ' + r.man.jibe.n], 1], ['Tacks réussis', man('tack'), (x, r) => [x, '/ ' + r.man.tack.n], 1], ['Dont enchaînés', ench('tack'), (x, r) => [x, '/ ' + r.man.tack.n], 1],
      ['Meilleur angle au près', r => r.ang && r.ang.angle, (x, r) => [(r.ang.approx ? '≈ ' : '') + Math.round(x) + '°', ''], -1], ['Meilleure VMG au près', r => r.vmg && pos(r.vmg.bestUp), vt, 1], ['Meilleure VMG au portant', r => r.vmg && pos(r.vmg.bestDown), vt, 1]];
    let h = tete(G);
    for (const [nom, f, txt, sens, flou] of L) {   // flou : valeur affichée mais pas classée
      const v = R.map(r => r ? f(r) ?? null : null), ok = v.filter((x, i) => x != null && !(flou && flou(R[i]))); if (!v.some(x => x != null)) continue;
      const T = v.map((x, i) => x == null ? null : txt(x, R[i])), best = ok.length > 1 ? (sens > 0 ? Math.max : Math.min)(...ok) : null, t0 = best == null ? null : T[v.indexOf(best)][0], m = T.map((t, i) => t && t[0] === t0 && !(flou && flou(R[i]))), tous = m.every(Boolean);
      h += `<tr><td>${nom}</td>${T.map((t, i) => t ? `<td class="${m[i] && !tous ? 'm' : ''}">${t[0]}${t[1] ? `<u>${t[1]}</u>` : ''}</td>` : '<td>–</td>').join('')}</tr>`;
    }
    return `<table>${h}</table>`;
  }
  return { C, NMAX, lirePts, traces, commun, tete, table };
})();
