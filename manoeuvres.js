// Jibes et tacks d'une séance de sport à vent, d'après la trace et le vent (vent.js).
// Une manœuvre se lit entre deux bords stables. Son type vient de la trajectoire AU DÉBUT, tant que le rider avance encore :
//   il abat (s'éloigne du vent) → jibe ; il lofe (vient vers le vent) → tack ;
//   il tombe en fin de virage et met plus de 2 min à repartir, ou ne repart pas → jibe ou tack raté, si l'axe du vent était passé ;
//   il s'arrête sans avoir tourné, puis repart de l'autre côté → « droit » : chute en ligne droite, comptée ni l'un ni l'autre.
// Réussie : la vitesse ne descend jamais sous le seuil du sport (Plus → Sports), appliqué à l'affichage, pas ici.
'use strict';
const Manoeuvres = (() => {
  const VERSION = 2;            // à augmenter quand la détection change (résultats en cache recalculés)
  const ROT_MIN = 30;           // virage (°) à partir duquel la manœuvre est engagée
  const TROU_MAX = 120;         // s entre les deux bords ; au-delà c'est une pause (la fin du premier est quand même examinée : chutes)
  const AXE = 25;               // ° : bord presque face au vent ou plein vent arrière, amure incertaine
  const rad = Math.PI / 180, d180 = x => ((x % 360) + 540) % 360 - 180;
  const cap = (a, b) => (Math.atan2((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) / rad + 360) % 360;
  const dist = (a, b) => Math.hypot((b.lon - a.lon) * Math.cos(a.lat * rad), b.lat - a.lat) * 111195;

  // trace à 1 point par seconde (at) et bords stables G [{ a, b (s, fenêtres de 10 s), c0 (cap au début), c (cap à la fin) }] ; null : trop court
  function stables(pts) {
    // trace à 1 point par seconde (positions interpolées) ; coupures de plus de 15 s : pas de bord à cheval dessus
    const T0 = pts[0].t, n = Math.floor((pts[pts.length - 1].t - T0) / 1000), at = new Array(n + 1);
    for (let s = 0, i = 0; s <= n; s++) {
      const t = T0 + s * 1000; while (i < pts.length - 2 && pts[i + 1].t <= t) i++;
      const a = pts[i], b = pts[i + 1], f = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
      at[s] = { t, lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon), v: a.v + f * (b.v - a.v), trou: b.t - a.t > 15000 };
    }
    // vitesse minimale d'un bord : moitié de la vitesse habituelle, entre 3 et 5 nd (dériveur ou planche lente ≠ foil)
    const vs = pts.map(p => p.v).filter(v => v > 1.5).sort((a, b) => a - b); if (vs.length < 30) return null;
    const vB = Math.max(1.5, Math.min(2.5, vs[vs.length >> 1] / 2));
    // bords : cap constant sur 10 s, prolongé tant qu'il ne s'écarte pas de plus de 45° du cap du bord ; 15 s au moins
    const L = [];
    for (let s = 0; s + 10 <= n; s++) {
      const a = at[s], m = at[s + 5], b = at[s + 10];
      if (a.trou || m.trou || b.trou || dist(a, b) < 10 * vB || dist(a, b) > 300 || dist(a, m) < 3.5 * vB || dist(m, b) < 3.5 * vB || Math.abs(d180(cap(m, b) - cap(a, m))) > 30) continue;
      const c = cap(a, b), l = L[L.length - 1];
      if (l && s - l.b <= 2 && Math.abs(d180(c - l.c)) < 45) { l.b = s; l.c = (l.c + d180(c - l.c) * .3 + 360) % 360; l.h.push(l.c); } else L.push({ a: s, b: s, c0: c, c, h: [c] });
    }
    const G = L.filter(l => l.b - l.a >= 5);
    for (const l of G) l.c = l.h[Math.max(0, l.h.length - 5)];   // cap du bord 4 s avant sa fin : le début du virage n'y est pas
    return { at, n, G };
  }

  // Bords pour l'affichage → [{ t0, t1, lat, lon (milieu), cap (de bout en bout, °), ang (au vent, 0-180), v (moyenne, m/s) }]
  // Deux bords stables qui se suivent sans virage n'en font qu'un.
  function bords(pts, W) {
    const z = W && pts && pts.length >= 30 ? stables(pts) : null; if (!z) return [];
    const { at, n } = z, capB = l => cap(at[l.a], at[l.b]), L = [];
    for (const g of z.G) { const l = { a: g.a, b: Math.min(n, g.b + 10) }, p = L[L.length - 1]; if (p && l.a - p.b < 5 && Math.abs(d180(capB(l) - capB(p))) < 25) p.b = l.b; else L.push(l); }
    return L.map(l => {
      let v = 0; for (let s = l.a; s <= l.b; s++) v += at[s].v; const m = at[(l.a + l.b) >> 1], c = capB(l);
      return { t0: at[l.a].t, t1: at[l.b].t, t: m.t, lat: m.lat, lon: m.lon, cap: c, ang: Math.abs(d180(Vent.a(W, m.t).dir - c)), v: v / (l.b - l.a + 1) };
    });
  }
  // angles autour d'une manœuvre → { avant, apres (au vent, °), entre (entre les deux caps, 0-180) } ou null. B : bords()
  function angles(B, m) {
    const a = B.filter(b => b.t0 < m.t0 && b.t1 >= m.t0 - 1000).pop(), p = B.find(b => b.t0 > m.t0 && b.t0 <= m.t1 && b.t1 >= m.t1 - 1000);
    return a && p ? { avant: Math.round(a.ang), apres: Math.round(p.ang), entre: Math.round(Math.abs(d180(a.cap - p.cap))) } : null;
  }

  // pts : [{ t (ms), lat, lon, v (m/s) }] ; W : vent. → [{ t, type: 'jibe'|'tack'|'droit', ve, vmin, vs (m/s), rot (°), amure: 'babord'|'tribord', lat, lon, t0, t1 }]
  function detecter(pts, W) {
    if (!W || !pts || pts.length < 30) return [];
    const z = stables(pts); if (!z) return []; const { at, n, G } = z, R = [];
    // bord suivi d'une longue pause ou de rien : virage engagé au-delà de l'axe du vent, puis arrêt → manœuvre ratée ; sinon rien.
    // Moins de 3 min de trace après l'arrêt : retour au bord, pas une chute.
    const chute = x => {
      const rx = d180(Vent.a(W, at[x.b].t).dir - x.c); if (Math.abs(rx) < AXE || Math.abs(rx) > 180 - AXE) return;
      let ve = 0; for (let s = x.b; s < x.b + 10; s++) ve += at[s].v / 10;
      const lent = ve * .4, stop = Math.max(.8, ve * .2); let rot = 0, c = x.c, s = x.b, bas = false;
      for (; s + 2 <= n && s < x.b + 45; s++) {
        if (at[s].trou || at[s + 2].trou) return;
        if (s > x.b + 2 && (at[s].v + at[s + 1].v + at[s + 2].v) / 3 < lent) { bas = true; break; }
        const q = cap(at[s], at[s + 2]); if (Math.abs(rot) < 180) rot += d180(q - c); c = q;
      }
      if (!bas || n - s < 180) return;
      const versVent = rot > 0 === rx > 0, r = Math.abs(rot), fin = Math.min(n, s + 12); if (r < (versVent ? Math.abs(rx) : 180 - Math.abs(rx)) + 10) return;
      let e = s; for (let i = x.b; i <= fin; i++) if (at[i].v < at[e].v) e = i; if (at[e].v > stop) return;   // seulement ralenti
      R.push({ t: at[e].t, type: versVent ? 'tack' : 'jibe', ve, vmin: at[e].v, vs: at[fin].v, rot: Math.round(rot), amure: rx > 0 ? 'tribord' : 'babord', arret: true, lat: at[e].lat, lon: at[e].lon, t0: at[x.b].t, t1: at[fin].t });
    };
    for (let k = 1; k <= G.length; k++) {
      const x = G[k - 1], y = G[k]; if (!y || y.a - (x.b + 10) > TROU_MAX) { chute(x); continue; }
      const dir = Vent.a(W, at[x.b].t).dir, rx = d180(dir - x.c), ry = d180(dir - y.c0), ch = Math.abs(d180(y.c0 - x.c)); // > 0 : vent par tribord
      const flou = r => Math.abs(r) < AXE || Math.abs(r) > 180 - AXE;
      const autreAmure = ch >= 60 && (rx > 0 !== ry > 0) || ch >= 100 && (flou(rx) || flou(ry));
      const fin = Math.min(n, y.a + 10);
      let ve = 0; for (let s = x.b; s < x.b + 10; s++) ve += at[s].v / 10;
      // virage suivi depuis la fin du bord ; arrêté dès que le rider n'avance plus (le cap du GPS ne veut plus rien dire)
      const stop = Math.max(0.8, ve * 0.2); let rot = 0, c = x.c, arret = false;
      for (let s = x.b; s + 2 <= fin; s++) {
        const d = dist(at[s], at[s + 2]);
        if (at[s + 2].trou || at[s].trou) continue;
        if (d < 2 * stop || (at[s].v + at[s + 1].v + at[s + 2].v) / 3 < stop) { if (s > x.b + 2) { arret = true; break; } continue; }
        const q = cap(at[s], at[s + 2]); rot += d180(q - c); c = q;
      }
      const versVent = rot > 0 === rx > 0, r = Math.abs(rot);
      if (!autreAmure) {
        // reparti sur le même bord : ratée seulement si le virage avait déjà passé l'axe du vent (tack) ou du vent arrière (jibe)
        if (!arret || r < (versVent ? Math.abs(rx) : 180 - Math.abs(rx)) + 10 || flou(rx)) continue;
      }
      const type = r < ROT_MIN ? 'droit' : versVent ? 'tack' : 'jibe';
      let e = x.b, vmin = Infinity; for (let s = x.b; s <= fin; s++) if (at[s].v < vmin) { vmin = at[s].v; e = s; }
      let vsr = 0; for (let s = y.a; s < y.a + 10; s++) vsr += at[Math.min(n, s)].v / 10;
      R.push({ t: at[e].t, type, ve, vmin, vs: vsr, rot: Math.round(rot), amure: rx > 0 ? 'tribord' : 'babord', arret, lat: at[e].lat, lon: at[e].lon, t0: at[x.b].t, t1: at[fin].t });
    }
    return R;
  }

  // Pointe du virage : point de la manœuvre le plus loin en travers du vent, côté du bord d'entrée (la trace y est dans l'axe du vent).
  // Le long de cet axe, il n'y a souvent pas de maximum : le rider continue à descendre après un jibe, à remonter après un tack.
  // → { t, lat, lon } ; pas de pointe nette (chute, demi-tour) : point de vitesse la plus basse. P : trace, W : vent
  function pointe(P, m, W) {
    const Q = P.filter(p => p.t >= m.t0 && p.t <= m.t1), bas = { t: m.t, lat: m.lat, lon: m.lon }; if (Q.length < 5 || m.type === 'droit') return bas;
    const d = Vent.a(W, m.t).dir * rad, k = Math.cos(m.lat * rad), s = m.amure === 'tribord' ? -1 : 1; let b = 0, mx = -Infinity;
    Q.forEach((p, i) => { const x = s * ((p.lon - m.lon) * k * Math.cos(d) - (p.lat - m.lat) * Math.sin(d)); if (x > mx) { mx = x; b = i; } });
    return b < 2 || b > Q.length - 3 ? bas : { t: Q[b].t, lat: Q[b].lat, lon: Q[b].lon };
  }

  // manœuvres d'une séance, gardées en cache tant que les fichiers et le vent ne changent pas.
  // P : trace déjà lue (facultatif). null : sport sans vent, séance manuelle ou vent inconnu.
  const empreinte = W => { let h = 0; const t = JSON.stringify([W.source, W.pts, W.tr ? W.tr.locs : 0]); for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };
  const cle = (s, W) => [VERSION, s.sources.join('|'), s.t0, s.t1, Math.round(s.dist), empreinte(W)].join(';');
  async function deSeance(s, P) { const c = await complet(s, P, { angle: false }); return c && c.l; }
  // { l : manœuvres, ang : Vent.anglePres } ; angle: false : pas de relecture de la trace pour le seul angle ; reseau: false : vent déjà connu seulement
  async function complet(s, P, { angle = true, reseau = true } = {}) {
    const S = Seances; if (!s || s.manuel || !S.aVent(s.sport)) return null;
    const lire = async () => { if (P) return P; const R = []; for (const x of s.sources) R.push(S.corriger(x, Traces.lire(await S.contenu(x), await S.nomSource(x)))); return P = Traces.fusionner(R).pts; };
    let W = Vent.courant(s.id);
    if (!W && !reseau) return null;
    if (!W) { const p = await lire(); if (p.length < 30) return null; try { await Vent.arome(s.id, p.map(q => ({ lat: q.lat, lon: q.lon, t: q.t })), p[0].t, p[p.length - 1].t); } catch { return null; } W = Vent.courant(s.id); if (!W) return null; }
    const k = 'man:' + s.id, cl = cle(s, W);
    const c = await S.cacheLire(k); if (c && c.cle === cl && (!angle || c.ang !== undefined)) return c;
    const Q = await lire(), sec = t => Q.some(p => p.terre && Math.abs(p.t - t) < 5000), l = detecter(Q, W).filter(m => !sec(m.t)); const r = { cle: cl, l, ang: Vent.anglePres(Q, W) }; await S.cacheEcrire(k, r); return r;
  }
  // l : manœuvres, seuil (m/s) → jibes, tacks { l, n, ok, garde (vitesse mini moyenne des réussis) }, droits (chutes en ligne droite)
  function bilan(l, seuil) {
    const un = type => { const x = l.filter(m => m.type === type), ok = x.filter(m => m.vmin >= seuil); return { l: x, n: x.length, ok: ok.length, garde: ok.length ? ok.reduce((a, m) => a + m.vmin, 0) / ok.length : 0 }; };
    return { jibe: un('jibe'), tack: un('tack'), droits: l.filter(m => m.type === 'droit') };
  }

  // une barre par manœuvre (vitesse la plus basse) ; pointillé : seuil. Couleurs : theme.css, sinon celles du rejeu
  function barres(man, seuil) {
    const l = man.filter(m => m.type !== 'droit'); if (!l.length) return '';
    const mx = Math.max(seuil * 1.5, ...l.map(m => m.vmin)), w = 300 / l.length, y = v => 50 - v / mx * 46, s = y(seuil).toFixed(1);
    return `<svg style="display:block;width:100%;height:52px;margin:8px 0 4px" viewBox="0 0 300 52" preserveAspectRatio="none">${l.map((m, i) => `<rect x="${(i * w + w * .12).toFixed(1)}" width="${(w * .76).toFixed(1)}" y="${Math.min(47, y(m.vmin)).toFixed(1)}" height="${Math.max(3, 50 - y(m.vmin)).toFixed(1)}" fill="${m.vmin >= seuil ? 'var(--ac, #5ee6d6)' : 'var(--warn, #ff9f0a)'}"/>`).join('')}<line x1="0" x2="300" y1="${s}" y2="${s}" stroke="var(--mu, #7fa7ae)" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/></svg>`;
  }

  return { VERSION, cle, detecter, pointe, bords, angles, deSeance, complet, bilan, barres };
})();
