// Chiffres du récap de l'année calculés une fois par source (journal ou fichier) et gardés : sauts (temps et distance en
// l'air), cailloux évités, contacts possibles ; et la météo de chaque séance (Open-Meteo, position arrondie à ~1 km).
// Tourne dans bilan.html (page cachée chargée par seances.html) : le moteur du radar (noyau.js) y a ses propres variables.
'use strict';
const Bilan = (() => {
  const VERSION = 3; // à augmenter quand une règle change (bilans recalculés) ; 3 : temps et distance en déplacement
  const pret = chargerDonnees();

  // ---------- réglages du rejeu par défaut (repris du journal quand il les donne) ----------
  const DEFAUT = { seuil: 2, vmin: 8, antic: 7, coneAlerte: 50, conePre: 10, coneVeille: 110, preAlerte: true, veille: false, smooth: false };
  const mesRoches = (() => { try { return JSON.parse(localStorage.getItem('radar.roches')) || []; } catch { return []; } })();
  // « Mes roches » (saisies ou jeux partagés téléchargés) comptent comme le relevé ; leur empreinte invalide les bilans
  // gardés quand la liste change (une roche ajoutée après la séance compte aussi : ex. roche Duhayon, sondée le 20/07/2026)
  const rochesUtiles = mesRoches.filter(f => !f.test);
  const SIG_ROCHES = (() => { let h = 0; const t = JSON.stringify(rochesUtiles); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return rochesUtiles.length + ':' + h; })();

  // Contact possible (règle validée le 15/12/2026 sur le choc du Sillon du 30/11/2025) : à 12 km/h au moins, la vitesse
  // tombe de moitié en 6 s au plus, une roche est sous moins de 2 m d'eau à 10 m au plus de la trace, et le rider a encore
  // 0,5 m d'eau sous lui (sinon c'est une arrivée sur la plage). La vague qui découvre la roche n'est pas connue : 2 m et non 1.
  const C_VMIN = 12 / 3.6, C_RATIO = 0.5, C_FEN = 6000, C_EAU = 2, C_RAYON = 10, C_EAU_RIDER = 0.5;
  // cailloux évités : roches signalées (pré-alerte ou alerte) regroupées à 30 m près ; celles d'un contact ne comptent pas
  const GROUPE_M = 30;

  // étape en cours (affichée si une séance reste bloquée)
  let etape = '';
  const SEANCE_MAX = 240e3; // au-delà de 4 min pour une séance, le calcul est arrêté et signalé (normal : < 1 min)
  const distM = (a, b) => Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180)) * 111195;
  const pause = () => new Promise(r => setTimeout(r, 0));

  // zones traversées par la trace (comme le rejeu) : [{ z, i0, i1 }]
  function zonesTrace(pts) {
    const couvre = (z, x, y) => { const T = tuilesZone(z); if (!T) return false; for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (T.has((x + dx) + '/' + (y + dy))) return true; return false; };
    const seg = []; let zc = null;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (!zc || i % 10 === 0) {
        const [px, py] = toPx(p.lat, p.lon), x = Math.floor(px / 256), y = Math.floor(py / 256);
        if (!zc) zc = zonePour(p.lat, p.lon);
        else if (!couvre(zc, x, y)) { const z = zonePour(p.lat, p.lon); if (z && couvre(z, x, y)) zc = z; }
      }
      if (!seg.length || seg[seg.length - 1].z !== zc) seg.push({ z: zc, i0: i, i1: i }); else seg[seg.length - 1].i1 = i;
    }
    return seg;
  }
  // eau minimale (m) au-dessus des roches (relief marqué ou terre des tuiles chargées, et mes roches) à moins de R m du point
  function eauRoche(p, R) {
    let best = Infinity;
    const kx = 111320 * Math.cos(p.lat * Math.PI / 180), ky = 110540;
    for (const f of rochesUtiles) {
      let d;
      if (f.kind === 'point') d = Math.max(0, Math.hypot((f.lon - p.lon) * kx, (f.lat - p.lat) * ky) - (f.r || 0));
      else if (f.ring) d = nearestOnPoly(f.ring.map(([la, lo]) => [(lo - p.lon) * kx, -(la - p.lat) * ky])).d;
      else continue;
      if (d <= R) best = Math.min(best, p.W - (f.z ?? 0));
    }
    const [x0, y0] = toPx(p.lat, p.lon), m = mPerPx(p.lat), r = Math.ceil(R / m);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if ((dx * dx + dy * dy) * m * m > R * R) continue;
      const x = x0 + dx, y = y0 + dy, d = tiles.get(Math.floor(x / 256) + '/' + Math.floor(y / 256));
      if (!d || d instanceof Promise) continue;
      const i = (Math.floor(y % 256) * 256 + Math.floor(x % 256)) * 4, Rc = d[i];
      if (Rc === 0 || Rc === 255) continue;
      if (Rc !== 254 && d[i + 2] !== 1) continue;
      const e = p.W - (Rc === 254 ? 99 : meta.cote_min + (Rc - 1) * meta.pas_cote);
      if (e < best) best = e;
    }
    return best;
  }

  // Marée mesurée de la zone active sur [a, b] (marégraphes REFMAR, comme le rejeu) : fonction (marégraphe, t) -> hauteur,
  // ou null sans réseau (prédiction). Un marégraphe sans mesure reprend sa prédiction corrigée de l'écart des autres.
  async function mareeMesuree(a, b) {
    const series = await Promise.all(zone.jauges.map((j, g) => lireMaregraphe(a, b, 10, g).catch(() => [])));
    const ok = series.map(m => m.length >= 6);
    if (!ok.some(Boolean)) return null;
    const ecarts = series.map((m, g) => ok[g] ? m.reduce((s, x) => s + x.h - hJauge(g, x.t), 0) / m.length : null);
    const vus = ecarts.filter(e => e != null), ecartMoyen = vus.reduce((s, e) => s + e, 0) / vus.length;
    const interp = (m, t) => {
      let lo = 0, hi = m.length - 1;
      if (t <= m[0].t) return m[0].h; if (t >= m[hi].t) return m[hi].h;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m[mid].t <= t) lo = mid; else hi = mid; }
      return m[lo].h + (t - m[lo].t) / (m[hi].t - m[lo].t) * (m[hi].h - m[lo].h);
    };
    return (g, t) => ok[g] ? interp(series[g], t) : hJauge(g, t) + ecartMoyen;
  }

  // analyse d'une trace : cailloux évités et contacts possibles
  async function securite(pts, reglages, avance) {
    const o = Object.assign({}, DEFAUT); if (reglages) for (const k in DEFAUT) if (reglages[k] != null) o[k] = reglages[k];
    const opt = { seuil: +o.seuil, smooth: !!o.smooth, antic: +o.antic, roches: mesRoches, affichage: false, preAlerte: !!o.preAlerte, veille: false,
      coneAlerte: +o.coneAlerte, conePre: +o.conePre, coneVeille: +o.coneVeille, useL3d: true, inclTest: false,
      secteurs: true }; // ne lit que les cônes utiles (mêmes résultats, ~2,5 fois plus rapide : vérifié sur 1165 points le 15/12)
    const vmin = +o.vmin / 3.6, signalees = [], contacts = [];
    let mesuree = true;
    for (const S of zonesTrace(pts)) {
      if (!S.z) continue;
      etape = 'zone ' + S.z; activerZone(S.z);
      etape = 'marée'; let tm = null; try { tm = await mareeMesuree(pts[S.i0].t - 3600e3, pts[S.i1].t + 3600e3); } catch {}
      if (!tm) mesuree = false;
      const need = new Set();
      for (let i = S.i0; i <= S.i1; i++) {
        const p = pts[i], [px, py] = toPx(p.lat, p.lon), r = 300 / mPerPx(p.lat);
        for (const dx of [-r, 0, r]) for (const dy of [-r, 0, r]) need.add(Math.floor((px + dx) / 256) + '/' + Math.floor((py + dy) / 256));
      }
      etape = 'relief (' + need.size + ' tuiles)';
      await Promise.all([...need].map(k => { const [x, y] = k.split('/').map(Number); return loadTile(x, y); }));
      etape = 'analyse';
      for (let i = S.i0; i <= S.i1; i++) {
        const p = pts[i];
        p.W = niveauEau(p.lon, p.t, tm || undefined, p.lat);
        const f = fondA(p.lat, p.lon);
        p.prof = !f ? null : f.cote === -Infinity ? Infinity : p.W - f.cote;
        const armed = p.v >= vmin && !(p.prof < -3);
        if (armed) {
          const an = analyser(p, p.cap, p.v, p.W, opt);
          for (const m of [an.best, an.pre]) if (m && m.roche) {
            const az = (p.cap + m.rel) * Math.PI / 180;
            signalees.push({ lat: p.lat + Math.cos(az) * m.d / 111195, lon: p.lon + Math.sin(az) * m.d / (111195 * Math.cos(p.lat * Math.PI / 180)) });
          }
        }
        if (i % 400 === 0) { if (avance) avance(i / pts.length); await pause(); }
      }
      // contacts possibles du tronçon
      let dernier = -1e15;
      for (let i = Math.max(1, S.i0); i <= S.i1; i++) {
        const p = pts[i]; if (p.v < C_VMIN || p.prof < -3 || p.t - dernier < 30000) continue;
        let j = i + 1; while (j <= S.i1 && pts[j].t - p.t <= C_FEN && pts[j].v > p.v * C_RATIO) j++;
        if (j > S.i1 || pts[j].t - p.t > C_FEN) continue;
        let sec = false; for (let k = i; k <= j; k++) if (pts[k].prof != null && pts[k].prof < C_EAU_RIDER) { sec = true; break; }
        if (sec) continue;
        let m = Infinity; for (let k = i - 1; k <= j; k++) m = Math.min(m, eauRoche(pts[k], C_RAYON));
        if (m >= C_EAU) continue;
        dernier = p.t;
        contacts.push({ t: p.t, lat: +p.lat.toFixed(5), lon: +p.lon.toFixed(5), v0: p.v, v1: pts[j].v, dt: pts[j].t - p.t, eau: Math.round(m * 10) / 10 });
      }
    }
    // regroupement des roches signalées (30 m), sans celles d'un contact
    const groupes = [];
    for (const r of signalees) {
      const g = groupes.find(g => distM(g, r) < GROUPE_M);
      if (g) { g.n++; g.lat += (r.lat - g.lat) / g.n; g.lon += (r.lon - g.lon) / g.n; } else groupes.push({ lat: r.lat, lon: r.lon, n: 1 });
    }
    const evites = groupes.filter(g => !contacts.some(c => distM(g, c) < GROUPE_M + C_RAYON)).map(g => [+g.lat.toFixed(5), +g.lon.toFixed(5)]);
    return { evites, contacts, maree: mesuree ? 'mesuree' : 'predite' };
  }

  // à terre / en mer d'une source : eau sous chaque point (relief, marée mesurée sinon prédite), puis Traces.terreMer.
  // Calculé sur la trace entière du fichier (ne dépend pas des corrections). → true si les chiffres de la source changent
  async function terre(s) {
    etape = 'chargement du moteur'; await pret;
    etape = 'lecture de la trace';
    const R = Traces.lire(await Seances.contenu(s.src), s.nom), pts = R.type === 'manuel' ? [] : Traces.completer(R.pts.slice().sort((a, b) => a.t - b.t));
    let mar = 1;
    for (const S of zonesTrace(pts)) {
      if (!S.z) continue;
      etape = 'zone ' + S.z; activerZone(S.z);
      etape = 'marée'; let tm = null; try { tm = await mareeMesuree(pts[S.i0].t - 3600e3, pts[S.i1].t + 3600e3); } catch {}
      if (!tm) mar = 0;
      const cle = p => { const [x, y] = toPx(p.lat, p.lon); return Math.floor(x / 256) + '/' + Math.floor(y / 256); }, need = new Set();
      for (let i = S.i0; i <= S.i1; i++) need.add(cle(pts[i]));
      etape = 'relief (' + need.size + ' tuiles)';
      await Promise.all([...need].map(k => { const [x, y] = k.split('/').map(Number); return loadTile(x, y); }));
      for (let i = S.i0; i <= S.i1; i++) { const p = pts[i], f = fondA(p.lat, p.lon); p.prof = !f ? null : f.cote === -Infinity ? Infinity : niveauEau(p.lon, p.t, tm || undefined, p.lat) - f.cote; if (i % 1000 === 0) await pause(); }
    }
    const T = Traces.terreMer(pts); if (T.ko !== 'zone') return Seances.setTerre(s.src, { ...T, mar });
    // pas de relief : marches suggérées d'après l'allure, gardées si elles commencent à moins de 300 m du rivage
    etape = 'marches sans relief'; mar = 1;
    let m = Traces.marchesAllure(pts), sp = null;
    if (m.length) {
      const R = await rivage(s.src, pts), pres = x => Math.min(Infinity, ...R.l.map(g => distLigne(x, g))) <= MARCHE_RIVAGE;
      const l = m.filter(pres); if (l.length < m.length && !R.osm) mar = 0;   // rivage non obtenu : nouvel essai plus tard
      m = l.map(({ lat, lon, ...x }) => x);
      if (m.length) { sportsP = sportsP || Seances.liste().then(l => new Map(l.flatMap(q => q.sources.map(k => [k, q.sport])))); sp = (await sportsP).get(s.src) || null; }
    }
    return Seances.setTerre(s.src, { ko: 'zone', s: 1, m, sp, mar });
  }
  const MARCHE_RIVAGE = 300; let sportsP = null;
  // rivages proches de la trace : relief (cote.json) et OpenStreetMap (une demande par séance, en cache) ; osm : réponse obtenue
  async function rivage(src, pts) {
    const tr = Traces.alleger(pts), la = tr.map(p => p[0]), lo = tr.map(p => p[1]), b = [Math.min(...la) - 0.01, Math.min(...lo) - 0.01, Math.max(...la) + 0.01, Math.max(...lo) + 0.01];
    const l = (await Seances.cote()).filter(g => g.some(p => p[0] > b[0] && p[0] < b[2] && p[1] > b[1] && p[1] < b[3]));
    let osm = null; if (navigator.onLine) try { osm = await Promise.race([Seances.coteOSM({ id: src, trace: tr }), new Promise(ok => setTimeout(ok, 60000))]); } catch {}
    return { l: l.concat(osm || []), osm: !!(await Seances.cacheLire('osm1:' + src)) };
  }
  // distance (m) d'un point à une ligne [[lat, lon]…]
  function distLigne(p, g) {
    const ky = 111195, kx = ky * Math.cos(p.lat * Math.PI / 180); let m = Infinity;
    for (let i = 1; i < g.length; i++) {
      const ax = (g[i - 1][1] - p.lon) * kx, ay = (g[i - 1][0] - p.lat) * ky, dx = (g[i][1] - g[i - 1][1]) * kx, dy = (g[i][0] - g[i - 1][0]) * ky;
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / ((dx * dx + dy * dy) || 1))); m = Math.min(m, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return m;
  }
  // en déplacement et sauts, d'après la trace corrigée et triée
  const partTrace = (R, pts, seuil) => { const ch = Traces.chiffres(pts, seuil); return { tDepl: ch ? ch.tDepl : 0, dDepl: ch ? ch.dDepl : 0,
    sauts: Traces.sautsVol(R.sauts || [], pts).map(x => ({ t: x.t, vol: Math.round(x.vol * 100) / 100, d: x.d == null ? null : Math.round(x.d * 10) / 10, h: x.h })) }; };

  // bilan d'une source ({ src, taille }) : gardé tant que la source et la version ne changent pas
  async function source(s, avance) {
    const k = 'bilan:' + s.src, c = await Seances.cacheLire(k);
    // marée prédite faute de réseau : recalculé avec la marée mesurée quand le réseau revient (au plus une fois par heure)
    if (c && c.v === VERSION && c.taille === s.taille && c.roches === SIG_ROCHES && Math.abs((c.seuil || 0) - Seances.seuilDepl()) < 1e-6 && !(c.maree === 'predite' && navigator.onLine && Date.now() - (c.calcule || 0) > 3600e3)) {
      const sig = Seances.sigTerre(s.src); if ((c.terre || '') === sig) return c;
      // tri à terre / en mer fait depuis : l'analyse des roches reste valable, seuls le déplacement et les sauts changent
      const R = Seances.corriger(s.src, Traces.lire(await Seances.contenu(s.src), s.nom));
      Object.assign(c, partTrace(R, Traces.completer(R.pts.slice().sort((a, b) => a.t - b.t)), c.seuil), { terre: sig });
      await Seances.cacheEcrire(k, c); return c;
    }
    etape = 'chargement du moteur'; await pret;
    etape = 'lecture de la trace';
    const R = Seances.corriger(s.src, Traces.lire(await Seances.contenu(s.src), s.nom));
    const pts = Traces.completer(R.pts.slice().sort((a, b) => a.t - b.t));
    const b = { v: VERSION, taille: s.taille, roches: SIG_ROCHES, seuil: Seances.seuilDepl(), terre: Seances.sigTerre(s.src), tDepl: 0, dDepl: 0, calcule: Date.now(), sauts: [], evites: [], contacts: [] };
    if (pts.length >= 30 && R.type !== 'manuel') { // séance manuelle : trace dessinée, ni roches ni sauts ni vitesses
      // en déplacement : au-dessus du seuil des réglages (comme le rejeu) ; recalculé si le seuil change
      Object.assign(b, partTrace(R, pts, b.seuil));
      Object.assign(b, await securite(pts, R.reglages, avance));
    }
    await Seances.cacheEcrire(k, b);
    return b;
  }

  // ---------- météo : meteo_seances.js (partagée avec les stats du matos) ----------
  const meteo = seances => MeteoSeances.serie(seances), meteoLue = seances => MeteoSeances.lue(seances);

  // bilans des sources données (liste de src) ; progres(fait, total) ; renvoie Map src -> bilan
  // tri = true : à terre / en mer (terre), renvoie le nombre de sources dont les chiffres changent
  async function preparer(srcs, progres, tri) {
    const voulues = new Set(srcs), l = (await Seances.sources()).filter(s => voulues.has(s.src)), res = new Map();
    let fait = 0, z0 = null, changes = 0;
    try { z0 = localStorage.getItem('radar.zone'); } catch {}
    try {
      for (const s of l) {
        // progression fine : séances faites + part de la séance en cours (pour la barre et le temps restant)
        let bloque = null;
        const garde = new Promise((_, ko) => setTimeout(() => ko(bloque = new Error(`séance du ${new Date(s.t0 || Date.now()).toLocaleDateString('fr-FR')} bloquée à l'étape « ${etape} »`)), SEANCE_MAX));
        try { const r = await Promise.race([tri ? terre(s) : source(s, x => progres && progres(fait + x, l.length)), garde]); if (tri) changes += r ? 1 : 0; else res.set(s.src, r); }
        catch (e) { if (bloque) throw bloque; console.warn('bilan', s.src, e); } // bloquée : arrêt (pas deux calculs à la fois)
        if (progres) progres(++fait, l.length);
      }
    } finally { try { if (z0) localStorage.setItem('radar.zone', z0); } catch {} } // zone du radar inchangée
    return tri ? changes : res;
  }

  return { VERSION, pret, source, preparer, meteo, meteoLue };
})();
window.Bilan = Bilan; // lu par la page des séances (annee.js) à travers le cadre
