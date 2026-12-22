// Feuille « Modifier la séance » (sport, matos, commentaire, lieu), commune au résumé (seance.html) et au détail (rejeu.html).
// ModifSeance.ouvrir(s, { focus: 'sport' | 'matos' | 'commentaire' | 'lieu', apres: s => … }) ; nécessite seances.js
// (et regles_matos.js pour proposer les règles d'affectation qui correspondent à la séance).
// Matos (Plus → Mon matos) : une entrée par catégorie du sport, aucune par défaut (pas de donnée plutôt qu'une fausse) ;
// « Reprendre » copie le matos de la dernière séance du même sport ; « ＋ Nouveau… » ajoute une entrée, gardée dans le quiver ou non.
const ModifSeance = (() => {
  const S = Seances;
  const CSS = `
  .mdS { position: fixed; inset: 0; z-index: 3150; background: rgba(0,0,0,.5); display: flex; align-items: flex-end; justify-content: center; }
  .mdS > .in { background: var(--p1); border: 1px solid var(--ln2); border-radius: 20px 20px 0 0; width: 100%; max-width: 560px; max-height: 88vh; overflow: auto; padding: 8px 14px 24px; overscroll-behavior: contain; }
  html.appli .mdS > .in { padding-bottom: 80px; }
  .mdS .poignee { width: 40px; height: 4px; border-radius: 2px; background: var(--ln2); margin: 4px auto 2px; }
  .mdS h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .07em; color: var(--mu); margin: 12px 0 8px; font-weight: 600; }
  .mdS .sportsM { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }
  .mdS .sportsM button { display: flex; align-items: center; gap: 8px; padding: 9px 10px; border-radius: 12px; background: var(--bg); text-align: left; }
  .mdS .sportsM button.sel { border-color: var(--ac); color: var(--ac); }
  .mdS .sportsM i { width: 10px; height: 10px; border-radius: 50%; flex: none; }
  .mdS .matosL { display: grid; grid-template-columns: minmax(80px, 30%) 1fr; gap: 8px; align-items: center; margin: 6px 0; }
  .mdS .matosL select, .mdS .matosN input { width: 100%; } .mdS .matosL span { color: var(--mu); font-size: 13px; }
  .mdS .matosN { display: grid; grid-template-columns: 1fr auto; gap: 6px; margin: 0 0 8px; }
  .mdS .matosN label { grid-column: 1 / -1; font-size: 13px; color: var(--mu); display: flex; gap: 6px; align-items: center; }
  .mdS .matosN label input { width: auto; } .mdS .prec { width: 100%; justify-content: center; margin: 2px 0 6px; font-size: 13px; }
  .mdS .regles { border: 1px solid var(--ln); border-radius: 12px; padding: 8px 10px; margin: 4px 0 8px; }
  .mdS .regles > small { display: block; color: var(--mu); font-size: 12px; margin-bottom: 4px; }
  .mdS .regle { display: flex; align-items: center; gap: 8px; padding: 5px 0; } .mdS .regle span { flex: 1; min-width: 0; font-size: 14px; }
  .mdS .regle span small { display: block; color: var(--mu); font-size: 12px; } .mdS .regle button { padding: 6px 12px; font-size: 13px; color: var(--ac); }
  .mdS textarea, .mdS #mdLieu { width: 100%; } .mdS textarea { min-height: 90px; }
  .mdS .boutons { display: flex; gap: 8px; margin-top: 14px; } .mdS .boutons button { flex: 1; justify-content: center; }`;

  function ouvrir(s, opts = {}) {
    if (!document.getElementById('mdSCss')) { const st = document.createElement('style'); st.id = 'mdSCss'; st.textContent = CSS; document.head.append(st); }
    let sportChoisi = s.sport, matosChoisi = Object.assign({}, s.matos || {}), toutes = null, ventS;   // ventS : undefined tant que pas lu
    const f = document.createElement('div'); f.className = 'mdS';
    f.innerHTML = '<div class="in"><div class="poignee"></div><h2 data-z="sport">Sport</h2><div class="sportsM"></div>' +
      '<h2 data-z="matos">Matos</h2><div class="mdMatos"></div><h2 data-z="commentaire">Commentaire</h2><textarea placeholder="Conditions, ressenti…"></textarea>' +
      '<h2 data-z="lieu">Lieu</h2><input id="mdLieu" placeholder="Lieu (vide : nom proposé)">' +
      '<div class="boutons"><button class="annul">Annuler</button><button class="prim ok">Enregistrer</button></div></div>';
    const q = sel => f.querySelector(sel), box = q('.sportsM'), comm = q('textarea'), lieu = q('#mdLieu');
    const fermer = () => f.remove();
    for (const sp of S.sports()) {
      const b = document.createElement('button'); b.className = sp.id === sportChoisi ? 'sel' : '';
      b.innerHTML = `<i style="background:${sp.c}"></i>`; b.append(sp.nom);
      b.onclick = () => { sportChoisi = sp.id; box.querySelectorAll('button').forEach(x => x.classList.toggle('sel', x === b)); rendreMatos(); };
      box.append(b);
    }
    comm.value = s.commentaire || ''; lieu.value = s.lieu || '';
    // règles d'affectation (Mon matos → Règles) qui ajouteraient du matos à cette séance (sans rien écraser),
    // recalculées à chaque changement du matos (ex. l'aile avant choisie → fuselage et stab de l'avion proposés)
    function majRegles(box) {
      box.className = ''; box.innerHTML = '';
      if (typeof ReglesMatos === 'undefined' || ventS === undefined) return;
      const l = ReglesMatos.liste().map(r => ({ r, e: ReglesMatos.evaluer(r, s, ventS, sportChoisi, matosChoisi) })).filter(x => x.e && Object.keys(x.e.ajouts).length);
      if (!l.length) return;
      box.className = 'regles'; box.innerHTML = '<small>Règles qui correspondent à cette séance</small>';
      for (const { r, e } of l) {
        const d = document.createElement('div'); d.className = 'regle';
        const t = document.createElement('span'); t.textContent = r.nom; const st = document.createElement('small'); st.textContent = '+ ' + ReglesMatos.noms(e.ajouts).join(', '); t.append(st);
        const b = document.createElement('button'); b.textContent = 'Appliquer'; b.onclick = () => { Object.assign(matosChoisi, e.ajouts); rendreMatos(); };
        d.append(t, b); box.append(d);
      }
    }
    // matos proposé pour cette séance : possédé à sa date (achat ≤ jour ≤ vente) ; sans aucune date, non archivé
    // (ainsi du matos vendu depuis, donc archivé, reste proposé pour les séances d'avant la vente)
    const jourS = (() => { const d = new Date(s.t0); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
    const dispo = i => (i.dateAchat || i.dateVente) ? (!i.dateAchat || i.dateAchat <= jourS) && (!i.dateVente || jourS <= i.dateVente) : !i.archive;
    function rendreMatos() {
      const mb = q('.mdMatos'); mb.innerHTML = '';
      const cats = S.categories(sportChoisi);
      if (!cats.length) { mb.innerHTML = '<div class="sub">Aucun matos pour ce sport : <a href="matos.html">Plus → Mon matos</a> pour en ajouter.</div>'; return; }
      const ids = new Set(cats.flatMap(c => c.items.filter(dispo).map(i => i.id)));   // la reprise ignore le matos non possédé à cette date
      const prec = (toutes || []).filter(x => x.id !== s.id && x.sport === sportChoisi && x.t0 < s.t0 && x.matos && Object.values(x.matos).some(v => ids.has(v))).sort((a, b) => b.t0 - a.t0)[0];
      if (prec) {
        const b = document.createElement('button'); b.className = 'prec';
        b.textContent = '↺ Reprendre le matos de la séance précédente (' + new Date(prec.t0).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }) + ')';
        b.onclick = () => { for (const c of cats) if (ids.has(prec.matos[c.id])) matosChoisi[c.id] = prec.matos[c.id]; rendreMatos(); };
        mb.append(b);
      }
      const boxR = document.createElement('div'); mb.append(boxR); majRegles(boxR);
      for (const c of cats) {
        const r = document.createElement('div'); r.className = 'matosL';
        const lab = document.createElement('span'); lab.textContent = c.nom;
        const sel = document.createElement('select');
        sel.append(new Option('— aucun —', ''));
        for (const i of c.items) if (dispo(i) || i.id === matosChoisi[c.id]) sel.append(new Option(i.nom + (dispo(i) ? '' : ' (pas encore acheté ou déjà vendu)'), i.id));
        sel.append(new Option('＋ Nouveau…', '+'));
        sel.value = matosChoisi[c.id] || '';
        r.append(lab, sel); mb.append(r);
        sel.onchange = () => {
          if (sel.value !== '+') { if (sel.value) matosChoisi[c.id] = sel.value; else delete matosChoisi[c.id]; majRegles(boxR); return; }
          const n = document.createElement('div'); n.className = 'matosN';
          n.innerHTML = '<input placeholder="Nom"><button>OK</button><label><input type="checkbox" checked> Garder dans mon matos pour les prochaines séances</label>';
          const [inp, ok] = n.children, garder = n.querySelector('label input');
          r.after(n); inp.focus();
          ok.onclick = () => {
            const nom = inp.value.trim(); if (!nom) return inp.focus();
            const Q = S.quiver(), cq = Q.categories.find(x => x.id === c.id); if (!cq) return;
            const it = { id: S.nid(), nom, archive: !garder.checked }; cq.items.push(it); S.setQuiver(Q);
            matosChoisi[c.id] = it.id; rendreMatos();
          };
        };
      }
    }
    rendreMatos();
    S.liste().then(l => { toutes = l; rendreMatos(); }).catch(() => {});
    if (typeof ReglesMatos !== 'undefined') ReglesMatos.vent(s).then(v => { ventS = v; if (f.isConnected) rendreMatos(); }).catch(() => {});
    q('.annul').onclick = fermer;
    f.onclick = e => { if (e.target === f) fermer(); };
    q('.ok').onclick = () => {
      // lieu : enregistré seulement s'il diffère du nom proposé (sinon il reste automatique) ; vide = retour au nom proposé
      const li = lieu.value.trim(), saisi = li && li !== s.lieuAuto ? li : null;
      const matos = Object.keys(matosChoisi).length ? matosChoisi : null, c = comm.value.trim();
      S.modifier(s.id, { sport: sportChoisi, commentaire: c, lieu: saisi, matos }); S.retenirSport(s, sportChoisi);
      Object.assign(s, { sport: sportChoisi, commentaire: c, lieu: saisi || s.lieuAuto || '', lieuSaisi: saisi, matos });
      fermer(); if (opts.apres) opts.apres(s);
    };
    document.body.append(f);
    if (opts.focus) {
      const h = q(`h2[data-z="${opts.focus}"]`);
      if (h) requestAnimationFrame(() => { h.scrollIntoView({ block: 'start' }); if (opts.focus === 'commentaire') comm.focus(); });
    }
  }
  return { ouvrir };
})();
