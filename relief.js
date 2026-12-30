// Relief des zones publié en paquets (outils/preparer_site.py) sur un site à part, radar-roches-relief (il ne change qu'à
// l'ajout d'une zone ; le site principal reste léger) : <dossier>/relief.json (index) et relief_N.pack (PNG des tuiles mis
// bout à bout). Une tuile = une requête « Range » sur son paquet (GitHub Pages les accepte, en-tête CORS ouvert).
// Sert au web (radar, rejeu, éditeur) et, dans l'appli, au relief d'une zone pas encore téléchargée (essais à terre, rejeu).
// Sans index (essais locaux sur le dossier de travail), les tuiles séparées <dossier>/tuiles/z/x/y.png sont lues.
// Web : chaque tuile lue est gardée dans le cache « radar-tuiles » sous son adresse de tuile (hors ligne).
'use strict';
const Relief = (() => {
  const RELIEF = 'https://ymca-dev-wow.github.io/radar-roches-relief/';
  const appli = !!(window.androidBridge || (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()));
  // essais sur le PC (serveur local du dossier de travail) : tuiles séparées locales ; sinon le site du relief
  const local = !appli && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const base = local ? '' : RELIEF;
  const index = new Map();
  function lireIndex(dossier) {
    if (!index.has(dossier)) index.set(dossier, fetch(base + dossier + '/relief.json').then(r => r.ok ? r.json() : null).catch(() => null));
    return index.get(dossier);
  }
  const cache = () => (!appli && 'caches' in window ? caches.open('radar-tuiles').catch(() => null) : Promise.resolve(null));
  // PNG de la tuile k ('x/y') de la zone (Blob), null si la zone n'a pas de tuile à cet endroit
  async function blob(dossier, zoom, k) {
    const cle = new URL(base + dossier + '/tuiles/' + zoom + '/' + k + '.png', location.href).href;
    const c = await cache();
    if (c) { const hit = await c.match(cle).catch(() => null); if (hit) return hit.blob(); }
    const idx = await lireIndex(dossier);
    let b;
    if (!idx) { // ancien format : une tuile par fichier
      const r = await fetch(cle); if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status);
      b = await r.blob();
    } else {
      const e = idx.tuiles[k]; if (!e) return null;
      const [p, debut, n] = e;
      const r = await fetch(base + dossier + '/' + idx.packs[p].nom, { headers: { Range: `bytes=${debut}-${debut + n - 1}` } });
      if (r.status === 206) b = await r.blob();
      else if (r.ok) b = (await r.blob()).slice(debut, debut + n);   // serveur qui ignore « Range » (paquet entier)
      else throw new Error('HTTP ' + r.status);
      b = new Blob([b], { type: 'image/png' });
    }
    if (c) c.put(cle, new Response(b, { headers: { 'Content-Type': 'image/png' } })).catch(() => {});
    return b;
  }
  // Pixels RVBA (Uint8ClampedArray 256×256×4) d'une tuile ; null si absente
  async function pixels(dossier, zoom, k) {
    const b = await blob(dossier, zoom, k);
    return b ? decoder(b) : null;
  }
  async function decoder(b) {
    if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
      // fonctionne page cachée (écran éteint), contrairement à <img>
      const bmp = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0); if (bmp.close) bmp.close();
      return g.getImageData(0, 0, 256, 256).data;
    }
    const url = URL.createObjectURL(b);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
      const c = document.createElement('canvas'); c.width = c.height = 256;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, 256, 256).data;
    } finally { URL.revokeObjectURL(url); }
  }
  // Vue large (Repérage, zooms 12 à 14) : versions allégées préparées par outils/relief_large.py, <dossier>/large.json et large.pack.
  // Lues en ligne à la demande, gardées dans le cache du téléphone (« radar-tuiles »), appli comprise. Erreur si rien n'est joignable.
  const baseL = local ? 'site_relief/' : RELIEF, larges = new Map(), garde = () => ('caches' in window ? caches.open('radar-tuiles').catch(() => null) : Promise.resolve(null));
  function indexLarge(dossier) {
    if (!larges.has(dossier)) {
      const u = new URL(baseL + dossier + '/large.json', location.href).href, p = (async () => {
        const c = await garde();
        try { const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); if (c) c.put(u, r.clone()).catch(() => {}); return await r.json(); }
        catch (e) { const h = c && await c.match(u).catch(() => null); if (h) return h.json(); throw e; }
      })();
      larges.set(dossier, p); p.catch(() => larges.delete(dossier));
    }
    return larges.get(dossier);
  }
  // { d: pixels RVBA, idx } de la tuile « z/x/y » ; null si la zone n'a rien à cet endroit
  async function large(dossier, k) {
    const idx = await indexLarge(dossier), e = idx.tuiles[k]; if (!e) return null;
    const cle = new URL(baseL + dossier + '/large/' + k + '.png?v=' + idx.version, location.href).href, c = await garde(), h = c && await c.match(cle).catch(() => null);
    let b = h && await h.blob();
    if (!b) {
      const r = await fetch(baseL + dossier + '/large.pack?v=' + idx.version, { headers: { Range: `bytes=${e[0]}-${e[0] + e[1] - 1}` } }); if (!r.ok) throw new Error('HTTP ' + r.status);
      b = await r.blob(); if (r.status !== 206) b = b.slice(e[0], e[0] + e[1]);
      b = new Blob([b], { type: 'image/png' }); if (c) c.put(cle, new Response(b, { headers: { 'Content-Type': 'image/png' } })).catch(() => {});
    }
    return { d: await decoder(b), idx };
  }
  return { base, appli, lireIndex, blob, pixels, large };
})();
