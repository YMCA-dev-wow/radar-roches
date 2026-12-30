// Sauvegarde complète de l'appli dans un fichier .zip (sauvegarde.html), et restauration, par exemple sur un nouveau téléphone.
// Archive lisible par n'importe quel outil zip :
//   sauvegarde.json   { format, date, version, seances, journaux… }           écrit en premier
//   reglages.json     localStorage (profils, sports, matos, modifications des séances, vent, roches…), sauf EXCLUS
//   fichiers.json     [{ id, nom, type, taille, ajoute, titre, bin, chemin }]  fichiers importés (IndexedDB)
//   seances/…         ces fichiers, tels quels ; journaux/… et bruts/… : journaux du radar (fichiers Android)
//   caches.json, captures.json   rivages OpenStreetMap et météo déjà reçus ; captures de carte de l'éditeur de roches
// Pas dedans : clé Garmin (chiffrée par ce téléphone), relief des zones (à retélécharger), chiffres calculés (refaits à l'ouverture).
// Tout passe morceau par morceau (un fichier à la fois en mémoire) : des centaines de séances tiennent sur un petit téléphone.
// Dépend de seances.js. Android : SauvegardePlugin.
'use strict';
const Sauvegarde = (() => {
  const S = Seances, FORMAT = 1, enc = new TextEncoder(), dec = new TextDecoder();
  // propres à ce téléphone, ou à ne pas confier à un fichier : canal de mise à jour, session de modération, conditions (à relire)
  const EXCLUS = /^(maj\.|radar\.maj\.|moderation\.|radar\.conditions$)/;
  let natifP = null;
  const N = () => S.APPLI ? (natifP = natifP || window.Capacitor.registerPlugin('Sauvegarde')) : null;
  const JN = () => window.journalNatif = window.journalNatif || window.Capacitor.registerPlugin('Journal');

  // ---------- bases du navigateur ----------
  const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  async function base(nom, version, creer) {
    const r = indexedDB.open(nom, version); r.onupgradeneeded = () => creer(r.result); return req(r);
  }
  const bSeances = () => base('radar-seances', 1, d => { d.createObjectStore('fichiers'); d.createObjectStore('resumes'); });
  const bCaptures = () => base('roches-sillon', 1, d => d.createObjectStore('captures', { keyPath: 'id' }));
  const lire = (d, m, f) => req(f(d.transaction(m, 'readonly').objectStore(m)));
  const ecrire = (d, m, f) => new Promise((ok, ko) => { const t = d.transaction(m, 'readwrite'); f(t.objectStore(m)); t.oncomplete = ok; t.onerror = t.onabort = () => ko(t.error || new Error('écriture refusée')); });

  // ---------- zip ----------
  const TC = new Uint32Array(256).map((_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i; });
  const crc32 = u => { let c = ~0; for (let i = 0; i < u.length; i++) c = TC[(c ^ u[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const flux = async (u, F) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new F('deflate-raw'))).arrayBuffer());
  const octets = d => typeof d === 'string' ? enc.encode(d) : d instanceof Uint8Array ? d : new Uint8Array(d);
  // sortie(u8) : reçoit l'archive par morceaux, dans l'ordre
  function zip(sortie) {
    const entrees = []; let pos = 0;
    const d0 = new Date(), dt = ((d0.getFullYear() - 1980) << 25 | (d0.getMonth() + 1) << 21 | d0.getDate() << 16 | d0.getHours() << 11 | d0.getMinutes() << 5 | d0.getSeconds() >> 1) >>> 0;
    const envoi = async u => { await sortie(u); pos += u.length; };
    const tete = (sig, e, n) => { const b = new Uint8Array(n), v = new DataView(b.buffer), k = sig === 0x02014b50 ? 2 : 0; v.setUint32(0, sig, true); if (k) v.setUint16(4, 20, true);
      v.setUint16(4 + k, 20, true); v.setUint16(6 + k, 0x800, true); v.setUint16(8 + k, e.meth, true); v.setUint32(10 + k, dt, true); v.setUint32(14 + k, e.crc, true); v.setUint32(18 + k, e.nc, true); v.setUint32(22 + k, e.n, true); v.setUint16(26 + k, e.nom.length, true); return [b, v]; };
    return {
      async ajouter(nom, data) {
        const u = octets(data), e = { nom: enc.encode(nom), crc: crc32(u), n: u.length, meth: 0, pos }; let z = u;
        if (!/\.gz$/.test(nom) && typeof CompressionStream !== 'undefined') try { const c = await flux(u, CompressionStream); if (c.length < u.length) { z = c; e.meth = 8; } } catch { /* rangé sans compression */ }
        e.nc = z.length; entrees.push(e);
        await envoi(tete(0x04034b50, e, 30)[0]); await envoi(e.nom); await envoi(z);
      },
      async finir() {
        const deb = pos;
        for (const e of entrees) { const [b, v] = tete(0x02014b50, e, 46); v.setUint32(42, e.pos, true); await envoi(b); await envoi(e.nom); }
        const b = new Uint8Array(22), v = new DataView(b.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(8, entrees.length, true); v.setUint16(10, entrees.length, true); v.setUint32(12, pos - deb, true); v.setUint32(16, deb, true);
        await envoi(b); return pos;
      },
    };
  }
  // lecture d'une archive (File) sans la charger en entier → { noms, lire(nom) → Uint8Array, texte(nom) }
  async function dezip(f) {
    const lu = async (a, b) => new Uint8Array(await f.slice(a, b).arrayBuffer());
    const q = Math.max(0, f.size - 65557), fin = await lu(q, f.size), vf = new DataView(fin.buffer);
    let e = fin.length - 22; while (e >= 0 && vf.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('ce fichier n’est pas une archive complète');
    const n = vf.getUint16(e + 10, true), deb = vf.getUint32(e + 16, true), c = await lu(deb, deb + vf.getUint32(e + 12, true)), v = new DataView(c.buffer), M = new Map();
    for (let i = 0, p = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('archive abîmée');
      const ln = v.getUint16(p + 28, true); M.set(dec.decode(c.subarray(p + 46, p + 46 + ln)), { meth: v.getUint16(p + 10, true), crc: v.getUint32(p + 16, true), nc: v.getUint32(p + 20, true), pos: v.getUint32(p + 42, true) });
      p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    const lire = async nom => {
      const x = M.get(nom); if (!x) throw new Error(nom + ' manque dans l’archive');
      const h = new DataView((await lu(x.pos, x.pos + 30)).buffer), a = x.pos + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      let u = await lu(a, a + x.nc); if (x.meth === 8) u = await flux(u, DecompressionStream);
      if (crc32(u) !== x.crc) throw new Error(nom + ' est abîmé'); return u;
    };
    return { noms: [...M.keys()], lire, texte: async nom => dec.decode(await lire(nom)) };
  }

  // ---------- échanges avec Android ----------
  const enB64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const deB64 = t => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const BLOC = 768 * 1024;   // multiple de 3 : base64 sans remplissage au milieu
  async function lireNatif(nom, brut, taille) {
    const u = new Uint8Array(taille); let p = 0;
    while (p < taille) { const m = deB64((await N().lire({ nom, brut, debut: p, n: Math.min(BLOC, taille - p) })).base64); if (!m.length) break; u.set(m, p); p += m.length; }
    return u.subarray(0, p);
  }
  async function ecrireNatif(nom, brut, u, date) {
    for (let p = 0; p === 0 || p < u.length; p += BLOC) await N().restaurer({ nom, brut, date, base64: enB64(u.subarray(p, p + BLOC)), debut: p === 0, fin: p + BLOC >= u.length });
  }

  // ---------- sauvegarder ----------
  const reglages = () => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!EXCLUS.test(k)) o[k] = localStorage.getItem(k); } return o; };
  const propre = s => String(s || '').replace(/[^A-Za-z0-9._ -]/g, '_').slice(-80);
  // progres(fait, total) → { nom, taille, seances, journaux, blob (site seulement) }
  async function creer(progres = () => {}) {
    const d = await bSeances(), cles = await lire(d, 'fichiers', s => s.getAllKeys()), jo = S.APPLI ? (await JN().liste()).journaux || [] : [];
    const D = new Date(), p2 = n => String(n).padStart(2, '0'), nom = `radar_roches_sauvegarde_${D.getFullYear()}-${p2(D.getMonth() + 1)}-${p2(D.getDate())}_${p2(D.getHours())}h${p2(D.getMinutes())}.zip`;
    const morceaux = []; let att = [], nAtt = 0;
    const vider = async () => { if (!nAtt) return; const u = new Uint8Array(nAtt); let p = 0; for (const x of att) { u.set(x, p); p += x.length; } att = []; nAtt = 0;
      if (S.APPLI) for (let q = 0; q < u.length; q += BLOC) await N().ecrire({ nom, base64: enB64(u.subarray(q, q + BLOC)) }); else morceaux.push(new Blob([u])); };
    if (S.APPLI) await N().commencer({ nom });
    const Z = zip(async u => { att.push(u); nAtt += u.length; if (nAtt >= BLOC) await vider(); });
    const V = await fetch('version.json').then(r => r.ok ? r.json() : null).catch(() => null), nS = (await S.liste()).length, total = cles.length + jo.length; let fait = 0;
    await Z.ajouter('sauvegarde.json', JSON.stringify({ format: FORMAT, date: Date.now(), version: V ? V.version + '.' + V.construction : 'site', seances: nS, fichiers: cles.length, journaux: jo.length }));
    await Z.ajouter('reglages.json', JSON.stringify(reglages()));
    const F = [];
    for (const id of cles) {
      const f = await lire(d, 'fichiers', s => s.get(id)); progres(fait++, total); if (!f) continue;
      const { data, ...m } = f, bin = typeof data !== 'string', chemin = 'seances/' + propre(id) + '_' + propre(f.nom || 'seance'); F.push({ id, ...m, bin, chemin });
      await Z.ajouter(chemin, data);
    }
    await Z.ajouter('fichiers.json', JSON.stringify(F));
    for (const j of jo) {
      progres(fait++, total); await Z.ajouter('journaux/' + j.nom, await lireNatif(j.nom, false, j.taille));
      if (j.brut) await Z.ajouter('bruts/' + j.nom, await lireNatif(j.nom, true, j.brut));
    }
    await Z.ajouter('journaux.json', JSON.stringify(jo.map(j => ({ nom: j.nom, date: j.date }))));
    const C = {}; for (const k of await lire(d, 'resumes', s => s.getAllKeys())) if (/^(osm1|meteo|houle):/.test(k)) C[k] = await lire(d, 'resumes', s => s.get(k));
    await Z.ajouter('caches.json', JSON.stringify(C));
    try { const c = await lire(await bCaptures(), 'captures', s => s.getAll()); if (c.length) await Z.ajouter('captures.json', JSON.stringify(c)); } catch { /* éditeur jamais ouvert */ }
    const taille = await Z.finir(); await vider(); progres(total, total);
    try { localStorage.setItem('radar.sauvegarde', JSON.stringify({ t: Date.now(), seances: nS })); } catch {}
    return { nom, taille, seances: nS, journaux: jo.length, blob: S.APPLI ? null : new Blob(morceaux, { type: 'application/zip' }) };
  }
  // Android : fenêtre de partage (Drive, e-mail…), ou choix du dossier ; site : téléchargement
  const partager = r => N().partager({ nom: r.nom });
  async function enregistrer(r) {
    if (S.APPLI) return (await N().enregistrer({ nom: r.nom })).fait;
    const a = document.createElement('a'); a.href = URL.createObjectURL(r.blob); a.download = r.nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
  }

  // ---------- restaurer ----------
  async function ouvrir(file) {
    const z = await dezip(file); if (!z.noms.includes('sauvegarde.json')) throw new Error('ce fichier n’est pas une sauvegarde de Radar roches');
    const info = JSON.parse(await z.texte('sauvegarde.json')); if (info.format > FORMAT) throw new Error('sauvegarde faite par une version plus récente : mets d’abord l’appli à jour');
    return { z, info };
  }
  const cleF = f => f.nom + '|' + f.taille + (f.type === 'collegue' ? '|' + f.qui : '');   // la trace d'un collègue n'est jamais prise pour une séance
  const obj = t => { try { return JSON.parse(t); } catch { return null; } };
  // A : { z, info } ; remplacer : les réglages et modifications de la sauvegarde l'emportent (sinon ceux du téléphone, complétés).
  // Aucune séance du téléphone n'est supprimée. → { seances, deja, erreurs }
  async function restaurer(A, remplacer, progres = () => {}) {
    const { z } = A, d = await bSeances(), F = JSON.parse(await z.texte('fichiers.json')), R = JSON.parse(await z.texte('reglages.json')), JO = z.noms.includes('journaux.json') ? JSON.parse(await z.texte('journaux.json')) : [];
    const ici = new Set(await lire(d, 'fichiers', s => s.getAllKeys())), memes = new Map(), ids = new Map(), out = { seances: 0, deja: 0, erreurs: [] };
    for (const k of ici) { const f = await lire(d, 'fichiers', s => s.get(k)); if (f && f.type !== 'manuel') memes.set(cleF(f), k); }
    const total = F.length + JO.length; let fait = 0; const venus = new Set(), neufs = new Set(), duos = [];
    for (const { id, chemin, bin, ...m } of F) {
      progres(fait++, total);
      try {
        const autre = ici.has(id) ? id : memes.get(cleF(m));   // même fichier déjà importé ici sous un autre numéro
        if (autre) { if (autre !== id) ids.set('f:' + id, 'f:' + autre); out.deja++; venus.add('f:' + autre); continue; }
        const u = await z.lire(chemin); await ecrire(d, 'fichiers', s => s.put({ ...m, data: bin ? u.slice().buffer : dec.decode(u) }, id)); venus.add('f:' + id); neufs.add('f:' + id); if (m.type === 'collegue') duos.push(id); else out.seances++;
      } catch (e) { out.erreurs.push(m.nom + ' : ' + e.message); }
    }
    const jIci = new Set(S.APPLI ? ((await JN().liste()).journaux || []).map(j => j.nom) : []);
    for (const j of JO) {
      progres(fait++, total);
      try {
        if (S.APPLI) {
          if (jIci.has(j.nom)) out.deja++;
          else { await ecrireNatif(j.nom, false, await z.lire('journaux/' + j.nom), j.date); if (z.noms.includes('bruts/' + j.nom)) await ecrireNatif(j.nom, true, await z.lire('bruts/' + j.nom), j.date); neufs.add('j:' + j.nom); out.seances++; }
          venus.add('j:' + j.nom);
        } else {   // site : les journaux du téléphone deviennent des fichiers importés
          const id = 'jr_' + j.nom; ids.set('j:' + j.nom, 'f:' + id); venus.add('f:' + id); if (ici.has(id)) { out.deja++; continue; }
          const u = await z.lire('journaux/' + j.nom); await ecrire(d, 'fichiers', s => s.put({ nom: j.nom, type: 'journal', data: dec.decode(u), taille: u.length, ajoute: j.date }, id)); neufs.add('f:' + id); out.seances++;
        }
      } catch (e) { out.erreurs.push(j.nom + ' : ' + e.message); }
    }
    // numéros de séances changés : groupes « g:<source> » compris
    const id2 = k => k.startsWith('g:') ? 'g:' + id2(k.slice(2)) : ids.get(k) || k, cles = (o, f = x => x) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [id2(k), f(v)]));
    for (const id of duos) { const f = await lire(d, 'fichiers', s => s.get(id)); if (f && ids.has(f.pour)) await ecrire(d, 'fichiers', s => s.put({ ...f, pour: ids.get(f.pour) }, id)); }   // trace d'un collègue : rattachée au nouveau numéro de la séance
    const fondre = (a, b) => remplacer ? { ...a, ...b } : { ...b, ...a };   // a : téléphone, b : sauvegarde
    const parId = (a, b) => { const P = remplacer ? [b, a] : [a, b], v = new Set(P[0].map(x => x.id)); return [...P[0], ...P[1].filter(x => !v.has(x.id))]; };
    const poser = (k, v) => { try { localStorage.setItem(k, v); } catch { if (!out.erreurs.includes('mémoire des réglages pleine')) out.erreurs.push('mémoire des réglages pleine'); } };
    for (const [k, v] of Object.entries(R)) {
      if (EXCLUS.test(k) || k === 'radar.sauvegarde') continue;
      const t = localStorage.getItem(k), a = t == null ? null : obj(t), b = obj(v);
      if (k === 'radar.seances.meta' && b) {
        const m = a || {}, g0 = cles(b.groupes, l => l.map(id2)), gA = m.groupes || {}, pris = new Set(Object.values(remplacer ? g0 : gA).flat()), g = remplacer ? { ...g0 } : { ...gA };
        for (const [x, l] of Object.entries(remplacer ? gA : g0)) if (!l.some(q => pris.has(q))) g[x] = l;   // une source ne peut être que dans un groupe
        // séances supprimées : ce que la sauvegarde ramène redevient visible, sauf si elle le tenait déjà pour supprimé
        const supB = (b.supprimes || []).map(id2), sup = new Set([...supB, ...(m.supprimes || []).filter(x => !venus.has(x))]);
        poser(k, JSON.stringify({ ...b, ...m, seances: fondre(m.seances || {}, cles(b.seances)), corr: fondre(m.corr || {}, cles(b.corr)), groupes: g, supprimes: [...sup] }));
      } else if (k === 'radar.terre' && b) poser(k, JSON.stringify({ ...cles(b), ...(a || {}) }));
      else if ((k === 'radar.sports' || k === 'carte.spots') && Array.isArray(a) && Array.isArray(b)) poser(k, JSON.stringify(parId(a, b)));
      else if (k === 'radar.quiver' && a && b && a.categories && b.categories) {
        const c = parId(a.categories, b.categories).map(x => { const p = a.categories.find(q => q.id === x.id), q = b.categories.find(y => y.id === x.id); return p && q ? { ...x, items: parId(p.items || [], q.items || []) } : x; });
        poser(k, JSON.stringify({ ...(remplacer ? b : a), categories: c }));
      } else if (/^radar\.(vent|regate)\./.test(k)) { const n = k.indexOf('.', 6) + 1, x = k.slice(0, n) + id2(k.slice(n)); if (remplacer || localStorage.getItem(x) == null) poser(x, v); }
      else if (remplacer || t == null) poser(k, v);
    }
    if (z.noms.includes('caches.json')) { const C = obj(await z.texte('caches.json')) || {}; await ecrire(d, 'resumes', s => { for (const [k, v] of Object.entries(C)) { const i = k.indexOf(':') + 1; s.put(v, k.slice(0, i) + id2(k.slice(i))); } }); }
    // chiffres calculés des séances ramenées : à refaire avec leurs corrections
    const cl = await lire(d, 'resumes', s => s.getAllKeys()); await ecrire(d, 'resumes', s => { for (const k of cl) if (!/^(osm1|meteo|houle):/.test(k)) s.delete(k); });
    if (z.noms.includes('captures.json')) try { const c = JSON.parse(await z.texte('captures.json')); await ecrire(await bCaptures(), 'captures', s => { for (const x of c) s.put(x); }); } catch (e) { out.erreurs.push('captures de carte : ' + e.message); }
    progres(total, total); try { sessionStorage.setItem('seances.corrige', Date.now()); } catch {}
    return out;
  }
  const derniere = () => obj(localStorage.getItem('radar.sauvegarde'));
  return { creer, partager, enregistrer, ouvrir, restaurer, derniere };
})();
