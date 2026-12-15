// Noyau commun au radar et au lecteur de traces : marée, relevé Litto3D, détection des dangers, sons, dessin du radar.
'use strict';

// =====================================================================
// Appli Android (Capacitor) : mêmes pages, fonctions natives quand elles existent
// =====================================================================
// GPS en arrière-plan (service permanent, écran éteint), notifications locales (relayées à la montre), synthèse vocale.
// registerPlugin vient de capacitor.js (bibliothèque Capacitor), que l'appli charge avant ce fichier.
const APPLI = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
  && typeof window.Capacitor.registerPlugin === 'function');
if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && !APPLI)
  setTimeout(() => { throw new Error('Appli : bibliothèque Capacitor absente (capacitor.js), fonctions natives désactivées'); });
const Natif = APPLI ? {
  geo: window.Capacitor.registerPlugin('BackgroundGeolocation'),
  notifs: window.Capacitor.registerPlugin('LocalNotifications'),
  voix: window.Capacitor.registerPlugin('TextToSpeech'),
  veille: window.Capacitor.registerPlugin('Veille'), // processeur gardé éveillé pendant la navigation (plugin de l'appli)
  son: window.Capacitor.registerPlugin('Son'),         // sons et voix joués par Android, canal alarme ou média (plugin de l'appli)
  journal: window.Capacitor.registerPlugin('Journal'), // journal de session, état de l'appareil (plugin de l'appli)
  saut: window.Capacitor.registerPlugin('Saut'),
  tuiles: window.Capacitor.registerPlugin('Tuiles'),   // tuiles du relevé décodées par Android (plugin de l'appli)       // détection des sauts, version d'essai (plugin de l'appli)
} : null;

// =====================================================================
// Zones et marée
// =====================================================================
// donnees/zones.json (généré par outils/zones.py) décrit chaque zone : dossier des données Litto3D, zéro hydro de
// référence des tuiles (zh_ref, m IGN69), marégraphes de prédiction (d'ouest en est, références RAM nm / pmve / bmve,
// identifiant REFMAR ; le premier sert au recalage en direct), retard (s) du second sur le premier, et ports
// (références RAM, zéro hydro IGN69, poids w du second marégraphe selon la longitude).
// La marée d'un port = marée normalisée des marégraphes (mélangée selon w, chaque courbe décalée vers l'heure du port)
// × marnage du port ; les niveaux sont ensuite ramenés au zéro hydro de référence et interpolés selon la longitude.
// La zone active suit la position (activerZone(zonePour(lat, lon))).
let ZONES = [];
let zone = null;          // zone active
let PORTS = [];           // ports de la zone active
let MALO = null;          // port central de la zone active (position par défaut, affichages)
let jauges = [];          // prédictions des marégraphes de la zone : [{ t0 (ms), step (ms), h: Int16Array (cm), info }]
let tide = null;          // prédiction du premier marégraphe (recalage en direct)
let surge = 0;            // effet météo (m), ajouté partout
let recal = null;         // { port, pts: [{te, dt, dh}] } recalage annuaire

