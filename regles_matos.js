// Règles d'affectation du matos (Plus → Mon matos → Règles) : pour des sports, une plage de vent et du matos déjà renseigné,
// une liste d'entrées à poser sur les séances. Jamais appliquées seules : depuis l'onglet Règles (liste à valider)
// ou depuis la feuille de modification d'une séance (bouton par règle).
// Règle : { id, nom, sports: [ids], du, au ('AAAA-MM-JJ' inclus, null = sans borne), ventMin, ventMax (m/s, null = sans borne),
//          si: { catId: itemId }, alors: { catId: itemId } }
// Une entrée n'est posée que sur les séances où elle était possédée (date d'achat ≤ jour de la séance ≤ date de vente).
// Séance sans vent connu : écartée par une règle qui a un critère de vent. Dépend de seances.js (et vent.js s'il est chargé).
'use strict';
const ReglesMatos = (() => {
  const S = Seances, CLE = 'radar.regles';
  const liste = () => { try { return JSON.parse(localStorage.getItem(CLE)) || []; } catch { return []; } };
  const enregistrer = l => { try { localStorage.setItem(CLE, JSON.stringify(l)); } catch {} };
  const jour = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const possede = (i, t) => { const j = jour(t); return (!i.dateAchat || i.dateAchat <= j) && (!i.dateVente || j <= i.dateVente); };
  const aVent = r => r.ventMin != null || r.ventMax != null;
  // vent moyen d'une séance (m/s) : relevé ou prévision AROME de la séance, sinon météo des séances (Open-Meteo), sinon null
  async function vent(s) {
    try { if (typeof Vent !== 'undefined') { const W = Vent.courant(s.id); if (W) return Vent.resume(W, s.t0, s.t1).v; } } catch {}
    const m = await S.cacheLire('meteo:' + s.id).catch(() => null);
    return m && m.vent != null ? m.vent : null;
  }
  // évaluation d'une règle sur une séance (sport et matos éventuellement en cours de modification) :
  // null si la séance ne vérifie pas les conditions ; sinon { ajouts, diffs } (catId → itemId), entrées possédées seulement
  function evaluer(r, s, v, sport = s.sport, matos = s.matos || {}) {
    if (!(r.sports || []).includes(sport)) return null;
    const j = jour(s.t0); if ((r.du && j < r.du) || (r.au && j > r.au)) return null;
    if (aVent(r)) { if (v == null) return null; if (r.ventMin != null && v < r.ventMin) return null; if (r.ventMax != null && v >= r.ventMax) return null; }
    for (const [c, i] of Object.entries(r.si || {})) if (matos[c] !== i) return null;
    const cats = S.categories(sport), ajouts = {}, diffs = {};
    for (const [c, i] of Object.entries(r.alors || {})) {
      const cat = cats.find(x => x.id === c), it = cat && cat.items.find(x => x.id === i);
      if (!it || !possede(it, s.t0)) continue;
      if (!matos[c] || !cat.items.some(x => x.id === matos[c])) ajouts[c] = i; else if (matos[c] !== i) diffs[c] = i;
    }
    return { ajouts, diffs };
  }
  // texte court d'une règle : « Wingfoil, Parawing · vent < 16 nd · si Foils = Disco 1200 »
  function conditions(r) {
    const Q = S.quiver(), nomC = c => (Q.categories.find(x => x.id === c) || { nom: '?' }).nom, nomI = (c, i) => ((Q.categories.find(x => x.id === c) || { items: [] }).items.find(x => x.id === i) || { nom: '?' }).nom;
    const tous = S.sports().filter(x => S.categories(x.id).length).every(x => (r.sports || []).includes(x.id));
    const l = [tous ? 'tous les sports' : (r.sports || []).map(id => (S.sport(id) || { nom: '?' }).nom).join(', ') || 'aucun sport'];
    const dfr = x => x.split('-').reverse().join('/');
    if (r.du && r.au) l.push(`du ${dfr(r.du)} au ${dfr(r.au)}`); else if (r.du) l.push(`depuis le ${dfr(r.du)}`); else if (r.au) l.push(`jusqu’au ${dfr(r.au)}`);
    const u = S.vit(0).u, n = v => S.vit(v, 0).n;
    if (r.ventMin != null && r.ventMax != null) l.push(`vent ${n(r.ventMin)}–${n(r.ventMax)} ${u}`);
    else if (r.ventMin != null) l.push(`vent ≥ ${n(r.ventMin)} ${u}`); else if (r.ventMax != null) l.push(`vent < ${n(r.ventMax)} ${u}`);
    for (const [c, i] of Object.entries(r.si || {})) l.push(`si ${nomC(c)} = ${nomI(c, i)}`);
    return l.join(' · ');
  }
  const noms = alors => { const Q = S.quiver(); return Object.entries(alors || {}).map(([c, i]) => ((Q.categories.find(x => x.id === c) || { items: [] }).items.find(x => x.id === i) || {}).nom).filter(Boolean); };
  return { liste, enregistrer, vent, evaluer, conditions, noms, possede, aVent };
})();
