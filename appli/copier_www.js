// Copie les pages web du radar (dossier parent) dans www/, que Capacitor embarque dans l'APK.
const fs = require('fs'), path = require('path');
const src = path.resolve(__dirname, '..'), dst = path.join(__dirname, 'www');
const FICHIERS = ['index.html', 'plus.html', 'zones.js', 'theme.css', 'nav.js', 'fonds.js', 'nouveautes.js', 'nouveautes.json', 'journal.js', 'logo.svg', 'notice.html', 'guide.html', 'securite.html', 'maj.js', 'relief.js', 'radar.html', 'rejeu.html', 'seance.html', 'modif_seance.js', 'regles_matos.js', 'seances.html', 'manuelle.html', 'matos.html', 'seances.js', 'bilan.html', 'bilan.js', 'annee.js', 'meteo_seances.js', 'matos_stats.js', 'completer_matos.js', 'image_seance.js', 'qr_site.png', 'traces.js', 'vent.js', 'manoeuvres.js', 'aide.js', 'manoeuvres.html', 'garmin.js', 'garmin.html', 'resume_perso.html', 'corriger.html', 'comparer.html', 'criteres.js', 'sauvegarde.html', 'sauvegarde.js', 'stockage.html', 'polaires.html', 'polaires.js', 'duo.html', 'duo.js', 'magnetique.js', 'courants.js', 'regate.html', 'regate.js', 'achievements.html', 'achievements.js', 'annoter.html', 'vagues.js', 'surf.js', 'carte.html', 'noyau.js', 'diagnostic.js', 'editeur_zones.html', 'donnees/zones.json',
  'donnees/montres.json', 'donnees/cote.json', 'donnees/lieux.json', 'donnees/courants/index.json', 'donnees/courants/golfe.bin', 'donnees/courants/bretagne_nord.bin', 'donnees/courants/finistere.bin', 'donnees/courants/gascogne.bin', 'donnees/exemples/exemple1.jsonl', 'donnees/exemples/exemple2.jsonl']; // applis montre (.prg) : téléchargées depuis le site, pas embarquées dans l'APK
// données de chaque zone décrite dans donnees/zones.json : méta, têtes de roche, marées, tuiles
const ZONES = JSON.parse(fs.readFileSync(path.join(src, 'donnees', 'zones.json'), 'utf8'));
for (const z of ZONES) {
  FICHIERS.push(z.dossier + '/meta.json', ...z.jauges.flatMap(j => ['json', 'bin'].map(e => `${z.dossier}/maree/${j.fichier}.${e}`)));
  if (fs.existsSync(path.join(src, z.dossier, 'tetes_auto.geojson'))) FICHIERS.push(z.dossier + '/tetes_auto.geojson');
}
fs.rmSync(dst, { recursive: true, force: true });
for (const f of FICHIERS) {
  fs.mkdirSync(path.dirname(path.join(dst, f)), { recursive: true });
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
}
// relief (tuiles) : plus embarqué, téléchargé zone par zone dans l'appli (Plus → Zones, ZonesPlugin)
// bibliothèque Capacitor (registerPlugin…), chargée avant noyau.js dans les pages de l'appli seulement
fs.copyFileSync(path.join(__dirname, 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js'), path.join(dst, 'capacitor.js'));
for (const [page, script] of [['radar.html', 'noyau.js'], ['rejeu.html', 'noyau.js'], ['bilan.html', 'relief.js'], ['seances.html', 'traces.js'], ['comparer.html', 'traces.js'], ['seance.html', 'traces.js'], ['manuelle.html', 'traces.js'], ['plus.html', 'maj.js'], ['carte.html', 'fonds.js'], ['matos.html', 'traces.js'], ['garmin.html', 'traces.js'], ['corriger.html', 'traces.js'], ['annoter.html', 'traces.js'], ['sauvegarde.html', 'traces.js'], ['polaires.html', 'traces.js'], ['stockage.html', 'traces.js'], ['duo.html', 'traces.js'], ['regate.html', 'traces.js']]) {
  const p = path.join(dst, page), html = fs.readFileSync(p, 'utf8'), balise = `<script src="${script}"></script>`;
  if (!html.includes(balise)) throw new Error(page + ' : balise ' + script + ' introuvable');
  fs.writeFileSync(p, html.replace(balise, '<script src="capacitor.js"></script>\n' + balise));
}
// l'appli s'ouvre directement sur le radar (l'accueil web, orienté ordinateur, n'y sert pas)
fs.writeFileSync(path.join(dst, 'index.html'), '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=radar.html"><script>location.replace("radar.html")</script>');
fs.writeFileSync(path.join(dst, 'version.txt'), process.env.GITHUB_RUN_NUMBER || 'locale');
// version affichée : génération.jalon (appli/version.json) + construction, ex. 0.8.71 (affichée « v0.8 (71) »)
const V = JSON.parse(fs.readFileSync(path.join(__dirname, 'version.json'), 'utf8'));
// canal : « testeurs » (publication voulue) ou « dev » (chaque mise à jour) ; l'appli cherche ses mises à jour sur son canal
fs.writeFileSync(path.join(dst, 'version.json'), JSON.stringify({ version: `${V.generation}.${V.jalon}`, construction: +(process.env.GITHUB_RUN_NUMBER || 0),
  canal: process.env.CANAL || 'dev' }));
console.log('www prêt');