const marnage = o => o.pmve - o.bmve;
// Hauteur prédite au marégraphe g de la zone active (m, zéro hydro du marégraphe)
function hJauge(g, t) {
  const T = jauges[g], x = (t - T.t0) / T.step, i = Math.floor(x);
  if (i < 0 || i + 1 >= T.h.length) return NaN;
  return (T.h[i] + (x - i) * (T.h[i + 1] - T.h[i])) / 100;
}
function hMaloModel(t) { return hJauge(0, t); } // premier marégraphe (nom historique)
// Marée normalisée (0 = niveau moyen, ±0,5 = demi-marnage de vives-eaux) pour un poids w ; hFn(g, t) remplace la prédiction
function normale(w, t, hFn = hJauge) {
  const J = zone.jauges, n0 = (hFn(0, t + w * zone.retard * 1000) - J[0].nm) / marnage(J[0]);
  if (J.length < 2 || w <= 0) return n0;
  return (1 - w) * n0 + w * (hFn(1, t - (1 - w) * zone.retard * 1000) - J[1].nm) / marnage(J[1]);
}
// Hauteur au port P (zéro hydro local) ; P.dt (s, facultatif) : retard de la marée du port sur le marégraphe de la zone
// (négatif = en avance), étalonné sur les horaires du Shom (outils/etalonner_ports.py)
function hauteurPort(P, t, hFn) { return P.nm + normale(P.w, t - (P.dt || 0) * 1000, hFn) * marnage(P); }
function corrAt(t) { // décalage horaire et correction de hauteur interpolés entre les extrêmes saisis
  const p = recal.pts;
  if (t <= p[0].te) return p[0];
  if (t >= p[p.length - 1].te) return p[p.length - 1];
  for (let i = 0; i < p.length - 1; i++) if (t <= p[i + 1].te) {
    const f = (t - p[i].te) / (p[i + 1].te - p[i].te);
    return { dt: p[i].dt + f * (p[i + 1].dt - p[i].dt), dh: p[i].dh + f * (p[i + 1].dh - p[i].dh) };
  }
}
function hPortPredit(P, t) { // prédiction (sans météo) au port P, recalée sur l'annuaire si saisi (correction proportionnelle au marnage)
  const R = recal && PORTS.find(p => p.id === recal.port);
  if (!R) return hauteurPort(P, t);
  const c = corrAt(t);
  return hauteurPort(P, t - c.dt) + c.dh * marnage(P) / marnage(R);
}
// Niveau de l'eau exprimé dans le zéro hydro de référence de la zone (celui des tuiles), à la longitude lon.
// hFn(g, t) permet de remplacer la prédiction des marégraphes (ex. hauteurs mesurées pour rejouer une ancienne session).
// Zones « distance » (côtes non orientées est-ouest, ex. Iroise) : moyenne des ports pondérée par l'inverse du carré de
// la distance (lat requise) ; sinon interpolation linéaire entre ports voisins en longitude.
function niveauEau(lon, t, hFn, lat) {
  const W = P => (hFn ? hauteurPort(P, t, hFn) : hPortPredit(P, t)) + P.zh - zone.zh_ref;
  const add = hFn ? 0 : surge;
  if (zone.interp === 'distance' && isFinite(lat)) {
    const k = Math.cos(lat * Math.PI / 180);
    let s = 0, sw = 0;
    for (const P of PORTS) {
      const d2 = (P.lat - lat) ** 2 + ((P.lon - lon) * k) ** 2;
      if (d2 < 1e-8) return W(P) + add;
      s += W(P) / d2; sw += 1 / d2;
    }
    return s / sw + add;
  }
  if (lon <= PORTS[0].lon) return W(PORTS[0]) + add;
  for (let i = 0; i < PORTS.length - 1; i++) {
    const a = PORTS[i], b = PORTS[i + 1];
    if (lon <= b.lon) { const f = (lon - a.lon) / (b.lon - a.lon); return W(a) + f * (W(b) - W(a)) + add; }
  }
  return W(PORTS[PORTS.length - 1]) + add;
}
// Extrême du modèle (PM = max, BM = min) le plus proche de t, cherché à ±3 h, pas 1 min
function extremeModele(P, t, type) {
  let best = null;
  for (let s = -180; s <= 180; s++) {
    const tt = t + s * 60000, h = hauteurPort(P, tt);
    if (!best || (type === 'PM' ? h > best.h : h < best.h)) best = { t: tt, h };
  }
  return best;
}
// Mesures du marégraphe g de la zone active (REFMAR, Shom) entre deux dates (ms) : [{t, h}] ; tranches de 31 jours max
async function lireMaregraphe(debut, fin, pasMin = 10, g = 0) {
  const iso = d => new Date(d).toISOString().slice(0, 19) + 'Z';
  const out = [];
  for (let a = debut; a < fin; a += 30 * 86400e3) {
    const b = Math.min(fin, a + 30 * 86400e3);
    const r = await fetch(`https://services.data.shom.fr/maregraphie/observation/json/${zone.jauges[g].refmar}?sources=1&dtStart=${iso(a)}&dtEnd=${iso(b)}&interval=${pasMin}`,
      { signal: AbortSignal.timeout(10000) }); // sans réseau : abandon au bout de 10 s
    for (const m of (await r.json()).data) if (m.value != null) out.push({ t: Date.parse(m.timestamp.replace(/\//g, '-').replace(' ', 'T') + 'Z'), h: m.value });
  }
  return out;
}

// =====================================================================
// Données Litto3D (tuiles z16 : R = cote, G = relief) et marées, par zone
// =====================================================================
let meta = null;
const tiles = new Map(); // 'x/y' -> Uint8ClampedArray | null | Promise (zone active)
// chargementEnAttente : fichiers pas encore reçus (affichés par le diagnostic si le chargement traîne)
const chargementEnAttente = new Set();
// Site publié : relief des zones à télécharger (appli), ou à lire en ligne quand une zone n'est pas téléchargée
const SITE = 'https://ymca-dev-wow.github.io/radar-roches/';
async function chargerDonnees() {
  const lire = (f, type) => {
    chargementEnAttente.add(f);
    return fetch(f).then(r => { if (!r.ok) throw new Error(f + ' : HTTP ' + r.status); return r[type](); }).finally(() => chargementEnAttente.delete(f));
  };
  const zs = await lire('donnees/zones.json', 'json');
  await Promise.all(zs.map(async z => {
    const [m, ...tables] = await Promise.all([lire(z.dossier + '/meta.json', 'json'),
      ...z.jauges.flatMap(j => [lire(`${z.dossier}/maree/${j.fichier}.json`, 'json'), lire(`${z.dossier}/maree/${j.fichier}.bin`, 'arrayBuffer')])]);
    z.meta = m; m.set = new Set(m.tuiles.map(t => t[0] + '/' + t[1]));
    z.tables = z.jauges.map((j, g) => {
      const tj = tables[2 * g];
      return { t0: Date.parse(tj.debut_utc), step: tj.pas_min * 60000, h: new Int16Array(tables[2 * g + 1]), info: tj };
    });
  }));
  ZONES = zs; // publiées une fois entièrement chargées
  let z0 = null;
  try { z0 = ZONES.find(z => z.id === localStorage.getItem('radar.zone')); } catch {}
  activerZone(z0 || ZONES[0]);
}
// Zone contenant la position (bornes des données, marge de 3 km), sinon la plus proche
// Zone de la position : celle dont le relief (tuiles de meta.tuiles) est le plus proche, à 6 tuiles près (≈ 2,5 km) ;
// à défaut, la plus proche par son rectangle. Les rectangles se chevauchent (Le Conquet, Camaret, l'Aber Wrac'h…) :
// seul le relief dit quelle zone couvre vraiment le point.
function tuilesZone(z) {
  if (!z._t16 && z.meta && z.meta.tuiles) z._t16 = new Set(z.meta.tuiles.map(t => t[0] + '/' + t[1]));
  return z._t16;
}
function zonePour(lat, lon) {
  const n = 2 ** 16, r = lat * Math.PI / 180;
  const tx = Math.floor((lon + 180) / 360 * n), ty = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  let best = null, bd = Infinity;
  for (const z of ZONES) {
    const T = tuilesZone(z);
    if (!T) continue;
    for (let k = 0; k <= 6 && k < bd; k++) {   // anneaux de tuiles de plus en plus grands autour de la position
      let trouve = false;
      for (let dx = -k; dx <= k && !trouve; dx++) for (let dy = -k; dy <= k; dy++)
        if ((Math.abs(dx) === k || Math.abs(dy) === k) && T.has((tx + dx) + '/' + (ty + dy))) { trouve = true; break; }
      if (trouve) { bd = k; best = z; break; }
    }
  }
  if (best) return best;
  bd = Infinity;
  for (const z of ZONES) {
    const [la0, lo0, la1, lo1] = z.bornes;
    const dla = Math.max(0, la0 - lat, lat - la1) * 111, dlo = Math.max(0, lo0 - lon, lon - lo1) * 111 * Math.cos(lat * Math.PI / 180);
    const d = Math.hypot(dla, dlo);
    if (d < bd) { bd = d; best = z; }
  }
  return best;
}
// Change de zone active (renvoie vrai si elle a changé) ; les pages écoutent l'évènement « zone »
function activerZone(z) {
  if (!z || z === zone || !z.tables || !z.meta) return false; // zone pas encore chargée (position GPS arrivée avant les données)
  zone = z; PORTS = z.ports; MALO = PORTS.find(p => p.id === z.port_central) || PORTS[Math.floor(PORTS.length / 2)];
  meta = z.meta; jauges = z.tables; tide = jauges[0];
  surge = 0; recal = null; tiles.clear();
  try { localStorage.setItem('radar.zone', z.id); } catch {}
  window.dispatchEvent(new Event('zone'));
  return true;
}
function loadTile(x, y) {
  const k = x + '/' + y;
  if (tiles.has(k)) return tiles.get(k) instanceof Promise ? tiles.get(k) : Promise.resolve();
  if (!meta.set.has(k)) { tiles.set(k, null); return Promise.resolve(); }
  const zt = zone, chemin = zt.dossier + '/tuiles/' + meta.zoom + '/' + k + '.png';
  // Appli : le relief n'est plus dans l'appli mais téléchargé par zone (ZonesPlugin) ; s'il manque, on le cherche sur le
  // site quand le réseau le permet (rejeu, essais à terre). Sur l'eau sans réseau, seule une zone téléchargée compte.
  // Site : le relief est publié en paquets, lus tuile par tuile (relief.js, décodage par createImageBitmap : il
  // fonctionne page cachée, écran éteint, contrairement à une balise <img>).
  // Appli : décodage par Android (TuilesPlugin). Le 26/10, même par createImageBitmap, les tuiles demandées écran éteint
  // ne finissaient jamais de se charger : radar aveugle au-delà de la zone préchargée au départ.
  const parNatif = async () => {
    const r = await Natif.tuiles.lire({ chemin });
    const s = atob(r.rvba), d = new Uint8ClampedArray(s.length);
    for (let i = 0; i < s.length; i++) d[i] = s.charCodeAt(i);
    return d;
  };
  const sansDelai = (pr, ms) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('délai')), ms))]);
  const navigateur = () => Relief.pixels(zt.dossier, meta.zoom, k);
  const p = (APPLI && Natif.tuiles ? sansDelai(parNatif(), 8000).catch(e => navigateur().catch(e2 => { if (window.journalTuile) journalTuile(k, e.message + ' / réseau : ' + e2.message); throw e2; })) : navigateur())
    .then(d => { if (zone === zt) { marquerRoches(d, mPerPx(lat2(k))); tiles.set(k, d); } }, () => { if (zone === zt) tiles.set(k, null); }); // zone changée pendant le chargement : on jette
  tiles.set(k, p);
  return p;
}
// Préchargement des tuiles dans un rayon (m) : au démarrage du radar puis tous les 500 m, pour ne jamais dépendre d'un
// chargement à la dernière seconde
function prechargerTuiles(lat, lon, rayon = 1500) {
  if (!meta) return;
  const [px, py] = toPx(lat, lon), r = rayon / mPerPx(lat);
  for (let tx = Math.floor((px - r) / 256); tx <= Math.floor((px + r) / 256); tx++)
    for (let ty = Math.floor((py - r) / 256); ty <= Math.floor((py + r) / 256); ty++) loadTile(tx, ty);
}
// Roche ou sable (14/12/2026) : le relief local des tuiles (G = max − min sur 3 × 3 m) dépasse 0,30 m sur les rides de
// sable, les bords de baïnes et toute pente de plus de 10 % (fausses roches sur les plages de Crozon les 12 et 13/12).
// On retire la pente : plan des moindres carrés des cotes sur 5 × 5 pixels (≈ 8 m), écart maximal au plan (« rugosité »).
// Mesuré : sable 0,07 à 0,26 m (Crozon, Saint-Malo), roches 0,40 à 1,67 m. Roche si relief ≥ 0,30 m et : rugosité ≥ 0,30 m
// (au pixel ou à un voisin), ou relief ≥ 0,70 m (dalle lisse mais marquée), ou pente ≥ 6 % (bord de banc, de chenal).
// Résultat dans le canal B de la tuile (1 = roche), inutilisé jusque-là. Même règle : outils/rugosite.py (montre).
const ROCHE_RELIEF = 0.30, ROCHE_RUG = 0.30, ROCHE_FORT = 0.70, ROCHE_PENTE = 0.06;
const lat2 = k => { const y = (+k.split('/')[1] + 0.5) * 256; return Math.atan(Math.sinh(Math.PI * (1 - 2 * y / WORLD))) * 180 / Math.PI; };
function marquerRoches(d, mpp) {
  if (!d || !meta) return;
  const N = 256, K = 2, rug = new Float32Array(N * N), pente = new Float32Array(N * N);
  const z = i => { const R = d[i * 4]; return R >= 1 && R <= 231 ? meta.cote_min + (R - 1) * meta.pas_cote : null; };
  const g = i => d[i * 4 + 1] * meta.pas_relief;
  const besoin = new Uint8Array(N * N);                 // rugosité utile : pixels à relief ≥ 0,30 m et leurs voisins
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) if (g(v * N + u) >= ROCHE_RELIEF - 1e-6 && z(v * N + u) != null)
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const x = u + i, y = v + j; if (x >= 0 && y >= 0 && x < N && y < N) besoin[y * N + x] = 1; }
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
    const c = v * N + u; if (!besoin[c] || z(c) == null) continue;
    let n = 0, si = 0, sj = 0, sii = 0, sjj = 0, sij = 0, sz = 0, siz = 0, sjz = 0;
    for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) {
      const x = u + i, y = v + j; if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const w = z(y * N + x); if (w == null) continue;
      n++; si += i; sj += j; sii += i * i; sjj += j * j; sij += i * j; sz += w; siz += i * w; sjz += j * w;
    }
    if (n < 6) continue;
    const det = (a, b, c2, d2, e, f, g2, h, k2) => a * (e * k2 - f * h) - b * (d2 * k2 - f * g2) + c2 * (d2 * h - e * g2);
    const D = det(n, si, sj, si, sii, sij, sj, sij, sjj); if (Math.abs(D) < 1e-9) continue;
    const a = det(sz, si, sj, siz, sii, sij, sjz, sij, sjj) / D, b = det(n, sz, sj, si, siz, sij, sj, sjz, sjj) / D,
      cc = det(n, si, sz, si, sii, siz, sj, sij, sjz) / D;
    let m = 0;
    for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) {
      const x = u + i, y = v + j; if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const w = z(y * N + x); if (w != null) m = Math.max(m, Math.abs(w - (a + b * i + cc * j)));
    }
    rug[c] = m; pente[c] = Math.hypot(b, cc) / mpp;
  }
  for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
    const c = v * N + u; let r = 0;
    const rel = g(c);
    if (rel >= ROCHE_RELIEF - 1e-6 && z(c) != null) {
      let r3 = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const x = u + i, y = v + j; if (x >= 0 && y >= 0 && x < N && y < N) r3 = Math.max(r3, rug[y * N + x]); }
      r = r3 >= ROCHE_RUG - 1e-6 || rel >= ROCHE_FORT - 1e-6 || pente[c] >= ROCHE_PENTE ? 1 : 0;
    }
    d[c * 4 + 2] = r;
  }
}
// Fond au point, d'après les tuiles déjà chargées : { cote (m ZH), nature } ; nature : 'roche' (relief marqué),
// 'lisse' (sable, vase), 'terre', 'profond' (plus profond que le relevé, cote -Infinity) ; null sans mesure
function fondA(lat, lon) {
  if (!meta) return null;
  const [px, py] = toPx(lat, lon), d = tiles.get(Math.floor(px / 256) + '/' + Math.floor(py / 256));
  if (!d || d instanceof Promise) return null;
  const i = (Math.floor(py % 256) * 256 + Math.floor(px % 256)) * 4, Rc = d[i];
  if (Rc === 255) return null;
  if (Rc === 0) return { cote: -Infinity, nature: 'profond' };
  if (Rc === 254) return { cote: 99, nature: 'terre' };
  return { cote: meta.cote_min + (Rc - 1) * meta.pas_cote, nature: d[i + 2] === 1 ? 'roche' : 'lisse' };
}
function coteA(lat, lon) { const f = fondA(lat, lon); return f ? f.cote : null; }
const WORLD = 256 * 2 ** 16;
const toPx = (lat, lon) => [(lon + 180) / 360 * WORLD, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * WORLD];
const mPerPx = lat => 156543.03392 * Math.cos(lat * Math.PI / 180) / 2 ** 16;

