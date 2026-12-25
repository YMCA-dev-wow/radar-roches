// Lecture des traces (FIT, GPX, journal du téléphone) et chiffres d'une séance, communs au rejeu (rejeu.html)
// et à la liste des séances (seances.html). Aucune dépendance : fonctions pures sur le contenu du fichier.
'use strict';
const Traces = (() => {
  const EPOCH = 631065600000, SEMI = 180 / 2 ** 31;
  const distM = (a, b) => Math.hypot((b.lon - a.lon) * 111320 * Math.cos(a.lat * Math.PI / 180), (b.lat - a.lat) * 110540);

  // Aller-retour impossible du GPS : 1 à 3 points à plus de 50 m, atteints ET quittés à plus de 30 m/s (58 nd), entre deux points
  // reliés à une vitesse normale. Retirés de la trace (01/11/2026 : un point à 400 m entre deux trous de 5 s, max sur 100 m de 55 nd).
  function sansBonds(out) {
    const vit = (a, b) => distM(a, b) / Math.max(0.5, (b.t - a.t) / 1000), r = [];
    for (let i = 0; i < out.length; i++) {
      const p = r[r.length - 1];
      if (p && distM(p, out[i]) > 50 && vit(p, out[i]) > 30) {
        let k = 0; for (let j = 1; j <= 3 && i + j < out.length; j++) if (distM(out[i + j - 1], out[i + j]) > 50 && vit(out[i + j - 1], out[i + j]) > 30 && vit(p, out[i + j]) < 20) { k = j; break; }
        if (k) { i += k - 1; continue; }
      }
      r.push(out[i]);
    }
    return r.length < out.length ? r : out;
  }

  // Vitesse (mesurée par la montre si disponible) et cap sur une fenêtre de ±2 s (lisse le bruit GPS)
  function completer(out) {
    out = out.filter((p, i, a) => isFinite(p.t) && (i === 0 || p.t > a[i - 1].t));
    out = sansBonds(out);
    for (let i = 0; i < out.length; i++) {
      let a = i, b = i;
      while (a > 0 && out[i].t - out[a - 1].t <= 2000) a--;
      while (b < out.length - 1 && out[b + 1].t - out[i].t <= 2000) b++;
      if (a === b) { a = Math.max(0, i - 1); b = Math.min(out.length - 1, i + 1); }
      const p = out[a], q = out[b], kx = 111320 * Math.cos(p.lat * Math.PI / 180);
      const dx = (q.lon - p.lon) * kx, dy = (q.lat - p.lat) * 110540, dt = (q.t - p.t) / 1000 || 1;
      out[i].v = out[i].vDev != null ? out[i].vDev : Math.hypot(dx, dy) / dt;
      out[i].cap = Math.hypot(dx, dy) > 1 ? (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360 : (i ? out[i - 1].cap : 0);
    }
    // passages retirés par l'utilisateur (pointes fausses du GPS) : vitesse affichée interpolée entre les bords, vBrut = mesurée
    for (let i = 0; i < out.length; i++) if (out[i].faux) {
      let j = i; while (j < out.length - 1 && out[j + 1].faux) j++;
      const p = out[i - 1], q = out[j + 1], ta = p ? p.t : 0, tb = q ? q.t : 0;
      for (let k = i; k <= j; k++) { out[k].vBrut = out[k].v; out[k].v = p && q ? p.v + (q.v - p.v) * (out[k].t - ta) / (tb - ta) : p ? p.v : q ? q.v : 0; }
      i = j;
    }
    return out;
  }

  // GPX : traces (trkpt) ou routes (rtept) ; une route sans heures reçoit des heures à vitesse supposée (vSupp, km/h)
  function lireGPX(txt, nom, R, vSupp = 22) {
    const doc = new DOMParser().parseFromString(txt, 'application/xml');
    let out = [];
    for (const p of [...doc.getElementsByTagName('trkpt'), ...doc.getElementsByTagName('rtept')]) {
      const tm = p.getElementsByTagName('time')[0];
      const t = tm ? Date.parse(tm.textContent) : NaN, lat = +p.getAttribute('lat'), lon = +p.getAttribute('lon');
      if (isFinite(lat) && isFinite(lon)) out.push({ t, lat, lon });
    }
    R.sansHeure = out.length > 0 && out.filter(p => isFinite(p.t)).length < out.length / 2;
    if (R.sansHeure) {
      // heure de départ : métadonnées, sinon nom du fichier (…2026-10-04T14-06-35Z…), sinon maintenant
      const mt = doc.querySelector('metadata > time');
      const m = (doc.querySelector('metadata > name')?.textContent + ' ' + nom).match(/(\d{4}-\d\d-\d\d)T(\d\d)[-:](\d\d)[-:](\d\d)Z/);
      let t = mt ? Date.parse(mt.textContent) : m ? Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) : Date.now();
      const v = Math.max(1, vSupp) / 3.6;
      out = out.map((p, i) => { if (i) t += 1000 * distM(out[i - 1], p) / v; return { t, lat: p.lat, lon: p.lon }; });
    }
    return completer(out);
  }

  // FIT (montres) : « record » = heure, position, vitesse ; champs Connect IQ de l'appli montre (sauts, accélérations
  // brutes acc_x/y/z) ; message « jump » (285) des sauts natifs Garmin
  function lireFIT(buf, R) {
    const dv = new DataView(buf), hs = dv.getUint8(0), fin = hs + dv.getUint32(4, true);
    if (String.fromCharCode(dv.getUint8(8), dv.getUint8(9), dv.getUint8(10), dv.getUint8(11)) !== '.FIT') throw new Error('fichier FIT invalide');
    const defs = {}, out = [], champsDev = {}; // « indexDev/numéro » -> nom (messages field_description, 206)
    let pos = hs, lastTs = 0;
    while (pos < fin) {
      const h = dv.getUint8(pos++);
      let local, compTs = null;
      if (h & 0x80) { local = (h >> 5) & 3; compTs = h & 0x1f; }
      else if (h & 0x40) { // définition
        local = h & 0x0f;
        const le = dv.getUint8(pos + 1) === 0, glob = dv.getUint16(pos + 2, le), n = dv.getUint8(pos + 4);
        pos += 5;
        const fields = [];
        for (let i = 0; i < n; i++, pos += 3) fields.push({ num: dv.getUint8(pos), size: dv.getUint8(pos + 1) });
        const dev = [];
        if (h & 0x20) { const nd = dv.getUint8(pos++); for (let i = 0; i < nd; i++, pos += 3) dev.push({ num: dv.getUint8(pos), size: dv.getUint8(pos + 1), idx: dv.getUint8(pos + 2) }); }
        defs[local] = { le, glob, fields, dev };
        continue;
      } else local = h & 0x0f;
      const d = defs[local];
      if (!d) throw new Error('FIT : message sans définition');
      const rec = {}; let nomSport = '';
      for (const f of d.fields) {
        if (d.glob === 206) { // field_description : 0 index du développeur, 1 numéro du champ, 3 nom
          if (f.num === 0 || f.num === 1) rec[f.num] = dv.getUint8(pos);
          else if (f.num === 3) { let n = ''; for (let i = 0; i < f.size; i++) { const c = dv.getUint8(pos + i); if (!c) break; n += String.fromCharCode(c); } rec[3] = n; }
        }
        if (d.glob === 20 || d.glob === 0 || d.glob === 18) {
          if (f.size === 4) rec[f.num] = f.num === 0 || f.num === 1 ? dv.getInt32(pos, d.le) : dv.getUint32(pos, d.le);
          else if (f.size === 2) rec[f.num] = dv.getUint16(pos, d.le);
          else if (f.size === 1) rec[f.num] = dv.getUint8(pos);
        }
        if ((d.glob === 12 && f.num === 3) || (d.glob === 18 && f.num === 110)) { const o = new Uint8Array(buf, pos, f.size), z = o.indexOf(0); nomSport = new TextDecoder().decode(z < 0 ? o : o.subarray(0, z)).trim(); }
        if (d.glob === 285) { // jump : 0 distance, 1 hauteur, 3 temps de vol (flottants), 2 rotations, 5-6 position, 7/8 vitesse
          if (f.size === 4 && f.num <= 4) rec[f.num] = dv.getFloat32(pos, d.le);
          else if (f.num === 5 || f.num === 6) rec[f.num] = dv.getInt32(pos, d.le);
          else if (f.size === 4) rec[f.num] = dv.getUint32(pos, d.le);
          else if (f.size === 2) rec[f.num] = dv.getUint16(pos, d.le);
          else if (f.size === 1) rec[f.num] = dv.getUint8(pos);
        }
        pos += f.size;
      }
      const devVal = {};
      for (const f of d.dev) {
        const nom = champsDev[f.idx + '/' + f.num];
        if (nom === 'description') { const b = new Uint8Array(buf, pos, f.size), z = b.indexOf(0); devVal.description = new TextDecoder().decode(z < 0 ? b : b.subarray(0, z)).trim(); } // Suunto : description saisie dans l'appli
        else if (nom && f.size === 4) devVal[nom] = dv.getFloat32(pos, d.le);
        else if (nom && /^acc_[xyz]$/.test(nom) && f.size >= 4) { const a = []; for (let i = 0; i + 1 < f.size; i += 2) a.push(dv.getInt16(pos + i, d.le)); devVal[nom] = a; }
        pos += f.size;
      }
      if (d.glob === 206 && rec[3]) champsDev[rec[0] + '/' + rec[1]] = rec[3];
      if (rec[253] != null) lastTs = rec[253];
      else if (compTs != null) lastTs = (compTs >= (lastTs & 0x1f) ? lastTs - (lastTs & 0x1f) + compTs : lastTs - (lastTs & 0x1f) + 32 + compTs);
      if (nomSport && (d.glob === 12 || !R.sportNom)) R.sportNom = nomSport; // nom du sport choisi sur la montre (« Windsports »…)
      if (d.glob === 18 && rec[5] != null && rec[5] !== 0xff) R.sportFIT = rec[5]; // session : sport FIT (5 = planche à voile…)
      if (devVal.description) R.description = devVal.description;
      if (d.glob === 20 && devVal.acc_x && devVal.acc_y && devVal.acc_z && devVal.acc_x[0] !== 32767) R.brut.push({ t: EPOCH + lastTs * 1000, x: devVal.acc_x, y: devVal.acc_y, z: devVal.acc_z }); // 32767 : seconde sans mesure
      if (d.glob === 285 && rec[3] > 0 && rec[3] < 10) {
        const vN = rec[8] != null && rec[8] !== 0xffffffff ? rec[8] / 1000 : rec[7] != null && rec[7] !== 0xffff ? rec[7] / 1000 : null;
        R.sauts.push({ t: EPOCH + lastTs * 1000, vol: Math.round(rec[3] * 100) / 100, h: isFinite(rec[1]) && rec[1] > 0 ? Math.round(rec[1] * 10) / 10 : Math.round(9.81 * rec[3] * rec[3] / 8 * 10) / 10,
          dNat: isFinite(rec[0]) && rec[0] > 0 ? rec[0] : null, vNat: vN, rot: rec[2] != null && rec[2] !== 0xff ? rec[2] : null, natif: true });
        continue;
      }
      if (d.glob !== 20 || rec[0] == null || rec[1] == null || rec[0] === 0x7fffffff || rec[1] === 0x7fffffff) continue;
      const v = rec[73] != null && rec[73] !== 0xffffffff ? rec[73] / 1000 : rec[6] != null && rec[6] !== 0xffff ? rec[6] / 1000 : null;
      const pt = { t: EPOCH + lastTs * 1000, lat: rec[0] * SEMI, lon: rec[1] * SEMI, vDev: v };
      if (rec[3] > 0 && rec[3] < 255) pt.fc = rec[3]; // fréquence cardiaque (battements par minute)
      out.push(pt);
      if (devVal.saut > 0) R.sauts.push({ t: EPOCH + lastTs * 1000, h: Math.round(devVal.saut * 10) / 10, vol: Math.round((devVal.saut_vol || 0) * 100) / 100, moy: devVal.saut_moy > 0 ? devVal.saut_moy : null, montre: true }); // sauts de l'appli montre
    }
    return completer(out);
  }

  // Journaux d'avant le filtre du 26/10 (pas de champ « ecarte ») : même critère que SautPlugin.enVol sur la courbe
  // (vrai vol si moyenne < 0,35 g et au moins 70 % des mesures sous 0,6 g)
  function pompage(e) {
    if (!Array.isArray(e.courbe) || e.courbe.length < 60) return false;
    const hz = e.hz || 25, i0 = Math.round((e.avant ?? 2) * hz), vol = e.courbe.slice(i0, i0 + Math.round(e.vol * hz));
    if (vol.length < 10) return true;
    const moy = vol.reduce((s, a) => s + a, 0) / vol.length, bas = vol.filter(a => a < 0.6).length;
    return !(moy < 0.35 && bas >= 0.7 * vol.length);
  }

  // Règle du 23/11/2026 : vrai saut si hauteur intégrée ≥ 1,2 m. Journaux du 13 au 22/11 : les sauts écartés « pompage »
  // (ancien critère, trop strict quand l'aile porte) sont repris s'ils passent la nouvelle règle.
  function vraiSaut(e) {
    if (e.hInt != null) return !e.ecarte || (e.ecarte === 'pompage' && e.hInt >= 1.2);
    return !e.ecarte && !pompage(e);   // journaux d'avant le 13/11 (sans hauteur intégrée)
  }
  // Deux sauts à moins de 3 s : on garde le plus haut (même saut vu deux fois, ou faux départ avant le vrai)
  function dedoublerSauts(l) {
    const hs = e => e.hInt ?? e.h ?? 0, out = [];
    for (const e of [...l].sort((a, b) => a.t - b.t)) {
      const p = out[out.length - 1];
      if (p && !p.montre && !e.montre && e.t - p.t < 3000) { if (hs(e) > hs(p)) out[out.length - 1] = e; }
      else out.push(e);
    }
    return out;
  }

  // Journal de session de l'appli (.jsonl) : positions « pos » (la, lo, v en km/h) ; « debut » : réglages et profil du radar
  function lireJournal(txt, R) {
    const out = [];
    for (const l of txt.split('\n')) {
      if (!l.trim()) continue;
      let e; try { e = JSON.parse(l); } catch { continue; }
      if (e.type === 'debut') { // plusieurs journaux : réglages de la première séance
        R.reglages = R.reglages || e.reglages || null; R.exemple = R.exemple || e.exemple || null;
        R.profil = R.profil || e.profil || null; R.zone = R.zone || e.zone || null;
      }
      else if (e.type === 'saut' && vraiSaut(e)) R.sauts.push(e); // candidats écartés (hauteur, pompage, vitesse) gardés au journal
      else if (e.type === 'choc') R.chocs.push(e);
      else if (e.type === 'pos' && isFinite(e.la) && isFinite(e.lo) && !e.sim) out.push({ t: e.t, lat: e.la, lon: e.lo, vDev: e.v != null ? e.v / 3.6 : null });
    }
    R.sauts = dedoublerSauts(R.sauts);
    return completer(out);
  }

  // contenu : texte (GPX, journal) ou ArrayBuffer (FIT)
  // Séance manuelle (montre oubliée) : { manuel: 1, t0, t1, trace: [[lat, lon]…], rep, dist } ; trace dessinée parcourue à
  // vitesse constante entre t0 et t1, répétée rep fois (tracé ouvert : aller, retour, aller… ; tracé fermé : tours).
  // Sans tracé : aucun point (durée et distance saisie seulement, dans R.manuel).
  function lireManuel(txt, R) {
    const M = JSON.parse(txt); R.manuel = M;
    const tr = (M.trace || []).map(([lat, lon]) => ({ lat, lon }));
    if (tr.length < 2 || !(M.t1 > M.t0)) return [];
    const ferme = distM(tr[0], tr[tr.length - 1]) < 50, rep = Math.max(1, Math.round(M.rep || 1));
    let ch = tr.slice();
    for (let k = 1; k < rep; k++) { const t = ferme || k % 2 === 0 ? tr : tr.slice().reverse(); ch = ch.concat(t.slice(1)); }
    const cum = [0]; for (let i = 1; i < ch.length; i++) cum.push(cum[i - 1] + distM(ch[i - 1], ch[i]));
    const L = cum[cum.length - 1], D = M.t1 - M.t0; if (L <= 0) return [];
    const v = L / (D / 1000), pas = Math.min(10000, Math.max(2000, D / 2000)), out = [];
    for (let t = 0, j = 0; ; t = Math.min(D, t + pas)) {
      const d = L * t / D; while (j < ch.length - 2 && cum[j + 1] < d) j++;
      const f = cum[j + 1] > cum[j] ? (d - cum[j]) / (cum[j + 1] - cum[j]) : 0;
      out.push({ t: M.t0 + t, lat: ch[j].lat + (ch[j + 1].lat - ch[j].lat) * f, lon: ch[j].lon + (ch[j + 1].lon - ch[j].lon) * f, vDev: v });
      if (t >= D) break;
    }
    return completer(out);
  }
  function lire(contenu, nom = '', opts = {}) {
    const R = { pts: [], sauts: [], chocs: [], brut: [], reglages: null, exemple: null, profil: null, zone: null, sansHeure: false, sportFIT: null, sportNom: '', type: '' };
    if (typeof contenu === 'string' && /^\s*\{\s*"manuel"/.test(contenu)) { R.type = 'manuel'; R.pts = lireManuel(contenu, R); }
    else if (typeof contenu !== 'string') { R.type = 'fit'; R.pts = lireFIT(contenu, R); }
    else if (/\.jsonl$/i.test(nom) || contenu.trimStart().startsWith('{')) { R.type = 'journal'; R.pts = lireJournal(contenu, R); }
    else { R.type = 'gpx'; R.pts = lireGPX(contenu, nom, R, opts.vSupp); }
    return R;
  }

  // corrections de l'utilisateur { a, b : partie gardée (séance rognée) ; faux : [[t0, t1]…] passages exclus des vitesses max }.
  // Le fichier n'est pas modifié. Durée et distance ne changent qu'avec le rognage.
  // T (facultatif) : { l : [[t0, t1]…] à terre } (terreMer) ; ces points ne comptent plus dans les chiffres, sauf la durée.
  function corriger(R, c, T) {
    if (R.type === 'manuel' || !R.pts.length) return R;
    if (T && T.l && T.l.length) {
      const sec = t => T.l.some(([a, b]) => t >= a && t <= b);
      for (const p of R.pts) if (sec(p.t)) p.terre = 1;
      R.sauts = R.sauts.filter(x => x.t == null || !sec(x.t));
    }
    if (!c) return R;
    const dans = x => x.t == null || ((c.a == null || x.t >= c.a) && (c.b == null || x.t <= c.b)), F = c.faux || [];
    if (c.a != null || c.b != null) for (const k of ['pts', 'sauts', 'chocs', 'brut']) R[k] = R[k].filter(dans);
    for (const p of R.pts) if (F.some(([a, b]) => p.t >= a && p.t <= b)) p.faux = 1;
    R.pts = completer(R.pts); return R;
  }
  // ---------- à terre / en mer ----------
  // pts : p.prof = eau sous le point (m, relief et marée ; négatif : sol sec ; Infinity : profond ; null : pas de relevé).
  // À terre : moins de 0,3 m d'eau à moins de 11 km/h, ou sol à plus de 1 m au-dessus de l'eau ; en mer : plus de 0,8 m d'eau,
  // ou plus de 11 km/h ; entre les deux ou sans relevé : état précédent. Médianes sur 20 s, bouts de moins de 30 s absorbés.
  // → { l : [[t0, t1]…] à terre, m : [{ a, b, d, e }…] walks of shame }, ou { ko } : 'zone' (pas de relief), 'mer' (pas de navigation)
  function terreMer(pts) {
    const n = pts.length, connus = pts.filter(p => p.prof != null).length;
    if (n < 30 || connus < n * 0.3) return { ko: 'zone' };
    const med = l => l.sort((x, y) => x - y)[l.length >> 1], E = new Array(n);
    let a = 0, b = 0, et = null;
    for (let i = 0; i < n; i++) {
      while (pts[i].t - pts[a].t > 10000) a++;
      if (b < i) b = i; while (b < n - 1 && pts[b + 1].t - pts[i].t <= 10000) b++;
      const w = pts.slice(a, b + 1), pr = w.filter(p => p.prof != null).map(p => p.prof);
      if (pr.length) { const m = med(pr), v = med(w.map(p => p.v)); if (m < -1 || (m < 0.3 && v <= 3)) et = 'T'; else if (m > 0.8 || v > 3) et = 'M'; }
      E[i] = et;
    }
    const e0 = E.find(Boolean); for (let i = 0; i < n && !E[i]; i++) E[i] = e0;
    const decoupe = () => { const s = []; for (let i = 0; i < n; i++) { const q = s[s.length - 1]; if (q && q.e === E[i]) q.b = i; else s.push({ e: E[i], a: i, b: i }); } return s; };
    for (const q of decoupe()) if (q.a > 0 && q.b < n - 1 && pts[q.b].t - pts[q.a].t < 30000) for (let i = q.a; i <= q.b; i++) E[i] = q.e === 'T' ? 'M' : 'T';
    // mise à l'eau : début de la première navigation (au moins 60 s en mer)
    const mer = decoupe().filter(q => q.e === 'M' && pts[q.b].t - pts[q.a].t >= 60000); if (!mer.length) return { ko: 'mer' };
    // walk of shame : marche (1,5 à 8 km/h, moins de 1 m d'eau, 60 s au moins, arrêts de 45 s au plus) commencée à plus de
    // 200 m de la mise à l'eau et qui en rapproche d'au moins 150 m ; arrêtée au point le plus proche (la suite mène à la voiture)
    const eau = pts[mer[0].a], M = []; let c = null; a = b = mer[0].a;
    for (let i = mer[0].a; i < n; i++) {
      while (pts[i].t - pts[a].t > 10000) a++;
      if (b < i) b = i; while (b < n - 1 && pts[b + 1].t - pts[i].t <= 10000) b++;
      const v = distM(pts[a], pts[b]) / Math.max(1, (pts[b].t - pts[a].t) / 1000) * 3.6;
      if (pts[i].prof == null || pts[i].prof >= 1 || v < 1.5 || v > 8) continue;
      if (c && pts[i].t - pts[c.b].t < 45000) c.b = i; else M.push(c = { a: i, b: i });
    }
    const m = [];
    for (const q of M) {
      const d0 = distM(eau, pts[q.a]); let k = q.a, dm = d0;
      for (let i = q.a; i <= q.b; i++) { const d = distM(eau, pts[i]); if (d < dm) { dm = d; k = i; } }
      if (d0 <= 200 || d0 - dm < 150 || pts[k].t - pts[q.a].t < 60000) continue;
      let d = 0, j = q.a; for (let i = q.a + 1; i <= k; i++) if (pts[i].t - pts[j].t >= 5000 || i === k) { d += distM(pts[j], pts[i]); j = i; }
      m.push({ a: pts[q.a].t, b: pts[k].t, d: Math.round(d), e: Math.round(d0) });
      for (let i = q.a; i <= k; i++) E[i] = 'T';
    }
    const S = decoupe(); let tm = 0, dm = 0;
    for (const q of S) if (q.e === 'M') { tm += pts[q.b].t - pts[q.a].t; for (let i = q.a + 5; i <= q.b; i += 5) dm += distM(pts[i - 5], pts[i]); }
    if (tm < 120000 || dm < 300) return { ko: 'mer' };
    return { l: S.filter(q => q.e === 'T').map(q => [pts[q.a].t, pts[q.b].t]), m };
  }

  // Walks of shame sans relief du fond (lacs, Rance, autres côtes), d'après l'allure : après la première navigation (60 s à plus
  // de 11 km/h), au moins 60 s à 3 – 7,5 km/h, presque en ligne droite et sans à-coups (fenêtres de 60 s, arrêts de 45 s au plus),
  // commencées à plus de 200 m du début de la trace et qui en rapprochent d'au moins 150 m. Reste à vérifier la distance au rivage
  // (bilan.js) : sans elle, une navigation lente passe pour une marche. Mis au point le 25/12/2026 sur 103 séances où le relief est connu.
  // → [{ a, b, d, e, sug: 1, lat, lon }…] ; lat, lon : début de la marche
  function marchesAllure(pts) {
    const n = pts.length; if (n < 60) return [];
    const cum = [0]; for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + distM(pts[i - 1], pts[i]);
    let nav = -1;
    for (let i = 0, j = 0; i < n && nav < 0; i++) { while (j < n - 1 && pts[j].t - pts[i].t < 60000) j++; const dt = (pts[j].t - pts[i].t) / 1000; if (dt >= 60 && dt < 90 && (cum[j] - cum[i]) / dt > 3) nav = i; }
    if (nav < 0) return [];
    const M = []; let c = null;
    for (let i = nav, a = nav, b = nav; i < n; i++) {
      while (pts[i].t - pts[a].t > 30000) a++;
      if (b < i) b = i; while (b < n - 1 && pts[b + 1].t - pts[i].t <= 30000) b++;
      const dt = (pts[b].t - pts[a].t) / 1000; if (dt < 30) continue;
      const net = distM(pts[a], pts[b]), v = net / dt * 3.6; if (v < 3 || v > 7.5 || net < 0.85 * (cum[b] - cum[a])) continue;
      const w = pts.slice(a, b + 1).map(p => p.v * 3.6).sort((x, y) => x - y), q = f => w[Math.floor(f * (w.length - 1))];
      if (q(0.9) > 9 || q(0.9) - q(0.1) > 3.5) continue;
      if (c && pts[i].t - pts[c.b].t < 45000) c.b = i; else M.push(c = { a: i, b: i });
    }
    const out = [];
    for (const q of M) {
      const d0 = distM(pts[0], pts[q.a]); let k = q.a, dm = d0;
      for (let i = q.a; i <= q.b; i++) { const d = distM(pts[0], pts[i]); if (d < dm) { dm = d; k = i; } }
      if (d0 > 200 && d0 - dm >= 150 && pts[k].t - pts[q.a].t >= 60000) out.push({ a: pts[q.a].t, b: pts[k].t, d: Math.round(cum[k] - cum[q.a]), e: Math.round(d0), sug: 1, lat: pts[q.a].lat, lon: pts[q.a].lon });
    }
    return out;
  }

  // Fin de séance en voiture (montre oubliée) : au moins 60 s à plus de 13,5 m/s de moyenne (49 km/h), puis plus de retour :
  // la trace finit à plus de 1,5 km. → heure du dernier moment presque à l'arrêt avant ce trajet, ou null
  function voiture(pts) {
    const n = pts.length; if (n < 60) return null;
    let j = 0, c = -1;
    for (let i = 0; i < n; i++) {
      while (j < n - 1 && pts[j].t - pts[i].t < 60000) j++;
      const dt = (pts[j].t - pts[i].t) / 1000; if (dt < 60 || dt > 90) continue;
      if (distM(pts[i], pts[j]) / dt > 13.5) { c = i; break; }
    }
    if (c < 0) return null;
    while (c > 0 && pts[c].v > 1.5) c--;
    return c > 0 && distM(pts[c], pts[n - 1]) > 1500 ? pts[c].t : null;
  }

  // ---------- même sortie enregistrée plusieurs fois (radar du téléphone + montre) ----------
  // Le téléphone fait foi ; les autres enregistrements ne complètent que ce qu'il n'a pas (décision du 22/12/2026).
  const RANG = { journal: 0, fit: 1, gpx: 2, manuel: 3 };
  // l : [{ type, t0, t1 }] ; principales : indices qui font foi ; doubles : indices qui chevauchent une principale de plus d'1 min
  function prioriser(l) {
    const ordre = l.map((x, i) => i).sort((a, b) => (RANG[l[a].type] ?? 2) - (RANG[l[b].type] ?? 2) || l[a].t0 - l[b].t0), principales = [], doubles = [];
    for (const i of ordre) (principales.some(j => Math.min(l[i].t1, l[j].t1) - Math.max(l[i].t0, l[j].t0) > 60000) ? doubles : principales).push(i);
    return { ordre, principales, doubles, couvert: principales.map(i => [l[i].t0, l[i].t1]) };
  }
  // point de l (trié par heure) le plus proche de t
  function proche(l, t) { let a = 0, b = l.length - 1; if (b < 0) return null; while (a < b) { const m = (a + b) >> 1; if (l[m].t < t) a = m + 1; else b = m; } return a > 0 && t - l[a - 1].t < l[a].t - t ? l[a - 1] : l[a]; }
  // écart médian (m) entre deux traces aux mêmes heures ; Infinity sans moment commun
  function ecart(a, b) {
    const l = [], pas = Math.max(1, Math.floor(a.length / 400));
    for (let i = 0; i < a.length; i += pas) { const q = proche(b, a[i].t); if (q && Math.abs(q.t - a[i].t) <= 3000) l.push(distM(a[i], q)); }
    return l.length < 10 ? Infinity : l.sort((x, y) => x - y)[l.length >> 1];
  }
  // fusionner(R) : résultats de lire() → { pts, sauts, chocs, brut, R (par priorité) }. Sans chevauchement : mis bout à bout.
  function fusionner(R) {
    const v = R.filter(r => r.pts.length), P = prioriser(v.map(r => ({ type: r.type, t0: r.pts[0].t, t1: r.pts[r.pts.length - 1].t })));
    const tri = l => l.sort((a, b) => a.t - b.t);
    if (!P.doubles.length) return { pts: completer(tri(R.flatMap(r => r.pts))), sauts: R.flatMap(r => r.sauts), chocs: R.flatMap(r => r.chocs), brut: R.flatMap(r => r.brut), R };
    const de = k => P.principales.flatMap(i => v[i][k]), hors = x => !P.couvert.some(([a, b]) => x.t >= a && x.t <= b);
    let pts = tri(de('pts').map(p => ({ ...p }))), sauts = de('sauts'), chocs = de('chocs');
    const sautsPrinc = sauts.length;
    for (const i of P.doubles) {
      const d = v[i], base = pts;
      const ajout = d.pts.filter(p => Math.abs(proche(base, p.t).t - p.t) > 5000).map(p => ({ ...p }));   // trous du téléphone : départ, fin, coupures
      const coeur = d.pts.filter(p => p.fc != null);
      if (coeur.length) for (const p of base) if (p.fc == null) { const q = proche(coeur, p.t); if (Math.abs(q.t - p.t) <= 10000) p.fc = q.fc; }
      pts = tri(base.concat(ajout));
      sauts = sauts.concat(sautsPrinc ? d.sauts.filter(hors) : d.sauts); chocs = chocs.concat(d.chocs.filter(hors));
    }
    return { pts: completer(pts), sauts: tri(sauts), chocs: tri(chocs), brut: R.flatMap(r => r.brut), R: P.ordre.map(i => v[i]) };
  }
  // fréquence cardiaque : { moy, max } en battements par minute, ou null (moins d'un point sur dix)
  function cardio(pts) {
    const l = pts.filter(p => p.fc != null).map(p => p.fc); if (l.length < 10 || l.length < pts.length / 10) return null;
    return { moy: Math.round(l.reduce((a, b) => a + b, 0) / l.length), max: l.reduce((a, b) => Math.max(a, b), 0) };
  }

  // Chiffres d'une trace : durée, distance, vitesses max (instantanée, sur 2 s, sur 100 / 250 / 500 m et 1 mille).
  // Les sauts de position aberrants (plus de 30 m/s, reprise du GPS) ne comptent pas dans la distance.
  // seuil (m/s, facultatif) : temps, distance et moyenne « en déplacement » (intervalles à au moins seuil, trous de plus de 10 s exclus)
  function chiffres(pts, seuil) {
    const n = pts.length;
    if (n < 2) return null;
    // distance parcourue : intégrale de la vitesse mesurée par le GPS (effet Doppler, bien moins bruitée que l'écart entre
    // deux positions : 27,6 nd sur 2 s avec les positions le 15/11 pour 20 nd réels) quand le fichier la donne, sinon positions
    const doppler = pts.filter(p => p.vDev != null).length > n * 0.8;
    // garde-fou : vitesse de référence par les positions sur ~10 s (5 s de part et d'autre). Une vitesse du capteur ou un écart
    // entre deux positions au-delà de 1,5 × cette référence + 3 m/s est une pointe (montres de 2024 : 100+ nd) : on prend la référence
    // trous de la vitesse du capteur (quelques points sans vitesse) : interpolée entre les voisins à moins de 10 s,
    // plutôt que l'écart entre deux positions, bien plus bruité (04/06/2026 : 33 nd sur un point sans vitesse pour 12 nd réels)
    const vD = pts.map(p => p.vDev);
    if (doppler) for (let i = 0; i < n; i++) {
      if (vD[i] != null) continue;
      let a = i - 1, b = i + 1;
      while (a >= 0 && pts[a].vDev == null) a--;
      while (b < n && pts[b].vDev == null) b++;
      const okA = a >= 0 && pts[i].t - pts[a].t <= 10000, okB = b < n && pts[b].t - pts[i].t <= 10000;
      if (okA && okB) vD[i] = (pts[a].vDev * (pts[b].t - pts[i].t) + pts[b].vDev * (pts[i].t - pts[a].t)) / (pts[b].t - pts[a].t);
      else if (okA) vD[i] = pts[a].vDev; else if (okB) vD[i] = pts[b].vDev;
    }
    const cum = new Float64Array(n);
    let a0 = 0, b0 = 0, tTerre = 0;
    for (let i = 1; i < n; i++) {
      const d = distM(pts[i - 1], pts[i]), dt = (pts[i].t - pts[i - 1].t) / 1000;
      if (!(dt > 0)) { cum[i] = cum[i - 1]; continue; }
      if (pts[i].terre || pts[i - 1].terre) { if (dt < 600) tTerre += dt * 1000; cum[i] = cum[i - 1]; continue; }   // à terre : seule la durée compte
      while (pts[i - 1].t - pts[a0].t > 5000) a0++;
      if (b0 < i) b0 = i;
      while (b0 < n - 1 && pts[b0 + 1].t - pts[i].t <= 5000) b0++;
      const ref = distM(pts[a0], pts[b0]) / Math.max(1, (pts[b0].t - pts[a0].t) / 1000), lim = ref * 1.5 + 3;
      let dv;
      if (doppler && dt <= 10 && vD[i] != null && vD[i - 1] != null) { const v = (vD[i] + vD[i - 1]) / 2; dv = v <= lim ? v * dt : ref * dt; }
      else dv = d / dt <= lim ? d : ref * dt;
      cum[i] = cum[i - 1] + (dv / dt < 30 ? dv : 0);
    }
    // passages retirés (p.faux) : aucune vitesse max ne se calcule sur une fenêtre qui en touche un
    const nF = new Int32Array(n + 1); for (let i = 0; i < n; i++) nF[i + 1] = nF[i] + (pts[i].faux || pts[i].terre ? 1 : 0);
    const net = (i, j) => nF[j + 1] === nF[i];
    let t2s = null;   // où est le max sur 2 s
    // instantanée : médiane de 3 points (écarte les pointes isolées du GPS)
    let vInst = 0;
    for (let i = 1; i < n - 1; i++) { const a = [pts[i - 1].v, pts[i].v, pts[i + 1].v].sort((x, y) => x - y)[1], dt = (pts[i + 1].t - pts[i].t) / 1000, vc = dt > 0 ? (cum[i + 1] - cum[i]) / dt : 0; if (a < 30 && a <= vc * 1.5 + 3 && a > vInst && net(i - 1, i + 1)) vInst = a; }
    const surDuree = s => { let m = 0; for (let i = 0, j = 0; i < n; i++) { while (j < n && pts[j].t - pts[i].t < s * 1000) j++; if (j >= n) break; const dt = (pts[j].t - pts[i].t) / 1000; if (dt <= s * 2 && (cum[j] - cum[i]) / dt > m && net(i, j)) { m = (cum[j] - cum[i]) / dt; t2s = [pts[i].t, pts[j].t]; } } return m; };
    const surDist = D => { let m = 0; for (let i = 0, j = 0; i < n; i++) { while (j < n && cum[j] - cum[i] < D) j++; if (j >= n) break; const dt = (pts[j].t - pts[i].t) / 1000; if (dt > 0 && (cum[j] - cum[i]) / dt > m && net(i, j)) m = (cum[j] - cum[i]) / dt; } return m; };
    const duree = pts[n - 1].t - pts[0].t, v2s = surDuree(2);
    // un max sur une distance ne peut pas dépasser le max sur 2 s, qui ignore les trous du GPS (vrai si la trace a au moins un point toutes les 2 s)
    const ecarts = pts.slice(1).map((p, i) => p.t - pts[i].t).sort((x, y) => x - y), dense = ecarts[ecarts.length >> 1] <= 2000;
    const borne = v => dense && v2s > 0 ? Math.min(v, v2s) : v;
    // temps (ms) et distance (histD, m) à au moins 2, 2,5 … 10 nd : le seuil « en déplacement » est réglable, la part se lit sans relire la trace
    const hist = new Array(17).fill(0), histD = new Array(17).fill(0);
    for (let i = 1; i < n; i++) {
      const dt = (pts[i].t - pts[i - 1].t) / 1000, v = dt > 0 && dt <= 10 ? (cum[i] - cum[i - 1]) / dt : 0;
      for (let k = 0; k < 17 && v >= (2 + k / 2) / 1.94384; k++) { hist[k] += dt * 1000; histD[k] += cum[i] - cum[i - 1]; }
    }
    let tDepl = 0, dDepl = 0; const tMer = Math.max(0, duree - tTerre);
    if (seuil > 0) for (let i = 1; i < n; i++) {
      const dt = (pts[i].t - pts[i - 1].t) / 1000, dd = cum[i] - cum[i - 1];
      if (dt > 0 && dt <= 10 && dd / dt >= seuil) { tDepl += dt * 1000; dDepl += dd; }
    }
    return { t0: pts[0].t, t1: pts[n - 1].t, duree, dist: cum[n - 1], tTerre, tMer, vmoy: tMer > 0 ? cum[n - 1] / (tMer / 1000) : 0,
      vInst, v2s, v100: borne(surDist(100)), v250: borne(surDist(250)), v500: borne(surDist(500)), v1852: borne(surDist(1852)), t2s,
      seuil: seuil || 0, hist, histD, tDepl, dDepl, vDepl: tDepl > 0 ? dDepl / (tDepl / 1000) : 0 };
  }

  // Trace allégée pour les vignettes et la carte des séances : un point tous les « pas » mètres (au plus ~n points)
  function alleger(pts, n = 150) {
    if (!pts.length) return [];
    let tot = 0; for (let i = 1; i < pts.length; i++) tot += distM(pts[i - 1], pts[i]);
    const pas = Math.max(5, tot / n), r = [[+pts[0].lat.toFixed(5), +pts[0].lon.toFixed(5)]];
    let acc = 0;
    for (let i = 1; i < pts.length; i++) { acc += distM(pts[i - 1], pts[i]); if (acc >= pas || i === pts.length - 1) { r.push([+pts[i].lat.toFixed(5), +pts[i].lon.toFixed(5)]); acc = 0; } }
    return r;
  }

  // ---------- sauts : temps de vol et distance (rejeu et récap de l'année) ----------
  // Règles kite (24/11/2026) : le décollage retenu est la plus forte traction des 4 s d'avant, parfois une rafale ou un choc
  // 1 à 2 s avant le vrai départ. On le recule au début de la montée (dernier instant à moins de 10 % de la hauteur avant le
  // sommet du profil intégré) ; l'appli le fait elle-même depuis la construction 111 (champ « montee »).
  function rognerKite(s) {
    const c = s.courbeV; if (s.regle !== 'kite' || s.montee || !c || c.length < 10) return s;
    const hz = s.hz || 50, av = s.avant ?? 2, i0 = Math.round(av * hz), i1 = Math.min(c.length - 1, i0 + Math.round(s.vol * hz)), dt = 1 / hz;
    if (i1 - i0 < 5) return s;
    const z = [0]; let vz = 0, zz = 0;
    for (let i = i0 + 1; i <= i1; i++) { vz += 9.81 * (c[i] - 1) * dt; zz += vz * dt; z.push(zz); }
    const v0 = -z[z.length - 1] / ((i1 - i0) * dt), p = z.map((v, k) => v + v0 * k * dt), h = Math.max(...p);
    let k = p.indexOf(h); while (k > 0 && p[k] > 0.1 * h) k--;
    if (h <= 0 || k <= 0) return s;
    const vol = s.vol - k * dt;
    return { ...s, avant: av + k * dt, vol, h: Math.round(9.81 * vol * vol / 8 * 10) / 10 };
  }
  // vitesse interpolée à l'instant t (points triés)
  function vA(pts, t) {
    let lo = 0, hi = pts.length - 1;
    if (t <= pts[0].t) return pts[0].v; if (t >= pts[hi].t) return pts[hi].v;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t <= t) lo = m; else hi = m; }
    const a = pts[lo], b = pts[hi]; return a.v + (t - a.t) / (b.t - a.t) * (b.v - a.v);
  }
  // Distance d'un saut : vitesse GPS moyenne pendant le vol × temps de vol (au moins une position dans le vol ou juste autour).
  // « Vitesse d'approche (max des 1,5 s d'avant) × temps de vol » comptait trop long ; le chemin GPS (positions lissées par la
  // montre, parfois manquantes) trop court : 28/11, 3 à 6 m alors que la vitesse reste à 22-25 km/h jusqu'à la réception.
  function distVol(pts, t0, t1) {
    if (!pts.some(q => q.t > t0 - 1000 && q.t < t1 + 1000)) return null;
    let sv = 0, n = 0; for (let t = t0; t <= t1; t += 250) { sv += vA(pts, t); n++; }
    return n ? sv / n * (t1 - t0) / 1000 : null;
  }
  // Sauts retenus d'une trace, avec temps de vol (s) et distance (m) : [{ t, vol, d, h }]
  function sautsVol(sauts, pts) {
    if (!pts.length) return [];
    return sauts.filter(s => s.vol > 0 && s.h > 0).map(rognerKite).map(s => {
      const t0 = s.t - s.vol * 1000, v = s.vNat ?? Math.max(vA(pts, t0 - 1500), vA(pts, t0 - 500));
      return { t: s.t, vol: s.vol, h: s.hInt ?? s.h, d: s.dNat ?? distVol(pts, t0, s.t) ?? v * s.vol };
    });
  }

  // Export GPX (trace horodatée)
  function gpx(pts, nom) {
    const esc = s => String(s).replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Radar roches" xmlns="http://www.topografix.com/GPX/1/1">\n'
      + `<metadata><name>${esc(nom)}</name>${pts.length ? `<time>${new Date(pts[0].t).toISOString()}</time>` : ''}</metadata>\n<trk><name>${esc(nom)}</name><trkseg>\n`
      + pts.map(p => `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><time>${new Date(p.t).toISOString()}</time></trkpt>`).join('\n')
      + '\n</trkseg></trk>\n</gpx>\n';
  }

  return { corriger, terreMer, marchesAllure, voiture, prioriser, ecart, fusionner, cardio, lire, completer, chiffres, alleger, gpx, pompage, distM, rognerKite, distVol, sautsVol };
})();
