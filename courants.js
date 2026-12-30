// Courant de marée de surface en un point et à une heure : atlas 2D du Shom (outils/courants.py → donnees/courants/).
// Chaque atlas donne u (est) et v (nord) par pas de 30 min ou 1 h, de 6 h avant à 6 h après la pleine mer d'un port, pour les
// coefficients 45 et 95. Ici : heure rapportée aux deux pleines mers qui encadrent l'instant, coefficient du jour interpolé.
// Ne tient compte ni du vent, ni des vagues, ni des crues. Direction : où porte le courant (l'inverse du vent).
// La page fournit les marées : pleinesMers(marégraphe, t) → [{ t, coef }, { t, coef }] (avant et après t), ou null.
'use strict';
const Courants = (() => {
  const H = 36e5, MAX = 1.2;   // MAX : km, au-delà le point n'est pas couvert (rivière, terre)
  let idxP = null; const charge = new Map();
  const index = () => idxP || (idxP = fetch('donnees/courants/index.json').then(r => { if (!r.ok) throw new Error('atlas absent'); return r.json(); }).catch(e => { idxP = null; throw e; }));
  function lire(a, unite) {
    if (!charge.has(a.id)) charge.set(a.id, fetch(`donnees/courants/${a.id}.bin`).then(r => { if (!r.ok) throw new Error('atlas absent'); return r.arrayBuffer(); }).then(b => {
      const nm = Math.ceil(a.nx * a.ny / 8), bits = new Uint8Array(b, 0, nm), num = new Int32Array(a.nx * a.ny).fill(-1); let k = 0;
      for (let i = 0; i < num.length; i++) if (bits[i >> 3] >> (i & 7) & 1) num[i] = k++;
      if (k !== a.n || b.byteLength !== nm + 2 * a.nt * 2 * k) throw new Error('atlas illisible');
      return { ...a, unite, num, d: new Int8Array(b, nm) };
    }).catch(e => { charge.delete(a.id); throw e; }));
    return charge.get(a.id);
  }
  const dedans = (a, la, lo, m = 0) => la >= a.la0 - m && la <= a.la0 + a.dla * (a.ny - 1) + m && lo >= a.lo0 - m && lo <= a.lo0 + a.dlo * (a.nx - 1) + m;
  // cases et poids pour un point : les 4 voisines en mer, sinon la plus proche à moins de MAX km → { c: [[case, poids]…], km }
  function cases(A, la, lo) {
    const y = (la - A.la0) / A.dla, x = (lo - A.lo0) / A.dlo, y0 = Math.floor(y), x0 = Math.floor(x), k = Math.cos(la * Math.PI / 180) * 111.2, c = []; let s = 0;
    const n = (j, i) => j < 0 || i < 0 || j >= A.ny || i >= A.nx ? -1 : A.num[j * A.nx + i];
    for (const j of [y0, y0 + 1]) for (const i of [x0, x0 + 1]) { const q = n(j, i), p = (1 - Math.abs(y - j)) * (1 - Math.abs(x - i)); if (q >= 0 && p > 0) { c.push([q, p]); s += p; } }
    if (s > .3) return { c: c.map(([q, p]) => [q, p / s]), km: 0 };
    const rj = Math.ceil(MAX / (A.dla * 111.2)), ri = Math.ceil(MAX / (A.dlo * k)); let b = null, d = MAX;
    for (let j = y0 - rj; j <= y0 + rj + 1; j++) for (let i = x0 - ri; i <= x0 + ri + 1; i++) { const q = n(j, i); if (q < 0) continue; const e = Math.hypot((j - y) * A.dla * 111.2, (i - x) * A.dlo * k); if (e < d) { d = e; b = q; } }
    return b == null ? null : { c: [[b, 1]], km: d };
  }
  // atlas prêt pour un point : le premier (ordre de l'index) qui le couvre ; null si aucun
  async function pour(la, lo) {
    const I = await index();
    for (const a of I.atlas) if (dedans(a, la, lo, .01)) { const A = await lire(a, I.unite), p = cases(A, la, lo); if (p) return { A, ...p }; }
    return null;
  }
  // courant d'une case à h heures de la pleine mer (-6 à 6), au coefficient donné ; entre 45 et 95 : interpolé, au-delà : prolongé (20 à 120)
  function table(A, q, h, coef) {
    const n = A.nt - 1, x = Math.max(0, Math.min(n, (h + 6) / 12 * n)), i = Math.min(n - 1, Math.floor(x)), f = x - i, w = (Math.max(20, Math.min(120, coef)) - 45) / 50, v = (c, t, k) => A.d[((c * A.nt + t) * 2 + k) * A.n + q];
    return [0, 1].map(k => { const a = v(0, i, k) * (1 - f) + v(0, i + 1, k) * f, b = v(1, i, k) * (1 - f) + v(1, i + 1, k) * f; return (a + w * (b - a)) * A.unite; });
  }
  // [u, v] en m/s ; pm : les deux pleines mers qui encadrent t. À mi-chemin entre elles, fondu d'une heure de l'une à l'autre
  function uv(A, c, t, pm) {
    const [a, b] = pm, w = Math.max(0, Math.min(1, (t - (a.t + b.t) / 2) / H + .5)); let u = 0, v = 0;
    for (const [q, p] of c) { const x = w < 1 ? table(A, q, (t - a.t) / H, a.coef) : [0, 0], y = w > 0 ? table(A, q, (t - b.t) / H, b.coef) : [0, 0]; u += p * (x[0] * (1 - w) + y[0] * w); v += p * (x[1] * (1 - w) + y[1] * w); }
    return [u, v];
  }
  const polaire = ([u, v]) => ({ v: Math.hypot(u, v), dir: (Math.atan2(u, v) * 180 / Math.PI + 360) % 360 });
  return { pour, index, lire, dedans, uv, polaire };
})();