// « Mes roches » : GeoJSON exporté par l'éditeur -> liste simplifiée
function lireMesRoches(gj) {
  return gj.features.map(ft => {
    const p = ft.properties || {}, g = ft.geometry;
    return g.type === 'Point'
      ? { kind: 'point', lat: g.coordinates[1], lon: g.coordinates[0], r: p.rayon || 0, z: p.z ?? 0, test: !!p.test, nom: p.nom || '' }
      : { kind: 'zone', ring: g.coordinates[0].map(c => [c[1], c[0]]), z: p.z ?? 0, test: !!p.test, nom: p.nom || '' };
  });
}

// =====================================================================
// Détection
// =====================================================================
// opts : { seuil, smooth, useL3d, inclTest, antic, roches, affichage, preAlerte }
// Renvoie la menace principale (alerte : cône ±50°, distance d'alerte), la pré-alerte (cône ±10°, jusqu'à 2× la distance
// d'alerte) et, si affichage, les cellules dangereuses autour de la position.
// Angles par défaut (de part et d'autre du cap) ; réglables dans les profils le temps de les qualifier sur l'eau
const CONE_ALERTE = 50, CONE_PRE = 10, VEILLE_MAX = 110;
function analyser(pos, course, speed, W, opts) {
  const { seuil, smooth, useL3d, inclTest, antic, roches = [], affichage = true, preAlerte = false, veille = false } = opts;
  const cA = +opts.coneAlerte || CONE_ALERTE, cP = +opts.conePre || CONE_PRE, cV = +opts.coneVeille || VEILLE_MAX;
  const horizon = Math.max(40, speed * antic);                                   // distance d'alerte (m)
  const preH = preAlerte ? 2 * horizon : 0;                                      // distance de pré-alerte (m)
  const latH = veille ? 2 * horizon : 0;                                         // portée de la veille latérale (m)
  const R = affichage ? Math.min(300, Math.max(120, horizon * 1.6, preH * 1.1, latH * 1.1)) : Math.max(horizon, preH, latH); // rayon de lecture
  const mpp = mPerPx(pos.lat), [px, py] = toPx(pos.lat, pos.lon);
  const rp = Math.ceil(R / mpp);
  const cells = [];                                                              // [dx, dy, niveau] en mètres, est/sud positifs
  const natCells = [];                                                           // pour chaque cellule : 1 roche, 0 fond lisse
  let best = null, pre = null, lat = null, manquantes = 0;
  // roche : relief marqué (ou terre, ou roche saisie) ; sinon fond lisse (sable, vase). À choisir, la roche passe devant :
  // la voix dit « Roche » ou « Haut-fond », et une roche est annoncée même après un haut-fond dans le même épisode.
  const avant = (o, d, roche) => !o || (roche && !o.roche) || (roche === o.roche && d < o.d);
  const consider = (dx, dy, lvl, d, roche = true) => {
    let rel = Math.atan2(dx, -dy) * 180 / Math.PI - course; rel = ((rel + 540) % 360) - 180;
    if (preH && d > horizon && d <= preH && Math.abs(rel) <= cP && avant(pre, d, roche)) pre = { d, rel, lvl, roche };
    // veille : tout danger à portée (2× la distance d'alerte) jusqu'à cV, sauf ce que couvrent déjà l'alerte et la pré-alerte
    const a = Math.abs(rel), couvert = (a <= cA && d <= horizon) || (preH && a <= cP);
    if (latH && d <= latH && a <= cV && !couvert && avant(lat, d, roche)) lat = { d, rel, lvl, roche };
    const inCone = Math.abs(rel) <= cA || (d < 20 && Math.abs(rel) <= 110); // proche : devant et côtés, pas derrière
    if (!inCone || d > horizon) return;
    const score = d / Math.max(0.35, Math.cos(Math.min(Math.abs(rel), 80) * Math.PI / 180)) - lvl * 3 - (roche ? 4 : 0);
    if (!best || score < best.score) best = { d, rel, lvl, score, roche };
  };
  // Rectangles lus (pixels) : le disque entier ; ou, avec opts.secteurs (récap de l'année, sans affichage ni veille), les seuls
  // rectangles qui contiennent les cônes d'alerte, de pré-alerte et le proche (< 20 m) : mêmes résultats, 4 à 6 fois moins de
  // cellules lues (une cellule vue deux fois ne change rien).
  const rects = [];
  if (opts.secteurs && !affichage && !latH) {
    const secteur = (r, a) => {
      let x0 = px, x1 = px, y0 = py, y1 = py;
      for (let k = -a; k <= a + 0.01; k += Math.min(5, a)) { const az = (course + Math.min(k, a)) * Math.PI / 180, x = px + Math.sin(az) * r / mpp, y = py - Math.cos(az) * r / mpp; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      rects.push([x0 - 1, x1 + 1, y0 - 1, y1 + 1]);
    };
    secteur(horizon, Math.min(180, cA)); if (preH) secteur(preH, Math.min(180, cP)); secteur(Math.min(20, horizon), 110);
  } else rects.push([px - rp, px + rp, py - rp, py + rp]);
  if (useL3d && meta) for (const [ax0, ax1, ay0, ay1] of rects) {
    const tx0 = Math.floor(ax0 / 256), tx1 = Math.floor(ax1 / 256), ty0 = Math.floor(ay0 / 256), ty1 = Math.floor(ay1 / 256);
    for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) {
      if (affichage) { loadTile(tx, ty); loadTile(tx - 1, ty); loadTile(tx + 1, ty); loadTile(tx, ty - 1); loadTile(tx, ty + 1); } // préchargement
      const d = tiles.get(tx + '/' + ty);
      if (d instanceof Promise || (d === undefined && meta.set.has(tx + '/' + ty))) manquantes++; // pas encore chargée : radar aveugle ici
      if (!d || d instanceof Promise) continue;
      const u0 = Math.max(0, Math.floor(ax0) - tx * 256), u1 = Math.min(255, Math.ceil(ax1) - tx * 256);
      const v0 = Math.max(0, Math.floor(ay0) - ty * 256), v1 = Math.min(255, Math.ceil(ay1) - ty * 256);
      for (let v = v0; v <= v1; v++) for (let u = u0; u <= u1; u++) {
        const i = (v * 256 + u) * 4, Rc = d[i];
        if (Rc === 0 || Rc === 255) continue;
        const rock = Rc === 254 || d[i + 2] === 1;
        const cote = Rc === 254 ? 99 : meta.cote_min + (Rc - 1) * meta.pas_cote, eau = W - cote;
        if (!rock && !smooth) continue;
        const lvl = eau < 0 ? 3 : eau < seuil ? 2 : eau < seuil + 1 ? 1 : 0;
        if (!lvl) continue;
        const dx = (tx * 256 + u + 0.5 - px) * mpp, dy = (ty * 256 + v + 0.5 - py) * mpp, dist = Math.hypot(dx, dy);
        if (dist > R) continue;
        if (affichage) { cells.push(dx, dy, lvl); natCells.push(rock ? 1 : 0); }
        if (lvl >= 2) consider(dx, dy, lvl, dist, rock);
      }
    }
  }
  // mes roches : points (avec rayon) et zones
  const kx = 111320 * Math.cos(pos.lat * Math.PI / 180), ky = 110540;
  const zones = [];
  for (const f of roches) {
    if (f.test && !inclTest) continue;
    const eau = W - f.z, lvl = eau < 0 ? 3 : eau < seuil ? 2 : eau < seuil + 1 ? 1 : 0;
    if (!lvl) continue;
    if (f.kind === 'point') {
      const dx = (f.lon - pos.lon) * kx, dy = -(f.lat - pos.lat) * ky, dc = Math.hypot(dx, dy), d = Math.max(0, dc - f.r);
      if (dc > R + f.r) continue;
      zones.push({ pts: null, dx, dy, r: f.r, lvl });
      if (lvl >= 2) { const s = dc > 0 ? d / dc : 0; consider(dx * s || dx, dy * s || dy, lvl, d); }
    } else {
      const pts = f.ring.map(([la, lo]) => [(lo - pos.lon) * kx, -(la - pos.lat) * ky]);
      const n = nearestOnPoly(pts);
      if (n.d > R) continue;
      zones.push({ pts, lvl });
      if (lvl >= 2) consider(n.x, n.y, lvl, n.d);
    }
  }
  return { cells, rochesCells: natCells, zones, best, pre, lat, horizon, preH, latH, R, cA, cP, cV, manquantes };
}
function nearestOnPoly(pts) { // point du polygone le plus proche de l'origine (0 si dedans)
  let inside = false, bd = Infinity, bx = 0, by = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [x1, y1] = pts[j], [x2, y2] = pts[i];
    if ((y2 > 0) !== (y1 > 0) && 0 < (x1 - x2) * (0 - y2) / (y1 - y2) + x2) inside = !inside;
    const ex = x2 - x1, ey = y2 - y1, t = Math.max(0, Math.min(1, -(x1 * ex + y1 * ey) / (ex * ex + ey * ey || 1)));
    const qx = x1 + t * ex, qy = y1 + t * ey, d = Math.hypot(qx, qy);
    if (d < bd) { bd = d; bx = qx; by = qy; }
  }
  return inside ? { d: 0, x: 0, y: -1 } : { d: bd, x: bx, y: by };
}
function textePre(p) { return `Danger droit devant à ${Math.round(p.d)} m (pré-alerte)`; }
const nomDanger = (m, pluriel = false) => m.roche ? (pluriel ? 'Roches' : 'Roche') + (m.lvl === 3 && !pluriel ? ' émergée' : '') : (pluriel ? 'Hauts-fonds' : 'Haut-fond');
function texteMenace(b) {
  return `${nomDanger(b)} à ${Math.round(b.d)} m ${Math.abs(b.rel) < 15 ? 'devant' : b.rel > 0 ? 'à tribord' : 'à bâbord'}`;
}

