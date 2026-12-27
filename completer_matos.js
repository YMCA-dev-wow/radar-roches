// Foils à compléter (Plus → Mon matos) : propose un foil pour les séances qui n'en ont pas, l'utilisateur coche.
// Dans l'ordre : 1. foil cité dans le commentaire ; 2. dates d'achat et de vente (un seul foil possible ce jour-là) ; 3. vitesse, en
// wing seulement (en parawing, essai du 27/12/2026 : 1 bonne réponse sur 3).
// « Remplacé » : foil sans date de vente, jamais noté dans ce sport après l'achat du suivant : il n'est plus candidat ensuite.
// Vitesse : part du temps au-dessus de 7 nd passée au-dessus de 10 nd (s.hist, déjà dans le résumé), comparée aux séances au foil connu.
// Fonctions pures sur les séances (seances.js) : aucune trace relue, rien n'est enregistré ici.
'use strict';
const CompleterMatos = (() => {
  const MIN_REF = 3, SUR = .85, VOL_MIN = 10 * 60000;   // séances de référence par foil ; probabilité pour cocher d'avance ; temps à plus de 7 nd
  const jour = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const net = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const estFoils = c => /^\s*(front ?wing|foil|aile[s]? avant)/i.test(c.nom);
  const estPW = n => /para|\bpw\b/i.test(n || ''), estWing = n => /wing/i.test(n || '') && !estPW(n);

  // mots qui désignent un seul foil de la catégorie : surface (3 ou 4 chiffres) et mots du nom que les autres n'ont pas
  function motsCles(items) {
    const M = items.map(i => net(i.nom).match(/[a-z]{4,}|\d{3,4}/g) || []);
    return items.map((it, k) => ({ it, mots: [...new Set(M[k])].filter(m => !M.some((l, j) => j !== k && l.includes(m))) }));
  }
  // un nombre suivi d'une unité (800 m, 1200 km…) n'est pas un foil
  const cites = (txt, K) => { const t = net(txt); return K.filter(k => k.mots.some(m => new RegExp('(^|[^a-z0-9,.])' + m + (/\d/.test(m) ? '(?![a-z0-9]|[,.]\\d|\\s*(?:m|km|nm|kcal|cal|w|h|l|litres?|metres?|bornes?|euros?|€)(?![a-z]))' : '(?![a-z])')).test(t))).map(k => k.it); };

  const mesure = s => { const h = s.hist; if (!h || !(h[10] > VOL_MIN)) return null; const p = Math.max(.02, Math.min(.98, h[16] / h[10])); return Math.log(p / (1 - p)); };
  // R : foil → valeurs de référence ; écart-type commun à tous les foils
  function modele(R) {
    const G = [...R].filter(([, l]) => l.length >= MIN_REF).map(([id, l]) => ({ id, n: l.length, m: l.reduce((a, b) => a + b, 0) / l.length, l }));
    const n = G.reduce((a, g) => a + g.n, 0), sd = n > G.length ? Math.max(.35, Math.sqrt(G.reduce((a, g) => a + g.l.reduce((q, x) => q + (x - g.m) ** 2, 0), 0) / (n - G.length))) : 1;
    // probabilité de chaque foil de la liste ; {} si l'un d'eux n'a pas assez de séances de référence
    return { a: id => G.some(g => g.id === id), p: (x, ids) => { const L = ids.map(id => G.find(g => g.id === id)); if (x == null || !L.length || L.some(g => !g)) return null; const e = L.map(g => -.5 * ((x - g.m) / sd) ** 2), mx = Math.max(...e), w = e.map(v => Math.exp(v - mx)), t = w.reduce((a, b) => a + b, 0); return Object.fromEntries(L.map((g, i) => [g.id, w[i] / t])); } };
  }

  // toutes : séances ; cat : catégorie ; nomSport(id), aVent(id) → { L: [{ s, choix, sur, via, pourquoi, autres }], sansDate: [foils] }
  function proposer(toutes, cat, { nomSport, aVent, pourSport }) {
    const items = cat.items, idOk = id => items.some(i => i.id === id), foil = s => { const i = s.matos && s.matos[cat.id]; return i && idOk(i) ? i : null; }, nom = id => items.find(i => i.id === id).nom;
    // foil posé par une proposition (matosProp) : pas une observation, ne sert jamais de référence (sinon les erreurs se confirment seules)
    const note = s => { const i = foil(s); return i && (s.matosProp || {})[cat.id] !== i ? i : null; };
    const K = motsCles(items), possible = (i, j) => (!i.dateAchat || i.dateAchat <= j) && (!i.dateVente || j <= i.dateVente), dfr = j => j.split('-').reverse().join('/');
    const R = new Map(), ventS = toutes.filter(s => !s.manuel && (estWing(nomSport(s.sport)) || estPW(nomSport(s.sport))));
    for (const s of ventS) { const i = note(s), x = i && mesure(s); if (i && x != null) R.set(i, [...(R.get(i) || []), x]); }
    const Md = modele(R), dates = items.filter(i => i.dateAchat).sort((a, b) => a.dateAchat < b.dateAchat ? -1 : 1);
    // foils possibles un jour donné, pour un sport ; sans date d'achat : inconnu, jamais proposé par les dates ni par la vitesse
    const der = new Map(); for (const s of toutes) { const i = note(s); if (i) { const k = s.sport + '|' + i, j = jour(s.t0); if (!der.has(k) || der.get(k) < j) der.set(k, j); } }
    const candidats = (sp, j) => dates.filter(i => possible(i, j)).filter(i => { if (i.dateVente) return true; const x = dates.find(k => k.dateAchat > i.dateAchat && k.dateAchat <= j); return !x || (der.get(sp + '|' + i.id) || '') >= x.dateAchat; });
    const L = [];
    for (const s of toutes) {
      if (!pourSport(cat, s.sport) || foil(s)) continue;
      const j = jour(s.t0), ns = nomSport(s.sport), base = { s, choix: null, sur: false, autres: [] }, x = s.manuel ? null : mesure(s);
      const c = cites(s.commentaire, K);
      if (c.length) {
        const av = c.filter(i => !possible(i, j));
        if (c.length > 1) L.push({ ...base, via: 'commentaire', autres: c.map(i => i.id), pourquoi: 'plusieurs foils cités : ' + c.map(i => i.nom).join(', ') });
        else if (av.length) L.push({ ...base, via: 'commentaire', autres: [c[0].id], pourquoi: `${c[0].nom} cité, mais ${c[0].dateAchat && j < c[0].dateAchat ? 'acheté le ' + dfr(c[0].dateAchat) : 'vendu le ' + dfr(c[0].dateVente)}` });
        else L.push({ ...base, via: 'commentaire', choix: c[0].id, sur: true, pourquoi: 'cité dans le commentaire' });
        continue;
      }
      if (!aVent(s.sport)) continue;
      const C = candidats(s.sport, j); if (!C.length) continue;
      const wing = estWing(ns);
      if (C.length === 1) {
        // vitesse plutôt celle d'un autre foil déjà acheté : à vérifier, rien n'est posé
        const i = C[0], ref = wing && Md.a(i.id) ? items.filter(k => k.id !== i.id && Md.a(k.id) && (!k.dateVente || j <= k.dateVente)) : [], P = ref.map(k => ({ k, p: Md.p(x, [i.id, k.id]) })).filter(q => q.p).sort((a, b) => a.p[i.id] - b.p[i.id]);
        // un foil acheté plus tard sert d'étalon de vitesse quand l'ancien n'a pas encore de séance
        const vieux = dates.filter(k => k.dateAchat < i.dateAchat && (!k.dateVente || j <= k.dateVente)), Q = P.find(q => vieux.includes(q.k)) || (vieux.length ? P[0] : null);
        if (Q && Q.p[i.id] < .5) L.push({ ...base, via: 'dates', autres: [i.id, ...vieux.map(k => k.id)], pourquoi: `${i.nom} d'après les dates, mais la vitesse ressemble ${vieux.includes(Q.k) ? 'au ' + Q.k.nom : `à celle d'un foil plus lent (${vieux.map(k => k.nom).join(', ')} ?)`}` });
        else L.push({ ...base, via: 'dates', choix: i.id, sur: true, pourquoi: C[0] === dates[0] || !vieux.length ? 'seul foil acheté à cette date' : 'seul foil utilisé à cette date' });
        continue;
      }
      if (!wing) { L.push({ ...base, via: 'aucun', autres: C.map(i => i.id), pourquoi: 'plusieurs foils possibles : ' + C.map(i => i.nom).join(', ') }); continue; }
      const p = Md.p(x, C.map(i => i.id)), sans = C.filter(i => !Md.a(i.id));
      if (!p) { L.push({ ...base, via: 'aucun', autres: C.map(i => i.id), pourquoi: sans.length ? `vitesse de référence inconnue : ${sans.map(i => i.nom).join(', ')} (${MIN_REF} séances notées au moins)` : 'trop peu de temps en vol pour juger' }); continue; }
      const [id, v] = Object.entries(p).sort((a, b) => b[1] - a[1])[0];
      L.push({ ...base, via: 'vitesse', choix: v >= SUR ? id : null, sur: v >= SUR, autres: C.map(i => i.id), p: v, pourquoi: v >= SUR ? 'd\'après la vitesse' : `vitesse entre deux foils, plutôt ${nom(id)}` });
    }
    return { L: L.sort((a, b) => b.s.t0 - a.s.t0), sansDate: items.filter(i => !i.dateAchat) };
  }
  return { proposer, estFoils, motsCles, cites, mesure, modele, jour };
})();
if (typeof module !== 'undefined') module.exports = CompleterMatos;
