// Séances Garmin Connect, sans câble ni ordinateur : liste des activités, choix des sports, récupération des fichiers FIT.
// La clé personnelle reste côté Android (GarminPlugin, chiffrée) : cette page ne la relit jamais.
// Dépend de seances.js (importer, liste, dezipper). Appli Android seulement, tous canaux depuis le 22/12 (sur le site,
// Garmin.dispo() est faux et rien n'est proposé). Conditions de Garmin pour une appli distribuée : à éclaircir avant la v1.0.
'use strict';
const Garmin = (() => {
  const S = Seances, CLE = 'radar.garmin', JOUR = 864e5;
  const lire = () => { try { return Object.assign({ sports: {}, vus: {} }, JSON.parse(localStorage.getItem(CLE))); } catch { return { sports: {}, vus: {} }; } };
  const noter = o => { const e = Object.assign(lire(), o); try { localStorage.setItem(CLE, JSON.stringify(e)); } catch {} return e; };
  let pl = null; const P = () => pl || (pl = window.Capacitor.registerPlugin('Garmin'));
  const dispo = async () => !!S.APPLI;
  const relie = async () => { try { return !!(await P().etat()).relie; } catch { return false; } };
  const iso = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  // duree : jours choisis sur le site Garmin (sert à prévenir avant l'expiration)
  async function relier(cle, duree) { await P().relier({ cle }); noter({ expire: Date.now() + duree * JOUR, duree }); }
  async function oublier() { await P().oublier(); noter({ expire: null, auto: false }); }
  const joursRestants = () => { const e = lire().expire; return e ? Math.ceil((e - Date.now()) / JOUR) : null; };

  // ---------- activités ----------
  // mêmes règles que l'outil Windows (partage/import_garmin) ; « rowing » n'est pas du wing
  const estGlisse = t => /kite|wind|surf|(^|[^o])wing(?!suit)|foil|sail|paddle|wake(?!skat)|^water_sports$/i.test(String(t || '').replace(/rowing/gi, ''));
  const NOMS = { windsurfing: 'Planche à voile', windsurfing_v2: 'Planche à voile', kiteboarding: 'Kitesurf', kiteboarding_v2: 'Kitesurf', wind_kite_surfing: 'Kitesurf / planche à voile', wing_foiling: 'Wingfoil', surfing: 'Surf', surfing_v2: 'Surf',
    sailing: 'Voile', sailing_v2: 'Voile', stand_up_paddleboarding: 'Stand up paddle', stand_up_paddleboarding_v2: 'Stand up paddle', paddling: 'Pagaie', paddling_v2: 'Pagaie', kayaking: 'Kayak', kayaking_v2: 'Kayak', rowing: 'Aviron', rowing_v2: 'Aviron', wakeboarding: 'Wakeboard', wakeboarding_v2: 'Wakeboard', water_sports: 'Sports nautiques',
    running: 'Course à pied', trail_running: 'Trail', treadmill_running: 'Tapis de course', cycling: 'Vélo', road_biking: 'Vélo de route', mountain_biking: 'VTT', gravel_cycling: 'Gravel', indoor_cycling: 'Vélo d’intérieur', walking: 'Marche', hiking: 'Randonnée',
    open_water_swimming: 'Natation en eau libre', lap_swimming: 'Natation en piscine', swimming: 'Natation', strength_training: 'Musculation', yoga: 'Yoga', other: 'Autre' };
  const type = a => String((a.activityType || {}).typeKey || '?');
  // certaines applis montre (Windsports…) enregistrent un sport « autre » : le nom de l'activité compte aussi, à part
  const groupe = a => { const t = type(a); return !estGlisse(t) && estGlisse(a.activityName) ? t + '+glisse' : t; };
  const nomGroupe = g => g.endsWith('+glisse') ? 'Glisse, d’après le nom de l’activité' : NOMS[g] || (g.charAt(0).toUpperCase() + g.slice(1)).replace(/_v\d$/, '').replace(/_/g, ' ');
  const pris = (g, E = lire()) => E.sports[g] !== undefined ? E.sports[g] : g.endsWith('+glisse') || estGlisse(g);
  // départ : heure GMT de Garmin, sinon heure locale (celle du téléphone)
  function depart(a) {
    const g = a.startTimeGMT && Date.parse(String(a.startTimeGMT).slice(0, 19).replace(' ', 'T') + 'Z'); if (g) return g;
    return Date.parse(String(a.startTimeLocal || '').slice(0, 19).replace(' ', 'T')) || 0;
  }
  const dormir = ms => new Promise(ok => setTimeout(ok, ms));
  async function activites(depuis, jusqua, progres) {
    const l = [];
    for (let debut = 0; ; debut += 50) {
      const r = JSON.parse((await P().liste({ depuis, debut })).json || '[]');
      if (!Array.isArray(r)) throw Object.assign(new Error('format inattendu'), { code: 'garmin' });
      l.push(...r); if (progres) progres(l.length);
      if (r.length < 50) break;
      await dormir(800);   // ménage l'API de Garmin
    }
    const out = l.filter(a => a.activityId != null && (!jusqua || iso(depart(a)) <= jusqua)).map(a => ({ id: String(a.activityId), t: depart(a), g: groupe(a), nom: a.activityName || '', dist: +a.distance || 0, duree: (+a.duration || 0) * 1000 }));
    // déjà là, ou supprimée depuis : récupérée auparavant, ou fichier importé à la main (départ à moins de 2 min ; un journal du radar n'en est pas un)
    const E = lire(), avant = await S.liste(), t0 = avant.filter(s => !s.manuel && s.sources.some(x => x.startsWith('f:'))).map(s => s.t0Brut || s.t0);
    // importée à la main puis supprimée dans l'appli (seances.js, supprimer) : déjà vue, reprise seulement si l'utilisateur la coche
    try { t0.push(...JSON.parse(localStorage.getItem('radar.garmin.sup') || '[]')); } catch {}
    for (const a of out) a.deja = !!E.vus[a.id] || t0.some(t => Math.abs(t - a.t) < 120000);
    out.corriges = await reprendreNoms(out, avant);
    if (out.length) { const m = Math.max(...out.map(a => a.t)); if (!(E.derniereVue > m)) noter({ derniereVue: m }); }
    return out;
  }

  // Noms des activités déjà importées, d'où vient le sport (Garmin ne propose que « planche à voile », le nom dit « Wingfoil ») :
  // retrouvées par le numéro Garmin du fichier, sinon par l'heure de départ. → nombre de séances qui ont changé de sport
  const numero = nom => (/(?:^|_)(\d{9,})(?:_ACTIVITY)?\.fit$/i.exec(nom || '') || [])[1];
  async function reprendreNoms(l, avant) {
    const parId = new Map(l.map(a => [a.id, a])), T = new Map();
    for (const f of await S.sources()) if (f.type === 'fit') {
      let a = parId.get(numero(f.nom));
      if (!a && !numero(f.nom)) { const s = avant.find(x => x.sources.length === 1 && x.sources[0] === f.src); a = s && l.find(x => Math.abs(x.t - (s.t0Brut || s.t0)) < 120000); }
      if (a && a.nom && a.nom !== f.titre) T.set(f.src, a.nom);
    }
    if (!T.size || !(await S.titrer(T))) return 0;
    const sp = new Map(avant.map(s => [s.id, s.sport]));
    return (await S.liste()).filter(s => sp.has(s.id) && sp.get(s.id) !== s.sport).length;
  }
  // plus ancienne séance Garmin importée avant que le nom soit gardé (22/12/2026) ; null : rien à rattraper
  async function sansNom() {
    const l = new Set((await S.sources()).filter(f => f.type === 'fit' && !f.titre && /^Garmin_/.test(f.nom)).map(f => f.src)); if (!l.size) return null;
    const t = (await S.liste()).filter(s => s.sources.some(x => l.has(x))).map(s => s.t0); return t.length ? Math.min(...t) : null;
  }

  // ---------- récupération ----------
  // l : activités ; progres(fait, total) → { ajoutes, doublons, regroupees, vides, total, faits, erreur }
  // Une activité n'est notée « vue » qu'une fois importée : une récupération interrompue reprend sans rien perdre.
  let occupe = false;
  async function recuperer(l, progres) {
    if (occupe) throw Object.assign(new Error('récupération déjà en cours'), { code: 'occupe' });
    occupe = true;
    const R = { ajoutes: [], doublons: [], regroupees: 0, vides: 0, total: l.length, faits: 0, erreur: null };
    noter({ reste: l });   // choix en cours : repris par la prochaine récupération si celle-ci est interrompue (réseau, limite, appli fermée)
    let lot = [];
    const importer = async () => {
      if (!lot.length) return;
      const r = await S.importer(lot.map(x => x.f)), vus = lire().vus;
      R.ajoutes.push(...r.ajoutes); R.doublons.push(...r.doublons); R.regroupees += r.regroupees || 0; R.vides += r.erreurs.length;
      for (const x of lot) vus[x.id] = 1; noter({ vus }); R.faits += lot.length; lot = [];
    };
    try {
      if (progres) progres(0, l.length);
      for (let i = 0; i < l.length; i++) {
        let f = null;
        try {
          const b = atob((await P().fichier({ id: l[i].id })).base64), o = Uint8Array.from(b, c => c.charCodeAt(0));
          const nom = `Garmin_${l[i].g.replace(/[^a-z0-9]/gi, '')}_${iso(l[i].t)}_${l[i].id}.fit`;
          if (o[0] === 0x50 && o[1] === 0x4b) { const z = (await S.dezipper(new Blob([o]))).find(x => /\.fit$/i.test(x.name)); if (z) f = new File([z], nom); }
          else if (o.length > 12 && String.fromCharCode(...o.subarray(8, 12)) === '.FIT') f = new File([o], nom);
        } catch (e) { if (e.code !== 'absent') throw e; }
        if (f && l[i].nom) f.titre = l[i].nom;
        if (f) lot.push({ id: l[i].id, f });
        else { const vus = lire().vus; vus[l[i].id] = 1; noter({ vus }); R.vides++; R.faits++; }   // saisie à la main sur Garmin : pas de fichier
        if (progres) progres(i + 1, l.length);
        if (lot.length >= 10) await importer();
        if (i < l.length - 1) await dormir(500);
      }
    } catch (e) { R.erreur = e; }
    try { await importer(); } catch (e) { R.erreur = R.erreur || e; }
    occupe = false;
    const vus = lire().vus;
    noter({ dernier: Date.now(), dernieres: R.ajoutes.length, reste: R.erreur ? l.filter(a => !vus[a.id]) : [] });
    return R;
  }
  // nouvelles séances des sports choisis : 7 jours avant la dernière recherche complète (montre synchronisée en retard), 30 jours la 1re fois
  async function nouvelles(progres) {
    const E = lire(), base = iso(E.jusqua ? E.jusqua - 7 * JOUR : Date.now() - 30 * JOUR), vieux = E.noms ? null : await sansNom();
    // une fois : liste depuis la plus ancienne séance importée, pour lire les noms manquants ; les séances non prises alors ne sont pas proposées
    const tout = await activites(vieux && iso(vieux - JOUR) < base ? iso(vieux - JOUR) : base), l = tout.filter(a => !a.deja && pris(a.g, E) && iso(a.t) >= base);
    noter({ noms: 1 });
    for (const a of E.reste || []) if (!E.vus[a.id] && !l.some(x => x.id === a.id)) l.push(a);
    const R = l.length ? await recuperer(l, progres) : { ajoutes: [], doublons: [], regroupees: 0, vides: 0, total: 0, faits: 0, erreur: null };
    R.corriges = tout.corriges;
    if (!l.length) noter({ dernier: Date.now(), dernieres: 0 });
    if (!R.erreur && lire().derniereVue) noter({ jusqua: Date.now() });   // compte encore vide : 30 jours de nouveau la prochaine fois
    return R;
  }
  // à l'ouverture des Séances : une fois par jour au plus
  const aChercher = () => { const E = lire(); return !!E.auto && iso(E.essai || 0) !== iso(Date.now()); };

  // message d'une erreur : { titre, texte, cle (proposer de remplacer la clé) }
  function message(e, R) {
    const suite = R && R.faits ? `${R.faits} séance${R.faits > 1 ? 's' : ''} sur ${R.total} récupérée${R.faits > 1 ? 's' : ''}. ` : '';
    const c = e && e.code;
    if (c === 'cle') return { titre: 'Garmin refuse la clé.', texte: suite + 'Elle est mal collée, expirée ou supprimée.', cle: true };
    if (c === 'sans_cle') return { titre: 'Aucune clé Garmin sur ce téléphone.', texte: 'Relie ton compte pour récupérer tes séances.', cle: true };
    if (c === 'limite') return { titre: 'Garmin limite les demandes.', texte: suite + 'La suite reprendra à la prochaine récupération.' };
    if (c === 'reseau') return { titre: 'Garmin ne répond pas.', texte: suite + 'Vérifie le réseau, puis réessaie : rien n’est perdu.' };
    if (c === 'occupe') return { titre: 'Récupération déjà en cours.', texte: 'Attends la fin avant d’en lancer une autre.' };
    return { titre: 'Garmin a renvoyé une erreur.', texte: suite + 'Réessaie plus tard' + (e && e.message ? ` (${e.message}).` : '.') };
  }
  const corrige = n => n > 1 ? `${n} séances ont changé de sport, d’après leur nom sur Garmin` : 'une séance a changé de sport, d’après son nom sur Garmin';
  const bilan = R => {
    const pl = (n, a, b) => `${n} ${n > 1 ? b : a}`, n = R.ajoutes.length, t = [];
    if (R.regroupees) t.push(pl(R.regroupees, 'regroupée avec le journal du radar', 'regroupées avec le journal du radar'));
    if (R.doublons.length) t.push(pl(R.doublons.length, 'déjà importée, ignorée', 'déjà importées, ignorées'));
    if (R.vides) t.push(pl(R.vides, 'activité sans position GPS', 'activités sans position GPS'));
    if (R.corriges) t.push(corrige(R.corriges));
    return { titre: n ? pl(n, 'séance ajoutée', 'séances ajoutées') : 'Aucune nouvelle séance.', texte: t.join(' · ') };
  };
  return { dispo, relie, relier, oublier, coller: async () => (await P().coller()).texte, etat: lire, noter, joursRestants, activites, recuperer, nouvelles, aChercher, pris, nomGroupe, estGlisse, message, bilan, corrige, iso };
})();
