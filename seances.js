// Séances : la liste des sorties (journaux du téléphone et fichiers importés), leurs chiffres, le sport, le commentaire,
// les regroupements et suppressions, les unités et les choix d'affichage. Utilisé par seances.html et rejeu.html.
//  - source : un journal du téléphone (« j:nom ») ou un fichier importé (« f:id », gardé dans IndexedDB) ;
//  - séance : une source, ou plusieurs regroupées à la main (« g:… ») ; une source = une séance par défaut ;
//  - résumé : chiffres d'une source (durée, distance, vitesses max, sauts, trace allégée), calculé une fois et gardé.
'use strict';
const Seances = (() => {
  const APPLI_S = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  let nj = null;
  const NJ = () => nj || (nj = (typeof Natif !== 'undefined' && Natif && Natif.journal) || window.Capacitor.registerPlugin('Journal'));
  const VERSION_RESUME = 9; // à augmenter quand le calcul des chiffres change (résumés recalculés)

  // ---------- préférences et réglages (localStorage) ----------
  const lireLS = (k, d) => { try { const v = localStorage.getItem('radar.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
  const ecrireLS = (k, v) => { try { localStorage.setItem('radar.' + k, JSON.stringify(v)); } catch {} };
  const pref = (k, d) => lireLS('seances.' + k, d);
  const setPref = (k, v) => ecrireLS('seances.' + k, v);

  // ---------- unités ----------
  const unites = () => Object.assign({ v: 'nd', d: 'km' }, lireLS('unites', {}));
  const setUnites = u => ecrireLS('unites', Object.assign(unites(), u));
  const fr = (x, n = 1) => x.toFixed(n).replace('.', ',');
  // vitesse de déplacement (nœuds, 2 à 10 par pas de 0,5 ; 5 par défaut) : en dessous, à l'arrêt, au départ, après une chute
  const seuilNd = () => { const v = +lireLS('seuilDepl', 5); return v >= 2 && v <= 10 ? v : 5; };
  const setSeuilNd = v => ecrireLS('seuilDepl', Math.max(2, Math.min(10, Math.round(v * 2) / 2)));
  const seuilDepl = () => seuilNd() / 1.94384;   // m/s
  function vit(ms, n = 1) { const u = unites().v; return u === 'kmh' ? { n: fr(ms * 3.6, n), u: 'km/h' } : u === 'ms' ? { n: fr(ms, n), u: 'm/s' } : { n: fr(ms * 1.94384, n), u: 'nd' }; }
  // distance : km ou milles nautiques (NM), jamais de « mi » ambigu (mile terrestre)
  function dist(m, n = 1) { return unites().d === 'mi' ? { n: fr(m / 1852, n), u: 'NM' } : { n: fr(m / 1000, n), u: 'km' }; }
  const duree = ms => { const mn = Math.round(ms / 60000); return Math.floor(mn / 60) + ':' + String(mn % 60).padStart(2, '0'); };

  // ---------- sports ----------
  // une entrée par sport ; couleurs vives, vérifiées deux à deux dans l'ordre de la liste (fond sombre et clair) ;
  // rouge, orange et jaune restent réservés aux alertes ; « Autre » en gris neutre
  const SPORTS_DEFAUT = [
    { id: 'autre', nom: 'Autre', c: '#8a8a8a' }, { id: 'kitefoil', nom: 'Kitefoil', c: '#a855f7' }, { id: 'kite', nom: 'Kitesurf', c: '#e8389a' },
    { id: 'sup', nom: 'Paddle', c: '#c08a0c' }, { id: 'parawing', nom: 'Parawing', c: '#0fa596' }, { id: 'surf', nom: 'Surf', c: '#9a9a10' },
    { id: 'foil', nom: 'Surf foil, downwind', c: '#1e88e5' }, { id: 'voile', nom: 'Voile', c: '#b9702a' }, { id: 'windfoil', nom: 'Windfoil', c: '#0aa3bd' },
    { id: 'windsurf', nom: 'Windsurf', c: '#5b6cff' }, { id: 'wing', nom: 'Wingfoil', c: '#1aad54' },
  ];
  // sports à vent : jibes et tacks comptés (manoeuvres.js), réussis si la vitesse reste au-dessus de « seuilMan » (nd). Le seuil
  // dépend de l'engin : en foil on veut rester en vol (5 nd) ; planche ou twin-tip sans foil, dériveur : bien plus bas
  const VENT_DEFAUT = { kitefoil: 5, parawing: 5, wing: 5, windfoil: 5, kite: 3, windsurf: 3, voile: 1.5 };
  // proposition d'après le nom, pour un sport ajouté à la main (modifiable) ; null : pas un sport à vent
  const proposerVent = nom => { const n = String(nom || '').toLowerCase(); if (/pump|downwind|tract|wake/.test(n)) return null;
    if (/wing|windfoil|kitefoil|\bpw\b/.test(n) || (/foil/.test(n) && /kite|wind|vent|planche|pav/.test(n))) return 5;
    if (/kite|wind|planche|\bpav\b/.test(n)) return 3;
    return /d[ée]riveur|voil|catamaran|\bcata|laser|optimist|bateau|char/.test(n) ? 1.5 : null; };
  // sports où l'on pompe vers le large pour reprendre une vague (reconnexions, annoter.html) : proposé d'après le nom, modifiable
  const proposerReco = nom => /sup ?-?foil|surf ?-?f?oil|beach ?-?start/i.test(nom || '') && !/kite|wing|wind/i.test(String(nom).replace(/down ?wind/ig, ''));
  const PALETTE = ['#1aad54', '#5b6cff', '#e8389a', '#0aa3bd', '#a855f7', '#c08a0c', '#0fa596', '#1e88e5', '#b9702a', '#9a9a10', '#8a8a8a'];
  // anciennes couleurs pastel (avant le 16/11) : remplacées par les nouvelles dans une liste déjà enregistrée
  const PASTEL = ['#5ee6d6', '#6c8cff', '#a9b8ff', '#f2a3d3', '#d9b8f0', '#b8c97a', '#7fd1a8', '#d9c58f', '#9fb7c4', '#8a9aa0', '#e7b38a'];
  // liste triée par ordre alphabétique, « Autre » à la fin
  const trier = l => l.slice().sort((a, b) => (a.id === 'autre') - (b.id === 'autre') || a.nom.localeCompare(b.nom, 'fr'));
  // champs « vent » et « seuilMan » complétés pour une liste enregistrée avant leur arrivée (22/12/2026)
  const avecVent = s0 => { const s = { ...s0, reco: s0.reco ?? proposerReco(s0.nom) }; if (s.vent !== undefined && s.seuilMan) return s;
    const d = SPORTS_DEFAUT.some(x => x.id === s.id) ? VENT_DEFAUT[s.id] || null : proposerVent(s.nom); return { ...s, vent: s.vent ?? d != null, seuilMan: s.seuilMan || d || 3 }; };
  function sports() {
    const l = lireLS('sports', null);
    if (!l) return trier(SPORTS_DEFAUT.map(avecVent));
    for (const s of l) if (PASTEL.includes(s.c)) { const d = SPORTS_DEFAUT.find(x => x.id === s.id); s.c = d ? d.c : PALETTE[l.indexOf(s) % PALETTE.length]; }
    return trier(l.map(avecVent));
  }
  const setSports = l => ecrireLS('sports', trier(l));
  const sport = id => sports().find(s => s.id === id) || null;
  const aReco = id => !!(sport(id) || {}).reco;
  const aVent = id => !!(sport(id) || {}).vent;
  // seuil de réussite des jibes et tacks (m/s) : x = séance, ou id d'un sport. Une séance peut avoir le sien (vent fort, relance à très
  // basse vitesse) : meta.seances[id].seuilMan = { nd, sport }, sans effet si le sport de la séance a changé depuis
  const seuilPropre = s => s && s.seuilMan && s.seuilMan.sport === s.sport ? s.seuilMan.nd : null;
  const seuilMan = x => { const s = x && typeof x === 'object' ? x : null; return (seuilPropre(s) || (sport(s ? s.sport : x) || {}).seuilMan || 3) / 1.94384; };
  const setSeuilSeance = (s, nd) => { s.seuilMan = nd == null ? null : { nd: bornerSeuilMan(nd), sport: s.sport }; modifier(s.id, { seuilMan: s.seuilMan }); };   // null : celui du sport
  const bornerSeuilMan = v => Math.max(0.5, Math.min(12, Math.round(v * 2) / 2));
  const setSeuilManNd = (id, nd) => { const l = sports(), s = l.find(x => x.id === id); if (s) { s.seuilMan = bornerSeuilMan(nd); setSports(l); } };
  // sport proposé d'après le profil du radar ou le sport du fichier FIT (43 planche à voile, 44 kitesurf, 37 paddle, 38 surf)
  const PROFIL_SPORT = { Foil: 'wing', Planche: 'windsurf', Kite: 'kite' };
  const FIT_SPORT = { 43: 'windsurf', 44: 'kite', 37: 'sup', 38: 'surf', 32: 'voile' };

  // Sport générique d'une appli montre (« Windsports »…) : son nom s'il est parlant, sinon le premier sport choisi à la main
  // pour ce nom (fiche Modifier), appliqué à toutes ses séances sans sport saisi ; se corrige en modifiant la même séance.
  const NOM_SPORT = [[/wing/i, 'wing'], [/kite/i, 'kite'], [/windsurf|planche/i, 'windsurf'], [/paddle|\bsup\b/i, 'sup'], [/sail|voile/i, 'voile'], [/\bsurf/i, 'surf']];
  const sportDuNom = nom => { if (!nom) return null; const r = NOM_SPORT.find(x => x[0].test(nom)), c = lireLS('sportsMontre', {})[nom.toLowerCase()]; return c ? c.sport : r ? r[1] : null; };
  // Sport d'après le nom de l'activité sur Garmin Connect (« Saint-Suliac Wingfoil ») : Garmin n'a que « planche à voile » ou
  // « kitesurf », le nom corrigé à la main en dit plus. Comparé aux noms des sports de l'appli (y compris ajoutés) et aux
  // appellations courantes ; le texte reconnu le plus long l'emporte (« SUP foil » avant « SUP »). null : rien de reconnu.
  const SPORT_TITRE = [[/\bkite[\s-]*foil\w*/, 'kitefoil'], [/\bwind[\s-]*foil\w*/, 'windfoil'], [/\bpara[\s-]*wing\w*/, 'parawing'], [/\bwing(?!suit)[\s-]*(?:foil\w*|surf\w*)?/, 'wing'],
    [/\bwind[\s-]*surf\w*|\bplanche a voile/, 'windsurf'], [/\bkite[\s-]*(?:surf\w*|board\w*)?/, 'kite'], [/\bsurf[\s-]*foil\w*|\bdown[\s-]*wind\w*/, 'foil'],
    [/\bstand[\s-]*up[\s-]*paddle\w*|\bpaddle\w*|\bsup\b/, 'sup'], [/\bsurf\w*/, 'surf'], [/\bvoile\b|\bsail\w*|\bderiveur\w*|\bcatamaran\w*/, 'voile']];
  const sansAccent = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function sportDuTitre(titre, l = sports()) {
    const t = sansAccent(titre); if (!t) return null;
    let id = null, n = 0; const voir = (r, x) => { const m = r.exec(t), k = m ? m[0].trim().length : 0; if (k > n) { n = k; id = x; } };
    for (const s of l) { const mots = sansAccent(s.nom).match(/[a-z0-9]+/g); if (s.id !== 'autre' && mots && mots.join('').length > 1) voir(new RegExp('\\b' + mots.join('[^a-z0-9]*') + '\\b'), s.id); }
    for (const [r, x] of SPORT_TITRE) if (l.some(s => s.id === x)) voir(r, x);
    return id;
  }
  const retenirSport = (s, sport) => { if (!s.sportNom || !sport) return; const l = lireLS('sportsMontre', {}), k = s.sportNom.toLowerCase(); if (!l[k] || l[k].id === s.id) { l[k] = { sport, id: s.id }; ecrireLS('sportsMontre', l); } };

  // ---------- quiver (Plus → Mon matos) ----------
  // { v: 2, categories: [{ id, nom, sports: [id…] | '*', items: [{ id, nom, archive, achat, vente, reparations: [{ id, desc, montant }] }] }] }
  // une catégorie sert à un ou plusieurs sports ('*' : tous, y compris ceux ajoutés plus tard) ;
  // séance : meta.seances[id].matos = { [catégorie]: entrée }
  // entrée archivée : matos vendu, ou ajoutée depuis une séance sans la garder dans le quiver (toujours affichée sur ses séances)
  const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const quiver = () => {
    const q = lireLS('quiver', null);
    if (q && q.v === 2) return q;
    // v1 : { [sport]: [catégories] } → une catégorie par sport, rattachée à ce seul sport
    const cats = []; for (const [sp, l] of Object.entries(q || {})) for (const c of l || []) cats.push({ ...c, sports: [sp] });
    return { v: 2, categories: cats };
  };
  const setQuiver = q => ecrireLS('quiver', { ...q, v: 2 });
  const pourSport = (c, sp) => c.sports === '*' || (c.sports || []).includes(sp);
  const categories = sp => quiver().categories.filter(c => pourSport(c, sp));
  const coutMatos = i => i.achat == null ? null : i.achat + (i.reparations || []).reduce((a, r) => a + (+r.montant || 0), 0) - (i.vente || 0);
  // fusion de catégories : les séances qui pointaient vers « de » pointent vers « vers » (sauf si elles y ont déjà une entrée)
  function fusionnerMatos(de, vers) {
    const q = quiver(), A = q.categories.find(c => c.id === vers), B = q.categories.find(c => c.id === de); if (!A || !B || A === B) return;
    A.items.push(...B.items);
    A.sports = A.sports === '*' || B.sports === '*' ? '*' : [...new Set([...(A.sports || []), ...(B.sports || [])])];
    q.categories.splice(q.categories.indexOf(B), 1); setQuiver(q);
    const m = meta(); for (const e of Object.values(m.seances)) if (e.matos && e.matos[de]) { if (!e.matos[vers]) e.matos[vers] = e.matos[de]; delete e.matos[de]; }
    setMeta(m);
  }
  const matosDe = s => { const m = s.matos || {}; return categories(s.sport).map(c => ({ cat: c, item: c.items.find(i => i.id === m[c.id]) || null })).filter(x => x.item); };
  const matosTexte = s => matosDe(s).map(x => x.item.nom).join(' · ');

  // ---------- métadonnées : sport, commentaire, lieu, regroupements, suppressions ----------
  const meta = () => Object.assign({ seances: {}, groupes: {}, supprimes: [], corr: {} }, lireLS('seances.meta', {}));
  const setMeta = m => ecrireLS('seances.meta', m);

  // ---------- IndexedDB : fichiers importés et résumés ----------
  let dbP = null;
  function db() {
    return dbP || (dbP = new Promise((ok, ko) => {
      const r = indexedDB.open('radar-seances', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('fichiers'); r.result.createObjectStore('resumes'); };
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
  }
  async function idb(store, mode, f) {
    const d = await db();
    return new Promise((ok, ko) => { const tx = d.transaction(store, mode), s = tx.objectStore(store), r = f(s); tx.oncomplete = () => ok(r && r.result); tx.onerror = () => ko(tx.error); });
  }
  const idbGet = (s, k) => idb(s, 'readonly', st => st.get(k));
  const idbPut = (s, k, v) => idb(s, 'readwrite', st => st.put(v, k));
  const idbDel = (s, k) => idb(s, 'readwrite', st => st.delete(k));
  const idbTout = s => idb(s, 'readonly', st => st.getAll());
  const idbCles = s => idb(s, 'readonly', st => st.getAllKeys());
  // stockage.html : place prise par un magasin (lu un par un, sans tout garder en mémoire), vidage des calculs refaits au besoin
  async function poidsMagasin(nom, poids) {
    const d = await db();
    return new Promise((ok, ko) => { let n = 0, t = 0; const r = d.transaction(nom, 'readonly').objectStore(nom).openCursor(); r.onerror = () => ko(r.error); r.onsuccess = () => { const c = r.result; if (!c) return ok({ n, taille: t }); n++; t += String(c.key).length + poids(c.value); c.continue(); }; });
  }
  const viderCalculs = () => idb('resumes', 'readwrite', st => st.clear());

  // ---------- sources ----------
  async function sources() {
    const l = [];
    if (APPLI_S) {
      try { for (const j of (await NJ().liste()).journaux || []) l.push({ src: 'j:' + j.nom, nom: j.nom, date: j.date, taille: j.taille, type: 'journal' }); } catch {}
    }
    try {
      const cles = await idbCles('fichiers'), fs = await idbTout('fichiers');
      fs.forEach((f, i) => f.type !== 'collegue' && l.push({ src: 'f:' + cles[i], nom: f.nom, date: f.ajoute, taille: f.taille, type: f.type, titre: f.titre }));
    } catch {}
    return l;
  }
  // ---------- corrections de l'utilisateur (corriger.html) ----------
  // meta.corr[src] = { a, b, faux: [[t0, t1]…], v2s } : partie gardée, passages exclus des vitesses max, vitesse max saisie (m/s).
  // Rangées par source : elles suivent le fichier quand la séance est regroupée ou séparée ; appliquées à chaque lecture (corriger).
  const corriger = (src, R) => Traces.corriger(R, src && meta().corr[src], src && terreDe(src));
  // ---------- à terre / en mer (Traces.terreMer, calculé une fois par source dans bilan.html) ----------
  // radar.terre[src] = { v, l, m } ou { v, ko } ; mar 0 : marée prédite faute de réseau (nouvel essai plus tard, 3 fois au plus ; 8 pour un rivage OpenStreetMap non obtenu)
  const V_TERRE = 1; let terreC = null, terreT = null;
  const terres = () => { const t = localStorage.getItem('radar.terre'); if (t !== terreT || !terreC) { terreT = t; try { terreC = JSON.parse(t) || {}; } catch { terreC = {}; } } return terreC; };
  // Sans relief (ko 'zone') : { s : 1 recherche faite, m : marches suggérées (allure et rivage), sp : sport }. Elles comptent comme à terre
  // tant que l'utilisateur ne les a pas retirées ; sports à vent seulement, sauf voile (à la voile, l'allure ne distingue pas la marche).
  const terreDe = src => {
    const x = terres()[src]; if (!x || x.v !== V_TERRE) return null;
    if (!x.s || !(x.m || []).length) return x;
    const M = meta(), g = Object.keys(M.groupes).find(k => M.groupes[k].includes(src)), e = M.seances[g || src] || {};
    const sp = e.sport !== undefined ? e.sport : x.sp, m = !aVent(sp) || sp === 'voile' ? [] : x.m;
    return { ...x, m, l: m.filter(q => !marcheEcartee(q, e.sansMarche)).map(q => [q.a, q.b]) };
  };
  const sigTerre = src => { const x = terreDe(src); return x && x.l && x.l.length ? JSON.stringify(x.l) : ''; };
  const terreAFaire = src => { const x = terreDe(src); return !x || (x.ko === 'zone' && !x.s) || (x.mar === 0 && x.n < (x.s ? 8 : 3) && navigator.onLine); };
  // → true si le tri change les chiffres de la source (résumés à relire)
  async function setTerre(src, x) {
    const avant = sigTerre(src) + JSON.stringify((terreDe(src) || {}).m || []), t = terres(), n = ((t[src] || {}).n || 0) + 1;
    if (x) t[src] = { v: V_TERRE, n, ...x }; else delete t[src];
    ecrireLS('terre', t); if (!x || avant === sigTerre(src) + JSON.stringify(x.m || [])) return false;
    for (const k of [src, 'sauts:' + src]) try { await idbDel('resumes', k); } catch {}
    return true;
  }
  // walks of shame d'une séance (rien n'est compté deux fois ; hors partie rognée ; écartées par l'utilisateur : aucune)
  // sp : sport de la séance ; walk of shame seulement pour les sports à vent des réglages
  function marchesDe(srcs, sp) {
    const out = []; if (!aVent(sp)) return out;
    for (const x of srcs) { const c = meta().corr[x] || {}; for (const m of (terreDe(x) || {}).m || []) if ((c.a == null || m.a >= c.a) && (c.b == null || m.b <= c.b) && !out.some(o => m.a < o.b && m.b > o.a)) out.push(m); }
    return out.sort((x, y) => x.a - y.a);
  }
  // e.sansMarche : true = toutes écartées, sinon liste [[t0, t1]…] des écartées (reconnues par recouvrement : elles restent écartées si le calcul bouge un peu)
  const marcheEcartee = (m, non) => non === true || (Array.isArray(non) && non.some(([a, b]) => m.a < b && m.b > a));
  // retirer ou rétablir une marche (m absent : toutes) ; met à jour la séance affichée
  function ecarterMarche(s, m, non) {
    const t = marchesDe(s.sources, s.sport), hors = t.filter(x => !m || x.a === m.a ? non : marcheEcartee(x, s.sansMarche));
    const sug = t.some(x => x.sug);
    s.sansMarche = hors.length ? hors.map(x => [x.a, x.b]) : false; s.marches = t.filter(x => !marcheEcartee(x, s.sansMarche));
    modifier(s.id, { sansMarche: s.sansMarche });
    if (sug) try { sessionStorage.setItem('seances.corrige', Date.now()); } catch {}
    return sug;   // les chiffres de la séance changent : à relire
  }
  function corrDe(srcs) {
    const l = srcs.map(x => meta().corr[x]).filter(Boolean), un = k => { const c = l.find(x => x[k] != null); return c ? c[k] : null; };
    return { a: un('a'), b: un('b'), v2s: un('v2s'), faux: [...new Map(l.flatMap(c => c.faux || []).map(f => [f.join(), f])).values()].sort((x, y) => x[0] - y[0]) };
  }
  async function setCorr(s, c) {
    const m = meta(), vide = c.a == null && c.b == null && c.v2s == null && !(c.faux || []).length;
    for (const src of s.sources) { if (vide) delete m.corr[src]; else m.corr[src] = c; }
    setMeta(m);
    for (const k of [...s.sources.flatMap(x => [x, 'bilan:' + x, 'sauts:' + x]), 'fusion:' + s.id, 'man:' + s.id, 'pol:' + s.id, 'meteo:' + s.id, 'houle:' + s.id]) try { await idbDel('resumes', k); } catch {}
    try { sessionStorage.setItem('seances.corrige', Date.now()); } catch {}
  }
  // vitesse max saisie à la main : remplace le max sur 2 s et borne les autres
  function vSaisie(srcs, c) {
    const v = corrDe(srcs).v2s; if (v == null || !c) return c;
    c.v2s = v; c.vInst = Math.min(c.vInst || v, v); for (const k of ['v100', 'v250', 'v500', 'v1852']) c[k] = Math.min(c[k] || 0, v); return c;
  }
  async function contenu(src) {
    if (src.startsWith('j:')) return (await NJ().lire({ nom: src.slice(2) })).texte;
    if (src.startsWith('f:')) { const f = await idbGet('fichiers', src.slice(2)); if (!f) throw new Error('fichier introuvable'); return f.data; }
    if (src.startsWith('ex:')) return (await fetch(`donnees/exemples/exemple${src.slice(3)}.jsonl`)).text();
    throw new Error('source inconnue');
  }
  // nom d'origine d'une source (fichier importé : nom du fichier ; journal : nom du journal)
  async function nomSource(src) {
    if (src.startsWith('f:')) { try { const f = await idbGet('fichiers', src.slice(2)); if (f) return f.nom; } catch {} }
    return src.replace(/^[a-z]+:/, '');
  }
  async function ajouterFichier(file) {
    const fit = /\.fit$/i.test(file.name), data = fit ? await file.arrayBuffer() : await file.text();
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await idbPut('fichiers', id, { nom: file.name, type: fit ? 'fit' : /\.jsonl$/i.test(file.name) ? 'journal' : 'gpx', data, taille: file.size, ajoute: Date.now(), ...(file.titre ? { titre: file.titre } : {}) });   // titre : nom de l'activité sur Garmin Connect
    return 'f:' + id;
  }
  // titres(Map src → nom sur Garmin Connect) : notés dans les fichiers déjà importés ; → true si au moins un a changé
  async function titrer(titres) {
    let n = 0;
    for (const [src, t] of titres) { const k = src.slice(2), f = await idbGet('fichiers', k); if (f && t && f.titre !== t) { f.titre = t; await idbPut('fichiers', k, f); n++; } }
    return n > 0;
  }
  // ---------- import de plusieurs fichiers ----------
  // contenu d'un .zip (export Garmin Connect) : fichiers FIT / GPX, sans bibliothèque (répertoire central + deflate du navigateur)
  const TRACE_EXT = /\.(fit|gpx|jsonl)$/i;
  async function dezipper(file) {
    const b = await file.arrayBuffer(), v = new DataView(b), out = [];
    let e = b.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('archive illisible');
    let p = v.getUint32(e + 16, true);
    for (let i = v.getUint16(e + 10, true); i > 0 && v.getUint32(p, true) === 0x02014b50; i--) {
      const meth = v.getUint16(p + 10, true), nc = v.getUint32(p + 20, true), ln = v.getUint16(p + 28, true), loc = v.getUint32(p + 42, true);
      const nom = new TextDecoder().decode(new Uint8Array(b, p + 46, ln)).split('/').pop();
      if (nom === 'sauvegarde.json') throw new Error('sauvegarde');
      p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      if (!TRACE_EXT.test(nom) || (meth !== 0 && meth !== 8)) continue;
      const deb = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
      let bl = new Blob([b.slice(deb, deb + nc)]);
      if (meth === 8) bl = await new Response(bl.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      out.push(new File([bl], nom));
    }
    return out;
  }
  // importer(fichiers, progres) → { ajoutes: [src…], doublons: [src déjà là…], erreurs: [nom…] }
  // doublon : fichier déjà importé dont le départ est à moins de 2 min (journal du radar et fichier de montre : pas un doublon, regroupés)
  async function importer(fichiers, progres) {
    const R = { ajoutes: [], doublons: [], erreurs: [] }, aLire = [];
    for (const f of fichiers) {
      if (/\.zip$/i.test(f.name)) { try { const l = await dezipper(f); if (l.length) aLire.push(...l); else R.erreurs.push(f.name); } catch (e) { R.erreurs.push(f.name + (e.message === 'sauvegarde' ? ' (sauvegarde complète : à ouvrir dans Plus → Sauvegarde)' : '')); } }
      else if (TRACE_EXT.test(f.name)) aLire.push(f); else R.erreurs.push(f.name);
    }
    const sups = new Set(meta().supprimes), departs = [];
    for (const s of await sources()) if (s.src.startsWith('f:') && s.type !== 'manuel' && !sups.has(s.src)) { try { const r = await resume(s); if (r && (r.t0Brut || r.t0)) departs.push([r.t0Brut || r.t0, s.src, r.type === 'journal']); } catch {} }
    let n = 0;
    for (const f of aLire) {
      try {
        const T = Traces.lire(/\.fit$/i.test(f.name) ? await f.arrayBuffer() : await f.text(), f.name), t = T.pts.length ? T.pts[0].t : null;
        const d = t && departs.find(x => x[2] === (T.type === 'journal') && Math.abs(x[0] - t) < 120000);
        if (!t) R.erreurs.push(f.name);
        else if (d) R.doublons.push(d[1]);
        else { const src = await ajouterFichier(f); departs.push([t, src, T.type === 'journal']); R.ajoutes.push(src); }
      } catch { R.erreurs.push(f.name); }
      if (progres) progres(++n, aLire.length);
      await new Promise(ok => setTimeout(ok));   // laisse l'écran se mettre à jour
    }
    // même sortie déjà enregistrée par le radar du téléphone : regroupée d'office (menu ⋮ du détail → Séparer pour revenir en arrière)
    R.regroupees = 0;
    if (R.ajoutes.length) {
      const L = (await liste()).filter(s => !s.manuel), neuf = new Set(R.ajoutes), radar = s => s.type === 'journal' || s.sources.some(x => x.startsWith('j:')), pris = new Set();
      for (const s of L) {
        if (pris.has(s.id) || !s.sources.some(x => neuf.has(x))) continue;
        const l = L.filter(x => x !== s && !pris.has(x.id) && radar(x) !== radar(s) && Math.min(x.t1, s.t1) - Math.max(x.t0, s.t0) >= 0.5 * Math.min(x.t1 - x.t0, s.t1 - s.t0));
        // et au même endroit : écart médian de moins de 100 m aux mêmes heures (deux personnes sur l'eau en même temps : non)
        const ptsDe = async x => { const P = []; for (const c of x.sources) P.push(...Traces.lire(await contenu(c), await nomSource(c)).pts); return P.sort((a, b) => a.t - b.t); };
        if (l.length) { const A = await ptsDe(s); for (const x of l.slice()) if (Traces.ecart(A, await ptsDe(x)) > 100) l.splice(l.indexOf(x), 1); }
        if (!l.length) continue;
        regrouper([s, ...l]); [s, ...l].forEach(x => pris.add(x.id)); R.regroupees++;
      }
    }
    return R;
  }
  // séances manuelles : { t0, t1, trace: [[lat, lon]…], rep, dist (m, sans tracé) } gardées comme un fichier « manuel »
  const donneesManuelle = M => JSON.stringify({ manuel: 1, t0: M.t0, t1: M.t1, trace: M.trace || [], rep: M.rep || 1, dist: M.dist || null });
  async function ajouterManuelle(M) {
    const data = donneesManuelle(M), id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await idbPut('fichiers', id, { nom: 'Séance manuelle', type: 'manuel', data, taille: data.length, ajoute: Date.now() });
    return 'f:' + id;
  }
  async function lireManuelle(src) {
    if (!src.startsWith('f:')) return null;
    const f = await idbGet('fichiers', src.slice(2)); return f && f.type === 'manuel' ? JSON.parse(f.data) : null;
  }
  async function modifierManuelle(src, M) {
    const f = await idbGet('fichiers', src.slice(2)); if (!f || f.type !== 'manuel') throw new Error('séance manuelle introuvable');
    f.data = donneesManuelle(M); f.taille = f.data.length;
    await idbPut('fichiers', src.slice(2), f); await idbDel('resumes', src);
  }

  // ---------- traces de collègues (duo.html) ----------
  // Rangées avec les fichiers importés, type « collegue » : ni séance, ni statistiques (sources les ignore), mais dans la sauvegarde.
  // Seulement ses positions, heures et vitesses : le reste de son fichier (profil, fréquence cardiaque) n'est pas gardé.
  // pour : source de la séance (elle suit donc un regroupement) ; decal (ms) ajouté à ses heures ; sansHeure : GPX sans heures.
  async function collegues(s) {
    const cles = await idbCles('fichiers'), fs = await idbTout('fichiers');
    return fs.map((f, i) => ({ id: cles[i], ...f })).filter(f => f.type === 'collegue' && s.sources.includes(f.pour)).sort((a, b) => a.ajoute - b.ajoute);
  }
  async function ajouterCollegue(s, { qui, pts, nom, decal, sansHeure }) {
    const data = JSON.stringify(pts.map(p => [p.t, +p.lat.toFixed(7), +p.lon.toFixed(7), p.vDev == null ? null : +p.vDev.toFixed(3)])), id = nid();
    await idbPut('fichiers', id, { nom, type: 'collegue', data, taille: data.length, ajoute: Date.now(), pour: s.sources[0], qui, decal: decal || 0, sansHeure: !!sansHeure }); return id;
  }
  async function modifierCollegue(id, o) { const f = await idbGet('fichiers', id); if (f && f.type === 'collegue') await idbPut('fichiers', id, { ...f, ...o }); }
  async function supprimerCollegue(id) { const f = await idbGet('fichiers', id); if (f && f.type === 'collegue') await idbDel('fichiers', id); }

  // ---------- résumés ----------
  let zonesP = null;
  const zones = () => zonesP || (zonesP = fetch('donnees/zones.json').then(r => r.json()).catch(() => []));
  // lieu : port de la zone le plus proche du départ (à vol d'oiseau ; en longitude jusqu'au 14/12/2026 : juste sur la côte
  // nord, faux en rade de Brest où les ports sont étagés nord-sud, Kerloc'h affiché « Le Dellec »)
  async function lieuDe(lat, lon) {
    const zs = await zones(); let z = null, bd = Infinity;
    for (const c of zs) { const [a, b, cc, d] = c.bornes, dd = Math.max(0, a - lat, lat - cc) + Math.max(0, b - lon, lon - d); if (dd < bd) { bd = dd; z = c; } }
    if (!z || bd > 0.2) return '';
    const kx = Math.cos(lat * Math.PI / 180);
    let p = null, pd = Infinity; for (const q of z.ports || []) { const dq = Math.hypot((q.lon - lon) * kx, q.lat == null ? 0 : q.lat - lat); /* ports de Saint-Malo : longitude seule */ if (dq < pd) { pd = dq; p = q; } }
    return p ? p.nom : z.nom;
  }
  async function calculerResume(s) {
    const R0 = Traces.lire(await contenu(s.src), s.nom), t0Brut = R0.pts.length ? R0.pts[0].t : null, R = corriger(s.src, R0), c = vSaisie([s.src], Traces.chiffres(R.pts));
    const r = { v: VERSION_RESUME, ter: sigTerre(s.src), t0Brut, taille: s.taille, nom: s.nom, type: R.type, nPos: R.pts.length, nSauts: R.sauts.length,
      hMax: R.sauts.reduce((m, x) => Math.max(m, x.hInt ?? x.h ?? 0), 0) /* hauteur intégrée (celle du rejeu), pas la chute libre */, profil: R.profil, sportAuto: PROFIL_SPORT[R.profil] || FIT_SPORT[R.sportFIT] || null, sportNom: R.sportNom || '', description: R.description || '' };
    if (R.type === 'manuel') { // vitesse constante : pas de vitesses max (records), de sauts ni de temps en déplacement
      const M = R.manuel, duree = M.t1 - M.t0, dist = c ? c.dist : (+M.dist || 0);
      return Object.assign(r, { manuel: true, t0: M.t0, t1: M.t1, duree, dist, vmoy: duree > 0 ? dist / (duree / 1000) : 0, vInst: 0, v2s: 0, v100: 0, v250: 0, v500: 0, v1852: 0,
        seuil: 0, tDepl: 0, dDepl: 0, vDepl: 0, trace: R.pts.length ? Traces.alleger(R.pts) : [], lieu: R.pts.length ? await lieuDe(R.pts[0].lat, R.pts[0].lon) : '' });
    }
    if (c) Object.assign(r, c, { trace: Traces.alleger(R.pts), lieu: await lieuDe(R.pts[0].lat, R.pts[0].lon) });
    return r;
  }
  async function resume(s) {
    try { const r = await idbGet('resumes', s.src); if (r && r.v === VERSION_RESUME && r.taille === s.taille && !(r.type === 'fit' && !r.sportAuto && r.sportNom === undefined) && (!(terreDe(s.src) || {}).s || (r.ter || '') === sigTerre(s.src))) return r; } catch {}
    const r = await calculerResume(s);
    try { await idbPut('resumes', s.src, r); } catch {}
    return r;
  }
  // une séance trop courte (radar ouvert sans naviguer) n'apparaît pas dans la liste
  // Séance dont des enregistrements se chevauchent (radar du téléphone + montre) : chiffres de la trace fusionnée, en cache.
  // null si les fichiers se suivent (chiffres additionnés, voir construire).
  async function resumeFusion(g, membres) {
    if (typeof Traces === 'undefined' || membres.length < 2) return null;
    const P = Traces.prioriser(membres.map(x => x.r)); if (!P.doubles.length) return null;
    const cle = membres.map(x => x.src + ':' + x.r.taille).sort().join('|') + (membres.some(x => meta().corr[x.src]) ? JSON.stringify(corrDe(membres.map(x => x.src))) : '') + membres.map(x => sigTerre(x.src)).join('');
    try { const c = await idbGet('resumes', 'fusion:' + g); if (c && c.v === VERSION_RESUME && c.cle === cle) return c; } catch {}
    const R = []; for (const x of membres) R.push(corriger(x.src, Traces.lire(await contenu(x.src), x.r.nom || '')));
    const M = Traces.fusionner(R), f = vSaisie(membres.map(x => x.src), Traces.chiffres(M.pts)); if (!f) return null;
    // durée : temps couvert par au moins un enregistrement (sans la pause entre deux journaux)
    let duree = 0, fin = -Infinity; for (const x of membres.slice().sort((a, b) => a.r.t0 - b.r.t0)) { duree += Math.max(0, x.r.t1 - Math.max(fin, x.r.t0)); fin = Math.max(fin, x.r.t1); }
    const princ = P.principales.map(i => membres[i]);
    const c = { v: VERSION_RESUME, cle, ...f, duree, trace: Traces.alleger(M.pts), nSauts: M.sauts.length, hMax: M.sauts.reduce((m, x) => Math.max(m, x.hInt ?? x.h ?? 0), 0),
      ordre: P.ordre.map(i => membres[i].src), principales: princ.map(x => x.src), couvert: P.couvert, sautsPrinc: princ.reduce((a, x) => a + (x.r.nSauts || 0), 0) };
    try { await idbPut('resumes', 'fusion:' + g, c); } catch {}
    return c;
  }
  // un saut (saut = true), un caillou ou un contact vu par la source src à l'heure t compte-t-il ? (rien n'est compté deux fois)
  function compte(s, src, t, saut) {
    const f = s.fusion; if (!f || f.principales.includes(src)) return true;
    return !!(saut && !f.sautsPrinc) || (t != null && !f.couvert.some(([a, b]) => t >= a && t <= b));
  }
  // bilan d'une source, réduit à ce qui compte dans sa séance
  const bilanDe = (s, src, b) => !s.fusion || s.fusion.principales.includes(src) ? b : { ...b, tDepl: 0, dDepl: 0,
    sauts: (b.sauts || []).filter(x => compte(s, src, x.t, true)), evites: (b.evites || []).filter(x => compte(s, src, x.t)), contacts: (b.contacts || []).filter(x => compte(s, src, x.t)) };
  const vide = r => !r || !r.t0 || (!r.manuel && (r.nPos < 30 || r.duree < 120000 || r.dist < 200));

  // ---------- trait de côte (donnees/cote.json, tiré du relief : outils/trait_cote.py) ----------
  let coteP = null;
  const cote = () => coteP || (coteP = fetch('donnees/cote.json').then(r => r.json()).then(j => Object.values(j.zones).flat()).catch(() => []));
  // Hors relevé lidar (Rance en amont, lacs, autres régions) : rivages OpenStreetMap autour de la trace, demandés une fois
  // par séance (Overpass, une requête à la fois) et gardés en cache ; segments situés dans une case lidar écartés.
  // Cases de 0,01° : « lidar » = case contenant un point de cote.json.
  const CASE = 100, cle = (la, lo) => Math.floor(la * CASE) + ':' + Math.floor(lo * CASE);
  let casesP = null;
  const casesLidar = () => casesP || (casesP = cote().then(l => { const c = new Set(); for (const x of l) for (const p of x) c.add(cle(p[0], p[1])); return c; }));
  // la séance a-t-elle besoin d'OSM : au moins 1 point sur 5 de la trace à plus de 2 cases d'une case lidar
  async function besoinOSM(s) {
    const tr = s.trace || []; if (tr.length < 2) return false;
    const C = await casesLidar(), pas = Math.max(1, Math.floor(tr.length / 60)); let n = 0, loin = 0;
    for (let i = 0; i < tr.length; i += pas) {
      n++; const a = Math.floor(tr[i][0] * CASE), b = Math.floor(tr[i][1] * CASE); let proche = false;
      for (let di = -2; di <= 2 && !proche; di++) for (let dj = -2; dj <= 2 && !proche; dj++) if (C.has((a + di) + ':' + (b + dj))) proche = true;
      if (!proche) loin++;
    }
    return loin * 5 >= n;
  }
  // serveurs Overpass essayés dans l'ordre ; un serveur saturé ou muet est écarté 2 min (pas toute la session)
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  const ecarte = {};
  let fileOSM = Promise.resolve();
  async function overpass(q) {
    for (const u of OVERPASS) {
      if (ecarte[u] > Date.now()) continue;
      try {
        const ab = new AbortController(), minu = setTimeout(() => ab.abort(), 90000);   // serveurs publics parfois lents
        const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ab.signal }).finally(() => clearTimeout(minu));
        if (r.ok) { const j = JSON.parse(await r.text()); if (Array.isArray(j.elements) && !j.remark) return j; }
      } catch { /* réseau, délai, réponse illisible : serveur suivant */ }
      ecarte[u] = Date.now() + 120000;
    }
    return null;
  }
  // polylignes [[lat, lon]…] OSM pour la séance (vide si inutile, hors ligne ou refusé)
  async function coteOSM(s) {
    const k = 'osm1:' + s.id, c = await cacheLire(k); if (c) return c.l;
    if (!(await besoinOSM(s))) return [];
    const tr = s.trace, la = tr.map(p => p[0]), lo = tr.map(p => p[1]), m = 0.012;
    const b = [Math.min(...la) - m, Math.min(...lo) - m, Math.max(...la) + m, Math.max(...lo) + m];
    if (b[2] - b[0] > 0.6 || b[3] - b[1] > 0.8) return [];
    const bb = b.map(x => x.toFixed(4)).join(',');
    const q = `[out:json][timeout:25];(way["natural"="coastline"](${bb});way["natural"="water"](${bb});relation["natural"="water"](${bb});way["waterway"="riverbank"](${bb});relation["waterway"="riverbank"](${bb}););out geom(${bb});`;
    const tache = fileOSM.then(() => overpass(q)).catch(() => null);
    fileOSM = tache.then(() => new Promise(ok => setTimeout(ok, 1000)));
    const j = await tache; if (!j) return [];
    const C = await casesLidar(), lignes = [];
    // garde une ligne assez longue (côte : 150 m ; plans d'eau : 600 m, écarte mares, bassins et fossés), points espacés d'au moins 8 m
    let lmin = 150;
    const garder = l => {
      let L = 0, out = [l[0]];
      for (let i = 1; i < l.length; i++) {
        const d = Math.hypot((l[i][1] - l[i - 1][1]) * 111320 * Math.cos(l[i][0] * Math.PI / 180), (l[i][0] - l[i - 1][0]) * 110540); L += d;
        const q = out[out.length - 1];
        if (i === l.length - 1 || Math.hypot((l[i][1] - q[1]) * 74000, (l[i][0] - q[0]) * 110540) >= 8) out.push(l[i]);
      }
      if (L >= lmin) lignes.push(out);
    };
    const ajouter = g => {   // coupe la ligne aux points situés dans une case lidar
      let cour = [];
      for (const p of g || []) {
        if (!p || C.has(cle(p.lat, p.lon))) { if (cour.length > 1) garder(cour); cour = []; }   // null : point hors du cadre demandé
        else cour.push([+p.lat.toFixed(5), +p.lon.toFixed(5)]);
      }
      if (cour.length > 1) garder(cour);
    };
    for (const e of j.elements || []) {
      lmin = e.tags && e.tags.natural === 'coastline' ? 150 : 600;
      if (e.geometry) ajouter(e.geometry);
      for (const mb of e.members || []) ajouter(mb.geometry);
    }
    cacheEcrire(k, { l: lignes });
    return lignes;
  }

  // ---------- séances ----------
  // liste(progres) : séances triées de la plus récente à la plus ancienne ; progres(fait, total) pendant le calcul des résumés
  async function liste(progres) {
    const m = meta(), sups = new Set(m.supprimes), src = (await sources()).filter(s => !sups.has(s.src));
    const res = new Map(), tit = new Map(src.map(s => [s.src, s.titre])), lS = sports();
    let fait = 0;
    for (const s of src) {
      try { res.set(s.src, await resume(s)); } catch (e) { res.set(s.src, null); }
      if (progres) progres(++fait, src.length);
    }
    const dansGroupe = new Map();
    for (const [g, l] of Object.entries(m.groupes)) for (const x of l) dansGroupe.set(x, g);
    const out = [], vus = new Set();
    for (const s of src) {
      const g = dansGroupe.get(s.src);
      if (g) {
        if (vus.has(g)) continue; vus.add(g);
        const membres = m.groupes[g].filter(x => res.get(x) && !vide(res.get(x)));
        if (!membres.length) continue;
        const mb = membres.map(x => ({ src: x, r: res.get(x), sT: sportDuTitre(tit.get(x), lS) }));
        let f = null; try { f = await resumeFusion(g, mb); } catch (e) { console.warn('fusion', g, e); }
        out.push(construire(g, mb, m, f));
      } else if (!vide(res.get(s.src))) out.push(construire(s.src, [{ src: s.src, r: res.get(s.src), sT: sportDuTitre(s.titre, lS) }], m));
    }
    await nommer(out);
    return out.sort((a, b) => b.t0 - a.t0);
  }
  // ---------- nom du spot (si pas saisi) ----------
  // 1. nom saisi sur une séance partie à moins de 1 km ; 2. plage la plus proche du départ (< 1 km), avec sa commune ;
  // 3. localité (ville, village, quartier) à moins de 4 km ; 4. port de marée de la zone (lieuDe, gardé dans le résumé).
  // Plages et localités : donnees/lieux.json (OpenStreetMap, outils/lieux_osm.py).
  let lieuxP = null;
  const lieux = () => lieuxP || (lieuxP = fetch('donnees/lieux.json').then(r => r.json()).then(j => j.zones).catch(() => null));
  const depart = s => s.trace && s.trace[0];
  const kmEntre = (a, b) => Math.hypot((a[1] - b[1]) * 111.32 * Math.cos(a[0] * Math.PI / 180), (a[0] - b[0]) * 110.57);
  async function nomAuto(p) {
    const L = await lieux(), zs = await zones(); if (!L) return null;
    let z = null, bd = Infinity;
    for (const c of zs) { const [a, b, cc, d] = c.bornes, dd = Math.max(0, a - p[0], p[0] - cc) + Math.max(0, b - p[1], p[1] - d); if (dd < bd) { bd = dd; z = c; } }
    const l = z && bd <= 0.2 && L[z.id]; if (!l) return null;
    let pl = null, pd = 1; for (const x of l.plages) { const d = kmEntre(p, [x[2], x[3]]); if (d < pd) { pd = d; pl = x; } }
    if (pl) return pl[1] && pl[1] !== pl[0] ? pl[1] + ' · ' + pl[0] : pl[0];
    let lo = null, ld = 4; for (const x of l.localites) { const d = kmEntre(p, [x[2], x[3]]); if (d < ld) { ld = d; lo = x; } }
    return lo ? lo[0] : null;
  }
  async function nommer(out) {
    const refs = out.filter(s => s.lieuSaisi && depart(s));
    for (const s of out) {
      if (s.lieuSaisi || !depart(s)) continue;
      let r = null, rd = 1; for (const x of refs) { const d = kmEntre(depart(s), depart(x)); if (d < rd) { rd = d; r = x; } }
      const n = r ? r.lieuSaisi : await nomAuto(depart(s));
      if (n) s.lieu = s.lieuAuto = n;
    }
  }
  function construire(id, membres, m, f) {
    membres.sort((a, b) => f ? f.ordre.indexOf(a.src) - f.ordre.indexOf(b.src) : a.r.t0 - b.r.t0);   // même sortie : téléphone d'abord
    const R = membres.map(x => x.r), mx = k => Math.max(...R.map(r => r[k] || 0)), sm = k => R.reduce((s, r) => s + (r[k] || 0), 0);
    const e = m.seances[id] || {};
    // sport d'un enregistrement : profil du radar, sinon nom de l'activité Garmin, sinon sport du fichier
    const sportDe = x => x.r.type === 'journal' && x.r.sportAuto || x.sT || x.r.sportAuto || null;
    const s = { id, t0Brut: Math.min(...R.map(r => r.t0Brut || r.t0)), sources: membres.map(x => x.src), groupe: membres.length > 1, t0: R[0].t0, t1: R[R.length - 1].t1, duree: sm('duree'), dist: sm('dist'),
      vInst: mx('vInst'), v2s: mx('v2s'), v100: mx('v100'), v250: mx('v250'), v500: mx('v500'), v1852: mx('v1852'), nSauts: sm('nSauts'), hMax: mx('hMax'), tTerre: sm('tTerre'),
      ...Object.fromEntries(['hist', 'histD'].map(h => [h, R.some(r => r[h]) ? Array.from({ length: 17 }, (_, k) => R.reduce((a, r) => a + (r[h] ? r[h][k] : 0), 0)) : null])),
      sansMarche: e.sansMarche || false, trie: membres.some(x => { const t = terreDe(x.src); return t && t.l && !t.s; }),
      trace: R.flatMap(r => r.trace || []), traces: R.map(r => r.trace || []), type: R[0].type, profil: R[0].profil, manuel: R.every(r => r.manuel),
      sport: e.sport !== undefined ? e.sport : sportDe(membres[0]) || sportDuNom(R[0].sportNom), sportNom: R[0].sportAuto ? '' : R[0].sportNom || '', commentaire: e.commentaire || R.map(r => r.description).filter(Boolean).join(' / '), lieu: e.lieu || R[0].lieu || '',
      // nom saisi : seulement s'il diffère du port proposé avant le 16/12/2026 (la fiche Modifier enregistrait le nom affiché)
      lieuSaisi: e.lieu && e.lieu !== R[0].lieu ? e.lieu : null, lieuAuto: R[0].lieu || '', matos: e.matos || null, matosProp: e.matosProp || null, seuilMan: e.seuilMan || null, favori: !!e.favori };
    if (f) {
      for (const k of ['t0', 't1', 'duree', 'dist', 'vInst', 'v2s', 'v100', 'v250', 'v500', 'v1852', 'nSauts', 'hMax', 'trace', 'hist', 'histD']) s[k] = f[k];
      s.tTerre = f.tTerre || 0;
      s.traces = [f.trace]; s.fusion = { principales: f.principales, couvert: f.couvert, sautsPrinc: f.sautsPrinc };
      if (e.sport === undefined) s.sport = membres.map(sportDe).find(Boolean) || R.map(r => sportDuNom(r.sportNom)).find(Boolean) || null;
    }
    majMarches(s); return s;
  }
  // walks of shame gardées et nombre de retirées (à refaire si le sport change)
  function majMarches(s) { const t = marchesDe(s.sources, s.sport); s.marches = t.filter(x => !marcheEcartee(x, s.sansMarche)); s.marchesNon = t.length - s.marches.length; }
  async function seance(id) { return (await liste()).find(s => s.id === id) || null; }
  function modifier(id, champs) { const m = meta(); m.seances[id] = Object.assign(m.seances[id] || {}, champs); setMeta(m); }
  // regrouper : les sources des séances choisies forment une seule séance (sport et commentaire de la plus ancienne)
  function regrouper(seancesChoisies) {
    const tel = s => s.sources.some(x => x.startsWith('j:')) || s.type === 'journal' ? 0 : 1;
    const l = seancesChoisies.slice().sort((a, b) => a.t0 - b.t0), m = meta();
    if (l.some((s, i) => i && s.t0 < l[i - 1].t1 - 60000)) l.sort((a, b) => tel(a) - tel(b) || a.t0 - b.t0);   // même sortie : saisies du téléphone d'abord
    const srcs = l.flatMap(s => s.sources);
    for (const s of l) if (m.groupes[s.id]) delete m.groupes[s.id];
    const g = 'g:' + srcs[0];
    m.groupes[g] = srcs;
    // même sortie enregistrée deux fois, une seule corrigée : l'autre reçoit les mêmes corrections (sinon la partie retirée reviendrait)
    for (const x of l) if (!x.sources.some(k => m.corr[k])) {
      const y = l.find(o => o !== x && o.sources.some(k => m.corr[k]) && Math.min(x.t1, o.t1) - Math.max(x.t0, o.t0) > 60000);
      if (y) for (const k of x.sources) { m.corr[k] = m.corr[y.sources.find(q => m.corr[q])]; idbDel('resumes', k).catch(() => {}); idbDel('resumes', 'bilan:' + k).catch(() => {}); idbDel('resumes', 'sauts:' + k).catch(() => {}); }
    }
    // saisies (sport, commentaire, lieu, matos, vent) : celles de la première séance, complétées par les suivantes
    const e = Object.assign({}, m.seances[g] || {});
    for (const s of l) for (const [k, v] of Object.entries(m.seances[s.id] || {})) {
      if (k === 'matos') e.matos = Object.assign({}, v || {}, e.matos || {}); else if (e[k] === undefined || e[k] === '') e[k] = v;
    }
    // walks of shame écartées : celles de toutes les séances regroupées
    const hors = l.map(s => [s, (m.seances[s.id] || {}).sansMarche]).filter(([, h]) => h);
    if (hors.length) e.sansMarche = hors.flatMap(([s, h]) => h === true ? marchesDe(s.sources, s.sport).map(x => [x.a, x.b]) : h);
    m.seances[g] = e;
    for (const c of ['radar.vent.', 'radar.regate.']) try { const v = l.map(s => localStorage.getItem(c + s.id)).find(Boolean); if (v && !localStorage.getItem(c + g)) localStorage.setItem(c + g, v); } catch {}
    setMeta(m); return g;
  }
  function separer(id) { const m = meta(); delete m.groupes[id]; setMeta(m); }
  // supprimer : journal effacé du téléphone, fichier importé effacé ; irréversible
  async function supprimer(s) {
    try { for (const c of await collegues(s)) await idbDel('fichiers', c.id); } catch {}
    const m = meta();
    for (const src of s.sources) {
      delete m.corr[src];
      if (src.startsWith('j:')) { try { await NJ().supprimer({ nom: src.slice(2) }); } catch {} m.supprimes.push(src); }
      else if (src.startsWith('f:')) {
        // départ retenu : si Garmin propose la même activité, elle est tenue pour déjà vue (garmin.js) et ne revient pas toute seule
        try { const r = await idbGet('resumes', src), t = r && (r.t0Brut || r.t0); if (t) ecrireLS('garmin.sup', [...new Set([...lireLS('garmin.sup', []), t])].slice(-500)); } catch {}
        try { await idbDel('fichiers', src.slice(2)); } catch {}
      }
      try { await idbDel('resumes', src); await idbDel('resumes', 'bilan:' + src); } catch {}
    }
    delete m.groupes[s.id]; delete m.seances[s.id];
    for (const k of ['fusion:', 'man:', 'pol:', 'meteo:', 'houle:']) try { await idbDel('resumes', k + s.id); } catch {}
    m.supprimes = [...new Set(m.supprimes)].slice(-500);
    try { localStorage.removeItem('radar.regate.' + s.id); } catch {}
    setMeta(m); for (const src of s.sources) await setTerre(src, null);
  }

  // ---------- export ----------
  // Appli : fichier écrit puis fenêtre de partage d'Android ; navigateur : téléchargement
  async function exporter(nom, data, type = 'application/octet-stream') {
    if (APPLI_S) {
      const o = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
      let bin = ''; for (let i = 0; i < o.length; i += 0x8000) bin += String.fromCharCode.apply(null, o.subarray(i, i + 0x8000));
      const b64 = btoa(bin);
      return NJ().partagerFichier({ nom, base64: b64, type });
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = nom; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // blocs du résumé d'une séance (seance.html) : ordre et affichage choisis dans resume_perso.html, les mêmes pour tous les sports
  const BLOCS_RESUME = [['ach', 'Achievements', 'records, exploits, paliers'], ['cles', 'Chiffres clés', 'durée, distance, vitesse max…'], ['mer', 'En mer et à terre', 'là où le relief du fond est connu'], ['marche', 'Walk of shame', 'retour à pied vers la mise à l’eau'], ['com', 'Commentaire', ''], ['vagues', 'Vagues surfées', 'surf, surfoil, SUP foil, beachstart'], ['man', 'Jibes et tacks', 'sports à vent'], ['vit', 'Vitesses', 'courbe, 2 s, 100 m, 500 m'],
    ['fc', 'Fréquence cardiaque', 'si la montre la donne'], ['sauts', 'Sauts', 'nombre, hauteur, plus long vol'], ['radar', 'Radar', 'cailloux évités, contacts possibles'], ['matos', 'Matos', ''], ['meteo', 'Météo', 'vent, température de l’air, houle et mer du vent']];
  function blocsResume() {
    const g = pref('blocs', null), l = (Array.isArray(g) ? g : []).filter(x => BLOCS_RESUME.some(b => b[0] === x.id));
    if (!l.some(x => x.id === 'ach')) l.unshift({ id: 'ach', on: true });   // en tête, aussi pour un ordre déjà personnalisé
    if (l.length > 1 && !l.some(x => x.id === 'vagues')) l.splice(Math.max(1, l.findIndex(x => x.id === 'cles') + 1), 0, { id: 'vagues', on: true });   // après les chiffres clés
    for (const b of BLOCS_RESUME) if (!l.some(x => x.id === b[0])) l.push({ id: b[0], on: true });
    return l.map(x => { const b = BLOCS_RESUME.find(b => b[0] === x.id); return { id: x.id, on: !!x.on, nom: b[1], info: b[2] }; });
  }
  const setBlocsResume = l => setPref('blocs', l);
  // records du récap, dans l'ordre d'affichage : [id, nom, précision, groupe, affiché au départ]
  const RECORDS = [['v2s', 'Vitesse max', 'sur 2 s', 'vit', 1], ['nav', 'Moyenne en navigation', 'au-dessus du seuil de déplacement, sports tractés exclus', 'vit', 1], ['eau', 'Moyenne dans l’eau', 'pauses comprises, sports tractés exclus', 'vit', 1],
    ['v100', 'Max sur 100 m', '', 'vit', 1], ['v500', 'Max sur 500 m', '', 'vit', 1], ['nbj', 'Plus de jibes', 'dans une séance', 'jib', 1], ['tauxj', 'Meilleur taux de réussite', 'jibes réussis, à partir de 10 jibes', 'jib', 1],
    ['hMax', 'Plus haut saut', '', 'saut', 1], ['vagues', 'Vagues surfées', 'les records de vagues et le total', 'vagues', 1], ['marche', 'Walk of shame', 'la plus longue et le total', 'marche', 1], ['dist', 'Plus longue distance', '', 'long', 0], ['duree', 'Plus longue séance', '', 'long', 0]];
  function records() {
    const g = pref('records', null), l = (Array.isArray(g) ? g : []).filter(x => RECORDS.some(b => b[0] === x.id));
    for (const b of RECORDS) if (!l.some(x => x.id === b[0])) l.push({ id: b[0], on: !!b[4] });
    return l.map(x => { const b = RECORDS.find(b => b[0] === x.id); return { id: x.id, on: !!x.on, nom: b[1], info: b[2], groupe: b[3] }; });
  }
  const setRecords = l => setPref('records', l);
  const tracte = id => /wake|tract|ski/i.test((sport(id) || {}).nom || '');

  // cache des chiffres du récap de l'année (bilan.js) : clés « bilan:<source> » et « meteo:<séance> » du magasin des résumés
  const cacheLire = k => idbGet('resumes', k).catch(() => null);
  const cacheEcrire = (k, v) => idbPut('resumes', k, v).catch(() => {});
  const cachePrefixe = p => idb('resumes', 'readonly', st => st.getAll(IDBKeyRange.bound(p, p + '\uffff'))).catch(() => []);

  // part du temps en mer passée en déplacement (0 à 1), vitesse moyenne en déplacement (m/s, comme la fiche) ; null si inconnu
  const tMerDe = s => Math.max(1, s.duree - (s.tTerre || 0));
  const iSeuil = () => Math.round((seuilNd() - 2) * 2);
  const partDepl = s => s.manuel || !s.hist ? null : Math.min(1, s.hist[iSeuil()] / tMerDe(s));
  const vMoy = s => s.manuel || !s.histD || !(s.hist[iSeuil()] > 0) ? null : s.histD[iSeuil()] / (s.hist[iSeuil()] / 1000);

  // titre lisible d'une séance
  const titre = s => (sport(s.sport) || {}).nom || 'Séance';
  const couleur = s => (sport(s.sport) || {}).c || '#8a9aa0';

  return { seuilPropre, setSeuilSeance, records, setRecords, tracte, tMerDe, APPLI: APPLI_S, pref, setPref, unites, setUnites, seuilNd, setSeuilNd, seuilDepl, partDepl, vMoy, vit, dist, duree, fr, sports, setSports, sport, aVent, aReco, proposerReco, seuilMan, setSeuilManNd, bornerSeuilMan, proposerVent, SPORTS_DEFAUT, PALETTE,
    nid, quiver, setQuiver, categories, pourSport, coutMatos, fusionnerMatos, matosDe, matosTexte,
    terreDe, sigTerre, terreAFaire, setTerre, marchesDe, marcheEcartee, ecarterMarche, majMarches, corriger, corrDe, setCorr, vSaisie, liste, seance, contenu, nomSource, cote, coteOSM, ajouterFichier, importer, dezipper, nomAuto, collegues, ajouterCollegue, modifierCollegue, supprimerCollegue, blocsResume, setBlocsResume, compte, bilanDe, retenirSport, sportDuTitre, sources, titrer, ajouterManuelle, lireManuelle, modifierManuelle, modifier, regrouper, separer, supprimer, exporter, titre, couleur, sources, cachePrefixe, poidsMagasin, viderCalculs, cacheLire, cacheEcrire };
})();
