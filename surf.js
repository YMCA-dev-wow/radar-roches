// Vagues surfées d'une séance de surf, surfoil, SUP foil ou beachstart : détection (vagues.js) corrigée par les annotations.
// Une annotation l'emporte toujours sur la détection ; séance annotée en entier : seules les annotations comptent.
// Retirer une vague depuis le détail de séance = annotation « Pas une vague » (radar.annot), visible aussi dans annoter.html.
// Dépend de seances.js, traces.js, vagues.js.
'use strict';
const Surf = (() => {
  const S = Seances, CLE = 'radar.annot', VERSION = 1, rad = Math.PI / 180;
  const nom = sp => (S.sport(sp) || {}).nom || '', foil = sp => S.aReco(sp);
  // mêmes sports que les détections de annoter.html
  const surfe = sp => foil(sp) || (n => /surf|sup|foil|beach|dock/i.test(n) && !/wing|kite|wind[ -]?(surf|foil)|prone|^downwind/i.test(n))(nom(sp));
  const lireA = () => { try { const d = JSON.parse(localStorage.getItem(CLE)); if (d && d.seances) return d; } catch {} return { seances: {}, envoye: 0, modif: 0, dernier: null, filtre: 'surf' }; };
  let brutA = null, parA = {};   // annotations relues seulement si elles ont changé (clé de chaque séance)
  const annotDe = id => { const b = localStorage.getItem(CLE); if (b !== brutA) { brutA = b; parA = lireA().seances; } return parA[id]; };
  const fiche = id => lireA().seances[id] || { annotations: [] };
  const commun = (a, b) => Math.min(a.t1, b.t1) - Math.max(a.t0, b.t0), memes = (a, b) => commun(a, b) > .3 * Math.min(a.t1 - a.t0, b.t1 - b.t0);

  // distance et vitesse max entre deux instants, sans les sauts du GPS : vitesse médiane sur 5 s, distance bornée par la vitesse mesurée
  function mesure(P, t0, t1) {
    const Q = []; let i = 0, n = P.length - 1; { let a = 0, b = n; while (a < b) { const m = (a + b) >> 1; if (P[m].t < t0) a = m + 1; else b = m; } i = Math.max(0, a - 1); }
    for (let t = t0; ; t = Math.min(t1, t + 1000)) { while (i < n - 1 && P[i + 1].t <= t) i++; const a = P[i], b = P[Math.min(n, i + 1)], f = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t))); Q.push([a.lat + f * (b.lat - a.lat), a.lon + f * (b.lon - a.lon), a.v + f * (b.v - a.v), t]); if (t >= t1) break; }
    let d = 0, e = 0, m = 0; const k = Math.cos(Q[0][0] * rad);
    Q.forEach((q, j) => { const l = Q.slice(Math.max(0, j - 2), j + 3).map(x => x[2]).sort((a, b) => a - b); m = Math.max(m, l[(l.length - 1) >> 1]); if (j) { d += Math.hypot((q[1] - Q[j - 1][1]) * k, q[0] - Q[j - 1][0]) * 111195; e += (q[2] + Q[j - 1][2]) / 2 * (q[3] - Q[j - 1][3]) / 1000; } });
    return { d: Math.round(e > 0 ? Math.min(d, e * 1.2) : d), v: +m.toFixed(2) };
  }

  // → { foil, G: [{ t0, t1, ann, V: [{ t0, t1, d (m), v (m/s) }] }], essais } ; en surf, une vague par élément ; en foil, un take-off
  function composer(s, P) {
    const f = foil(s.sport), F = fiche(s.id), A = F.annotations || [], R = Vagues.detecter(P, nom(s.sport) + (f ? ' foil' : ''), { cap: F.cap });
    const aTerre = g => { let n = 0, k = 0; for (const p of P) if (p.t >= g.t0 && p.t <= g.t1) { n++; if (p.terre) k++; } return n && k > n / 2; };
    const det = R.glisses.filter(g => !g.courte && g.vagues.length), V = l => l.filter(v => v.t1 - v.t0 >= 1000).map(v => ({ t0: Math.round(v.t0), t1: Math.round(v.t1), ...mesure(P, v.t0, v.t1) })), G = [];
    if (!F.complete) for (const g of det) if (!A.some(a => a.type !== 'doute' && memes(a, g)) && !aTerre(g)) G.push({ t0: Math.round(g.t0), t1: Math.round(g.t1), V: V(g.vagues) });
    for (const a of A) if (a.type === 'vague') {
      let l = [a];
      if (f && a.recoVue) { l = []; let t = a.t0; for (const r of (a.reco || []).filter(r => r && r.t1 > r.t0).sort((x, y) => x.t0 - y.t0)) { if (r.t0 > t) l.push({ t0: t, t1: r.t0 }); t = Math.max(t, r.t1); } if (a.t1 > t) l.push({ t0: t, t1: a.t1 }); }
      else if (f) { const d = R.glisses.filter(g => memes(a, g)).flatMap(g => g.vagues).map(v => ({ t0: Math.max(a.t0, v.t0), t1: Math.min(a.t1, v.t1) })).filter(v => v.t1 - v.t0 > 2000); if (d.length) l = d; }
      G.push({ t0: a.t0, t1: a.t1, ann: true, V: V(l) });
    }
    G.sort((a, b) => a.t0 - b.t0);
    return { foil: f, G: G.filter(g => g.V.length), essais: R.glisses.filter(g => g.courte && !aTerre(g)).length };
  }

  // chiffres d'une séance ; heures : durée de la séance en h
  function stats(R, heures) {
    const W = R.G.flatMap(g => g.V), max = (l, f) => l.reduce((a, x) => !a || f(x) > f(a) ? x : a, null), du = x => x.t1 - x.t0, som = l => l.reduce((a, b) => a + b, 0);
    const D = W.map(du).sort((a, b) => a - b), t = som(D), vol = max(R.G, du);
    let suite = 0; const T = W.map(w => w.t0); T.forEach((t0, i) => { let j = i; while (j < T.length && T[j] < t0 + 600000) j++; suite = Math.max(suite, j - i); });   // plus de vagues en 10 min
    return { foil: R.foil, nT: R.G.length, n: W.length, reco: W.length - R.G.length, tReco: R.foil ? som(R.G.map(g => som(g.V.slice(1).map((v, i) => v.t0 - g.V[i].t1)))) : 0, longue: max(W, w => w.d), duree: max(W, du), vol, chaine: Math.max(0, ...R.G.map(g => g.V.length)), t, med: D.length ? D[D.length >> 1] : 0, suite, parH: heures > 0 ? W.length / heures : 0, essais: R.essais };
  }

  const lireTrace = async s => { const R = []; for (const x of s.sources) R.push(S.corriger(x, Traces.lire(await S.contenu(x), await S.nomSource(x)))); return Traces.fusionner(R).pts; };
  const h32 = t => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  const cle = s => [VERSION, Vagues.VERSION, s.sources.join('|'), s.t0, s.t1, Math.round(s.dist), Math.round(s.tTerre || 0), h32(nom(s.sport)), foil(s.sport), h32(JSON.stringify(annotDe(s.id) || 0))].join(';');
  // vagues d'une séance, gardées tant que la trace, le sport et les annotations ne changent pas ; null : sport sans vagues, séance manuelle. seulementLu : rien n'est calculé
  async function complet(s, P, seulementLu) {
    if (!s || s.manuel || !surfe(s.sport)) return null;
    const k = 'vag:' + s.id, c = cle(s), x = await S.cacheLire(k); if (x && x.cle === c) return x;
    if (seulementLu) return null;
    P = P || await lireTrace(s); const R = composer(s, P), r = { cle: c, id: s.id, R, st: stats(R, s.duree / 3.6e6) }; await S.cacheEcrire(k, r); return r;
  }
  // plusieurs séances : Map id → chiffres ; déjà connues d'abord, puis calculées une par une. stop() vrai : abandon. → true si tout est connu
  async function plusieurs(l, M, avance, stop) {
    const reste = [], C = new Map((await S.cachePrefixe('vag:')).map(c => [c.id, c]));
    for (const s of l) if (!s.manuel && surfe(s.sport)) { const c = C.get(s.id); if (c && c.cle === cle(s)) M.set(s.id, c.st); else reste.push(s); }
    let n = 0, ko = 0; for (const s of reste) {
      if (stop && stop()) return false; if (avance) avance(n++, reste.length);
      try { const r = await complet(s); if (r) M.set(s.id, r.st); } catch (e) { ko++; console.warn('vagues', s.id, e); } await new Promise(ok => setTimeout(ok));
    }
    return !ko;
  }

  const ecrire = D => { D.modif = Date.now(); localStorage.setItem(CLE, JSON.stringify(D)); };
  function retirer(s, P, g) {
    const D = lireA(), f = D.seances[s.id] || (D.seances[s.id] = { debut: P[0].t, complete: false, cap: null, annotations: [] }), m = mesure(P, g.t0, g.t1);
    f.annotations.push({ t0: g.t0, t1: g.t1, type: 'non', aile: 0, note: '', source: 'séance', d: m.d, vmax: +(m.v * 3.6).toFixed(1), cap: 0 }); f.annotations.sort((a, b) => a.t0 - b.t0); ecrire(D);
  }
  const retirees = s => fiche(s.id).annotations.filter(a => a.type === 'non' && a.source === 'séance');
  function retablir(s, a) { const D = lireA(), f = D.seances[s.id]; if (!f) return; f.annotations = f.annotations.filter(x => !(x.type === 'non' && x.source === 'séance' && x.t0 === a.t0 && x.t1 === a.t1)); if (!f.annotations.length && !f.complete && f.cap == null) delete D.seances[s.id]; ecrire(D); }
  const duree = ms => { const x = Math.round(ms / 1000); return x < 60 ? x + ' s' : x >= 3600 ? Math.floor(x / 3600) + ' h ' + String(Math.floor(x / 60) % 60).padStart(2, '0') : Math.floor(x / 60) + ' min ' + String(x % 60).padStart(2, '0'); };
  return { surfe, foil, composer, stats, complet, plusieurs, retirer, retirees, retablir, duree, mesure };
})();
