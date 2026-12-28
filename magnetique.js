// Déclinaison magnétique (est positif) d'après le modèle mondial WMM 2025 (NOAA / BGS, domaine public), sans réseau.
// Valable de 2025 à 2030 ; avant, extrapolé avec la variation annuelle du modèle (écart de quelques dixièmes de degré sur les années récentes).
// Les caps de l'appli sont calculés par rapport au nord vrai ; ils ne passent en magnétique qu'à l'affichage.
'use strict';
const Magnetique = (() => {
  // n m g h g' h' (nT, nT/an)
  const C = `1 0 -29351.8 0 12 0|1 1 -1410.8 4545.4 9.7 -21.5|2 0 -2556.6 0 -11.6 0|2 1 2951.1 -3133.6 -5.2 -27.7|2 2 1649.3 -815.1 -8 -12.1|3 0 1361 0 -1.3 0|3 1 -2404.1 -56.6 -4.2 4|3 2 1243.8 237.5 .4 -.3|3 3 453.6 -549.5 -15.6 -4.1|4 0 895 0 -1.6 0|4 1 799.5 278.6 -2.4 -1.1|4 2 55.7 -133.9 -6 4.1|4 3 -281.1 212 5.6 1.6|4 4 12.1 -375.6 -7 -4.4|5 0 -233.2 0 .6 0|5 1 368.9 45.4 1.4 -.5|5 2 187.2 220.2 0 2.2|5 3 -138.7 -122.9 .6 .4|5 4 -142 43 2.2 1.7|5 5 20.9 106.1 .9 1.9|6 0 64.4 0 -.2 0|6 1 63.8 -18.4 -.4 .3|6 2 76.9 16.8 .9 -1.6|6 3 -115.7 48.8 1.2 -.4|6 4 -40.9 -59.8 -.9 .9|6 5 14.9 10.9 .3 .7|6 6 -60.7 72.7 .9 .9|7 0 79.5 0 0 0|7 1 -77 -48.9 -.1 .6|7 2 -8.8 -14.4 -.1 .5|7 3 59.3 -1 .5 -.8|7 4 15.8 23.4 -.1 0|7 5 2.5 -7.4 -.8 -1|7 6 -11.1 -25.1 -.8 .6|7 7 14.2 -2.3 .8 -.2|8 0 23.2 0 -.1 0|8 1 10.8 7.1 .2 -.2|8 2 -17.5 -12.6 0 .5|8 3 2 11.4 .5 -.4|8 4 -21.7 -9.7 -.1 .4|8 5 16.9 12.7 .3 -.5|8 6 15 .7 .2 -.6|8 7 -16.8 -5.2 0 .3|8 8 .9 3.9 .2 .2|9 0 4.6 0 0 0|9 1 7.8 -24.8 -.1 -.3|9 2 3 12.2 .1 .3|9 3 -.2 8.3 .3 -.3|9 4 -2.5 -3.3 -.3 .3|9 5 -13.1 -5.2 0 .2|9 6 2.4 7.2 .3 -.1|9 7 8.6 -.6 -.1 -.2|9 8 -8.7 .8 .1 .4|9 9 -12.9 10 -.1 .1|10 0 -1.3 0 .1 0|10 1 -6.4 3.3 0 0|10 2 .2 0 .1 0|10 3 2 2.4 .1 -.2|10 4 -1 5.3 0 .1|10 5 -.6 -9.1 -.3 -.1|10 6 -.9 .4 0 .1|10 7 1.5 -4.2 -.1 0|10 8 .9 -3.8 -.1 -.1|10 9 -2.7 .9 0 .2|10 10 -3.9 -9.1 0 0|11 0 2.9 0 0 0|11 1 -1.5 0 0 0|11 2 -2.5 2.9 0 .1|11 3 2.4 -.6 0 0|11 4 -.6 .2 0 .1|11 5 -.1 .5 -.1 0|11 6 -.6 -.3 0 0|11 7 -.1 -1.2 0 .1|11 8 1.1 -1.7 -.1 0|11 9 -1 -2.9 -.1 0|11 10 -.2 -1.8 -.1 0|11 11 2.6 -2.3 -.1 0|12 0 -2 0 0 0|12 1 -.2 -1.3 0 0|12 2 .3 .7 0 0|12 3 1.2 1 0 -.1|12 4 -1.3 -1.4 0 .1|12 5 .6 0 0 0|12 6 .6 .6 .1 0|12 7 .5 -.1 0 0|12 8 -.1 .8 0 0|12 9 -.4 .1 0 0|12 10 -.2 -1 -.1 0|12 11 -1.3 .1 0 0|12 12 -.7 .2 -.1 -.1`.split('|').map(l => l.split(' ').map(Number));
  const R = Math.PI / 180, an = t => { const y = new Date(t).getUTCFullYear(), a = Date.UTC(y, 0, 1); return y + (t - a) / (Date.UTC(y + 1, 0, 1) - a); };
  // lat, lon : degrés WGS84 ; annee : décimale ; alt : km. → degrés
  function calcul(lat, lon, annee, alt = 0) {
    const f = lat * R, l = lon * R, A = 6378.137, e2 = .0066943799901413, N = A / Math.sqrt(1 - e2 * Math.sin(f) ** 2);
    const p = (N + alt) * Math.cos(f), z = (N * (1 - e2) + alt) * Math.sin(f), r = Math.hypot(p, z), fg = Math.asin(z / r), c = Math.sin(fg), s = Math.max(1e-6, Math.cos(fg)), dt = annee - 2025;
    const P = [[1]], D = [[0]];   // Legendre, semi-normalisé de Schmidt, et dérivée selon la colatitude
    for (let n = 1; n <= 12; n++) { P[n] = []; D[n] = []; for (let m = 0; m <= n; m++) {
      if (m === n) { const k = n === 1 ? 1 : Math.sqrt((2 * n - 1) / (2 * n)); P[n][m] = k * s * P[n - 1][m - 1]; D[n][m] = k * (s * D[n - 1][m - 1] + c * P[n - 1][m - 1]); }
      else { const a = Math.sqrt((n - 1) ** 2 - m * m), b = Math.sqrt(n * n - m * m), q = m <= n - 2 ? P[n - 2][m] : 0, dq = m <= n - 2 ? D[n - 2][m] : 0;
        P[n][m] = ((2 * n - 1) * c * P[n - 1][m] - a * q) / b; D[n][m] = ((2 * n - 1) * (c * D[n - 1][m] - s * P[n - 1][m]) - a * dq) / b; } } }
    let X = 0, Y = 0, Z = 0;
    for (const [n, m, g0, h0, g1, h1] of C) { const g = g0 + dt * g1, h = h0 + dt * h1, k = (6371.2 / r) ** (n + 2), co = Math.cos(m * l), si = Math.sin(m * l);
      X += k * (g * co + h * si) * D[n][m]; Y += k * m * (g * si - h * co) * P[n][m] / s; Z -= k * (n + 1) * (g * co + h * si) * P[n][m]; }
    const psi = fg - f; return Math.atan2(Y, X * Math.cos(psi) - Z * Math.sin(psi)) / R;
  }
  const garde = new Map();
  // déclinaison au point p { lat, lon, t (ms) } : gardée par quart de degré et par trimestre
  function decl(p) {
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return 0;
    const a = Math.round(an(p.t || Date.now()) * 4) / 4, la = Math.round(p.lat * 4) / 4, lo = Math.round(p.lon * 4) / 4, k = la + ',' + lo + ',' + a;
    if (!garde.has(k)) garde.set(k, calcul(la, lo, a)); return garde.get(k);
  }
  const tour = x => ((x % 360) + 360) % 360;
  return { calcul, decl, mag: (cap, p) => tour(cap - decl(p)), vrai: (cap, p) => tour(cap + decl(p)) };
})();