// =====================================================================
// Son
// =====================================================================
// Dans l'appli, Android joue les sons (SonPlugin, canal alarme) : la page peut être ralentie écran éteint, et l'audio web
// s'y met en pause (son horloge s'arrête : plus aucun son). Les bips d'alerte y sont un motif répété par Android
// (cadence), renouvelé à chaque position : si la page se tait, les bips s'arrêtent d'eux-mêmes au bout de 2,5 s.
// Ailleurs (navigateur), audio web. Les horaires des sons sont exprimés sur horlogeSon() (secondes).
const SON_NATIF = APPLI;
let ac = null, muted = false, nextBeep = 0, contOsc = null;
let journalSon = null; // (nom, détail) => void : branché par la page radar pour le journal de session
const traceSon = (nom, d) => { if (journalSon) try { journalSon(nom, d); } catch {} };
function audio() { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); return ac; }
function horlogeSon() { return SON_NATIF ? performance.now() / 1000 : audio().currentTime; }
function tone(f0, f1, t, dur, vol = 0.9, type = 'square') {
  if (SON_NATIF) {
    Natif.son.jouer({ notes: [{ f: f0, f1, t: Math.max(0, (t - horlogeSon()) * 1000), d: dur * 1000, v: vol, onde: type === 'square' ? 'carre' : 'triangle' }] }).catch(() => {});
    return;
  }
  const a = audio(), o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setValueAtTime(vol, t + dur - 0.02); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
// Motif : devant (1 note) / tribord (2 notes montantes) / bâbord (2 notes descendantes) ; plus aigu si émergé.
// periode = intervalle jusqu'au motif suivant : les notes raccourcissent avec la cadence pour laisser ~1/3 de silence.
function notesMotif(rel, lvl, periode = 1) { // [{ f, t, d }] en ms depuis le début du motif
  const up = lvl === 3 ? 300 : 0;
  const note = Math.min(0.09, 0.28 * periode) * 1000, blanc = Math.min(0.03, 0.1 * periode) * 1000;
  if (Math.abs(rel) < 15) return [{ f: 700 + up, t: 0, d: Math.min(0.14, 0.6 * periode) * 1000 }];
  const [a, b] = rel > 0 ? [600, 1000] : [1000, 600];
  return [{ f: a + up, t: 0, d: note }, { f: b + up, t: note + blanc, d: note }];
}
function motif(rel, lvl, t, periode = 1) {
  for (const n of notesMotif(rel, lvl, periode)) tone(n.f, n.f, t + n.t / 1000, n.d / 1000);
}
// Bips d'alerte joués par Android : envoyés quand le motif change, quand la cadence varie de plus de 5 %, et au moins
// toutes les 0,7 s (renouvellement) ; null arrête.
let cadenceEnCours = null;
// motif quelconque répété par Android (son intermittent au-dessus d'un danger)
function cadenceNotesNatif(cle, notes, periode) {
  const now = performance.now(), c = cadenceEnCours;
  if (c && c.cle === cle && now - c.t < 700) return;
  if (!c || c.cle !== cle) traceSon('bips', cle);
  Natif.son.cadence({ notes, periode, duree: 2.5 }).catch(() => {});
  cadenceEnCours = { cle, p: periode, t: now };
}
function cadenceNatif(rel, lvl, periode) {
  const now = performance.now();
  if (rel == null) {
    if (cadenceEnCours) { Natif.son.cadence({ notes: [], periode: 1, duree: 0 }).catch(() => {}); traceSon('bips', 'fin'); cadenceEnCours = null; }
    return;
  }
  const cle = (Math.abs(rel) < 15 ? 'devant' : rel > 0 ? 'tribord' : 'babord') + lvl, c = cadenceEnCours;
  if (c && c.cle === cle && Math.abs(periode - c.p) / c.p < 0.05 && now - c.t < 700) return;
  if (!c || c.cle !== cle) traceSon('bips', cle);
  Natif.son.cadence({ notes: notesMotif(rel, lvl, periode).map(n => ({ ...n, v: 0.9 })), periode, duree: 2.5 }).catch(() => {});
  cadenceEnCours = { cle, p: periode, t: now };
}
function continu(on, f = 1100) {
  if (SON_NATIF) {
    const now = performance.now();
    if (on) {
      if (!contOsc) traceSon('continu', f);
      if (!contOsc || contOsc.f !== f || now - contOsc.t > 700) { Natif.son.continu({ f, duree: 2.5 }).catch(() => {}); contOsc = { f, t: now }; cadenceEnCours = null; }
    } else if (contOsc) { Natif.son.continu({ f: 0 }).catch(() => {}); contOsc = null; traceSon('continu', 'fin'); }
    return;
  }
  if (on && !contOsc) {
    const a = audio(), o = a.createOscillator(), g = a.createGain();
    o.type = 'square'; o.frequency.value = f; g.gain.value = 0.9; o.connect(g).connect(a.destination); o.start();
    contOsc = { o, g };
  } else if (!on && contOsc) { contOsc.o.stop(); contOsc = null; }
}
function tintement(t) { traceSon('pre-alerte'); tone(1760, 1760, t, 0.22, 0.8, 'triangle'); tone(1320, 1320, t + 0.24, 0.30, 0.8, 'triangle'); } // pré-alerte : doux, aigu, descendant
function gpsPerdu(t) { traceSon('gps-perdu'); [0, 0.25, 0.5].forEach(s => tone(260, 260, t + s, 0.15)); }
function demoSons() {
  const t = horlogeSon() + 0.1;
  tintement(t); sonVeille('tribord', t + 0.6); motif(0, 2, t + 1.6); motif(40, 2, t + 1.8); motif(-40, 2, t + 2.6); motif(0, 3, t + 3.4); gpsPerdu(t + 4.2);
}
// Joue l'alerte correspondant à la menace b, sinon la pré-alerte pre (appelé à chaque pas) ; armed = vitesse suffisante.
// Bips désactivables ; pas de bip pendant que la voix parle, sauf sous 10 m où le son continu coupe la voix.
let nextPre = 0, bipsActifs = true;
let parleNatif = false;
const voixEnCours = () => APPLI ? parleNatif : 'speechSynthesis' in window && speechSynthesis.speaking;
function taireVoix() { if (APPLI) { Natif.son.taire().catch(() => {}); parleNatif = false; } else if ('speechSynthesis' in window) speechSynthesis.cancel(); }
// Moins de 10 m : son continu pendant 5 s, puis même son 1 s sur 2 (passage voulu au-dessus d'un haut-fond, sans assourdir)
let continuDepuis = null, continuVu = 0;
function sonnerMenace(b, horizon, armed, pre) {
  const at = horlogeSon(), now = performance.now();
  if (b && armed && !muted && b.d < 10) {
    if (!continuDepuis || now - continuVu > 3000) continuDepuis = now;
    continuVu = now;
  }
  if (b && armed && !muted) {
    if (b.d < 10) {
      if (!bipsActifs) { continu(false); return; }
      if (voixEnCours()) taireVoix();
      const f = b.lvl === 3 ? 1400 : 1100;
      if (now - continuDepuis < 5000) { continu(true, f); return; }
      continu(false);
      if (SON_NATIF) { cadenceNotesNatif('intermittent' + f, [{ f, t: 0, d: 1000, v: 0.9 }], 2); return; }
      if (at > nextBeep) { tone(f, f, at, 1.0); nextBeep = at + 2; }
      return;
    }
    continu(false);
    if (!bipsActifs || voixEnCours()) { if (SON_NATIF) cadenceNatif(null); return; }
    // Cadence : 1 motif toutes les 1,2 s à la distance d'alerte, jusqu'à 7 par seconde à 10 m (puis son continu).
    // Courbe accentuée près du danger pour que l'accélération finale traduise l'imminence.
    const f = Math.max(0, Math.min(1, (b.d - 10) / Math.max(1, horizon - 10)));
    const period = 0.14 + 1.06 * Math.pow(f, 1.5);
    if (SON_NATIF) { cadenceNatif(b.rel, b.lvl, period); return; }
    // Bips programmés d'avance sur l'horloge audio (rythme régulier même si le calcul tourne à 10 Hz ou ralentit écran éteint)
    const avance = APPLI && document.hidden ? 1 : 0.25;
    if (nextBeep < at) nextBeep = at;
    while (nextBeep < at + avance) { motif(b.rel, b.lvl, nextBeep, period); nextBeep += period; }
    return;
  }
  continu(false);
  if (SON_NATIF) cadenceNatif(null);
  if (pre && armed && !muted && bipsActifs && !voixEnCours() && at > nextPre) { tintement(at); nextPre = at + 3; } // rappel toutes les 3 s
}
// Niveau d'alerte pour la frise : 0 rien, 1 bips, 2 son continu (< 10 m), 3 contact (< 3 m)
function niveauAlerte(b, armed) {
  if (!b || !armed) return 0;
  return b.d < 3 ? 3 : b.d < 10 ? 2 : 1;
}

// =====================================================================
// Montre : notifications Android relayées par la Suunto app (texte seul, un seul son)
// =====================================================================
let surMontre = null; // rappel (titre, texte) pour l'aperçu à l'écran
async function montrePermission() {
  if (APPLI) { try { const p = await Natif.notifs.requestPermissions(); return p.display === 'granted' ? 'granted' : 'denied'; } catch { return 'denied'; } }
  if (!('Notification' in window)) return 'absent';
  if (Notification.permission === 'default') await Notification.requestPermission();
  return Notification.permission;
}
let idNotif = 1;
// Deux canaux Android : discret (importance basse : ni son, ni bandeau, l'écran reste éteint) et alerte (comportement
// habituel). Discret par défaut : chaque notification qui allume l'écran expose l'écran de verrouillage aux appuis
// involontaires (combinaison mouillée). L'importance d'un canal ne se change plus après sa création, d'où deux canaux.
let notifDiscretes = true, canauxCrees = null;
function creerCanaux() {
  if (!canauxCrees) canauxCrees = Promise.all([
    Natif.notifs.createChannel({ id: 'radar_discret', name: 'Radar : relais montre (discret)', importance: 2, visibility: 1, vibration: false }),
    Natif.notifs.createChannel({ id: 'radar_alerte', name: 'Radar : relais montre', importance: 4, visibility: 1 }),
  ]).catch(() => {});
  return canauxCrees;
}
async function notifier(titre, texte) {
  if (surMontre) surMontre(titre, texte);
  if (APPLI) {
    traceSon('notif', titre);
    // Toujours le même numéro : chaque notification remplace la précédente (comme l'étiquette « radar » de la version web),
    // sinon la montre les empile et affiche des grilles périmées.
    await creerCanaux();
    try { await Natif.notifs.schedule({ notifications: [{ id: idNotif, title: titre, body: texte, channelId: notifDiscretes ? 'radar_discret' : 'radar_alerte' }] }); return true; } catch { return false; }
  }
  if (!('Notification' in window) || Notification.permission !== 'granted') return false;
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) { await reg.showNotification(titre, { body: texte, tag: 'radar', renotify: true }); return true; }
    new Notification(titre, { body: texte, tag: 'radar', renotify: true }); return true;
  } catch { return false; }
}
// Résumé pour l'écran de l'Ambit 3 (essais du 2026-10-09) : texte seul, retours à la ligne ignorés, police à chasse variable,
// pas de flèches Unicode, titre ≈ 13 caractères, corps ≈ 3 lignes de 14-16 caractères.
// Titre = danger droit devant ; corps = les autres dangers proches, par direction, du plus proche au plus loin.
let styleMontre = 'grille'; // 'grille' | 'mots' | 'heures' | 'fleches'
// Grille 3×3 (essai D validé sur l'Ambit 3) : chaque ligne est un « mot » sans espace, liée par des « _ », pour que la montre
// passe à la ligne entre les lignes. Haut = devant ; X = danger dans ce secteur de 45° ; centre = distance du plus proche.
const SECTEUR_CASE = [[0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0], [0, 0]];
// Grille : X = roche dans ce secteur, S = fond lisse seulement (sable, vase), O = rien
function grilleAmbit(an, course) {
  const lim = Math.max(an.preH || 0, an.latH || 0, 2 * an.horizon), g = [['O', 'O', 'O'], ['O', '', 'O'], ['O', 'O', 'O']];
  let dmin = Infinity, relMin = 0;
  const ajoute = (dx, dy, roche) => {
    const d = Math.hypot(dx, dy); if (d > lim) return;
    let rel = Math.atan2(dx, -dy) * 180 / Math.PI - course; rel = ((rel + 540) % 360) - 180;
    const [r, c] = SECTEUR_CASE[((Math.round(rel / 45) % 8) + 8) % 8];
    g[r][c] = roche || g[r][c] === 'X' ? 'X' : 'S'; if (d < dmin) { dmin = d; relMin = rel; }
  };
  const c = an.cells, nat = an.rochesCells || [];
  for (let i = 0; i < c.length; i += 3) if (c[i + 2] >= 2) ajoute(c[i], c[i + 1], nat[i / 3] !== 0);
  for (const z of an.zones) if (z.lvl >= 2 && !z.pts) ajoute(z.dx, z.dy, true);
  if (!isFinite(dmin)) return null;
  const n = String(Math.round(dmin)), sep = n.length >= 3 ? '_' : '__';  // 3 chiffres : un seul « _ » pour tenir en largeur
  return {
    titre: an.pre ? 'Pré-alerte' : an.best ? 'Alerte' : 'Dangers',
    texte: [g[0].join('__'), [g[1][0], n, g[1][2]].join(sep), g[2].join('__')].join(' '),
    lignes: 3, sig: g.flat().join(''), dmin, rel: relMin,
  };
}
const MOTS = ['Devant', 'Av. trib.', 'Tribord', 'Ar. trib.', 'Derrière', 'Ar. bâb.', 'Bâbord', 'Av. bâb.'];
const FLECHES = ['^', '^>', '>', 'v>', 'v', '<v', '<', '<^'];
function formatDirection(style, rel, d, titre) {
  const m = Math.round(d) + (titre ? ' m' : '');
  if (style === 'heures') { const h = ((Math.round(rel / 30) % 12) + 12) % 12 || 12; return `${h}h ${m}`; }
  const k = ((Math.round(rel / 45) % 8) + 8) % 8;
  return style === 'fleches' ? `${FLECHES[k]} ${m}` : `${MOTS[k]} ${m}`;
}
function resumeMontre(an, course, style = styleMontre) {
  if (!an) return null;
  if (style === 'grille') return grilleAmbit(an, course);
  const lim = an.preH || 2 * an.horizon, nb = style === 'heures' ? 12 : 8, pas = 360 / nb;
  const proches = new Array(nb).fill(null);               // danger le plus proche par secteur
  const ajoute = (dx, dy) => {
    const d = Math.hypot(dx, dy); if (d > lim) return;
    let rel = Math.atan2(dx, -dy) * 180 / Math.PI - course; rel = ((rel + 540) % 360) - 180;
    const k = ((Math.round(rel / pas) % nb) + nb) % nb;
    if (!proches[k] || d < proches[k].d) proches[k] = { d, rel };
  };
  const c = an.cells;
  for (let i = 0; i < c.length; i += 3) if (c[i + 2] >= 2) ajoute(c[i], c[i + 1]);
  for (const z of an.zones) if (z.lvl >= 2 && !z.pts) ajoute(z.dx, z.dy);
  const devant = an.pre || proches[0];
  const autres = proches.filter((p, k) => p && k !== 0).sort((x, y) => x.d - y.d).slice(0, 3);
  if (!devant && !autres.length) return null;
  return {
    titre: devant ? formatDirection(style, 0, devant.d, true) : 'Rien devant',
    texte: autres.length ? autres.map(p => formatDirection(style, p.rel, p.d, false)).join(', ') + ' m' : 'Rien autour',
  };
}
// Prochaine pleine ou basse mer (pas de 5 min, sur 13 h) ; niveau(t) donne la hauteur d'eau
function prochainExtreme(niveau, t) {
  let prev = niveau(t), dir = Math.sign(niveau(t + 300000) - prev);
  for (let s = 1; s <= 156; s++) {
    const tt = t + s * 300000, h = niveau(tt), d = Math.sign(h - prev);
    if (d && dir && d !== dir) return { type: dir > 0 ? 'PM' : 'BM', t: tt - 300000, h: prev };
    if (d) dir = d; prev = h;
  }
  return null;
}
const hhmm = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
// Relais pendant la navigation : démarrage (sens de la marée, prochaine PM/BM, seuil), dangers et leur déplacement, pannes GPS
const relais = { actif: false, preVu: -1e15, lastPre: -1e15 };
// etat et envoyer sont paramétrables pour que le rejeu puisse simuler les envois (marqueurs sur la frise)
function relaisDemarrer(t, niveau, seuil, extra = '', etat = relais, envoyer = notifier) {
  Object.assign(etat, { preVu: -1e15, lastPre: -1e15, alerteVu: -1e15, perduDepuis: null, perduEnvoye: false, suivi: false, sig: '' });
  if (!etat.actif) return;
  const W = niveau(t), dW = niveau(t + 600000) - W, e = prochainExtreme(niveau, t);
  const sens = dW > 0.005 ? 'Montante' : dW < -0.005 ? 'Descendante' : 'Hauteur forcée';
  envoyer('Radar actif', [sens, e ? `${e.type} ${hhmm(e.t)}` : '', `seuil ${seuil} m`].filter(Boolean).join(', ') + extra, t);
}
// Grille envoyée à la montre pour tout danger signalé (pré-alerte, alerte, veille latérale) : à chaque nouvel épisode
// (rien depuis 10 s), rappel toutes les 30 s tant qu'un danger est sur la route, et à chaque changement de secteur (suivi) ;
// jamais deux envois à moins de 5 s.
const dangerSignale = an => !!an && !!(an.pre || an.best || an.lat);
// Une alerte qui (re)commence après 5 s sans alerte (ex. après un empannage) part aussi tout de suite.
function prePret(t, etat = relais, an = null) {
  const nouveau = t - etat.preVu > 10000, rappel = t - etat.lastPre > 30000 && !!an && !!(an.pre || an.best);
  const nouvelleAlerte = !!an && !!an.best && t - (etat.alerteVu ?? -1e15) > 5000;
  return (nouveau || rappel || nouvelleAlerte) && t - etat.lastPre >= 5000;
}
function relaisPas(t, an, course, armed, niveau, gpsOk = true, etat = relais, envoyer = notifier) {
  if (!etat.actif) return;
  // GPS : signalé seulement après 15 s sans position (une chute dans l'eau coupe souvent le signal quelques secondes)
  if (!gpsOk) {
    if (etat.perduDepuis == null) etat.perduDepuis = t;
    if (!etat.perduEnvoye && t - etat.perduDepuis >= 15000) { envoyer('GPS perdu', 'Plus de position depuis 15 s : radar aveugle', t); etat.perduEnvoye = true; }
    return;
  }
  if (etat.perduEnvoye) envoyer('GPS retrouvé', 'Radar de nouveau actif', t);
  etat.perduDepuis = null; etat.perduEnvoye = false;
  if (!armed) { // à l'arrêt plus de 20 s (chute, pause) : fin du suivi, sans message
    if (etat.lentDepuis == null) etat.lentDepuis = t;
    if (t - etat.lentDepuis > 20000) Object.assign(etat, { suivi: false, sig: '' });
    return;
  }
  etat.lentDepuis = null;
  if (!an) return;
  const g = grilleAmbit(an, course);                // secteurs occupés (signature) et danger le plus proche
  const envoiGrille = () => {
    const r = resumeMontre(an, course), cote = Math.abs(g.rel) < 15 ? 'devant' : g.rel > 0 ? 'tribord' : 'bâbord';
    envoyer(styleMontre === 'grille' || !r ? `${Math.round(g.dmin)} m ${cote}` : r.titre, r ? r.texte : 'Rien autour', t);
    etat.lastPre = t; etat.sig = g.sig; etat.suivi = true;
  };
  if (dangerSignale(an)) {
    if (g && prePret(t, etat, an)) envoiGrille();
    etat.preVu = t;
    if (an.best) etat.alerteVu = t;
  }
  // suivi : un danger change de secteur -> nouvelle grille (au plus toutes les 5 s) ; plus rien autour -> fin du suivi, sans message
  if (etat.suivi && !g) Object.assign(etat, { suivi: false, sig: '' });
  else if (etat.suivi && t - etat.lastPre >= 5000 && g.sig !== etat.sig) envoiGrille();
}
// Essais d'affichage sur la montre : grille à 2 et 3 chiffres, message de veille
function testerMontre() {
  const essais = [
    ['98 m devant', 'O__X__X O__98__O O__O__O'],
    ['120 m devant', 'X__X__O X_120_O O__O__O'],
    ['Roches tribord', '60 m, veille latérale'],
  ];
  essais.forEach(([ti, tx], i) => setTimeout(() => notifier(ti, tx), i * 8000));
}

