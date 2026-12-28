// Badges d'une séance (bloc « Achievements » du résumé) : palier, records du sport, exploits, autodérision.
// Records : à partir de la 5e séance du sport, face aux séances précédentes ; « battu depuis » si une suivante a fait mieux.
// 5 badges au plus, dans l'ordre palier, records, exploits, autodérision (une place est gardée à l'autodérision).
// Dépend de seances.js, manoeuvres.js et surf.js. MM : Map id → Manoeuvres.complet, VG : Map id → Surf.stats (séances connues seulement ;
// VG.tout : toutes les séances de vagues sont connues, le cumul est donc juste).
'use strict';
const Achievements = (() => {
  const S = Seances, MAX = 5, DEBUT = 4, vN = x => { const v = S.vit(x); return [v.n, v.u]; }, dN = x => { const d = S.dist(x); return [d.n, d.u]; };
  // badges masqués par l'utilisateur (achievements.html) : seuls les masqués sont gardés, un nouveau badge s'affiche donc d'office
  const non = () => { const l = S.pref('achNon', []); return new Set(Array.isArray(l) ? l : []); };
  const LISTE = [['Records', [['vagues', '🌊', 'Vagues surfées', 'nombre de vagues, la plus longue'], ['vol', '🔗', 'Vols en vagues', 'vagues enchaînées, plus long vol (foil)'], ['vit', '🚀', 'Vitesse', 'max sur 2 s, 100 m, 500 m'], ['dist', '📏', 'Distance', ''], ['duree', '⏱️', 'Durée', 'temps passé en mer'], ['saut', '🦘', 'Sauts', 'hauteur et nombre'], ['angle', '📐', 'Angle au près', ''], ['jibe', '🔄', 'Jibes', 'nombre de jibes enchaînés'], ['tack', '🔄', 'Tacks', 'nombre de tacks enchaînés']]],
    ['Exploits', [['sansfaute', '💯', 'Sans faute', 'tous les jibes enchaînés, à partir de 10'], ['serie', '🔁', 'Série', '10 jibes enchaînés d’affilée ou plus'], ['ambi', '↔️', 'Ambidextre', 'même part de jibes enchaînés sur les deux amures'], ['infat', '🛫', 'Infatigable', '80 % du temps en déplacement'], ['marathon', '🏃', 'Marathon', 'plus de 42,195 km'], ['slalom', '🪨', 'Slalom', '5 cailloux évités, aucun contact']]],
    ['Exploits en vagues', [['shore', '🏄', 'Shore runner', 'une minute ou plus sur la même vague'], ['connecte', '🔗', 'Connecté', '5 vagues ou plus sans toucher l’eau'], ['pompe', '🦵', 'Cuisses en feu', '5 minutes ou plus de reconnexions'], ['gourmand', '🍽️', 'Gourmand', '30 vagues ou plus dans la séance'], ['rafale', '⚡', 'Rafale', '8 vagues ou plus en 10 minutes']]],
    ['Paliers', [['palvag', '🌊', 'Vagues cumulées', '100, 250, 500, 1000, puis toutes les 1000'], ['palier', '🏅', 'Nombre de séances', '10, 25, 50, 100, puis toutes les 100']]],
    ['Autodérision', [['rando', '🥾', 'Randonneur', 'plus d’un kilomètre de walk of shame'], ['escargot', '🐌', 'Escargot', 'plus de temps à pied qu’en déplacement'], ['sousmarin', '🤿', 'Sous-marin', 'plus de jibes interrompus qu’enchaînés'], ['baignade', '🛟', 'Baignade', '10 essais en foil, aucun take-off']]]];
  const jour = t => new Date(t).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit' }), hm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  // max sur 2 s ou une distance au-delà de la vitesse instantanée : saut de position du GPS, ignoré (comme le récap de l'année)
  const vOk = (s, k) => { const v = s[k] || 0; return v > 0 && v <= (s.vInst || 0) * 1.1 + .3 ? v : null; };
  const enMer = s => Math.max(0, s.duree - (s.tTerre || 0)), pos = x => x > 0 ? x : null;
  const bil = (s, MM, k) => { const M = MM.get(s.id); return M && M.l ? Manoeuvres.bilan(M.l, S.seuilMan(s.sport))[k] : null; };
  // e : icône ; nom ; val (null : inconnu) ; txt : [nombre, unité] ; min : valeur minimale pour un record ; sens -1 : le plus petit gagne
  const VIT = [['v2s', 'vitesse max sur 2 s'], ['v100', 'max sur 100 m'], ['v500', 'max sur 500 m']].map(([k, nom]) => ({ e: '🚀', nom, val: s => vOk(s, k), txt: vN }));
  // angle sous 35° : impossible avec une aile, le vent a tourné ou la prévision se trompe (23° le 09/04/2026)
  let VG = new Map(); const vg = f => s => { const v = VG.get(s.id); return v && v.n ? pos(f(v)) : null; }, ms = x => x ? x.t1 - x.t0 : 0, duV = x => [Surf.duree(x), ''];
  const EST = 'Vagues détectées sur la trace, corrigées par tes annotations.';
  const REC = [[{ e: '🌊', nom: 'vague la plus longue', val: vg(v => v.longue.d), txt: x => [String(x), 'm'], min: 30, c: EST }, { e: '🌊', nom: 'nombre de vagues', val: vg(v => v.n), txt: x => [String(x), ''], min: 5, c: EST }, { e: '🌊', nom: 'temps sur une vague', val: vg(v => ms(v.duree)), txt: duV, min: 10000, c: EST }],
    [{ e: '🔗', nom: 'vagues enchaînées', val: vg(v => v.foil ? v.chaine : 0), txt: x => [String(x), ''], min: 3, c: EST }, { e: '🔗', nom: 'plus long vol', val: vg(v => v.foil ? ms(v.vol) : 0), txt: duV, min: 30000, c: EST }], VIT, [{ e: '📏', nom: 'distance', val: s => pos(s.dist), txt: dN }], [{ e: '⏱️', nom: 'durée', val: s => pos(enMer(s)), txt: x => [S.duree(x), ''], c: 'Temps passé en mer, sans les moments à terre connus.' }],
    [{ e: '🦘', nom: 'saut le plus haut', val: s => pos(s.hMax), txt: x => [S.fr(x, 1), 'm'], min: 1 }, { e: '🦘', nom: 'nombre de sauts', val: s => pos(s.nSauts), txt: x => [String(x), ''], min: 5 }],
    [{ e: '📐', nom: 'angle au près', sens: -1, val: (s, MM) => { const M = MM.get(s.id); return M && M.ang && !M.ang.approx && M.ang.angle >= 35 ? M.ang.angle : null; }, txt: x => [Math.round(x) + '°', ''], c: 'Angle au vent le plus serré tenu 30 s, moyenne des deux amures.' }],
    ...[['jibe', 'jibes enchaînés'], ['tack', 'tacks enchaînés']].map(([k, nom]) => [{ e: '🔄', nom, val: (s, MM) => { const b = bil(s, MM, k); return b && b.ench || null; }, txt: x => [String(x), ''], min: 5 }])];

  const ID_REC = ['vagues', 'vol', 'vit', 'dist', 'duree', 'saut', 'angle', 'jibe', 'tack'];   // même ordre que REC
  function records(s, l, MM, hors) {
    if (s.manuel || !s.sport) return [];
    const mm = l.filter(x => x.sport === s.sport && !x.manuel && x.id !== s.id), av = mm.filter(x => x.t0 < s.t0), ap = mm.filter(x => x.t0 > s.t0), out = [];
    if (av.length < DEBUT) return out;
    const nomSp = S.titre(s);
    for (const [i, G] of REC.entries()) {
      if (hors.has(ID_REC[i])) continue;
      const T = [];
      for (const r of G) {
        const g = r.sens || 1, v = r.val(s, MM); if (v == null || (r.min && v < r.min)) continue;
        const best = X => X.map(x => ({ v: r.val(x, MM), t: x.t0 })).filter(x => x.v != null).sort((a, b) => g * (b.v - a.v)), A = best(av); if (A.length < DEBUT) continue;
        if (!(g * (v - A[0].v) > 0) || r.txt(v)[0] === r.txt(A[0].v)[0]) continue;   // égalité à l'affichage : pas un record
        const B = ap.map(x => ({ v: r.val(x, MM), t: x.t0 })).filter(x => x.v != null && g * (x.v - v) > 0).sort((a, b) => a.t - b.t)[0];
        T.push({ r, v, A: A[0], B, n: A.length });
      }
      if (!T.length) continue;
      const x = T.find(q => !q.B) || T[0], uni = q => { const [n, u] = x.r.txt(q); return u ? n + ' ' + u : n; }, autres = T.filter(q => q !== x).map(q => q.r.nom + ' : ' + q.r.txt(q.v).filter(Boolean).join(' '));
      out.push({ g: 'record', e: x.r.e, t: 'Record : ' + x.r.nom, s: x.B ? `battu depuis, le ${jour(x.B.t)}` : `avant : ${uni(x.A.v)}, le ${jour(x.A.t)}`, v: x.r.txt(x.v), old: !!x.B,
        aide: { t: `${x.r.e} Record : ${x.r.nom}`, q: `${uni(x.v)}, meilleur résultat en ${nomSp} à cette date. Avant : ${uni(x.A.v)}, le ${jour(x.A.t)}.` + (x.B ? ` Battu depuis, le ${jour(x.B.t)}.` : ''), c: (x.r.c ? x.r.c + ' ' : '') + `Comparé aux séances précédentes du même sport (${x.n}).`, n: autres.length ? 'Aussi battu ce jour-là : ' + autres.join(', ') + '.' : '' } });
    }
    return out;
  }
  const B = (g, e, t, s, v, q, c) => ({ g, e, t, s, v, aide: { t: e + ' ' + t, q, c } });
  function palier(s, l) {
    const n = l.filter(x => x.t0 <= s.t0).length; if (![10, 25, 50].includes(n) && n % 100) return [];
    return [B('palier', '🏅', `${n}e séance`, 'toutes activités', [String(n), ''], `${n}e séance enregistrée, tous sports confondus.`, 'Séances manuelles comprises. Paliers : 10, 25, 50, 100, puis toutes les 100.')];
  }
  // cumul de vagues : palier franchi pendant la séance
  function palierVagues(s, l) {
    const v = VG.get(s.id); if (!v || !v.n || !VG.tout) return [];
    let av = 0; for (const x of l) if (x.t0 < s.t0 && VG.has(x.id)) av += VG.get(x.id).n;
    const P = [100, 250, 500]; for (let p = 1000; p <= av + v.n; p += 1000) P.push(p); const p = P.filter(p => av < p && av + v.n >= p).pop(); if (!p) return [];
    return [B('palier', '🌊', `${p}e vague`, 'toutes séances de vagues', [String(p), ''], `Ta ${p}e vague a été surfée pendant cette séance.`, `${EST} Surf et foil confondus. Paliers : 100, 250, 500, 1000, puis toutes les 1000.`)];
  }
  function exploitsVagues(s, hors) {
    const v = VG.get(s.id), out = []; if (!v || !v.n) return out;
    if (!hors.has('shore') && ms(v.duree) >= 60000) out.push(B('exploit', '🏄', 'Shore runner', 'une minute ou plus sur la même vague', duV(ms(v.duree)), `${Surf.duree(ms(v.duree))} sur la même vague, à ${hm(v.duree.t0)}, sur ${v.duree.d} m.`, 'À partir d’une minute sans reconnexion. ' + EST));
    if (!hors.has('connecte') && v.foil && v.chaine >= 5) out.push(B('exploit', '🔗', 'Connecté', 'vagues enchaînées sans toucher l’eau', [String(v.chaine), ''], `${v.chaine} vagues enchaînées dans le même vol.`, 'À partir de 5. ' + EST));
    if (!hors.has('pompe') && v.tReco >= 300000) out.push(B('exploit', '🦵', 'Cuisses en feu', 'à pomper entre les vagues', [String(Math.round(v.tReco / 60000)), 'min'], `${Surf.duree(v.tReco)} de reconnexions, en ${v.reco} fois.`, 'À partir de 5 minutes au total. ' + EST));
    if (!hors.has('gourmand') && v.n >= 30) out.push(B('exploit', '🍽️', 'Gourmand', 'vagues dans la séance', [String(v.n), ''], `${v.n} vagues surfées dans la séance.`, 'À partir de 30. ' + EST));
    if (!hors.has('rafale') && v.suite >= 8) out.push(B('exploit', '⚡', 'Rafale', 'vagues en 10 minutes', [String(v.suite), ''], `${v.suite} vagues en 10 minutes.`, 'À partir de 8. ' + EST));
    return out;
  }
  function exploits(s, MM, bilans, hors) {
    const out = [], jb = bil(s, MM, 'jibe'), seuil = S.vit(S.seuilMan(s.sport)).n.replace(/,0$/, '') + ' ' + S.vit(1).u, regle = `Un jibe est enchaîné si la vitesse ne descend pas sous ${seuil} jusqu'au bord suivant, changement de pieds compris.`;
    if (jb && jb.n) {
      let se = 0, a = null, m = { n: 0 }; const ok = q => Manoeuvres.enchaine(q, S.seuilMan(s.sport));
      for (const q of jb.l) { if (ok(q)) { if (!se++) a = q.t; if (se > m.n) m = { n: se, a, b: q.t }; } else se = 0; }
      if (jb.n >= 10 && jb.ench === jb.n && !hors.has('sansfaute')) out.push(B('exploit', '💯', 'Sans faute', 'tous les jibes enchaînés', [String(jb.n), ''], `${jb.n} jibes, tous enchaînés.`, regle + ' À partir de 10 jibes.'));
      else if (m.n >= 10 && !hors.has('serie')) out.push(B('exploit', '🔁', 'Série', 'jibes enchaînés d\'affilée', [String(m.n), ''], `${m.n} jibes enchaînés d'affilée, entre ${hm(m.a)} et ${hm(m.b)}.`, 'À partir de 10. ' + regle));
      const T = ['tribord', 'babord'].map(k => { const x = jb.l.filter(q => q.amure === k); return { n: x.length, p: x.length ? 100 * x.filter(ok).length / x.length : 0 }; });
      if (!hors.has('ambi') && T.every(x => x.n >= 5 && x.p >= 60) && Math.abs(T[0].p - T[1].p) <= 10) out.push(B('exploit', '↔️', 'Ambidextre', 'autant d’enchaînés sur les deux amures', [Math.round(Math.min(T[0].p, T[1].p)) + '', '%'], `Jibes enchaînés à ${Math.round(T[0].p)} % en partant tribord amures, ${Math.round(T[1].p)} % en partant bâbord amures.`, 'Au moins 5 jibes et 60 % d\'enchaînés de chaque côté, avec 10 points d\'écart au plus.'));
    }
    const p = S.partDepl(s);
    if (!hors.has('infat') && p >= .8 && enMer(s) >= 1800000) out.push(B('exploit', '🛫', 'Infatigable', 'du temps en déplacement', [String(Math.round(100 * p)), '%'], `En déplacement ${Math.round(100 * p)} % du temps passé en mer.`, `À partir de 80 %, sur une séance d'au moins 30 min. En déplacement : ${S.vit(S.seuilDepl()).n.replace(/,0$/, '')} ${S.vit(1).u} ou plus.`));
    if (!hors.has('marathon') && !s.manuel && s.dist >= 42195) out.push(B('exploit', '🏃', 'Marathon', 'la distance d\'un marathon', dN(s.dist), 'Plus de 42,195 km dans la séance.', 'Distance parcourue en mer.'));
    const ev = bilans.reduce((a, b) => a + (b.evites || []).length, 0), co = bilans.reduce((a, b) => a + (b.contacts || []).length, 0);
    if (!hors.has('slalom') && ev >= 5 && !co) out.push(B('exploit', '🪨', 'Slalom', 'cailloux évités, aucun contact', [String(ev), ''], `${ev} cailloux évités, aucun contact possible.`, 'À partir de 5 cailloux évités, d\'après le bilan du radar.'));
    return out;
  }
  function autoderision(s, MM, hors) {
    if (s.manuel) return [];
    const out = [], W = s.marches || [], d = W.reduce((a, m) => a + m.d, 0), t = W.reduce((a, m) => a + m.b - m.a, 0), p = S.partDepl(s), jb = bil(s, MM, 'jibe');
    if (!hors.has('rando') && d > 1000) out.push(B('auto', '🥾', 'Randonneur', 'walk of shame', dN(d), 'Plus d\'un kilomètre à pied pour rentrer.', 'Total des walks of shame de la séance.'));
    if (!hors.has('escargot') && p != null && t > p * enMer(s)) out.push(B('auto', '🐌', 'Escargot', 'plus de temps à pied qu\'en déplacement', [String(Math.round(t / 60000)), 'min'], `${Math.round(t / 60000)} min de walk of shame, ${Math.round(p * enMer(s) / 60000)} min en déplacement.`, 'Quand la marche dure plus longtemps que la navigation.'));
    if (!hors.has('sousmarin') && jb && jb.n >= 5 && jb.n - jb.ench > jb.ench) out.push(B('auto', '🤿', 'Sous-marin', 'plus de jibes interrompus qu’enchaînés', [String(jb.n - jb.ench), '/ ' + jb.n], `${jb.n - jb.ench} jibes sur ${jb.n} finis sous le seuil, dans le virage ou à la relance.`, 'À partir de 5 jibes, quand moins de la moitié sont enchaînés.'));
    const v = VG.get(s.id); if (!hors.has('baignade') && v && v.foil && !v.nT && v.essais >= 10) out.push(B('auto', '🛟', 'Baignade', 'essais, aucun take-off', [String(v.essais), ''], `${v.essais} essais, aucun take-off retenu.`, 'À partir de 10 essais en foil. Un take-off compte à partir de 20 s au-dessus de 13 km/h.'));
    return out;
  }
  // l : toutes les séances ; bilans : bilans du radar de la séance
  function de(s, l, MM = new Map(), bilans = [], vagues = new Map()) {
    VG = vagues; const hors = non(), R = records(s, l, MM, hors), vag = b => b.e === '🌊' || b.e === '🔗', h = [...(hors.has('palier') ? [] : palier(s, l)), ...(hors.has('palvag') ? [] : palierVagues(s, l)), ...R.filter(vag), ...exploitsVagues(s, hors), ...R.filter(b => !vag(b)), ...exploits(s, MM, bilans, hors)], a = autoderision(s, MM, hors), n = MAX - Math.min(a.length, Math.max(1, MAX - h.length));
    return a.length ? [...h.slice(0, n), ...a.slice(0, MAX - Math.min(n, h.length))] : h.slice(0, MAX);
  }
  const choisir = (id, oui) => { const n = non(); if (oui) n.delete(id); else n.add(id); S.setPref('achNon', [...n]); };
  return { de, LISTE, non, choisir };
})();
