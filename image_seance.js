// Image d'une séance à partager (JPEG 1080 px de large), dans le style de la carte du récap annuel (annee.js).
// ImageSeance.ouvrir({ s, pts, ch, vent, cote, man }) : aperçu et choix de ce qui apparaît, puis fenêtre de partage du téléphone.
// Commentaire décoché au départ : il peut citer des gens. Dépend de seances.js et vent.js.
'use strict';
const ImageSeance = (() => {
  const S = Seances, W = 1080, COUL = ['#2f7fa3', '#5ee6d6', '#ffd60a', '#ff9f0a'];
  const vU = ms => { const v = S.vit(ms); return v.n + ' ' + v.u; };
  const qr = () => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'qr_site.png'; });

  function lignesDe(g, txt, larg, max) {
    const L = []; for (const para of String(txt).split(/\n+/)) { let l = ''; for (let m of para.split(/\s+/).filter(Boolean)) { while (g.measureText(m).width > larg && m.length > 1) { let k = m.length; while (k > 1 && g.measureText(m.slice(0, k)).width > larg) k--; if (l) { L.push(l); l = ''; } L.push(m.slice(0, k)); m = m.slice(k); } const e = l ? l + ' ' + m : m; if (g.measureText(e).width > larg && l) { L.push(l); l = m; } else l = e; } if (l) L.push(l); }
    if (L.length > max) { L.length = max; let d = L[max - 1]; while (d && g.measureText(d + '…').width > larg) d = d.slice(0, -1); L[max - 1] = d.trimEnd() + '…'; }
    return L;
  }
  const court = (g, t, larg) => { t = String(t); if (g.measureText(t).width <= larg) return t; while (t && g.measureText(t + '…').width > larg) t = t.slice(0, -1); return t.trimEnd() + '…'; };

  function carte(g, D, x, y, w, h) {
    const T = D.pts && D.pts.length > 1 ? D.pts.map(p => [p.lat, p.lon, p.v, p.terre]) : (D.s.trace || []).map(p => [p[0], p[1], null, false]); if (T.length < 2) return false;
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, 30); g.clip(); g.fillStyle = '#0c2329'; g.fillRect(x, y, w, h);
    const k = Math.cos(T[0][0] * Math.PI / 180); let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; for (const p of T) { x0 = Math.min(x0, p[1] * k); x1 = Math.max(x1, p[1] * k); y0 = Math.min(y0, -p[0]); y1 = Math.max(y1, -p[0]); }
    const m = 45, r = Math.min((w - 2 * m) / Math.max(x1 - x0, 1e-5), (h - 2 * m) / Math.max(y1 - y0, 1e-5)), ox = x + (w - (x1 - x0) * r) / 2, oy = y + (h - (y1 - y0) * r) / 2, X = p => ox + (p[1] * k - x0) * r, Y = p => oy + (-p[0] - y0) * r;
    g.lineJoin = g.lineCap = 'round'; g.strokeStyle = '#6f97a1'; g.lineWidth = 3; g.beginPath();
    const a0 = -(y0 + (y + h - oy) / r), a1 = -(y0 - (oy - y) / r), o0 = (x0 - (ox - x) / r) / k, o1 = (x0 + (x + w - ox) / r) / k;
    for (const c of D.cote || []) if (c.b[0] <= a1 && c.b[2] >= a0 && c.b[1] <= o1 && c.b[3] >= o0) c.l.forEach((p, i) => i ? g.lineTo(X(p), Y(p)) : g.moveTo(X(p), Y(p)));
    g.stroke();
    const vs = T.filter(p => !p[3] && p[2] > 1.5).map(p => p[2]).sort((a, b) => a - b), q = vs.length > 20 ? [.25, .5, .75].map(f => vs[Math.floor(f * (vs.length - 1))]) : null, bin = p => p[3] ? '#8a9aa0' : p[2] == null || !q ? COUL[1] : COUL[q.filter(v => p[2] >= v).length];
    g.lineWidth = 6.5; const pas = Math.max(1, Math.floor(T.length / 6000)); let c = null;
    for (let i = pas; i < T.length; i += pas) { const n = bin(T[i]); if (n !== c) { if (c) g.stroke(); c = n; g.strokeStyle = c; g.beginPath(); g.moveTo(X(T[i - pas]), Y(T[i - pas])); } g.lineTo(X(T[i]), Y(T[i])); } g.stroke();
    g.restore(); return true;
  }

  async function dessiner(D, o) {
    const { s, ch, vent, man } = D, cv = document.createElement('canvas'), g0 = cv.getContext('2d'), d = new Date(s.t0), dd = S.dist(s.dist);
    // cases du bas : seulement ce que la séance contient
    const I = [], fr = x => S.fr(x, 1);
    if (vent) I.push(['Vent moyen', `${Vent.cardinal(vent.dir)} ${vU(vent.v)}`]);
    const pd = S.partDepl(s); if (pd != null) I.push(['En déplacement', Math.round(pd * 100) + ' %']);
    if (s.nSauts && s.hMax) I.push(['Plus haut saut', fr(s.hMax) + ' m']);
    const M = man && !s.manuel ? Manoeuvres.bilan(man, S.seuilMan(s.sport)) : null; for (const [k, l] of [['jibe', 'Jibes réussis'], ['tack', 'Tacks réussis']]) if (M && M[k] && M[k].n) I.push([l, `${M[k].ok} sur ${M[k].n}`]);
    if (!s.manuel && s.v500) I.push(['Max sur 500 m', vU(s.v500)]);
    const cases = I.slice(0, 4), matos = o.matos ? S.matosDe(s).map(x => x.item.nom).join(' · ') : '';
    g0.font = '32px system-ui'; const com = o.com && s.commentaire ? lignesDe(g0, s.commentaire, 940, 5) : [], mat = matos ? lignesDe(g0, matos, 940, 2) : [];
    const yC = 230, hC = 560, yT = yC + hC + 140, yI = yT + 145, yM = yI + Math.ceil(cases.length / 2) * 98, H = Math.max(1080, yM + (mat.length ? 44 + mat.length * 42 + 18 : 0) + (com.length ? 44 + com.length * 42 + 18 : 0) + 10);
    cv.width = W; cv.height = H; const g = g0, gr = g.createLinearGradient(0, 0, W * .6, H);
    gr.addColorStop(0, '#0f4744'); gr.addColorStop(.55, '#0a1f27'); gr.addColorStop(1, '#071318'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = '#d6f3f1'; g.font = '700 72px system-ui'; g.fillText(court(g, S.titre(s), 750), 70, 120);
    g.fillStyle = '#7fb8b2'; g.font = '32px system-ui'; const quand = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); g.fillText(quand, 70, 170); if (o.lieu && s.lieu) g.fillText(court(g, s.lieu, 750), 70, 212);
    const q = await qr(); if (q) { g.save(); g.imageSmoothingQuality = 'high'; g.beginPath(); g.roundRect(846, 40, 164, 164, 12); g.clip(); g.drawImage(q, 846, 40, 164, 164); g.restore(); }
    if (!o.lieu || !carte(g, D, 70, yC, 940, hC)) courbe(g, D, 70, yC, 940, hC);
    const [vn, vl] = s.manuel ? [vU(s.duree > 0 ? s.dist / (s.duree / 1000) : 0), 'vitesse moyenne'] : [vU(s.v2s), 'vitesse max'];
    [[S.duree(s.duree), 'durée'], [dd.n + ' ' + dd.u, s.trie && s.tTerre > 60000 ? 'en mer' : 'distance'], [vn, vl]].forEach(([v, l], i) => {
      g.fillStyle = '#d6f3f1'; let t = 84; do g.font = `800 ${t}px system-ui`; while (g.measureText(v).width > 285 && --t > 40); g.fillText(v, 70 + i * 325, yT - 40); g.fillStyle = '#7fb8b2'; g.font = '32px system-ui'; g.fillText(l, 73 + i * 325, yT + 6); });
    g.strokeStyle = '#14403f'; g.lineWidth = 3; g.beginPath(); g.moveTo(70, yT + 45); g.lineTo(1010, yT + 45); g.stroke();
    cases.forEach(([l, v], i) => { const x = 70 + (i % 2) * 480, y = yI - 45 + Math.floor(i / 2) * 98; g.fillStyle = '#7fb8b2'; g.font = '28px system-ui'; g.fillText(l, x, y); g.fillStyle = '#d6f3f1'; g.font = '700 40px system-ui'; g.fillText(court(g, v, 440), x, y + 47); });
    let y = yM - 25; for (const [t, L] of [['Matos', mat], ['Commentaire', com]]) if (L.length) { g.fillStyle = '#7fb8b2'; g.font = '28px system-ui'; g.fillText(t, 70, y); g.fillStyle = '#d6f3f1'; g.font = '32px system-ui'; L.forEach((l, i) => g.fillText(l, 70, y + 44 + i * 42)); y += 44 + L.length * 42 + 18; }
    return cv;
  }
  // sans lieu : courbe de vitesse à la place de la carte
  function courbe(g, D, x, y, w, h) {
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, 30); g.clip(); g.fillStyle = '#0c2329'; g.fillRect(x, y, w, h);
    const P = D.pts || []; if (P.length > 10) { const n = 160, t0 = P[0].t, dt = (P[P.length - 1].t - t0) / n || 1, l = Array.from({ length: n }, () => []); for (const p of P) l[Math.min(n - 1, Math.floor((p.t - t0) / dt))].push(p.v); const v = l.map(a => a.length ? a.sort((p, q) => p - q)[a.length >> 1] : null), mx = Math.max(1, ...v.map(a => a || 0));
      g.strokeStyle = '#5ee6d6'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath(); let d = false; v.forEach((a, i) => { if (a == null) return; const X = x + 30 + i * (w - 60) / (n - 1), Y = y + h - 40 - a / mx * (h - 110); d ? g.lineTo(X, Y) : g.moveTo(X, Y); d = true; }); g.stroke(); g.fillStyle = '#7fb8b2'; g.font = '28px system-ui'; g.fillText('Vitesse pendant la séance', x + 30, y + 48); }
    g.restore();
  }

  function ouvrir(D) {
    const o = { matos: true, com: false, lieu: true, ...S.pref('image', {}), com: false }, f = document.createElement('div'); f.className = 'menuS';
    const C = [['lieu', 'Spot et trace', !!(D.s.trace || []).length || !!D.s.lieu], ['matos', 'Matos', S.matosDe(D.s).length > 0], ['com', 'Commentaire', !!D.s.commentaire]].filter(c => c[2]);
    f.innerHTML = `<div class="in"><h2>Partager en image</h2><img alt="Aperçu de l'image" style="display:block;width:100%;max-height:56vh;object-fit:contain;border-radius:12px;min-height:200px">` + C.map(([k, t]) => `<label style="display:flex;align-items:center;gap:10px;padding:9px 4px;border-top:1px solid var(--ln)"><input type="checkbox" data-k="${k}"${o[k] ? ' checked' : ''}> ${t}</label>`).join('') + '<button class="env" style="justify-content:center;background:var(--ac);color:var(--ac-on);font-weight:650;margin-top:8px">Partager</button></div>';
    const img = f.querySelector('img'), env = f.querySelector('.env'); let blob = null, n = 0, url = null;
    const maj = async () => { const k = ++n; env.disabled = true; try { const cv = await dessiner(D, o), b = await new Promise((ok, ko) => cv.toBlob(b => b ? ok(b) : ko(new Error('image vide')), 'image/jpeg', .92)); if (k !== n) return; blob = b; if (url) URL.revokeObjectURL(url); img.src = url = URL.createObjectURL(b); env.disabled = false; } catch (e) { console.warn('image', e); alert('Image impossible : ' + e.message); } };
    f.querySelectorAll('[data-k]').forEach(c => c.onchange = () => { o[c.dataset.k] = c.checked; S.setPref('image', { matos: o.matos, lieu: o.lieu }); maj(); });
    env.onclick = async () => { if (!blob) return; const d = new Date(D.s.t0), p = x => String(x).padStart(2, '0'); try { await S.exporter(`radar-roches_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.jpg`, await blob.arrayBuffer(), 'image/jpeg'); } catch (e) { alert('Partage impossible : ' + e.message); } };
    f.onclick = e => { if (e.target === f) { f.remove(); if (url) URL.revokeObjectURL(url); } };
    document.body.append(f); maj();
  }
  return { ouvrir, dessiner };
})();
