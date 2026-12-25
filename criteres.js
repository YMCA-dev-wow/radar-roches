// Critères communs au tri des séances (seances.html) et à la comparaison (comparer.html).
// Dépend de seances.js, vent.js et manoeuvres.js. M : Manoeuvres.complet(s) (manœuvres et meilleur angle), ou null si pas de vent.
// val : valeur triée (null : inconnue, rangée à la fin) ; txt : [nombre, unité] ; sens : 1 = le plus grand d'abord, -1 = le plus petit
'use strict';
const Criteres = (() => {
  const S = Seances, vit = x => { const v = S.vit(x); return [v.n, v.u]; }, dist = x => { const d = S.dist(x); return [d.n, d.u]; };
  const pos = x => x > 0 ? x : null, marche = s => pos((s.marches || []).reduce((a, m) => a + m.d, 0));
  const bilan = (s, M, k) => { if (!M || !M.l) return null; const b = Manoeuvres.bilan(M.l, S.seuilMan(s.sport))[k]; return b.n ? b : null; };
  // manœuvres : nombre réussi, puis taux de réussite à égalité
  const man = (k, nom) => ({ k, nom, groupe: 'Manœuvres et sauts', calcul: true, sous: nom.toLowerCase(), val: (s, M) => { const b = bilan(s, M, k); return b ? b.ok + b.ok / b.n / 2 : null; }, txt: (s, M) => { const b = bilan(s, M, k); return [b.ok, '/ ' + b.n]; } });
  const L = [
    { k: 'date', nom: 'Date', groupe: 'Séance', val: s => s.t0 },
    { k: 'duree', nom: 'Durée', groupe: 'Séance', sous: 'durée', val: s => pos(s.duree), txt: s => [S.duree(s.duree), ''] },
    { k: 'dist', nom: 'Distance', groupe: 'Séance', sous: 'distance', val: s => pos(s.dist), txt: s => dist(s.dist) },
    { k: 'depl', nom: '% en déplacement', groupe: 'Séance', sous: 'en déplacement', val: s => S.partDepl(s), txt: s => [Math.round(100 * S.partDepl(s)), '%'] },
    { k: 'marche', nom: 'Walk of shame', groupe: 'Séance', sous: 'walk of shame', val: marche, txt: s => [marche(s), 'm'] },
    { k: 'vmoy', nom: 'Moyenne en déplacement', groupe: 'Vitesse', sous: 'moyenne en déplacement', val: s => S.vMoy(s), txt: s => vit(S.vMoy(s)) },
    ...[['v2s', 'Vitesse max', 'max sur 2 s'], ['v100', 'Max 100 m', 'max sur 100 m'], ['v500', 'Max 500 m', 'max sur 500 m']].map(([k, nom, sous]) => ({ k, nom, groupe: 'Vitesse', sous, val: s => s.manuel ? null : pos(s[k]), txt: s => vit(s[k]) })),
    ...[['mervent', 'Mer du vent', 'mv', 'h'], ['houle', 'Houle', 'ho', 'h'], ['houlep', 'Période de houle', 'ho', 'p']].map(([k, nom, x, y]) => { const v = s => s.houle && s.houle[x] && s.houle[x].h >= .05 ? s.houle[x] : null, o = y === 'h' ? ['p', 's'] : ['h', 'm'];
      return { k, nom, groupe: 'État de la mer', sous: s => { const m = v(s); return m && m[o[0]] ? S.fr(m[o[0]], 1) + ' ' + o[1] : ''; }, val: s => { const m = v(s); return m ? m[y] : null; }, txt: s => [S.fr(v(s)[y], 1), y === 'h' ? 'm' : 's'] }; }),
    man('tack', 'Tacks réussis'), man('jibe', 'Jibes réussis'),
    // une seule amure : l'angle dépend du vent prévu, rangé après les autres
    { k: 'angle', nom: 'Meilleur angle au près', groupe: 'Manœuvres et sauts', calcul: true, sous: 'du vent, tenu 30 s', sens: -1, val: (s, M) => M && M.ang && !M.ang.approx ? M.ang.angle : null, val2: (s, M) => M && M.ang ? M.ang.angle : null, txt: (s, M) => [(M.ang.approx ? '≈ ' : '') + Math.round(M.ang.angle) + '°', ''] },
    { k: 'sauts', nom: 'Nombre de sauts', groupe: 'Manœuvres et sauts', sous: 'sauts', val: s => pos(s.nSauts), txt: s => [s.nSauts, ''] },
    { k: 'hmax', nom: 'Saut le plus haut', groupe: 'Manœuvres et sauts', sous: 'saut le plus haut', val: s => pos(s.hMax), txt: s => [S.fr(s.hMax, 1), 'm'] },
  ];
  const de = k => L.find(c => c.k === k) || L[0];
  const connu = (c, s, M) => c.val(s, M) != null || !!(c.val2 && c.val2(s, M) != null);
  const html = (c, s, M) => { if (!connu(c, s, M)) return '–'; const [n, u] = c.txt(s, M); return `${n}${u ? `<u>${u}</u>` : ''}`; };
  // l triée selon c ; inverse : ordre contraire ; valeurs approchées puis inconnues toujours à la fin
  function trier(l, c, inverse, MM) {
    const x = l.map(s => { const M = MM && MM.get(s.id), v = c.val(s, M), w = v == null && c.val2 ? c.val2(s, M) : null; return { s, r: v != null ? 0 : w != null ? 1 : 2, v: v ?? w ?? 0 }; }), g = (c.sens || 1) * (inverse ? -1 : 1);
    return x.sort((a, b) => a.r - b.r || g * (b.v - a.v) || b.s.t0 - a.s.t0).map(o => o.s);
  }
  return { L, de, connu, html, trier };
})();
