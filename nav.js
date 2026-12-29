// Barre de navigation du bas de l'appli (Radar, Séances, Plus ; l'éditeur de roches est dans Plus) et petites icônes communes, sans dépendance réseau.
// L'onglet actif vient de <body data-onglet="radar|seances|plus"> (le rejeu, fiche d'une séance, est dans « Séances »). La barre n'apparaît que dans l'appli Android :
// la version web (ordinateur) a sa propre page d'accueil.
(function () {
  const svg = (d, t = 24) => `<svg width="${t}" height="${t}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICONES = {
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12 L18 6"/><circle cx="17" cy="15" r="1.2" fill="currentColor"/>',
    roches: '<path d="M3 19 L8 10 L12 14 L15 9 L21 19 Z"/><path d="M2 21 h20"/>',
    plus: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
    carte: '<path d="M3 6 l6-2 6 2 6-2 v14 l-6 2 -6-2 -6 2 z"/><path d="M9 4 v14 M15 6 v14"/>',
    reperage: '<path d="M12 21 s-6-5.2-6-10 a6 6 0 0 1 12 0 c0 4.8-6 10-6 10 z"/><path d="M8.5 11.5 q1.7-1.6 3.5 0 t3.5 0"/>',
    seances: '<path d="M4 5 h16 v15 H4 z"/><path d="M4 9 h16 M8 3 v4 M16 3 v4"/><path d="M8 13 h3 M8 16 h6"/>',
    rejeu: '<path d="M3 12 a9 9 0 1 0 3-6.7"/><path d="M3 4 v4 h4"/><path d="M12 8 v4 l3 2"/>',
    profils: '<path d="M4 6 h10 M18 6 h2 M4 12 h4 M12 12 h8 M4 18 h12 M20 18 h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    reglages: '<circle cx="12" cy="12" r="3"/><path d="M12 2 v3 M12 19 v3 M2 12 h3 M19 12 h3 M5 5 l2 2 M17 17 l2 2 M5 19 l2-2 M17 7 l2-2"/>',
    moderation: '<path d="M12 3 l8 3 v6 c0 5-3.5 8-8 9 c-4.5-1-8-4-8-9 V6 z"/><path d="M8.5 12 l2.5 2.5 L16 9.5"/>',
    zones: '<path d="M12 3 v10 M8 9 l4 4 4-4"/><path d="M4 15 l3 5 h10 l3-5"/>',
    journal: '<path d="M6 3 h9 l4 4 v14 H6 z"/><path d="M9 10 h7 M9 14 h7 M9 18 h4"/>',
    nouveautes: '<path d="M12 3 l2.2 5.6 L20 9.3 l-4.5 3.9 L17 19 l-5-3.2 L7 19 l1.5-5.8 L4 9.3 l5.8-.7 z"/>',
    guide: '<path d="M4 5 h6 a2 2 0 0 1 2 2 v13 a2 2 0 0 0-2-2 H4 z"/><path d="M20 5 h-6 a2 2 0 0 0-2 2 v13 a2 2 0 0 1 2-2 h6 z"/>',
    notice: '<path d="M5 4 h10 l4 4 v12 H5 z"/><path d="M14 4 v5 h5 M8 13 h8 M8 17 h6"/>',
    montre: '<rect x="7" y="6" width="10" height="12" rx="3"/><path d="M9 6 l1-3 h4 l1 3 M9 18 l1 3 h4 l1-3"/>',
    stockage: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6 v12 c0 1.7 3.6 3 8 3 s8 -1.3 8 -3 V6 M4 12 c0 1.7 3.6 3 8 3 s8 -1.3 8 -3"/>',
    telecharger: '<path d="M12 4 v11 M7 10 l5 5 5-5 M5 20 h14"/>',
    ajouter: '<path d="M12 5 v14 M5 12 h14"/>',
    matos: '<path d="M12 2 C17.5 4.5 18.6 10.5 17.4 15.5 L16 21.8 L12 18.2 L8 21.8 L6.6 15.5 C5.4 10.5 6.5 4.5 12 2 Z"/><path d="M12 5 V15"/>',
    retour: '<path d="M15 5 l-7 7 7 7"/>',
    alerte: '<path d="M12 3 L22 20 H2 Z"/><path d="M12 10 v4 M12 17 v.5"/>',
  };
  window.icone = (nom, taille) => svg(ICONES[nom] || '', taille);
  const appli = !!window.androidBridge;
  document.documentElement.classList.toggle('appli', appli);
  if (!appli) return;
  // accès USB depuis l'ordinateur (import Suunto…) : ouvert si le canal « développement » est choisi dans Plus
  // (après le chargement : capacitor.js, ajouté à certaines pages, vient après nav.js ; sinon appel direct par le pont natif)
  window.addEventListener('load', () => {
    try {
      const C = window.Capacitor, c = JSON.parse(localStorage.getItem('radar.maj.canal')), o = { actif: c === 'dev' };
      const p = C && C.registerPlugin ? C.registerPlugin('Inspection').regler(o) : C && C.nativePromise ? C.nativePromise('Inspection', 'regler', o) : null;
      if (p) p.catch(() => {});
    } catch {}
  });
  // traces reçues d'une autre appli (« Ouvrir avec », « Partager ») : gardées par Android (OuvrirPlugin) ; la question est posée dans
  // Séances (window.recevoirTraces). Jamais pendant une navigation radar : elles attendent la page suivante.
  const natif = m => { const C = window.Capacitor; return C && C.registerPlugin ? C.registerPlugin('Ouvrir')[m]() : C && C.nativePromise ? C.nativePromise('Ouvrir', m, {}) : Promise.reject(new Error('pont absent')); };
  window.TracesRecues = {
    vider: () => natif('vider'),
    lire: async () => ((await natif('lire')).fichiers || []).map(f => new File([Uint8Array.from(atob(f.base64), c => c.charCodeAt(0))], f.nom)),
  };
  window.fichiersRecus = async () => {
    if (window.radarEnCours) return;
    try { if (!(await natif('attente')).n) return; } catch { return; }
    if (window.recevoirTraces) window.recevoirTraces(); else if (!document.body.dataset.recoit) location.href = 'seances.html';
  };
  window.addEventListener('load', () => window.fichiersRecus());
  const onglets = [['radar', 'radar.html', 'Radar'], ['seances', 'seances.html', 'Séances'], ['plus', 'plus.html', 'Plus']];
  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.dataset.sansBarre != null) return;
    const actif = document.body.dataset.onglet || 'plus';
    const nav = document.createElement('nav'); nav.className = 'barre-nav';
    for (const [id, href, lib] of onglets) {
      const a = document.createElement('a'); a.href = href; a.className = id === actif ? 'on' : '';
      a.innerHTML = svg(ICONES[id]) + lib;
      nav.append(a);
    }
    document.body.append(nav);
  });
  // Clavier : l'appli réduit la page quand il s'ouvre (MainActivity). Pendant la saisie, la barre du bas est masquée
  // (place gagnée) et le champ actif est recentré dans sa zone de défilement (feuille du bas ou page).
  const saisie = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range|file|color)$/.test(el.type)) || el.isContentEditable);
  let hRef = window.innerHeight;
  const recentrer = () => { const el = document.activeElement; if (saisie(el)) setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60); };
  window.addEventListener('resize', () => {
    const ouvert = window.innerHeight < hRef - 120;
    if (!ouvert) hRef = Math.max(hRef, window.innerHeight);
    document.documentElement.classList.toggle('clavier', ouvert && saisie(document.activeElement));
    if (ouvert) recentrer();
  });
  document.addEventListener('focusin', e => { if (saisie(e.target) && document.documentElement.classList.contains('clavier')) recentrer(); });
  document.addEventListener('focusout', () => setTimeout(() => { if (!saisie(document.activeElement)) document.documentElement.classList.remove('clavier'); }, 100));
})();
