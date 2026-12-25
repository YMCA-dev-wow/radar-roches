// Fonds de carte communs (éditeur de roches, carte et téléchargements) : fond de base (photo aérienne, OpenStreetMap
// ou aucun), carte marine SHOM et relief Litto3D par-dessus, chacun avec son opacité. Les choix sont mémorisés par page.
// Usage : fondsCarte(map, conteneur, 'cle.stockage', { base: 'ortho', shom: true, ... }) ; renvoie les couches.
// photoAerienne(map) : la photo seule (rejeu, comparaison, annotation).
'use strict';
// Photo aérienne : IGN en France ; là où l'IGN n'a rien (404 à l'étranger, carré blanc au large et derrière la frontière),
// Esri World Imagery ; et si Esri n'a pas ce niveau de zoom, son image du niveau au-dessus, agrandie (jusqu'à 4 niveaux).
// CLE_ESRI : clé d'un compte ArcGIS Location Platform, limitée aux adresses de l'appli. Vide : Esri n'est pas utilisé,
// la photo IGN d'un zoom moins poussé est agrandie à la place.
const CLE_ESRI = '';
const urlEsri = (z, x, y) => `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false&token=${CLE_ESRI}`;
const urlIGN = (z, x, y) => `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}&FORMAT=image/jpeg`;
const SOURCE_ESRI = 'Powered by <a href="https://www.esri.com">Esri</a> · Vantor, Earthstar Geographics, GIS User Community';
function photoAerienne(map) {
  const vides = new Set(), NMAX = 19;   // tuiles sans photo IGN : leurs agrandissements ne sont plus demandés à l'IGN
  const sansIGN = (z, x, y) => { for (; z >= 10; z--, x >>= 1, y >>= 1) if (vides.has(z + '/' + x + '/' + y)) return true; return false; };
  const blanche = img => { try { const c = document.createElement('canvas'); c.width = c.height = 8; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, 8, 8); return g.getImageData(0, 0, 8, 8).data.every(v => v > 250); } catch { return false; } };
  const Couche = L.GridLayer.extend({
    createTile(c, fini) {
      const el = document.createElement('div'), T = this.getTileSize().x; el.style.cssText = 'overflow:hidden;mix-blend-mode:plus-lighter';   // comme les images de Leaflet : pas de trait entre les tuiles
     
      // image de la tuile (z, x, y), cadrée sur la partie qui couvre la tuile demandée (c)
      const essayer = (url, z, ok, ko) => {
        const k = 2 ** (c.z - z), img = new Image(); img.alt = ''; img.crossOrigin = 'anonymous';
        img.style.cssText = `position:absolute;max-width:none;width:${T * k}px;height:${T * k}px;left:${-(c.x % k) * T}px;top:${-(c.y % k) * T}px`;
        img.onload = () => ok(img); img.onerror = ko; img.src = url; el.enCours = img;
      };
      const en = z => [z, Math.floor(c.x / 2 ** (c.z - z)), Math.floor(c.y / 2 ** (c.z - z))], z0 = Math.min(c.z, NMAX), t0 = en(z0);
      const esri = (n, ign) => {
        const z = z0 - n; if (n > 4 || z < 0) { if (ign) { el.append(ign); fini(null, el); } else fini(new Error('pas de photo'), el); return; }
        const t = en(z); essayer(urlEsri(...t), z, img => { if (!n || ign) vides.add(t0.join('/')); if (this._map) { if (!this.esri) { this.esri = true; this._map.attributionControl && this._map.attributionControl.addAttribution(SOURCE_ESRI); } } el.append(img); fini(null, el); }, () => esri(n + 1, ign));
      };
      const ignAgrandie = n => { const z = z0 - n; if (n > 8 || z < 0) return fini(new Error('pas de photo'), el); essayer(urlIGN(...en(z)), z, img => { el.append(img); fini(null, el); }, () => ignAgrandie(n + 1)); };
      if (CLE_ESRI && sansIGN(...t0)) esri(0);
      else essayer(urlIGN(...t0), z0,
        img => { if (CLE_ESRI && z0 >= 10 && blanche(img)) esri(0, img); else { el.append(img); fini(null, el); } }, () => CLE_ESRI ? esri(0) : ignAgrandie(1));
      return el;
    },
    onRemove(m) { if (this.esri && m.attributionControl) m.attributionControl.removeAttribution(SOURCE_ESRI); this.esri = false; L.GridLayer.prototype.onRemove.call(this, m); },
  });
  const l = new Couche({ maxZoom: 20, attribution: '© IGN / SHOM' });
  l.on('tileunload', e => { const i = e.tile.enCours; if (i && !i.complete) { i.onload = i.onerror = null; i.src = ''; } });   // sortie de l'écran avant d'arriver : abandonnée
  return map ? l.addTo(map) : l;
}
function fondsCarte(map, conteneur, cle, defauts) {
  const geopf = (layer, fmt, maxNative) => L.tileLayer(
    'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=' + layer +
    '&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=' + fmt,
    { maxZoom: 20, maxNativeZoom: maxNative, attribution: '© IGN / SHOM' });
  const bases = {
    ortho: photoAerienne(),
    osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap' }),
    none: null,
  };
  const shom = geopf('GEOGRAPHICALGRIDSYSTEMS.COASTALMAPS', 'image/png', 16).setZIndex(5);
  // Relief Litto3D (service WMS public du SHOM, licence ouverte) : Finistère 2014, puis Bretagne 2018-2021 (22, 35, 56)
  // par-dessus. Le service refuse plusieurs couches dans une même requête : un calque WMS par levé.
  const wms = (couche, z) => L.tileLayer.wms('https://services.data.shom.fr/INSPIRE/wms/r', {
    layers: couche, format: 'image/png', transparent: true, version: '1.3.0', maxZoom: 20, attribution: 'Litto3D® Shom – IGN',
  }).setZIndex(z);
  const leves = [wms('LITTO3D_FINISTR_2014_PYR_3857_WMSR', 6), wms('LITTO3D_BZH_2018_2021_PYR_3857_WMSR', 7)];
  const lidar = L.layerGroup(leves);
  lidar.setOpacity = o => { leves.forEach(l => l.setOpacity(o)); return lidar; };

  const r = Object.assign({ base: 'ortho', baseOp: 1, shom: true, shomOp: 1, lidar: false, lidarOp: 0.8 }, defauts);
  try { Object.assign(r, JSON.parse(localStorage.getItem(cle)) || {}); } catch {}
  if (!(r.base in bases)) r.base = 'ortho';
  const garder = () => { try { localStorage.setItem(cle, JSON.stringify(r)); } catch {} };

  let base = null;
  const appliquer = () => {
    if (base) map.removeLayer(base);
    base = bases[r.base]; if (base) base.setOpacity(r.baseOp).addTo(map).bringToBack();
    shom.setOpacity(r.shomOp); r.shom ? shom.addTo(map) : map.removeLayer(shom);
    lidar.setOpacity(r.lidarOp); r.lidar ? lidar.addTo(map) : map.removeLayer(lidar);
  };
  appliquer();

  if (conteneur) {
    const curseur = (k) => `<input type="range" data-k="${k}" min="0" max="1" step="0.05" value="${r[k]}" aria-label="Opacité">`;
    conteneur.classList.add('fonds');
    conteneur.innerHTML = `
      <div class="fonds-ligne"><select data-k="base" aria-label="Fond de carte">
        <option value="ortho">Photo aérienne</option><option value="osm">OpenStreetMap</option><option value="none">Aucun fond</option>
      </select>${curseur('baseOp')}</div>
      <div class="fonds-ligne"><label><input type="checkbox" data-k="shom"> Carte marine SHOM</label>${curseur('shomOp')}</div>
      <div class="fonds-ligne"><label><input type="checkbox" data-k="lidar"> Relief Litto3D</label>${curseur('lidarOp')}</div>`;
    conteneur.querySelector('[data-k=base]').value = r.base;
    conteneur.querySelector('[data-k=shom]').checked = r.shom;
    conteneur.querySelector('[data-k=lidar]').checked = r.lidar;
    conteneur.addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      r[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
      if (k === 'baseOp' && base) base.setOpacity(r.baseOp);
      else if (k === 'shomOp') shom.setOpacity(r.shomOp);
      else if (k === 'lidarOp') lidar.setOpacity(r.lidarOp);
      else appliquer();
      garder();
    });
    // pas de styles de page dans le module : le minimum pour l'alignement
    if (!document.getElementById('fonds-css')) {
      const st = document.createElement('style'); st.id = 'fonds-css';
      st.textContent = '.fonds-ligne{display:flex;align-items:center;gap:10px;margin:6px 0}.fonds-ligne>select,.fonds-ligne>label{flex:0 0 52%;width:auto;display:flex;align-items:center;gap:6px}' +
        '.fonds-ligne input[type=checkbox]{width:auto}.fonds-ligne input[type=range]{flex:1;min-width:60px}';
      document.head.append(st);
    }
  }
  return { bases, shom, lidar };
}
