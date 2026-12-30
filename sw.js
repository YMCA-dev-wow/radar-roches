// Service worker du radar : fonctionnement hors ligne.
// Tuiles Litto3D : cache dédié, « cache d'abord » (elles ne changent pas, et survivent aux mises à jour de l'appli).
// Pages, noyau et marée : réseau d'abord, cache en secours. Le marégraphe (autre domaine) passe toujours par le réseau.
const APP = 'radar-app-v115';
const TUILES = 'radar-tuiles';
const BASE = ['radar.html', 'rejeu.html', 'seance.html', 'modif_seance.js', 'regles_matos.js', 'seances.html', 'manuelle.html', 'matos.html', 'seances.js', 'bilan.html', 'bilan.js', 'annee.js', 'meteo_seances.js', 'matos_stats.js', 'completer_matos.js', 'image_seance.js', 'qr_site.png', 'traces.js', 'vent.js', 'manoeuvres.js', 'aide.js', 'manoeuvres.html', 'garmin.js', 'garmin.html', 'resume_perso.html', 'corriger.html', 'comparer.html', 'criteres.js', 'sauvegarde.html', 'sauvegarde.js', 'stockage.html', 'polaires.html', 'polaires.js', 'duo.html', 'duo.js', 'magnetique.js', 'regate.html', 'regate.js', 'achievements.html', 'achievements.js', 'annoter.html', 'vagues.js', 'surf.js', 'donnees/cote.json', 'donnees/lieux.json', 'carte.html', 'courants.js', 'noyau.js', 'theme.css', 'nav.js', 'fonds.js', 'zones.js', 'relief.js', 'nouveautes.js', 'nouveautes.json', 'logo.svg', 'donnees/zones.json']; // les données de chaque zone se mettent en cache à la première lecture

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(APP).then(c => c.addAll(BASE)));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== APP && k !== TUILES).map(k => caches.delete(k)))).then(() => self.clients.claim())
));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  if (/\/donnees[^/]*\/tuiles\//.test(url.pathname)) { // tuiles de toutes les zones (donnees/, donnees_22/…)
    e.respondWith(caches.open(TUILES).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
  } else {
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copie = r.clone(); caches.open(APP).then(c => c.put(e.request, copie)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
