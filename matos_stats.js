// Plus → Mon matos → onglet « Stats » : chiffres du matos seulement (pas ceux des sports).
//  · Par sport : plage de vent de chaque entrée (une couleur par entrée), quel matos selon le vent, sauts par entrée (et selon le vent).
//  · Par matos : fréquence (séances par mois possédé, dernière sortie), plage de vent, vitesse max, coût par séance et par heure.
//  · Quiver (année choisie ou tout) : investi, réparations, revendu, solde, dépenses et rentrées par mois ou par an ;
//    matos complet par sport (toutes les catégories du sport renseignées), toucher : liste des séances à compléter.
// Vent : météo des séances (meteo_seances.js), récupérée ici pour celles qui n'en ont pas encore.
// Sauts : repris du récap de l'année (« bilan:<source> ») ou lus dans la trace une fois (« sauts:<source> »).
// Dépend de seances.js, traces.js, meteo_seances.js.
'use strict';
const MatosStats = (() => {
  const S = Seances, NDS = 1 / 1.94384;
  // tranches de vent (en nœuds) pour « quel matos selon le vent » et les sauts selon le vent
  const TRANCHES = [0, 12, 15, 18, 22, 27, Infinity].map(k => k * NDS);
  const tranche = v => { for (let i = 1; i < TRANCHES.length; i++) if (v < TRANCHES[i]) return i - 1; return TRANCHES.length - 2; };
  const nomTranche = i => { const a = TRANCHES[i], b = TRANCHES[i + 1], u = S.vit(0).u;
    return !a ? '< ' + S.vit(b, 0).n + ' ' + u : b === Infinity ? '≥ ' + S.vit(a, 0).n + ' ' + u : S.vit(a, 0).n + '–' + S.vit(b, 0).n + ' ' + u; };
  const esc = x => String(x).replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  const quant = (l, q) => { if (!l.length) return null; const a = l.slice().sort((x, y) => x - y), k = (a.length - 1) * q, i = Math.floor(k); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (k - i); };
  const eur = v => Math.round(v).toLocaleString('fr-FR') + ' €';
  const jours = ms => Math.floor(ms / 864e5);
  const ilYa = t => { const j = jours(Date.now() - t); return j < 1 ? 'aujourd\'hui' : j < 60 ? 'il y a ' + j + ' j' : j < 730 ? 'il y a ' + Math.round(j / 30.4) + ' mois' : 'il y a ' + Math.round(j / 365) + ' ans'; };
  const dateMs = d => d ? Date.parse(d + 'T12:00:00') : null;

  // ---------- sauts d'une séance : [{ h, vol }] ----------
  const VERSION_SAUTS = 2; // 2 : heure du saut (séances enregistrées par le téléphone et la montre)
  async function sautsSeance(s, tailles) {
    const out = [];
    for (const src of s.sources) {
      const taille = tailles.get(src);
      const b = await S.cacheLire('bilan:' + src);
      if (b && b.taille === taille && Array.isArray(b.sauts)) { out.push(...b.sauts.filter(x => S.compte(s, src, x.t, true))); continue; }
      const c = await S.cacheLire('sauts:' + src);
      if (c && c.v === VERSION_SAUTS && c.taille === taille) { out.push(...c.sauts.filter(x => S.compte(s, src, x.t, true))); continue; }
      try {
        const R = S.corriger(src, Traces.lire(await S.contenu(src), await S.nomSource(src)));
        const pts = Traces.completer(R.pts.slice().sort((a, b) => a.t - b.t));
        const l = R.type === 'manuel' ? [] : Traces.sautsVol(R.sauts || [], pts).map(x => ({ t: x.t, h: x.h, vol: Math.round(x.vol * 100) / 100 }));
        await S.cacheEcrire('sauts:' + src, { v: VERSION_SAUTS, taille, sauts: l }); out.push(...l.filter(x => S.compte(s, src, x.t, true)));
      } catch (e) { console.warn('sauts', src, e); }
    }
    return out.filter(x => x.h > 0);
  }

  function rendre(box, opts) {
    const toutes = opts.toutes;
    let annee = S.pref('matos.stats.an', 'tout'), mode = S.pref('matos.stats.mode', 'sport'), sport = S.pref('matos.stats.sport', null), filtreM = S.pref('matos.stats.sportM', '*');
    let parVent = false, meteo = new Map(), sauts = new Map(), etatMeteo = '', etatSauts = '';
    const ans = [...new Set(toutes.map(s => new Date(s.t0).getFullYear()))].sort((a, b) => b - a);
    if (annee !== 'tout' && !ans.includes(+annee)) annee = 'tout';
    const dansAn = s => annee === 'tout' || new Date(s.t0).getFullYear() === +annee;
    const nomSport = id => (S.sport(id) || { nom: 'sans sport' }).nom;
    const avecMatos = s => S.matosDe(s).length > 0;
    // sports qui ont du matos renseigné, du plus fréquent au moins fréquent
    const sportsMatos = () => { const n = {}; for (const s of toutes) if (dansAn(s) && avecMatos(s)) n[s.sport] = (n[s.sport] || 0) + 1; return Object.entries(n).sort((a, b) => b[1] - a[1]).map(x => x[0]); };

    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
    const chips = (liste, actif, fn) => { const d = el('div', 'chipsM'); for (const [id, nom, coul] of liste) { const b = el('button', 'chipM' + (String(id) === String(actif) ? ' on' : '')); if (coul) b.innerHTML = `<i style="background:${coul}"></i>`; b.append(nom); b.onclick = () => fn(id); d.append(b); } return d; };
    const bloc = (titre, note) => { const d = el('div', 'catM'); d.append(el('div', 'catT', `<b>${esc(titre)}</b>${note ? `<small class="sub" style="margin:0">${esc(note)}</small>` : ''}`)); return d; };
    const vitN = v => S.vit(v, 0).n;
    const x0 = parItem => parItem.flatMap(x => x.l);
    const dansAnTexte = () => annee === 'tout' ? 'toutes années' : String(annee);

    // barre de plage : [min — P10 ▓▓ médiane ▓▓ P90 — max] sur 0–40 nœuds
    const ECH = 40 * NDS, pc = v => Math.max(0, Math.min(100, v / ECH * 100));
    function barre(nom, l, coul, onclick) {
      const r = el('div', 'barM'); const lo = quant(l, .1), hi = quant(l, .9), md = quant(l, .5), mn = Math.min(...l), mx = Math.max(...l);
      r.innerHTML = `<span class="n">${esc(nom)}</span><span class="t"><i class="ext" style="left:${pc(mn)}%;width:${pc(mx) - pc(mn)}%"></i>` +
        `<i style="left:${pc(lo)}%;width:${Math.max(1.5, pc(hi) - pc(lo))}%;background:${coul}"></i><b style="left:${pc(md)}%"></b></span>` +
        `<span class="v">${vitN(lo)}–${vitN(hi)}</span>`;
      r.title = `${l.length} séance(s) avec la météo · min ${vitN(mn)}, médiane ${vitN(md)}, max ${vitN(mx)} ${S.vit(0).u} (10 % des séances sous la plage colorée, 10 % au-dessus)`;
      if (onclick) { r.style.cursor = 'pointer'; r.onclick = onclick; }
      return r;
    }
    const axe = () => { const a = el('div', 'axeM'); for (const k of [0, 10, 20, 30, 40]) { const s = el('span', null, S.vit(k * NDS, 0).n); s.style.left = (k / 40 * 100) + '%'; a.append(s); } return a; };
    const coulSport = id => (S.sport(id) || {}).c || 'var(--ac)';

    // ---------- Par sport ----------
    function vueSport(out) {
      const sm = sportsMatos(); if (!sm.length) { out.append(el('div', 'sub', 'Pas encore de séance avec du matos renseigné' + (annee === 'tout' ? '.' : ' en ' + annee + '.'))); return; }
      if (!sm.includes(sport)) sport = sm[0];
      out.append(chips(sm.map(id => [id, nomSport(id), coulSport(id)]), sport, id => { sport = id; S.setPref('matos.stats.sport', id); dessiner(); }));
      const ss = toutes.filter(s => dansAn(s) && s.sport === sport), am = ss.filter(avecMatos), coul = coulSport(sport);
      out.append(el('div', 'sub', `${am.length} séance${am.length > 1 ? 's' : ''} sur ${ss.length} avec du matos renseigné` + (am.length < ss.length ? ' (les autres ne comptent pas ici)' : '') + '.'));
      const cats = S.categories(sport).filter(c => am.some(s => (s.matos || {})[c.id]));
      const itemDe = (s, c) => c.items.find(i => i.id === (s.matos || {})[c.id]);

      // une couleur par entrée (rang dans sa catégorie), reprise dans les plages de vent et le tableau « quel matos selon le vent »
      const coulItem = (c, i) => S.PALETTE[c.items.indexOf(i) % S.PALETTE.length];
      const pastille = (c, i) => `<i class="pM" style="background:${coulItem(c, i)}"></i>`;
      const ventes = am.filter(s => meteo.has(s.id));
      // plage de vent de chaque entrée
      for (const c of cats) {
        const lignes = c.items.map(i => ({ i, l: ventes.filter(s => (s.matos || {})[c.id] === i.id).map(s => meteo.get(s.id).vent) })).filter(x => x.l.length >= 2);
        if (lignes.length < 2) continue; // une seule entrée utilisée : rien à comparer
        const b = bloc('Plage de vent · ' + c.nom, 'vent moyen des séances');
        lignes.sort((a, b) => quant(b.l, .5) - quant(a.l, .5)).forEach(x => b.append(barre(x.i.nom, x.l, coulItem(c, x.i), () => opts.ouvrir(c, x.i))));
        b.append(axe()); out.append(b);
      }
      // quel matos selon le vent : entrée la plus utilisée dans chaque tranche de vent
      const choix = cats.filter(c => new Set(ventes.map(s => (s.matos || {})[c.id]).filter(Boolean)).size >= 2);
      if (choix.length) {
        const b = bloc('Quel matos selon le vent', 'le plus utilisé'); const t = el('table', 'tabM');
        t.innerHTML = '<tr><th>Vent</th>' + choix.map(c => `<th>${esc(c.nom)}</th>`).join('') + '</tr>';
        for (let k = 0; k < TRANCHES.length - 1; k++) {
          const dans = ventes.filter(s => tranche(meteo.get(s.id).vent) === k); if (!dans.length) continue;
          const tr = el('tr'); tr.append(el('td', null, `${nomTranche(k)}<small>${dans.length} séance${dans.length > 1 ? 's' : ''}</small>`));
          for (const c of choix) {
            const n = {}; let tot = 0; for (const s of dans) { const i = itemDe(s, c); if (i) { n[i.id] = (n[i.id] || 0) + 1; tot++; } }
            const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0], it = best && c.items.find(i => i.id === best[0]);
            tr.append(el('td', null, it ? `${pastille(c, it)}${esc(it.nom)}<small>${Math.round(best[1] / tot * 100)} %</small>` : '–'));
          }
          t.append(tr);
        }
        b.append(t); out.append(b);
      }
      if (!ventes.length) out.append(el('div', 'sub', etatMeteo || 'Pas de météo pour ces séances.'));
      // sauts par entrée (et selon le vent)
      const avecSauts = am.filter(s => (sauts.get(s.id) || []).length);
      if (avecSauts.length) {
        const b = bloc('Sauts par matos', avecSauts.length + ' séance' + (avecSauts.length > 1 ? 's' : '') + ' avec sauts');
        const sw = chips([['non', 'Tout vent'], ['oui', 'Selon le vent']], parVent ? 'oui' : 'non', v => { parVent = v === 'oui'; dessiner(); }); b.append(sw);
        for (const c of cats) {
          const parItem = c.items.map(i => ({ i, l: avecSauts.filter(s => (s.matos || {})[c.id] === i.id) })).filter(x => x.l.length);
          if (parItem.length < 1 || (cats.length > 1 && parItem.length < 2 && c !== cats[0])) continue;
          const t = el('table', 'tabM');
          if (!parVent) {
            t.innerHTML = `<tr><th>${esc(c.nom)}</th><th>sauts</th><th>haut. max</th><th>haut. moy.</th><th>vol max</th><th>vol moy.</th></tr>`;
            for (const x of parItem) {
              const j = x.l.flatMap(s => sauts.get(s.id)), h = j.map(y => y.h), v = j.map(y => y.vol).filter(y => y > 0);
              t.append(el('tr', null, `<td>${esc(x.i.nom)}<small>${x.l.length} séance${x.l.length > 1 ? 's' : ''}</small></td><td>${j.length}</td><td>${S.fr(Math.max(...h), 1)} m</td><td>${S.fr(h.reduce((a, y) => a + y, 0) / h.length, 1)} m</td>` +
                `<td>${v.length ? S.fr(Math.max(...v), 1) + ' s' : '–'}</td><td>${v.length ? S.fr(v.reduce((a, y) => a + y, 0) / v.length, 1) + ' s' : '–'}</td>`));
            }
          } else {
            const ks = [...new Set(x0(parItem).filter(s => meteo.has(s.id)).map(s => tranche(meteo.get(s.id).vent)))].sort((a, b) => a - b);
            if (!ks.length) { b.append(el('div', 'sub', 'Pas de météo pour ces séances.')); continue; }
            t.innerHTML = `<tr><th>${esc(c.nom)}</th>` + ks.map(k => `<th>${nomTranche(k)}</th>`).join('') + '</tr>';
            for (const x of parItem) {
              const tr = el('tr'); tr.append(el('td', null, esc(x.i.nom)));
              for (const k of ks) {
                const j = x.l.filter(s => meteo.has(s.id) && tranche(meteo.get(s.id).vent) === k).flatMap(s => sauts.get(s.id)), h = j.map(y => y.h), v = j.map(y => y.vol).filter(y => y > 0);
                tr.append(el('td', null, j.length ? `${S.fr(Math.max(...h), 1)} m<small>moy. ${S.fr(h.reduce((a, y) => a + y, 0) / h.length, 1)} m${v.length ? ' · ' + S.fr(Math.max(...v), 1) + ' s' : ''} · ${j.length}</small>` : '–'));
              }
              t.append(tr);
            }
          }
          b.append(t);
        }
        if (parVent) b.append(el('div', 'sub', 'Par case : hauteur max, puis hauteur moyenne, temps de vol max et nombre de sauts.'));
        out.append(b);
      } else if (etatSauts) out.append(el('div', 'sub', etatSauts));
    }

    // ---------- Par matos ----------
    function vueMatos(out) {
      const sm = sportsMatos();
      if (filtreM !== '*' && !sm.includes(filtreM)) filtreM = '*';
      out.append(chips([['*', 'Tous'], ...sm.map(id => [id, nomSport(id), coulSport(id)])], filtreM, id => { filtreM = id; S.setPref('matos.stats.sportM', id); dessiner(); }));
      const ss = toutes.filter(s => dansAn(s) && (filtreM === '*' || s.sport === filtreM));
      const a0 = annee === 'tout' ? -Infinity : new Date(+annee, 0, 1).getTime(), a1 = annee === 'tout' ? Infinity : new Date(+annee + 1, 0, 1).getTime();
      let rien = true;
      for (const c of S.quiver().categories.filter(c => filtreM === '*' || S.pourSport(c, filtreM))) {
        const lignes = c.items.map(i => ({ i, l: ss.filter(s => (s.matos || {})[c.id] === i.id) })).filter(x => x.l.length).sort((a, b) => b.l.length - a.l.length);
        if (!lignes.length) continue; rien = false;
        const b = bloc(c.nom, 'toucher : fiche de l\'entrée');
        for (const { i, l } of lignes) {
          const tous = toutes.filter(s => (s.matos || {})[c.id] === i.id), prem = Math.min(...tous.map(s => s.t0)), dern = Math.max(...tous.map(s => s.t0));
          // possession : achat (ou 1re séance) → vente (ou dernière séance si archivé, sinon aujourd'hui), limitée à l'année choisie
          const deb = Math.max(dateMs(i.dateAchat) || prem, a0), fin = Math.min(dateMs(i.dateVente) || (i.archive ? dern : Date.now()), a1, Date.now());
          const mois = Math.max(1, (fin - deb) / (30.44 * 864e5)), h = l.reduce((a, s) => a + s.duree, 0);
          const vs = l.filter(s => meteo.has(s.id)).map(s => meteo.get(s.id).vent), v2 = l.filter(s => !s.manuel).reduce((m, s) => Math.max(m, s.v2s || 0), 0);
          const ct = S.coutMatos(i), nT = tous.length, hT = tous.reduce((a, s) => a + s.duree, 0);
          const dort = !i.archive && Date.now() - dern > 90 * 864e5;
          const r = el('div', 'statM' + (i.archive ? ' arch' : ''));
          r.innerHTML = `<div class="l1"><span>${esc(i.nom)}${i.archive ? ' <small>· archivé</small>' : ''}${dort ? ' <em class="dortM">dort</em>' : ''}</span><small>${l.length} séance${l.length > 1 ? 's' : ''} · ${S.duree(h)}</small></div>` +
            `<div class="l2">${S.fr(l.length / mois, 1)} séance/mois · dernière ${ilYa(dern)}` +
            (vs.length >= 2 ? ` · vent ${vitN(quant(vs, .1))}–${vitN(quant(vs, .9))} ${S.vit(0).u}` : vs.length ? ` · vent ${vitN(vs[0])} ${S.vit(0).u}` : '') +
            (v2 ? ` · max ${S.vit(v2, 1).n} ${S.vit(0).u}` : '') +
            (ct != null && nT ? ` · ${eur(ct / nT)}/séance · ${eur(ct / (hT / 3600e3))}/h` : '') + '</div>';
          r.onclick = () => opts.ouvrir(c, i); b.append(r);
        }
        out.append(b);
      }
      if (rien) out.append(el('div', 'sub', 'Pas de matos utilisé' + (annee === 'tout' ? '' : ' en ' + annee) + (filtreM === '*' ? '.' : ' pour ce sport.')));
      else out.append(el('div', 'sub', 'Coûts sur toute la vie de l\'entrée (achat + réparations − vente), divisés par toutes ses séances. Fréquence : séances par mois possédé (depuis l\'achat, ou la 1re séance). « dort » : pas sorti depuis 3 mois.'));
    }

    // ---------- Quiver ----------
    // mouvements d'argent datés : achats (date d'achat), réparations (date de la réparation), ventes (date de vente)
    function mouvements() {
      const l = [], sansDate = new Set();
      for (const c of S.quiver().categories) for (const i of c.items) {
        if (i.achat) { if (i.dateAchat) l.push({ t: dateMs(i.dateAchat), dep: i.achat, ent: 0 }); else sansDate.add(i.nom); }
        for (const r of i.reparations || []) if (+r.montant) { if (r.date) l.push({ t: dateMs(r.date), dep: +r.montant, ent: 0 }); else sansDate.add(i.nom); }
        if (i.vente) { if (i.dateVente) l.push({ t: dateMs(i.dateVente), dep: 0, ent: i.vente }); else sansDate.add(i.nom); }
      }
      return { l, sansDate: [...sansDate] };
    }
    function vueQuiver(out) {
      const q = S.quiver(), items = q.categories.flatMap(c => c.items.map(i => ({ c, i })));
      const tu = (v, l) => `<div class="tuileM"><small>${l}</small><b>${v}</b></div>`;
      const M = mouvements();
      if (annee === 'tout') {
        const achat = items.reduce((a, x) => a + (x.i.achat || 0), 0), vente = items.reduce((a, x) => a + (x.i.vente || 0), 0);
        const rep = items.reduce((a, x) => a + (x.i.reparations || []).reduce((b, r) => b + (+r.montant || 0), 0), 0), net = achat + rep - vente;
        const am = toutes.filter(avecMatos), h = am.reduce((a, s) => a + s.duree, 0);
        const b = bloc('Mon quiver', 'depuis le début');
        b.append(el('div', 'tuilesM', tu(eur(achat), 'investi') + tu(eur(rep), 'réparations') + tu(eur(vente), 'revendu') + tu(eur(net), 'coût net') +
          tu(am.length ? eur(net / am.length) : '–', 'par séance avec matos') + tu(h ? eur(net / (h / 3600e3)) : '–', 'par heure')));
        const sansPrix = items.filter(x => x.i.achat == null && toutes.some(s => (s.matos || {})[x.c.id] === x.i.id));
        if (sansPrix.length) b.append(el('div', 'sub', `Sans prix d'achat (non compté) : ${esc(sansPrix.map(x => x.i.nom).join(', '))}.`));
        out.append(b);
      } else {
        const a0 = new Date(+annee, 0, 1).getTime(), a1 = new Date(+annee + 1, 0, 1).getTime(), dans = M.l.filter(m => m.t >= a0 && m.t < a1);
        const achat = dans.reduce((a, m) => a + m.dep, 0), vente = dans.reduce((a, m) => a + m.ent, 0);
        const b = bloc('Mon quiver', String(annee));
        b.append(el('div', 'tuilesM', tu(eur(achat), 'dépensé (achats et réparations)') + tu(eur(vente), 'revendu') + tu(eur(achat - vente), 'solde de l\'année')));
        out.append(b);
      }
      // dépenses et rentrées : par an (toutes années) ou par mois (année choisie)
      {
        const parAn = annee === 'tout', cle = t => { const d = new Date(t); return parAn ? d.getFullYear() : d.getMonth(); };
        let ks;
        if (parAn) { const ys = M.l.map(m => new Date(m.t).getFullYear()); ks = ys.length ? Array.from({ length: Math.max(...ys) - Math.min(...ys) + 1 }, (_, k) => Math.min(...ys) + k) : []; }
        else ks = Array.from({ length: 12 }, (_, k) => k);
        const a0 = parAn ? -Infinity : new Date(+annee, 0, 1).getTime(), a1 = parAn ? Infinity : new Date(+annee + 1, 0, 1).getTime();
        const v = new Map(ks.map(k => [k, { dep: 0, ent: 0 }]));
        for (const m of M.l) if (m.t >= a0 && m.t < a1) { const x = v.get(cle(m.t)); if (x) { x.dep += m.dep; x.ent += m.ent; } }
        const b = bloc('Dépenses et rentrées', parAn ? 'par an' : 'par mois');
        if (![...v.values()].some(x => x.dep || x.ent)) b.append(el('div', 'sub', 'Aucun achat, réparation ni vente daté' + (parAn ? '.' : ' en ' + annee + '.')));
        else {
          const mx = Math.max(...[...v.values()].flatMap(x => [x.dep, x.ent])), MC = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
          const g = el('div', 'grapheM');
          for (const k of ks) {
            const x = v.get(k), lib = parAn ? String(k) : MC[k], col = el('div', 'colM');
            col.title = `${parAn ? k : new Date(2000, k, 1).toLocaleDateString('fr-FR', { month: 'long' })} : dépensé ${eur(x.dep)}, revendu ${eur(x.ent)}`;
            col.innerHTML = `<div class="bM"><i class="dep" style="height:${x.dep / mx * 100}%"></i><i class="ent" style="height:${x.ent / mx * 100}%"></i></div><small>${parAn ? "'" + String(k).slice(2) : lib}</small>`;
            g.append(col);
          }
          b.append(g, el('div', 'legM', `<span><i class="dep"></i>dépensé (achats, réparations)</span><span><i class="ent"></i>revendu</span><span class="sub" style="margin:0">max ${eur(mx)}</span>`));
        }
        if (M.sansDate.length) b.append(el('div', 'sub', `Sans date (non compté ici) : ${esc(M.sansDate.join(', '))}. Dates d'achat, de vente et de réparation : fiche de chaque entrée.`));
        out.append(b);
      }
      const bc = bloc('Par catégorie', annee === 'tout' ? 'coût net' : 'dépensé en ' + annee);
      for (const c of q.categories) {
        const its = c.items; if (!its.length) continue;
        let txt;
        if (annee === 'tout') { const n = its.reduce((a, i) => a + (S.coutMatos(i) || 0), 0), ns = toutes.filter(s => (s.matos || {})[c.id]).length; txt = `${its.length} entrée${its.length > 1 ? 's' : ''} · ${eur(n)}` + (ns ? ` · ${eur(n / ns)}/séance` : ''); }
        else {
          const a0 = new Date(+annee, 0, 1).getTime(), a1 = new Date(+annee + 1, 0, 1).getTime(), dans = t => t != null && t >= a0 && t < a1;
          const dep = its.reduce((a, i) => a + (dans(dateMs(i.dateAchat)) ? i.achat || 0 : 0) + (i.reparations || []).reduce((b, r) => b + (dans(dateMs(r.date)) ? +r.montant || 0 : 0), 0), 0);
          const ent = its.reduce((a, i) => a + (dans(dateMs(i.dateVente)) ? i.vente || 0 : 0), 0);
          if (!dep && !ent) continue;
          txt = eur(dep) + (ent ? ` · revendu ${eur(ent)}` : '');
        }
        const r = el('div', 'itemM'); r.style.cursor = 'default'; r.append(el('span', null, esc(c.nom)), el('small', null, txt));
        bc.append(r);
      }
      out.append(bc);
      // matos complet : toutes les catégories du sport renseignées ; toucher une barre : liste des séances de ce sport à compléter
      const bs = bloc('Matos complet', dansAnTexte());
      bs.append(el('div', 'sub', 'Séances dont toutes les catégories du sport sont renseignées. Toucher un sport : ses séances à compléter.'));
      const complet = s => S.categories(s.sport).every(c => c.items.some(i => i.id === (s.matos || {})[c.id]));
      const n = {}; for (const s of toutes) if (dansAn(s) && S.categories(s.sport).length) { const x = n[s.sport] || (n[s.sport] = { t: 0, m: 0 }); x.t++; if (complet(s)) x.m++; }
      for (const [sp, x] of Object.entries(n).sort((a, b) => b[1].t - a[1].t)) {
        const r = el('div', 'barM'); r.innerHTML = `<span class="n">${esc(nomSport(sp))}</span><span class="t"><i style="left:0;width:${x.m / x.t * 100}%;background:${coulSport(sp)}"></i></span><span class="v">${x.m}/${x.t}</span>`;
        if (x.m < x.t && opts.aCompleter) { r.style.cursor = 'pointer'; r.onclick = () => opts.aCompleter(sp, annee); }
        bs.append(r);
      }
      out.append(bs);
    }

    function dessiner() {
      box.innerHTML = '';
      const po = el('a', 'btn', '<span>Polaires<small style="display:block;color:var(--mu)">vitesse selon l\'angle au vent : quel matos, quelle amure</small></span><span>›</span>');
      po.href = 'polaires.html'; po.style.cssText = 'width:100%;margin:0 0 6px;justify-content:space-between'; box.append(po);
      box.append(chips([['tout', 'Toutes années'], ...ans.map(a => [a, String(a)])], annee, a => { annee = a; S.setPref('matos.stats.an', a); dessiner(); }));
      box.append(chips([['sport', 'Par sport'], ['matos', 'Par matos'], ['quiver', 'Quiver']], mode, m => { mode = m; S.setPref('matos.stats.mode', m); dessiner(); }));
      if (etatMeteo || etatSauts) box.append(el('div', 'sub etatM', esc([etatMeteo, etatSauts].filter(Boolean).join(' · '))));
      const out = el('div'); box.append(out);
      (mode === 'matos' ? vueMatos : mode === 'quiver' ? vueQuiver : vueSport)(out);
    }

    // chargement : météo gardée, sauts, puis météo manquante (Open-Meteo)
    let attente = null;
    const redessiner = () => { if (attente) return; attente = setTimeout(() => { attente = null; if (box.isConnected) dessiner(); }, 400); };
    (async () => {
      const avec = toutes.filter(avecMatos);
      meteo = await MeteoSeances.lue(avec); dessiner();
      // sauts des séances qui en ont (résumé : nSauts)
      const aLire = avec.filter(s => s.nSauts > 0);
      if (aLire.length) {
        const tailles = new Map((await S.sources()).map(x => [x.src, x.taille]));
        let k = 0; for (const s of aLire) { if (!box.isConnected) return; etatSauts = `Sauts : ${++k} / ${aLire.length} séances lues`; redessiner(); sauts.set(s.id, await sautsSeance(s, tailles)); }
        etatSauts = ''; redessiner();
      }
      const manque = avec.filter(s => !meteo.has(s.id) && (s.trace || []).length);
      if (manque.length && navigator.onLine) {
        etatMeteo = `Météo : récupération pour ${manque.length} séance${manque.length > 1 ? 's' : ''}…`; redessiner();
        const res = await MeteoSeances.serie(avec, (f, n) => { etatMeteo = `Météo : ${f} / ${n} séances récupérées`; redessiner(); });
        meteo = res; const reste = avec.filter(s => !meteo.has(s.id) && (s.trace || []).length).length;
        etatMeteo = reste ? `Météo indisponible pour ${reste} séance${reste > 1 ? 's' : ''} (réessayé à la prochaine ouverture)` : '';
      } else if (manque.length) etatMeteo = `Météo manquante pour ${manque.length} séance${manque.length > 1 ? 's' : ''} (hors ligne)`;
      if (box.isConnected) dessiner();
    })().catch(e => { console.warn('stats matos', e); etatMeteo = 'Erreur : ' + e.message; if (box.isConnected) dessiner(); });
    return { dessiner };
  }
  return { rendre };
})();
