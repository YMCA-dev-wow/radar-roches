// Récap de l'année (onglet Récap des séances) : écrans qui défilent comme des « stories », tous sports confondus,
// année civile. Maquette : maquettes/recap_annuel.html (15/12/2026).
// Les chiffres de chaque séance viennent de son résumé (seances.js) et de son bilan (bilan.js, calculé une fois dans une
// page cachée : sauts, cailloux évités, contacts possibles) ; la météo d'Open-Meteo (bilan.js).
'use strict';
const Annee = (() => {
  const S = Seances;
  const $c = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = s => String(s ?? '').replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  const MOISC = ['janv.', 'févr.', 'mars', 'avril', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const dateC = t => { const d = new Date(t); return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0'); };
  const dateL = t => { const d = new Date(t); return JOURS[d.getDay()] + ' ' + d.getDate() + (d.getDate() === 1 ? 'er' : '') + ' ' + MOIS[d.getMonth()]; };
  const hm = ms => { const mn = Math.round(ms / 60000); return Math.floor(mn / 60) + ' h ' + String(mn % 60).padStart(2, '0'); };
  const ms2 = s => s < 60 ? S.fr(s, 1) + ' s' : Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0');
  const distM = (a, b) => Math.hypot(b[0] - a[0], (b[1] - a[1]) * Math.cos((a[0] + b[0]) / 2 * Math.PI / 180)) * 111195;
  const nomSport = id => (S.sport(id) || {}).nom || 'Sans sport';
  const couleurSport = id => (S.sport(id) || {}).c || '#8a9aa0';

  // Équivalence ludique selon la zone du spot favori (distances à vol d'oiseau)
  const REF = { saint_malo: ['Saint-Malo – Jersey', 60], baie_saint_brieuc: ['Saint-Quay – Jersey', 79], cotes_armor: ['Paimpol – Guernesey', 83],
    locquirec_aber_wrach: ['Roscoff – Plymouth', 183], brest_iroise: ['Le Conquet – Ouessant', 26], rade_audierne: ['Camaret – Ouessant', 42],
    torche_concarneau: ['Concarneau – Glénan', 18] };
  const BREST_NY = 5383; // km, Brest – New York à vol d'oiseau
  let zonesP = null;
  const zones = () => zonesP || (zonesP = fetch('donnees/zones.json').then(r => r.json()).catch(() => []));
  function zoneDe(Z, la, lo) {
    let best = null, bd = Infinity;
    for (const z of Z) { const [a, b, c, d] = z.bornes, dd = Math.hypot(Math.max(0, a - la, la - c), Math.max(0, b - lo, lo - d)); if (dd < bd) { bd = dd; best = z; } }
    return best;
  }

  // ---------- moteur de calcul (page cachée bilan.html) ----------
  let moteurP = null;
  function moteur() {
    return moteurP || (moteurP = new Promise((ok, ko) => {
      const f = document.createElement('iframe'); f.src = 'bilan.html'; f.hidden = true; f.setAttribute('aria-hidden', 'true');
      f.onload = () => { const B = f.contentWindow.Bilan; if (!B) return ko(new Error('bilan.html')); B.pret.then(() => ok(B), ko); };
      document.body.append(f);
    }).catch(e => { moteurP = null; document.querySelectorAll('iframe[src="bilan.html"]').forEach(x => x.remove()); throw e; }));
  }
  const bilans = new Map();          // src -> bilan
  let prep = null, etat = { fait: 0, total: 0, t0: 0 }, erreur = '';
  // Appli : calcul poursuivi appli en arrière-plan ou écran éteint (service Android + notification de progression,
  // CalculPlugin) ; absent des APK antérieurs au n° 135 et du site : le calcul ne tourne alors que page ouverte.
  const Calcul = (() => { try { const C = window.Capacitor; return C && C.isNativePlatform && C.isNativePlatform() && C.registerPlugin ? C.registerPlugin('Calcul') : null; } catch { return null; } })();
  const natif = (m, o) => Calcul ? Calcul[m](o || {}).catch(() => {}) : Promise.resolve();
  // « 7 / 25 séances · environ 4 min » (temps restant estimé dès qu'une part suffisante est faite)
  function resteTexte(e) {
    if (!e.total || e.fait < 0.3 || !e.t0) return '';
    const r = (Date.now() - e.t0) / e.fait * (e.total - e.fait) / 60000;
    return r < 1 ? 'moins d\'une minute' : 'environ ' + Math.ceil(r) + ' min';
  }
  const etatTexte = e => `${Math.min(e.total, Math.floor(e.fait) + 1)} / ${e.total} séance${e.total > 1 ? 's' : ''}` + (resteTexte(e) ? ' · ' + resteTexte(e) : '');
  const barre = e => `<div class="anBarre"><i style="width:${Math.round(100 * e.fait / Math.max(1, e.total))}%"></i></div>`;
  addEventListener('pagehide', () => { if (prep) natif('terminer'); }); // page quittée : calcul interrompu (repris à la prochaine ouverture)
  const annees = toutes => [...new Set(toutes.map(s => new Date(s.t0).getFullYear()))].sort((a, b) => b - a);
  const delAnnee = (toutes, an) => toutes.filter(s => new Date(s.t0).getFullYear() === an);
  // bilans des séances de l'année en cours et de la précédente, en tâche de fond (une seule à la fois)
  // apres : promesse à attendre avant la météo (vent des séances en cours de téléchargement : Open-Meteo refuse les requêtes simultanées)
  // change(n) : le tri à terre / en mer a modifié les chiffres de n sources (liste à relire)
  function preparerFond(toutes, majEtat, apres, change, ensuite) {
    if (prep) return prep;
    const an = new Date().getFullYear(), l = toutes.filter(s => new Date(s.t0).getFullYear() >= an - 1);
    const srcs = l.flatMap(s => s.sources).filter(x => !bilans.has(x)), tri = toutes.filter(s => !s.manuel).flatMap(s => s.sources).filter(S.terreAFaire);
    const meteoFond = () => Promise.resolve(apres).catch(() => {}).then(() => navigator.onLine && moteur().then(B => B.meteo(l.map(pourMeteo)))).catch(() => {}).then(() => navigator.onLine && ensuite && ensuite()).catch(() => {}); // une fois les bilans faits
    if (!srcs.length && !tri.length) { meteoFond(); return Promise.resolve(); }
    let t0 = Date.now(); etat = { fait: 0, total: tri.length || srcs.length, t0 };
    let titre = tri.length ? 'Séances : tri à terre / en mer' : 'Récap de l\'année en préparation';
    natif('demarrer', { titre, texte: etatTexte(etat) });
    let dernier = 0;
    const suivre = (f, n) => {
      etat = { fait: f, total: n, t0 };
      if (Date.now() - dernier < 700 && f < n) return; dernier = Date.now(); // au plus ~1,5 mise à jour par seconde
      if (majEtat) majEtat();
      natif('progres', { titre, texte: etatTexte(etat), fait: Math.round(f * 100), total: n * 100 });
    };
    prep = moteur().then(async B => {
      if (tri.length) { const n = await B.preparer(tri, suivre, true); if (n && change) try { await change(n); } catch (e) { console.warn('tri', e); } titre = 'Récap de l\'année en préparation'; t0 = Date.now(); }
      return srcs.length ? B.preparer(srcs, suivre) : new Map();
    })
      .then(m => { for (const [k, v] of m) bilans.set(k, v); erreur = ''; }).catch(e => { console.warn('récap', e); erreur = e.message; })
      .finally(() => {
        prep = null; etat = { fait: 0, total: 0, t0: 0 };
        // notification « prêt » si le calcul a duré (sinon le récap est déjà là, sous les yeux)
        const lt = Date.now() - t0 > 20000;
        natif('terminer', erreur ? { titre: 'Récap : calcul interrompu', texte: erreur } : lt ? { titre: 'Ton récap ' + (an - (new Date().getMonth() === 0 ? 1 : 0)) + ' est prêt', texte: 'Séances → Récap' } : {});
        if (majEtat) majEtat(); meteoFond();
      });
    return prep;
  }
  const pourMeteo = s => ({ id: s.id, t0: s.t0, t1: s.t1, trace: (s.trace || []).slice(0, 1) });
  async function bilansDe(ss, progres) {
    const manque = ss.flatMap(s => s.sources).filter(x => !bilans.has(x));
    if (prep) await prep;
    if (manque.some(x => !bilans.has(x))) {
      const B = await moteur(), m = await B.preparer(manque.filter(x => !bilans.has(x)), progres);
      for (const [k, v] of m) bilans.set(k, v);
    }
  }

  // ---------- chiffres de l'année ----------
  async function chiffres(toutes, an) {
    const ss = delAnnee(toutes, an).sort((a, b) => a.t0 - b.t0), prec = delAnnee(toutes, an - 1);
    if (!ss.length) return null;
    const C = { an, ss, n: ss.length };
    const somme = (l, k) => l.reduce((a, s) => a + (s[k] || 0), 0), maxi = (l, k) => l.reduce((m, s) => (s[k] || 0) > (m ? m[k] || 0 : -1) ? s : m, null);
    C.duree = somme(ss, 'duree'); C.dist = somme(ss, 'dist'); C.moy = C.duree / C.n;
    C.longue = maxi(ss, 'duree'); C.loin = maxi(ss, 'dist');
    // sports (heures)
    const sp = new Map();
    for (const s of ss) { const k = s.sport || null, o = sp.get(k) || { id: k, n: 0, duree: 0, dist: 0 }; o.n++; o.duree += s.duree; o.dist += s.dist; sp.set(k, o); }
    C.sports = [...sp.values()].sort((a, b) => b.duree - a.duree);
    // régularité : semaines (lundi à dimanche) avec au moins une séance
    const j1 = new Date(an, 0, 1), dec = (j1.getDay() + 6) % 7, nJ = Math.round((new Date(an + 1, 0, 1) - j1) / 864e5);
    C.nSem = Math.ceil((nJ + dec) / 7);
    const sem = t => Math.floor((Math.round((new Date(t).setHours(12, 0, 0, 0) - j1) / 864e5) + dec) / 7);
    C.semaines = new Set(ss.map(s => sem(s.t0)));
    const ws = [...C.semaines].sort((a, b) => a - b);
    let serie = 1, best = { n: 1, a: ws[0], b: ws[0] }, pause = { n: 0, a: null, b: null };
    for (let i = 1; i < ws.length; i++) {
      if (ws[i] === ws[i - 1] + 1) { serie++; if (serie > best.n) best = { n: serie, a: ws[i] - serie + 1, b: ws[i] }; } else serie = 1;
      const g = ws[i] - ws[i - 1] - 1; if (g > pause.n) pause = { n: g, a: ws[i - 1] + 1, b: ws[i] - 1 };
    }
    C.serie = best; C.pause = pause;
    C.moisSem = w => MOISC[new Date(an, 0, 1 - dec + w * 7 + 3).getMonth()];
    C.hiver = ss.filter(s => [11, 0, 1].includes(new Date(s.t0).getMonth())).length;
    C.premiere = ss[0];
    // records : une vitesse sur 2 s ou sur une distance ne peut pas dépasser la vitesse instantanée max de la séance (médiane
    // de 3 points) ; au-delà, c'est un saut de position du GPS (montre en enregistrement espacé, reprise du signal) : écartée
    const vOk = (s, k) => { const v = s[k] || 0; return v > 0 && v <= (s.vInst || 0) * 1.1 + 0.3 ? v : 0; };
    const meilleur = (l, k) => l.reduce((m, s) => vOk(s, k) > (m ? vOk(m, k) : 0) ? s : m, null);
    C.vOk = vOk;
    C.rec = {}; for (const k of ['v2s', 'v100', 'v500', 'v1852']) C.rec[k] = meilleur(ss, k);
    C.recPrec = prec.length ? Math.max(...prec.map(s => vOk(s, 'v2s'))) || null : null;
    C.parMois = Array.from({ length: 12 }, (_, m) => { const l = ss.filter(s => new Date(s.t0).getMonth() === m); return l.length ? Math.max(...l.map(s => vOk(s, 'v2s'))) || null : null; });
    // bilans (sauts, cailloux, contacts)
    const B = s => s.sources.map(x => bilans.has(x) ? S.bilanDe(s, x, bilans.get(x)) : null).filter(Boolean);
    C.sauts = []; C.evites = []; C.contacts = [];
    for (const s of ss) for (const b of B(s)) {
      for (const x of b.sauts || []) C.sauts.push({ ...x, s });
      for (const e of b.evites || []) C.evites.push(e);
      for (const c of b.contacts || []) C.contacts.push({ ...c, s });
    }
    // en déplacement (au-dessus du seuil des réglages) : vitesse moyenne et part du temps, par sport et tous sports ;
    // seules comptent les séances dont le bilan est calculé
    C.seuil = S.seuilDepl(); const dep0 = () => ({ t: 0, d: 0, duree: 0 });
    C.depl = dep0(); C.deplSport = new Map();
    for (const s of ss) {
      const bs = B(s); if (!bs.length || s.manuel) continue; // manuelle : pas de temps en déplacement
      const t = bs.reduce((a, b) => a + (b.tDepl || 0), 0), d = bs.reduce((a, b) => a + (b.dDepl || 0), 0), k = s.sport || null;
      if (!C.deplSport.has(k)) C.deplSport.set(k, dep0());
      for (const o of [C.depl, C.deplSport.get(k)]) { o.t += t; o.d += d; o.duree += Math.max(t, (s.fusion ? s.fusion.couvert.reduce((a, [x, y]) => a + y - x, 0) : s.duree) - (s.tTerre || 0)); }
    }
    C.vDepl = o => o && o.t > 0 ? o.d / (o.t / 1000) : 0;
    C.nSauts = somme(ss, 'nSauts');
    C.hMax = maxi(ss, 'hMax');
    C.tAir = C.sauts.reduce((a, x) => a + (x.vol || 0), 0); C.dAir = C.sauts.reduce((a, x) => a + (x.d || 0), 0);
    C.sautLong = C.sauts.reduce((m, x) => (x.d || 0) > (m ? m.d : 0) ? x : m, null);
    C.plusSautee = maxi(ss, 'nSauts');
    // lieux et groupes de spots (départs à moins de 5 km)
    const li = new Map();
    for (const s of ss) { const k = s.lieu || 'Lieu inconnu', o = li.get(k) || { nom: k, n: 0, duree: 0, ss: [] }; o.n++; o.duree += s.duree; o.ss.push(s); li.set(k, o); }
    // séances sans nom de spot regroupées en fin de liste (jamais « spot favori ») et non comptées comme un spot
    C.lieux = [...li.values()].sort((a, b) => (a.nom === 'Lieu inconnu') - (b.nom === 'Lieu inconnu') || b.duree - a.duree);
    C.nLieux = C.lieux.filter(l => l.nom !== 'Lieu inconnu').length;
    const dep = s => s.trace && s.trace.length ? s.trace[0] : null;
    C.groupes = [];
    for (const s of ss) {
      const d = dep(s); if (!d) continue;
      let g = C.groupes.find(g => distM(g.c, d) < 5000);
      if (!g) { g = { c: d, ss: [], duree: 0 }; C.groupes.push(g); }
      g.ss.push(s); g.duree += s.duree;
    }
    C.groupes.sort((a, b) => b.duree - a.duree);
    for (const g of C.groupes) { const n = new Map(); for (const s of g.ss) n.set(s.lieu || '?', (n.get(s.lieu || '?') || 0) + s.duree); const ns = [...n].sort((a, b) => (a[0] === '?') - (b[0] === '?') || b[1] - a[1]).map(x => x[0]).filter(x => x !== '?'); g.nom = ns.length ? ns.slice(0, 3).join(', ') : 'Sans nom · ' + new Date(g.ss[0].t0).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }); }
    const fav = C.lieux[0], c0 = fav.ss.map(dep).find(Boolean);
    // la carte s'ouvre sur le groupe où le spot favori pèse le plus
    const poids = g => g.ss.filter(s => (s.lieu || 'Lieu inconnu') === fav.nom).reduce((a, s) => a + s.duree, 0);
    C.groupes.sort((a, b) => poids(b) - poids(a) || b.duree - a.duree);
    C.lointain = null;
    if (c0) for (const l of C.lieux) { const d = l.ss.map(dep).filter(Boolean).reduce((m, p) => Math.max(m, distM(c0, p)), 0); if (d > 20000 && (!C.lointain || d > C.lointain.d)) C.lointain = { nom: l.nom, d }; }
    // équivalence
    const Z = await zones(), z = c0 ? zoneDe(Z, c0[0], c0[1]) : null;
    C.ref = REF[z && z.id] || REF.saint_malo;
    return C;
  }

  // jibes et tacks de l'année par sport à vent (10 manœuvres au moins) ; séances déjà lues : en cache (manoeuvres.js)
  async function manoeuvresAn(ss, progres) {
    const l = ss.filter(s => !s.manuel && S.aVent(s.sport)), M = new Map(); let f = 0;
    const neuf = () => ({ n: 0, ok: 0, somme: 0, serie: 0, cours: 0, mois: Array.from({ length: 12 }, () => ({ n: 0, ok: 0 })) });
    for (const s of l) {
      if (progres) progres(f++, l.length); await new Promise(r => setTimeout(r, 0));
      let ms = null; try { ms = await Manoeuvres.deSeance(s); } catch { continue; } if (!ms) continue;
      const seuil = S.seuilMan(s), B = Manoeuvres.bilan(ms, seuil); if (!M.has(s.sport)) M.set(s.sport, { sport: s.sport, seuil: S.seuilMan(s.sport), propres: 0, jibe: neuf(), tack: neuf(), seances: [] });
      const o = M.get(s.sport), m = new Date(s.t0).getMonth(); o.seances.push({ s, B }); if (S.seuilPropre(s)) o.propres++;
      for (const k of ['jibe', 'tack']) { const x = o[k]; for (const q of B[k].l) { const ok = Manoeuvres.reussi(q, seuil); x.n++; if (Manoeuvres.enchaine(q, seuil)) x.ench = (x.ench || 0) + 1; x.mois[m].n++; if (ok) { x.ok++; x.mois[m].ok++; x.somme += q.vir; } if (Manoeuvres.enchaine(q, seuil)) x.serie = Math.max(x.serie, ++x.cours); else x.cours = 0; } }
    }
    return [...M.values()].filter(o => o.jibe.n + o.tack.n >= 10).map(o => {
      for (const k of ['jibe', 'tack']) o[k].garde = o[k].ok ? o[k].somme / o[k].ok : 0;
      // meilleure séance : taux de réussite, parmi celles d'au moins 5 manœuvres
      const k = o.jibe.n >= o.tack.n ? 'jibe' : 'tack', c = o.seances.filter(x => x.B[k].n >= 5 && x.B[k].ok).sort((a, b) => b.B[k].ok / b.B[k].n - a.B[k].ok / a.B[k].n || b.B[k].n - a.B[k].n)[0];
      o.best = c ? { T: { ok: c.B[k].ok, n: c.B[k].n, s: c.s } } : null; return o;
    }).sort((a, b) => b.jibe.n + b.tack.n - a.jibe.n - a.tack.n);
  }

  // ---------- carte d'un groupe de spots (traces, cailloux, contacts) ----------
  let COTE = null;
  async function dessinerCarte(cv, g, opts = {}) {
    if (!COTE) COTE = await S.cote();
    const k = opts.W ? 1 : devicePixelRatio || 1, W = opts.W || cv.clientWidth * k, H = opts.H || cv.clientHeight * k; cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    const pts = g.ss.flatMap(s => s.trace || []);
    if (!pts.length) return;
    // cadre : 1er au 99e centile des positions (un saut de position du GPS ne dézoome pas la carte)
    const qs = (l, q) => l[Math.min(l.length - 1, Math.max(0, Math.round(q * (l.length - 1))))];
    const las = pts.map(p => p[0]).sort((a, b) => a - b), los = pts.map(p => p[1]).sort((a, b) => a - b);
    const la0 = qs(las, 0.01), la1 = qs(las, 0.99), lo0 = qs(los, 0.01), lo1 = qs(los, 0.99);
    const kx = Math.cos((la0 + la1) / 2 * Math.PI / 180), w = Math.max((lo1 - lo0) * kx, 0.004), h = Math.max(la1 - la0, 0.004);
    const sc = Math.min(W / (w * 1.25), H / (h * 1.25)), cx = (lo0 + lo1) / 2, cy = (la0 + la1) / 2;
    const P = (la, lo) => [W / 2 + (lo - cx) * kx * sc, H / 2 - (la - cy) * sc];
    ctx.fillStyle = '#0a2a33'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#2f6f5f'; ctx.lineWidth = 1.5 * k;
    for (const l of COTE) { ctx.beginPath(); l.forEach(([la, lo], i) => { const [x, y] = P(la, lo); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); }
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = ctx.lineJoin = 'round';
    ctx.strokeStyle = opts.traces || 'rgba(94,230,214,.28)'; ctx.lineWidth = 2.2 * k;
    for (const s of g.ss) { const t = s.trace || []; ctx.beginPath(); t.forEach(([la, lo], i) => { const [x, y] = P(la, lo); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); }
    ctx.globalCompositeOperation = 'source-over';
    if (opts.zone) {
      // zone la plus parcourue : maille de 100 m, traces échantillonnées tous les 20 m
      const cell = new Map(), m = 100 / 111195;
      for (const s of g.ss) { const t = s.trace || []; for (let i = 1; i < t.length; i++) { const n = Math.max(1, Math.round(distM(t[i - 1], t[i]) / 20)); for (let j = 0; j < n; j++) { const f = j / n, la = t[i - 1][0] + f * (t[i][0] - t[i - 1][0]), lo = t[i - 1][1] + f * (t[i][1] - t[i - 1][1]), c = Math.floor(la / m) + ',' + Math.floor(lo / (m / kx)); cell.set(c, (cell.get(c) || 0) + 1); } } }
      const [c] = [...cell].sort((a, b) => b[1] - a[1])[0] || [];
      if (c) {
        const [a, b] = c.split(',').map(Number), [x, y] = P((a + 0.5) * m, (b + 0.5) * m / kx), r = Math.max(12 * k, 70 / 111195 * sc);
        ctx.setLineDash([4 * k, 4 * k]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * k; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#fff'; ctx.font = `${10 * k}px system-ui`; ctx.fillText('zone la plus parcourue', Math.min(x + r + 4 * k, W - 120 * k), y + 4 * k);
      }
    }
    if (opts.evites) { ctx.fillStyle = '#ff9f0a'; for (const [la, lo] of opts.evites) { const [x, y] = P(la, lo); if (x < 0 || y < 0 || x > W || y > H) continue; ctx.beginPath(); ctx.arc(x, y, 2.6 * k, 0, 7); ctx.fill(); } }
    if (opts.contacts) for (const c of opts.contacts) { const [x, y] = P(c.lat, c.lon); ctx.strokeStyle = ctx.fillStyle = '#ff3b30'; ctx.lineWidth = 2 * k; ctx.beginPath(); ctx.arc(x, y, 6 * k, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, 2.5 * k, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#7fb8b2'; ctx.font = `${10 * k}px system-ui`; ctx.fillText(opts.titre || '', 8 * k, 15 * k);
  }

  // ---------- écrans ----------
  const tuile = (v, u, lib, cls = '') => `<div class="anT ${cls}"><b>${v}${u ? `<small>${u}</small>` : ''}</b><span>${lib}</span></div>`;
  const vU = v => { const x = S.vit(v); return [x.n, x.u]; };
  const dU = (m, n = 0) => { const x = S.dist(m, n); return [x.n, x.u]; };
  const article = nom => { const n = nom.split(',')[0].toLowerCase(); return (/^[aeiouyéh]/.test(n) ? "l'" : 'le ') + n; };

  // équivalences de la distance totale : aller de référence selon la zone, part d'une traversée Brest – New York
  function equivalence(C) {
    const km = C.dist / 1000, x = km / C.ref[1], ny = km / BREST_NY * 100;
    const xr = x < 10 ? Math.round(x * 10) / 10 : Math.round(x); // accord sur la valeur affichée (1,96 → « 2,0 allers »)
    return { x, ny, xT: S.fr(x, x < 10 ? 1 : 0), nyT: S.fr(ny, ny < 10 ? 1 : 0), aller: xr >= 2 ? 'allers' : 'aller' };
  }
  function ecrans(C, meteo) {
    const E = [];
    const seuilT = () => { const v = S.vit(C.seuil); return v.n.replace(/,0$/, '') + ' ' + v.u; };
    // 1. volume
    {
      const [dn, du] = dU(C.dist), [ln, lu] = dU(C.loin.dist, 1), km = C.dist / 1000, x = km / C.ref[1];
      const acc = C.n >= 40 ? 'Une saison bien remplie.' : C.n >= 20 ? 'Une belle saison.' : C.n >= 8 ? 'De belles sorties.' : 'Chaque séance compte.';
      const eq = x >= 1 ? `<b>${equivalence(C).xT} ${equivalence(C).aller}</b> ${esc(C.ref[0])}` : `<b>${Math.round(x * 100)} %</b> d'un ${esc(C.ref[0])}`;
      E.push({ k: 'Sur l\'eau', h: `<p class="anTitre">${acc}</p><div class="anGeant">${C.n}<small>séance${C.n > 1 ? 's' : ''}</small></div>
        <div class="anGrille">${tuile(hm(C.duree), '', 'sur l\'eau')}${tuile(dn, du, 'parcourus')}${tuile(hm(C.moy), '', 'par séance en moyenne')}
        ${tuile(hm(C.longue.duree), '', 'la plus longue · ' + dateC(C.longue.t0), 'anLien" data-s="' + esc(C.longue.id))}
        ${tuile(ln, lu, 'la plus grande distance · ' + esc(C.loin.lieu || '') + ', ' + dateC(C.loin.t0), 'anL2 anLien" data-s="' + esc(C.loin.id))}</div>
        <div class="anT anEq"><span>C'est</span> ${eq}<span>,</span><br><span>et</span> <b>${equivalence(C).nyT} %</b> <span>d'une traversée Brest – New York.</span></div>` });
    }
    // 2. sports
    {
      const tot = C.duree || 1, a = C.sports[0], b = C.sports[1];
      const acc = !b ? `Fidèle au ${esc(nomSport(a.id).split(',')[0].toLowerCase())}.` : `${esc(article(nomSport(a.id)).replace(/^./, c => c.toUpperCase()))} en tête,<br>${esc(article(nomSport(b.id)))} en embuscade.`;
      E.push({ k: 'Tes sports', h: `<p class="anTitre">${acc}</p>
        <div class="anBarre">${C.sports.map(s => `<i style="width:${s.duree / tot * 100}%;background:${couleurSport(s.id)}"></i>`).join('')}</div>
        <div class="anLeg">${C.sports.map(s => `<div><span class="anPast" style="background:${couleurSport(s.id)}"></span><span>${esc(nomSport(s.id))}</span><span>${s.n} séance${s.n > 1 ? 's' : ''} · ${Math.round(s.duree / 36e5)} h · ${dU(s.dist)[0]} ${dU(s.dist)[1]}</span></div>`).join('')}</div>
        <div class="anNote">Part de chaque sport en heures sur l'eau.</div>
        <div class="anNote" style="margin-top:6px">Vitesses par sport : max sur 2 s (séance du record) · moyenne en déplacement</div>
        <div>${C.sports.map(sp => { const l = C.ss.filter(s => (s.sport || null) === sp.id), b = l.reduce((m, s) => C.vOk(s, 'v2s') > (m ? C.vOk(m, 'v2s') : 0) ? s : m, null);
          const o = C.deplSport.get(sp.id), vm = C.vDepl(o), pD = o && o.duree ? Math.round(o.t / o.duree * 100) : null;
          return b ? `<div class="anLigne anLien" data-s="${esc(b.id)}"><span class="anPast" style="background:${couleurSport(sp.id)}"></span><span class="g">${esc(nomSport(sp.id))}<small>record le ${dateC(b.t0)}${b.lieu ? ' · ' + esc(b.lieu) : ''}</small>${pD != null ? `<small>${pD} % du temps en déplacement · ${100 - pD} % sous ${seuilT()}</small>` : ''}</span><span class="v">${vU(C.vOk(b, 'v2s'))[0]} <small>${vU(C.vOk(b, 'v2s'))[1]} max</small>${vm ? `<small class="anMoy">${vU(vm)[0]} ${vU(vm)[1]} moy.</small>` : ''}</span></div>` : ''; }).join('')}</div>
        <div class="anNote">En déplacement : au-dessus de ${seuilT()} (seuil réglable dans Plus → Réglages généraux).</div>` });
    }
    // 3. régularité
    {
      const acc = C.serie.n >= 2 ? `${C.serie.n} semaines d'affilée<br>avec au moins une séance.` : 'Des séances au fil de l\'année.';
      let svg = ''; const n = C.nSem, par = Math.ceil(n / 2), wc = 300 / par;
      for (let i = 0; i < n; i++) { const x = (i % par) * wc, y = i < par ? 4 : 28; svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${(wc - 2.5).toFixed(1)}" height="18" rx="2" fill="${C.semaines.has(i) ? '#5ee6d6' : '#14403f'}"/>`; }
      if (C.serie.n >= 2) for (let i = C.serie.a; i <= C.serie.b; i++) { const x = (i % par) * wc, y = i < par ? 24 : 48; svg += `<rect x="${x.toFixed(1)}" y="${y}" width="${(wc - 2.5).toFixed(1)}" height="3" fill="#fff"/>`; }
      const p = C.premiere;
      E.push({ k: 'Régularité', h: `<p class="anTitre">${acc}</p><svg viewBox="0 0 300 54" class="anSvg">${svg}</svg>
        <div class="anNote">Les ${n} semaines de l'année${C.serie.n >= 2 ? ` · trait clair : la plus longue série (${C.moisSem(C.serie.a)} – ${C.moisSem(C.serie.b)})` : ''}</div>
        <div class="anGrille">${C.pause.n ? tuile(C.pause.n, 'sem.', `la plus longue pause · ${C.moisSem(C.pause.a)} – ${C.moisSem(C.pause.b)}`) : ''}
        ${tuile(C.hiver, '', 'sortie' + (C.hiver > 1 ? 's' : '') + ' d\'hiver (déc. à fév.)')}
        ${tuile(dateL(p.t0).replace(/^./, c => c.toUpperCase()), '', 'première séance de l\'année · ' + esc(nomSport(p.sport)) + (p.lieu ? ', ' + esc(p.lieu) : ''), 'anL2 anLien anPetit" data-s="' + esc(p.id))}</div>` });
    }
    // 4. records (aucun si l'année n'a que des séances manuelles)
    if (C.rec.v2s) {
      const r = C.rec.v2s, [vn, vu] = vU(C.vOk(r, 'v2s')), d = C.recPrec ? C.vOk(r, 'v2s') - C.recPrec : null;
      const ligne = (lib, s, k) => s && C.vOk(s, k) ? `<div class="anLigne anLien" data-s="${esc(s.id)}"><span class="g">${lib}<small>${esc(nomSport(s.sport))} · ${dateC(s.t0)}${s.lieu ? ' · ' + esc(s.lieu) : ''}</small></span><span class="v">${vU(C.vOk(s, k))[0]} <small>${vU(C.vOk(s, k))[1]}</small></span></div>` : '';
      const pm = C.parMois, vals = pm.filter(v => v != null), lo = Math.min(...vals) * 0.9, hi = Math.max(...vals) * 1.02;
      let pl = '', pts = ''; pm.forEach((v, m) => { if (v == null) return; const x = 12 + m * 25, y = 78 - (v - lo) / (hi - lo || 1) * 70; pl += `${x},${y.toFixed(1)} `; pts += `<circle cx="${x}" cy="${y.toFixed(1)}" r="${v === Math.max(...vals) ? 4 : 2.2}" fill="#5ee6d6"/>`; });
      E.push({ k: 'Records', h: `<div class="anGeant">${vn}<small>${vu}</small></div>
        <div class="anNote" style="margin-top:-8px">Vitesse max sur 2 s · ${esc(nomSport(r.sport))}${r.lieu ? ', ' + esc(r.lieu) : ''}, ${dateC(r.t0)}${d != null ? ` · <span class="${d >= 0 ? 'anHausse' : ''}">${d >= 0 ? '+' : '−'}${vU(Math.abs(d))[0]} vs ${C.an - 1}</span>` : ''}</div>
        <div>${ligne('100 m', C.rec.v100, 'v100')}${ligne('500 m', C.rec.v500, 'v500')}${ligne('1 mille', C.rec.v1852, 'v1852')}</div>
        <div class="anNote">Record du mois (2 s), tous sports</div>
        <svg viewBox="0 0 300 92" class="anSvg"><line x1="0" y1="80" x2="300" y2="80" stroke="#14403f"/><polyline fill="none" stroke="#5ee6d6" stroke-width="2.5" points="${pl}"/>${pts}
        <g fill="#7fb8b2" font-size="9" text-anchor="middle">${'JFMAMJJASOND'.split('').map((l, m) => `<text x="${12 + m * 25}" y="91">${l}</text>`).join('')}</g></svg>` });
    }
    // 5. sauts (masqué sans saut)
    if (C.nSauts > 0 && C.hMax && C.hMax.hMax > 0) {
      const hM = C.hMax, [dan, dau] = C.dAir < 1000 ? [Math.round(C.dAir), 'm'] : dU(C.dAir, C.dAir < 10000 ? 1 : 0);
      E.push({ k: 'En l\'air', h: `<p class="anTitre">${C.nSauts} saut${C.nSauts > 1 ? 's' : ''},<br>${ms2(C.tAir)} hors de l'eau au total.</p>
        <svg viewBox="0 0 300 110" class="anSvg"><line x1="0" y1="100" x2="300" y2="100" stroke="#14403f"/><path d="M20,100 Q150,-20 280,100" fill="none" stroke="#5ee6d6" stroke-width="2.5" stroke-dasharray="5 5"/>
        <line x1="150" y1="40" x2="150" y2="100" stroke="#7fb8b2" stroke-dasharray="2 3"/><text x="158" y="72" fill="#d6f3f1" font-size="15" font-weight="700">${S.fr(hM.hMax, 1)} m</text>
        <text x="150" y="96" fill="#7fb8b2" font-size="10" text-anchor="middle">plus haut saut · ${esc(nomSport(hM.sport))}, ${dateC(hM.t0)}</text></svg>
        <div class="anGrille">${tuile(dan, dau, 'parcourus en l\'air, cumulés sur tous les sauts')}${tuile(ms2(C.tAir), '', 'de temps en l\'air, cumulé sur tous les sauts')}
        ${C.sautLong ? tuile(Math.round(C.sautLong.d), 'm', 'saut le plus long · ' + dateC(C.sautLong.t), 'anLien" data-s="' + esc(C.sautLong.s.id)) : ''}
        ${tuile(C.plusSautee.nSauts, '', 'sauts dans la séance du ' + dateC(C.plusSautee.t0), 'anLien" data-s="' + esc(C.plusSautee.id))}</div>` });
    }
    // 5 bis. jibes et tacks : un écran par sport à vent, à partir de 10 manœuvres dans l'année
    for (const m of C.man || []) {
      const T = m.jibe.n >= m.tack.n ? m.jibe : m.tack, jib = T === m.jibe, U = jib ? m.tack : m.jibe, mot = jib ? 'jibe' : 'tack', autre = jib ? 'tacks' : 'jibes', [sn, su] = vU(m.seuil);
      const b = m.best && m.best.T;
      E.push({ k: (jib ? 'Tes jibes' : 'Tes tacks') + ' · ' + esc(nomSport(m.sport)), h: `<p class="anTitre">Réussis sur l'année :</p><div class="anGeant">${T.ok}<small>sur ${T.n} ${mot}s, soit ${Math.round(100 * T.ok / T.n)} %</small></div>
        <div class="anNote">Réussite par mois (%)</div>
        <svg viewBox="0 0 300 112" class="anSvg"><line x1="0" y1="96" x2="300" y2="96" stroke="#14403f"/>${T.mois.map((x, i) => { if (!x.n) return ''; const p = Math.round(100 * x.ok / x.n), h = Math.max(2, p * .8); return `<rect x="${3 + i * 25}" y="${(96 - h).toFixed(1)}" width="18" height="${h.toFixed(1)}" rx="3" fill="#5ee6d6"/><text x="${12 + i * 25}" y="${(92 - h).toFixed(1)}" fill="#d6f3f1" font-size="9" text-anchor="middle">${p}</text>`; }).join('')}
        <g fill="#7fb8b2" font-size="9" text-anchor="middle">${'JFMAMJJASOND'.split('').map((l, i) => `<text x="${12 + i * 25}" y="109">${l}</text>`).join('')}</g></svg>
        <div class="anGrille">${T.ok ? tuile(vU(T.garde)[0], vU(T.garde)[1], 'gardés en moyenne') : ''}${tuile(T.ench || 0, '', 'dont enchaînés')}${T.serie > 1 ? tuile(T.serie, '', 'enchaînés d\'affilée, record') : ''}
        ${U.n ? tuile(U.ok + ' / ' + U.n, '', autre + ' réussis') : ''}
        ${b ? tuile(b.ok + ' / ' + b.n, '', 'meilleure séance · ' + dateC(b.s.t0), 'anLien" data-s="' + esc(b.s.id)) : ''}</div>
        <div class="anNote">Réussi : la vitesse ne descend jamais sous ${sn.replace(/,0$/, '')} ${su} pendant le virage et 8 s après ; enchaîné : jusqu'au bord suivant (seuil réglable par sport dans Plus → Réglages généraux${m.propres ? ` ; ${m.propres > 1 ? m.propres + ' séances ont leur' : 'une séance a son'} propre seuil` : ''}). Les chutes en ligne droite ne comptent pas.</div>` });
    }
    // 6. lieux
    {
      const f = C.lieux[0], part = f.duree / (C.duree || 1);
      const acc = part >= 0.5 ? `${esc(f.nom)},<br>ton jardin.` : C.nLieux >= 3 ? `${C.nLieux} spots,<br>l'esprit nomade.` : `${esc(f.nom)} en tête.`;
      E.push({ k: 'Tes spots', carte: 'traces', h: `<p class="anTitre">${acc}</p>
        <div class="anCarte"><canvas></canvas>${C.groupes.length > 1 ? `<div class="anChips">${C.groupes.map((g, i) => `<button data-g="${i}" class="${i ? '' : 'on'}">${esc(g.nom.split(', ')[0])}</button>`).join('')}</div>` : ''}</div>
        <div>${C.lieux.slice(0, 3).map((l, i) => `<div class="anLigne"><span class="anPast" style="background:${i ? '#1f5a57' : '#5ee6d6'}"></span><span class="g">${esc(l.nom)}<small>${l.n} séance${l.n > 1 ? 's' : ''} · ${Math.round(l.duree / 36e5)} h</small></span><span class="v">${Math.round(l.duree / (C.duree || 1) * 100)} %</span></div>`).join('')}</div>
        <div class="anNote">${C.nLieux} spot${C.nLieux > 1 ? 's' : ''} différent${C.nLieux > 1 ? 's' : ''} cette année${C.lointain ? ` · le plus loin : ${esc(C.lointain.nom)}, ${Math.round(C.lointain.d / 1000)} km` : ''}.</div>` });
    }
    // 7. sécurité
    {
      const nE = C.evites.length, nC = C.contacts.length;
      E.push({ k: 'Le radar veillait', carte: 'securite', h: `<div class="anGeant">${nE}<small>caillou${nE > 1 ? 'x' : ''} évité${nE > 1 ? 's' : ''}</small></div>
        <div class="anNote" style="margin-top:-8px">Roches signalées par une pré-alerte ou une alerte, sans passage dessus (une fois par séance).</div>
        <div class="anCarte"><canvas></canvas>${C.groupes.length > 1 ? `<div class="anChips">${C.groupes.map((g, i) => `<button data-g="${i}" class="${i ? '' : 'on'}">${esc(g.nom.split(', ')[0])}</button>`).join('')}</div>` : ''}</div>
        ${nC ? `<div class="anGeant anNbC">${nC}<small>contact${nC > 1 ? 's' : ''} possible${nC > 1 ? 's' : ''}</small></div>` + C.contacts.map(c => `<div class="anT anContact anLien" data-s="${esc(c.s.id)}" data-t="${c.t}"><b style="font-size:15px">Contact possible</b>
          <span>${esc(c.s.lieu || nomSport(c.s.sport))}, ${dateC(c.t)} ${new Date(c.t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${vU(c.v0)[0]} → ${vU(c.v1)[0]} ${vU(c.v0)[1]} en ${Math.round(c.dt / 1000)} s, roche sous ${S.fr(Math.max(0, c.eau), 1)} m d'eau à moins de 10 m. <span class="anBadge">estimé</span></span></div>`).join('')
          : '<div class="anT"><b style="font-size:17px">Aucun contact repéré</b><span>Pas de fort ralentissement près d\'une roche cette année.</span></div>'}` });
    }
    // 8. météo (masquée sans données)
    if (meteo && meteo.size) {
      const l = C.ss.map(s => ({ s, m: meteo.get(s.id) })).filter(x => x.m), sans = C.ss.length - l.length;
      const froid = l.reduce((a, x) => !a || x.m.temp < a.m.temp ? x : a, null), vent = l.reduce((a, x) => !a || x.m.vent > a.m.vent ? x : a, null);
      const nd = v => v * 1.94384, acc = froid.m.temp <= 8 && nd(vent.m.vent) >= 20 ? 'Ni le froid<br>ni le vent ne t\'arrêtent.' : froid.m.temp <= 8 ? 'Même pas froid.' : nd(vent.m.vent) >= 20 ? 'Le vent ne te fait pas peur.' : 'Des conditions pour tous les goûts.';
      const { n: wn, u: wu } = S.vit(vent.m.vent, 0);
      E.push({ k: 'Les conditions', h: `<p class="anTitre">${acc}</p>
        <div class="anT anGrand anLien" data-s="${esc(froid.s.id)}"><span>La plus froide</span><b style="color:#8fd3ff">${S.fr(froid.m.temp, 0)} °C</b><span>${esc(nomSport(froid.s.sport))}${froid.s.lieu ? ' · ' + esc(froid.s.lieu) : ''} · ${dateL(froid.s.t0)}</span></div>
        <div class="anT anGrand anLien" data-s="${esc(vent.s.id)}"><span>La plus ventée</span><b>${wn}<small>${wu} de vent moyen</small></b><span>${esc(nomSport(vent.s.sport))}${vent.s.lieu ? ' · ' + esc(vent.s.lieu) : ''} · ${dateL(vent.s.t0)}${vent.m.raf ? ' · rafales ' + S.vit(vent.m.raf, 0).n + ' ' + wu : ''}</span></div>
        <div class="anNote">Valeurs estimées par un modèle météo (Open-Meteo, AROME) à l'heure et au lieu de chaque séance${vent.m.source === 'saisi' ? ' ; vent de la plus ventée : relevé saisi' : ''}. Le vent est souvent sous-estimé au bord de la côte.${sans ? ` Météo pas encore reçue pour ${sans} séance${sans > 1 ? 's' : ''}.` : ''}</div>`,
        froid: froid.m.temp });
    }
    // 9. carte postale
    E.push({ k: 'À partager', postale: true, h: `<canvas class="anPostale"></canvas>
      <button class="prim anPartager">Partager l'image</button><button class="anRevoir">Revoir depuis le début</button>` });
    return E;
  }

  // carte postale (1080 × 1350)
  async function postale(cv, C, froid) {
    const W = 1080, H = 1350; cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, W * 0.6, H);
    gr.addColorStop(0, '#0f4744'); gr.addColorStop(0.55, '#0a1f27'); gr.addColorStop(1, '#071318');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#d6f3f1'; g.font = '700 72px system-ui'; g.fillText(C.an + ' sur l\'eau', 70, 130);
    g.fillStyle = '#7fb8b2'; g.font = '32px system-ui'; g.fillText('Radar roches', 70, 185);
    // QR code du site (présentation et téléchargement de l'appli), en haut à droite
    const qr = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'qr_site.png'; });
    if (qr) { g.save(); g.imageSmoothingQuality = 'high'; g.beginPath(); g.roundRect(846, 40, 164, 164, 12); g.clip(); g.drawImage(qr, 846, 40, 164, 164); /* 41 modules × 4 px */ g.restore(); }
    // traces du spot favori
    const tmp = document.createElement('canvas'); await dessinerCarte(tmp, C.groupes[0] || { ss: C.ss }, { W: 940, H: 420, traces: 'rgba(94,230,214,.35)' });
    g.save(); g.beginPath(); g.roundRect(70, 230, 940, 420, 30); g.clip(); g.drawImage(tmp, 70, 230); g.restore();
    const [dn, du] = dU(C.dist);
    [[C.n, 'séances'], [Math.round(C.duree / 36e5) + ' h', 'sur l\'eau'], [dn, du]].forEach(([v, l], i) => {
      g.fillStyle = '#d6f3f1'; g.font = '800 96px system-ui'; g.fillText(String(v), 70 + i * 330, 790);
      g.fillStyle = '#7fb8b2'; g.font = '32px system-ui'; g.fillText(l, 74 + i * 330, 840);
    });
    // équivalence de la distance (comme le premier écran), réduite pour tenir sur la largeur
    const q = equivalence(C), eqT = (q.x >= 1 ? `≈ ${q.xT} ${q.aller} ${C.ref[0]}` : `≈ ${Math.round(q.x * 100)} % d'un ${C.ref[0]}`) + ` · ${q.nyT} % de Brest – New York`;
    let fs = 32; do { g.font = `${fs}px system-ui`; fs -= 1; } while (g.measureText(eqT).width > 940 && fs > 18);
    g.fillStyle = '#9ff3e9'; g.fillText(eqT, 70, 895);
    g.strokeStyle = '#14403f'; g.lineWidth = 3; g.beginPath(); g.moveTo(70, 930); g.lineTo(1010, 930); g.stroke();
    const items = [['Sport n° 1', nomSport(C.sports[0].id)], ['Spot favori', C.lieux[0].nom], ['Vitesse max', C.rec.v2s ? vU(C.vOk(C.rec.v2s, 'v2s')).join(' ') : '–'],
      ['Vitesse moy. en déplacement', C.vDepl(C.depl) ? vU(C.vDepl(C.depl)).join(' ') : '–'],
      ['Plus haut saut', C.hMax && C.hMax.hMax > 0 ? S.fr(C.hMax.hMax, 1) + ' m' : '–'], ['Cailloux évités / contacts', C.evites.length + ' / ' + C.contacts.length], ['Séance la plus froide', froid != null ? S.fr(froid, 0) + ' °C' : '–']];
    items.forEach(([l, v], i) => {
      const x = 70 + (i % 2) * 480, y = 985 + Math.floor(i / 2) * 92; // 7 cases sur 4 rangées
      g.fillStyle = '#7fb8b2'; g.font = '28px system-ui'; g.fillText(l, x, y);
      g.fillStyle = '#d6f3f1'; g.font = '700 40px system-ui'; g.fillText(String(v).slice(0, 22), x, y + 46);
    });
  }

  // ---------- affichage ----------
  let ov = null;
  async function ouvrir(toutes, an, ouvrirSeance) {
    fermer();
    ov = $c('div', 'anOv'); ov.innerHTML = '<div class="anProg"></div><div class="anTop"><span>Ton année ' + an + '</span><button class="anFerme" aria-label="Fermer">×</button></div><div class="anCorps"><div class="anAttente">Préparation du récap…</div></div><div class="anPied"><span>Radar roches</span><span class="anNum"></span></div>';
    document.body.append(ov); document.body.classList.add('anOuvert');
    ov.querySelector('.anFerme').onclick = fermer;
    const att = ov.querySelector('.anAttente');
    try {
      const ss = delAnnee(toutes, an);
      const montrerEtat = e => { att.innerHTML = 'Préparation du récap : ' + etatTexte(e) + barre(e); };
      let tq = null; if (prep) { montrerEtat(etat); tq = setInterval(() => etat.total && montrerEtat(etat), 700); }
      const t1 = Date.now();
      try { await bilansDe(ss, (f, n) => montrerEtat({ fait: f, total: n, t0: t1 })); } finally { clearInterval(tq); }
      let meteo = null;
      // météo : celle déjà gardée, complétée pendant 10 s au plus (la suite continue en tâche de fond)
      try {
        att.textContent = 'Météo des séances…';
        const B = await moteur(), l = ss.map(pourMeteo);
        meteo = await Promise.race([B.meteo(l), new Promise(ok => setTimeout(() => ok(null), 10000))]) || await B.meteoLue(l);
      } catch {}
      const C = await chiffres(toutes, an);
      if (C) { att.textContent = 'Jibes et tacks…'; try { C.man = await manoeuvresAn(C.ss, (f, n) => { att.innerHTML = 'Jibes et tacks : ' + f + ' / ' + n + ' séances'; }); } catch (e) { console.warn('manœuvres', e); } }
      if (!ov) return;
      if (!C) { att.textContent = 'Aucune séance cette année.'; return; }
      montrer(C, ecrans(C, meteo), ouvrirSeance);
    } catch (e) { att.textContent = 'Récap impossible : ' + e.message; }
  }
  function fermer() { if (ov) { ov.remove(); ov = null; document.body.classList.remove('anOuvert'); } }
  function montrer(C, E, ouvrirSeance) {
    // toucher une séance : confirmation avant d'ouvrir le rejeu (qui ferme le récap), pour ne pas en sortir par mégarde
    const demander = (id, t) => {
      const s = C.ss.find(x => x.id === id), d = $c('div', 'anConf');
      d.innerHTML = `<div class="anConfB"><b>Ouvrir cette séance dans le rejeu ?</b>${s ? `<span>${esc(nomSport(s.sport))} · ${dateL(s.t0)}${s.lieu ? ' · ' + esc(s.lieu) : ''}</span>` : ''}
        <span class="anNote">Le récap se fermera.</span><button class="prim">Ouvrir dans le rejeu</button><button>Rester dans le récap</button></div>`;
      const [oui, non] = d.querySelectorAll('button');
      oui.onclick = ev => { ev.stopPropagation(); ouvrirSeance(id, t); };
      non.onclick = ev => { ev.stopPropagation(); d.remove(); };
      d.onclick = ev => { ev.stopPropagation(); if (ev.target === d) d.remove(); };
      ov.append(d); oui.focus();
    };
    let i = 0, froid = null; for (const e of E) if (e.froid != null) froid = e.froid;
    const prog = ov.querySelector('.anProg'), corps = ov.querySelector('.anCorps'), num = ov.querySelector('.anNum');
    prog.innerHTML = E.map(() => '<i></i>').join('');
    const aller = async j => {
      i = Math.max(0, Math.min(E.length - 1, j)); const e = E[i];
      [...prog.children].forEach((b, k) => b.classList.toggle('f', k <= i));
      num.textContent = (i + 1) + ' / ' + E.length;
      corps.innerHTML = `<div class="anKicker">${e.k}</div>` + e.h; corps.scrollTop = 0;
      corps.querySelectorAll('.anLien').forEach(el => el.onclick = ev => { ev.stopPropagation(); if (el.dataset.s) demander(el.dataset.s, el.dataset.t ? +el.dataset.t : null); });
      if (e.carte) {
        const cv = corps.querySelector('.anCarte canvas');
        const dess = gi => dessinerCarte(cv, C.groupes[gi], e.carte === 'traces' ? { zone: true, titre: 'toutes les traces de l\'année' }
          : { traces: 'rgba(94,230,214,.16)', evites: C.evites, contacts: C.contacts, titre: '● cailloux évités · ◎ contact possible' });
        corps.querySelectorAll('.anChips button').forEach(b => b.onclick = ev => { ev.stopPropagation(); corps.querySelectorAll('.anChips button').forEach(x => x.classList.toggle('on', x === b)); dess(+b.dataset.g); });
        if (C.groupes.length) dess(0);
      }
      if (e.postale) {
        const cv = corps.querySelector('.anPostale'); await postale(cv, C, froid);
        corps.querySelector('.anRevoir').onclick = ev => { ev.stopPropagation(); aller(0); };
        // Image préparée dès l'affichage, en JPEG (7 fois plus léger que le PNG), à partir d'une copie du canvas : sur
        // téléphone (Pixel, 15/12/2026), toBlob du canvas affiché prend 3 à 4 s, celui d'une copie 0,2 s.
        const image = new Promise((ok, ko) => {
          const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0);
          c.toBlob(b => b ? ok(b) : ko(new Error('image vide')), 'image/jpeg', 0.92);
        });
        image.catch(() => {});
        const bp = corps.querySelector('.anPartager');
        bp.onclick = async ev => {
          ev.stopPropagation(); if (bp.disabled) return;
          const txt = bp.textContent; bp.disabled = true; bp.textContent = 'Préparation de l\'image…';
          try { await S.exporter('radar-roches-' + C.an + '.jpg', await (await image).arrayBuffer(), 'image/jpeg'); }
          catch (er) { alert('Partage impossible : ' + er.message); }
          finally { bp.disabled = false; bp.textContent = txt; }
        };
      }
    };
    // appui : à gauche (30 %) écran précédent, ailleurs écran suivant ; flèches du clavier
    corps.onclick = ev => { if (ev.target.closest('button, a, .anChips, .anLien')) return; const r = ov.getBoundingClientRect(); aller(ev.clientX - r.left < r.width * 0.3 ? i - 1 : i + 1); };
    ov.tabIndex = -1; ov.focus();
    ov.onkeydown = ev => { if (ev.key === 'ArrowRight') aller(i + 1); else if (ev.key === 'ArrowLeft') aller(i - 1); else if (ev.key === 'Escape') { const c = ov.querySelector('.anConf'); if (c) c.remove(); else fermer(); } };
    aller(0);
  }

  // ---------- bannière de l'onglet Récap ----------
  // En décembre et janvier : bannière de l'année (en janvier, celle qui vient de finir) ; sinon un lien discret.
  // Années précédentes : liens.
  function banniere(el, toutes, ouvrirSeance) {
    if (!el) return;
    const ans = annees(toutes); if (!ans.length) { el.innerHTML = ''; return; }
    const now = new Date(), m = now.getMonth(), anV = m === 0 ? now.getFullYear() - 1 : now.getFullYear();
    const an = ans.includes(anV) ? anV : ans[0], ss = delAnnee(toutes, an), autres = ans.filter(a => a !== an);
    const enCours = erreur && !etat.total ? `<div class="anEtat">Préparation interrompue : ${erreur}. Ouvrir le récap relance le calcul.</div>` : etat.total ? `<div class="anEtat">Préparation du récap : ${etatTexte(etat)}${barre(etat)}${Calcul ? 'Écran éteint ou dans une autre appli, le calcul continue et une notification prévient quand c\'est prêt. Changer de page dans Radar roches l\'interrompt (il reprend où il en était).' : ''}</div>` : '';
    const h = Math.round(ss.reduce((a, s) => a + s.duree, 0) / 36e5);
    el.innerHTML = (m === 11 || m === 0)
      ? `<div class="anBan"><div class="anKicker">Récap de l'année</div><h3>Ton année ${an}</h3><p>${ss.length} séance${ss.length > 1 ? 's' : ''}, ${h} h sur l'eau. Records, sauts, spots, cailloux évités…</p><button class="prim" data-an="${an}">Voir le récap ▸</button>${enCours}</div>`
      : `<button class="anLienAn" data-an="${an}">Ton année ${an} ▸</button>${enCours}`;
    if (autres.length) el.innerHTML += `<div class="anAutres">Années précédentes : ${autres.map(a => `<button class="anLienAn" data-an="${a}">${a} ▸</button>`).join(' ')}</div>`;
    el.querySelectorAll('[data-an]').forEach(b => b.onclick = () => ouvrir(toutes, +b.dataset.an, ouvrirSeance));
  }

  // styles
  const st = document.createElement('style');
  st.textContent = `
  .anBan { border-radius: 16px; padding: 16px; background: linear-gradient(135deg, #12524f, #0b2a33 70%); border: 1px solid var(--ln2); margin-bottom: 12px; }
  .anBan h3 { margin: 4px 0 2px; font-size: 22px; } .anBan p { margin: 0 0 12px; color: #a8d9d3; font-size: 13px; } .anBan button { width: 100%; }
  .anBan .anKicker { color: #9ff3e9; }
  .anLienAn { background: none; border: 0; color: var(--ac); padding: 4px 0; font-size: 14px; }
  .anAutres { color: var(--mu); font-size: 13px; margin: -4px 0 10px; } .anAutres .anLienAn { font-size: 13px; }
  .anEtat { color: var(--mu); font-size: 12px; margin-top: 8px; }
  .anBarre { height: 6px; border-radius: 3px; background: #1c3b3d; margin: 6px 0; overflow: hidden; }
  .anBarre i { display: block; height: 100%; background: var(--ac); border-radius: 3px; transition: width .6s; }
  .anAttente .anBarre { margin-top: 12px; }
  body.anOuvert { overflow: hidden; }
  .anOv { position: fixed; inset: 0; z-index: 3000; display: flex; flex-direction: column; color: var(--tx); outline: none;
    background: radial-gradient(120% 70% at 80% 0%, #0f3a3a 0%, var(--bg) 60%); padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom); }
  .anOv > * { width: 100%; max-width: 520px; margin-left: auto; margin-right: auto; }
  .anProg { display: flex; gap: 4px; padding: 14px 16px 0; } .anProg i { flex: 1; height: 3px; border-radius: 2px; background: #1c3b3d; } .anProg i.f { background: var(--ac); }
  .anTop { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px 0 16px; font-size: 12px; color: var(--mu); letter-spacing: .06em; text-transform: uppercase; }
  .anFerme { background: none; border: 0; color: var(--tx); font-size: 26px; padding: 4px 10px; }
  .anCorps { flex: 1; overflow-y: auto; padding: 12px 20px 10px; display: flex; flex-direction: column; gap: 14px; cursor: pointer; user-select: none; }
  .anAttente { color: var(--mu); margin-top: 40px; text-align: center; }
  .anKicker { font-size: 12px; text-transform: uppercase; letter-spacing: .09em; color: var(--ac); font-weight: 600; }
  .anTitre { font-size: 26px; font-weight: 750; line-height: 1.15; margin: 0; }
  .anGeant { font-size: 64px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -.02em; }
  .anGeant small { font-size: 20px; font-weight: 600; color: var(--mu); margin-left: 6px; letter-spacing: 0; }
  .anGrille { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .anT { background: rgba(11,32,36,.85); border: 1px solid var(--ln); border-radius: 14px; padding: 10px 12px; }
  .anT b { display: block; font-size: 22px; font-weight: 750; font-variant-numeric: tabular-nums; line-height: 1.15; }
  .anT b small { font-size: 13px; color: var(--mu); font-weight: 500; margin-left: 3px; }
  .anT span { font-size: 12px; color: var(--mu); } .anT.anL2 { grid-column: span 2; } .anT.anPetit b { font-size: 18px; }
  .anT.anGrand { padding: 14px; } .anT.anGrand b { font-size: 40px; }
  .anEq { background: rgba(94,230,214,.10); border-color: var(--ln2); } .anEq b { display: inline; font-size: 18px; }
  .anLien { cursor: pointer; }
  .anNote { font-size: 12px; color: var(--mu); }
  .anBarre { height: 14px; border-radius: 7px; display: flex; overflow: hidden; }
  .anLeg { display: flex; flex-direction: column; gap: 6px; font-size: 13px; }
  .anLeg div { display: flex; align-items: center; gap: 8px; } .anLeg div span:last-child { margin-left: auto; color: var(--mu); font-variant-numeric: tabular-nums; text-align: right; }
  .anPast { width: 10px; height: 10px; border-radius: 50%; display: inline-block; flex: none; }
  .anLigne { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--ln); }
  .anLigne:last-child { border-bottom: 0; } .anLigne .g { flex: 1; } .anLigne small { display: block; color: var(--mu); font-size: 11px; }
  .anLigne .v { font-weight: 700; font-variant-numeric: tabular-nums; font-size: 17px; } .anLigne .v small { display: inline; font-size: 11px; font-weight: 500; }
  .anHausse { color: var(--ok); font-weight: 600; }
  .anBadge { display: inline-block; font-size: 11px; border: 1px solid var(--ln2); color: var(--mu); border-radius: 10px; padding: 1px 7px; }
  .anSvg { width: 100%; height: auto; display: block; }
  .anCarte canvas { width: 100%; height: 200px; border-radius: 14px; display: block; }
  .anChips { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
  .anChips button { font-size: 12px; padding: 4px 10px; border-radius: 20px; } .anChips button.on { color: var(--ac); border-color: var(--ac); }
  .anContact { border-color: #5a2a26; } .anContact b { color: #ff6b60; }
  .anLigne .v .anMoy { display: block; font-size: 13px; color: #7fb8b2; font-weight: 600; text-align: right; }
  .anLigne .g small + small { margin-top: 1px; }
  .anConf { position: absolute; inset: 0; z-index: 10; background: rgba(2, 10, 13, .6); display: flex; align-items: flex-end; justify-content: center; }
  .anConfB { width: 100%; max-width: 520px; background: #0d2a2e; border: 1px solid var(--ln2); border-radius: 18px 18px 0 0; padding: 18px 18px calc(18px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 8px; }
  .anConfB b { font-size: 17px; } .anConfB span { color: #a8d9d3; font-size: 14px; } .anConfB .anNote { margin: 0 0 6px; } .anConfB button { width: 100%; }
  .anNbC { font-size: 44px; color: #ff6b60; margin: 14px 0 8px; } .anNbC small { color: #ff9a92; }
  .anPostale { width: 100%; height: auto; border-radius: 18px; border: 1px solid var(--ln2); }
  .anCorps > button { width: 100%; justify-content: center; }
  .anPied { display: flex; justify-content: space-between; padding: 8px 20px 14px; font-size: 11px; color: #4f7f7a; }`;
  document.head.append(st);

  return { banniere, ouvrir, fermer, preparerFond, chiffres, moteur, bilans };
})();