// =====================================================================
// Voix : annonce de la direction et de la distance (synthèse vocale du téléphone)
// =====================================================================
let voixActive = false, derniereVoix = { t: 0, cle: '' };
function parler(txt) {
  if (APPLI) {
    taireVoix(); parleNatif = true; traceSon('voix', txt);
    Natif.son.parler({ texte: txt, vitesse: 1.2 }).catch(() => {}).finally(() => { parleNatif = false; });
    return true;
  }
  if (!('speechSynthesis' in window)) return false;
  const u = new SpeechSynthesisUtterance(txt); u.lang = 'fr-FR'; u.rate = 1.2; u.volume = 1;
  speechSynthesis.cancel(); speechSynthesis.speak(u); return true;
}
// Annonce à chaque nouvelle menace ou changement de côté, puis rappel toutes les 5 s avec la distance à jour
// Veille latérale : une annonce par côté quand des dangers y apparaissent (absents depuis 20 s), si aucune alerte n'est en cours
function nouvelleVeille(etat, an, armed, t) {
  if (!an || !an.lat || !armed) return null;
  const cote = an.lat.rel > 0 ? 'tribord' : 'bâbord', nouveau = t - (etat[cote] ?? -1e15) > 20000;
  etat[cote] = t;
  return nouveau && !an.best ? { cote, d: an.lat.d, lvl: an.lat.lvl, roche: an.lat.roche } : null;
}
function sonVeille(cote, t) { // glissando doux et grave : montant = tribord, descendant = bâbord
  traceSon('veille', cote);
  const [a, b] = cote === 'tribord' ? [380, 620] : [620, 380];
  tone(a, b, t, 0.35, 0.7, 'sine'); tone(a, b, t + 0.45, 0.35, 0.7, 'sine');
}
function annoncerVeille(v) {
  if (!v || muted) return;
  const d = v.d >= 30 ? Math.round(v.d / 10) * 10 : Math.round(v.d);
  if (voixActive) { if (!voixEnCours()) parler(`${nomDanger(v, true)} à ${v.cote}, ${d} mètres`); }
  else if (bipsActifs) sonVeille(v.cote, horlogeSon());
}
function texteVeille(l) { return `${nomDanger(l, true)} à ${l.rel > 0 ? 'tribord' : 'bâbord'} à ${Math.round(l.d)} m (veille)`; }
// La voix ne dit que la pré-alerte puis le premier message d'alerte d'un même épisode ; les bips prennent ensuite le relais.
// Voix seule (bips coupés) : elle ajoute « Impact imminent » + direction à mi-distance d'alerte (la moitié du temps d'anticipation).
// Un épisode se termine quand plus rien n'est signalé pendant 10 s.
// Durée estimée avant impact (s) : distance / vitesse de rapprochement (composante de la vitesse vers le danger) ;
// rien si l'on ne s'en approche pas franchement ou si c'est loin dans le temps
function delaiImpact(m, vitesse) {
  const vc = (vitesse || 0) * Math.cos(m.rel * Math.PI / 180);
  if (vc < 1.5) return null;
  const s = m.d / vc;
  return s < 60 ? Math.max(1, Math.round(s)) : null;
}
function annoncer(b, pre, armed, now = Date.now(), horizon = 40, vitesse = 0) {
  if (b || pre) derniereVoix.vu = now;
  else if (now - (derniereVoix.vu || 0) > 10000) { derniereVoix.pre = false; derniereVoix.alerte = false; derniereVoix.impact = false; derniereVoix.roche = false; }
  if (!voixActive || muted || !armed || !(b || pre)) return;
  if (b && !bipsActifs && b.d <= horizon / 2) {
    if (!derniereVoix.impact) {
      parler(`Impact imminent, ${Math.abs(b.rel) < 15 ? 'devant' : b.rel > 0 ? 'tribord' : 'bâbord'}`);
      derniereVoix.impact = true; derniereVoix.alerte = true;
    }
    return;
  }
  // déjà annoncé dans cet épisode… sauf une roche alors qu'on n'avait annoncé que des fonds lisses (roche isolée sur la route)
  const nouvelleRoche = (b || pre).roche && !derniereVoix.roche;
  if ((b ? derniereVoix.alerte : derniereVoix.pre || derniereVoix.alerte) && !nouvelleRoche) return;
  if (b && b.d < 10) { derniereVoix.alerte = true; return; } // trop près : le son continu suffit
  const m = b || pre, cote = !b || Math.abs(b.rel) < 15 ? 'devant' : b.rel > 0 ? 'à tribord' : 'à bâbord';
  const d = m.d >= 30 ? Math.round(m.d / 10) * 10 : Math.round(m.d);
  const s = delaiImpact(m, vitesse);
  parler(`${nomDanger(m)} ${cote}, ${d} mètres` + (s ? `, ${s} seconde${s > 1 ? 's' : ''}` : ''));
  if (b) derniereVoix.alerte = true; else derniereVoix.pre = true;
  if (m.roche) derniereVoix.roche = true;
}

// =====================================================================
// Dessin du radar (cap vers le haut)
// =====================================================================
function drawRadar(cv, analysis, fix) {
  const ctx = cv.getContext('2d'), k = devicePixelRatio || 1, Wd = cv.width, Hd = cv.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#071318'; ctx.fillRect(0, 0, Wd, Hd);
  if (!analysis || !fix) return;
  const cx = Wd / 2, cy = Hd * 0.62, R = analysis.R, sc = Math.min(Wd / 2, Hd * 0.6) / R;
  ctx.translate(cx, cy); ctx.rotate(-fix.course * Math.PI / 180);
  const COL = [null, '#ff9f0a', '#ff3b30', '#b0302a'];
  const s = Math.max(1.5, mPerPx(fix.lat) * sc + 0.5), c = analysis.cells;
  for (let i = 0; i < c.length; i += 3) { ctx.fillStyle = COL[c[i + 2]]; ctx.fillRect(c[i] * sc - s / 2, c[i + 1] * sc - s / 2, s, s); }
  for (const z of analysis.zones) {
    ctx.strokeStyle = COL[z.lvl]; ctx.fillStyle = COL[z.lvl] + '66'; ctx.lineWidth = 2 * k;
    ctx.beginPath();
    if (z.pts) z.pts.forEach(([x, y], i) => i ? ctx.lineTo(x * sc, y * sc) : ctx.moveTo(x * sc, y * sc));
    else ctx.arc(z.dx * sc, z.dy * sc, Math.max(4 * k, z.r * sc), 0, 2 * Math.PI);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  }
  ctx.setTransform(1, 0, 0, 1, cx, cy);
  ctx.strokeStyle = '#14403f'; ctx.lineWidth = k; ctx.fillStyle = '#7fb8b2'; ctx.font = `${11 * k}px system-ui`;
  for (const r of [50, 100, 200]) if (r <= R) { ctx.beginPath(); ctx.arc(0, 0, r * sc, 0, 2 * Math.PI); ctx.stroke(); ctx.fillText(r + ' m', 4 * k, -r * sc - 3 * k); }
  const cone = (r, deg, fill, stroke) => {
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, -Math.PI / 2 - deg * Math.PI / 180, -Math.PI / 2 + deg * Math.PI / 180); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = stroke; ctx.lineWidth = 1.5 * k; ctx.stroke();
  };
  const cA = analysis.cA || CONE_ALERTE, cP = analysis.cP || CONE_PRE, cV = analysis.cV || VEILLE_MAX;
  const h = analysis.horizon * sc, a = cA * Math.PI / 180;
  if (analysis.latH) for (const s of [1, -1]) { // secteurs de veille, de 10° (ou 0°) à 110° de chaque côté
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.arc(0, 0, analysis.latH * sc, -Math.PI / 2 + s * (analysis.preH ? Math.min(cP, cV) : 0) * Math.PI / 180, -Math.PI / 2 + s * cV * Math.PI / 180, s < 0);
    ctx.closePath(); ctx.fillStyle = 'rgba(90,200,250,0.06)'; ctx.fill(); ctx.setLineDash([4 * k, 4 * k]); ctx.strokeStyle = 'rgba(90,200,250,0.5)'; ctx.lineWidth = k; ctx.stroke(); ctx.setLineDash([]);
  }
  if (analysis.preH) cone(analysis.preH * sc, cP, 'rgba(255,214,10,0.10)', 'rgba(255,214,10,0.75)');
  cone(h, cA, 'rgba(94,230,214,0.12)', 'rgba(94,230,214,0.6)');
  ctx.font = `bold ${12 * k}px system-ui`; ctx.textAlign = 'center';
  ctx.fillStyle = '#5ee6d6'; ctx.fillText(Math.round(analysis.horizon) + ' m', Math.sin(a) * h + 20 * k, -Math.cos(a) * h);
  if (analysis.preH) { ctx.fillStyle = '#ffd60a'; ctx.fillText(Math.round(analysis.preH) + ' m', 0, -analysis.preH * sc - 6 * k); }
  ctx.textAlign = 'left';
  const nr = -fix.course * Math.PI / 180, rr = Math.min(Wd / 2, Hd * 0.6) - 14 * k;
  ctx.fillStyle = '#d6f3f1'; ctx.font = `bold ${14 * k}px system-ui`; ctx.textAlign = 'center'; ctx.fillText('N', Math.sin(nr) * rr, -Math.cos(nr) * rr + 5 * k); ctx.textAlign = 'left';
  ctx.fillStyle = '#5ee6d6'; ctx.beginPath(); ctx.moveTo(0, -14 * k); ctx.lineTo(8 * k, 10 * k); ctx.lineTo(0, 5 * k); ctx.lineTo(-8 * k, 10 * k); ctx.closePath(); ctx.fill();
}
