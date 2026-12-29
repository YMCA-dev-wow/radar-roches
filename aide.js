// Bulles d'explication : toucher un chiffre (résumé, détail, jibes et tacks) dit ce qu'il veut dire et comment il est calculé.
// Le chiffre est reconnu à son libellé. Les seuils cités viennent des réglages ou du code cité entre parenthèses : si une règle
// de calcul change (traces.js, vent.js, manoeuvres.js, bilan.js), corriger le texte ici.
// Dépend de seances.js. La page donne la séance et son sport : Aide.seance = () => s, Aide.sport = () => id.
'use strict';
const Aide = (() => {
  const S = Seances, V = ms => { const v = S.vit(ms); return v.n.replace(/,0$/, '') + ' ' + v.u; };
  const nomSport = () => { const x = S.sport(A.sport()); return x ? x.nom : 'sport'; }, laSeance = () => A.seance && A.seance(), nomSeuil = () => S.seuilPropre(laSeance()) ? 'le seuil de cette séance' : 'le seuil du sport ' + nomSport(), sMan = () => V(S.seuilMan(laSeance() || A.sport())), sDep = () => V(S.seuilDepl());
  // vent en haut ; secteurs des allures (vent.js : près < 70°, travers 70 à 110°, portant au-delà)
  const rose = () => {
    const p = (a, r) => [(80 + r * Math.sin(a * Math.PI / 180)).toFixed(1), (72 - r * Math.cos(a * Math.PI / 180)).toFixed(1)], sect = (a, b, c) => { const [x, y] = p(a, 52), [u, v] = p(b, 52); return `<path d="M80 72L${x} ${y}A52 52 0 0 1 ${u} ${v}Z" fill="${c}" fill-opacity=".75" stroke="#0b2024" stroke-width="1.5"/>`; };
    const t = (a, r, s, c = '#d6f3f1') => { const [x, y] = p(a, r); return `<text x="${x}" y="${+y + 3}" text-anchor="middle" font-size="9.5" fill="${c}">${s}</text>`; };
    return `<svg viewBox="0 0 160 126" width="160">${sect(-70, 0, '#ff7ab6')}${sect(0, 70, '#ff7ab6')}${sect(70, 110, '#9be15d')}${sect(-110, -70, '#9be15d')}${sect(110, 180, '#5ac8fa')}${sect(-180, -110, '#5ac8fa')}
      <path d="M80 2V15M80 20L75 11H85Z" stroke="#d6f3f1" stroke-width="2" fill="#d6f3f1"/><text x="90" y="11" font-size="9.5" fill="#d6f3f1">vent</text>${t(35, 32, 'près', '#04221f')}${t(-35, 32, 'près', '#04221f')}${t(90, 34, 'travers', '#04221f')}${t(-90, 34, 'travers', '#04221f')}${t(145, 32, 'portant', '#04221f')}${t(-145, 32, 'portant', '#04221f')}${t(70, 64, '70°')}${t(110, 66, '110°')}</svg>`; };
  const SOURCE = 'La direction prévue par AROME peut se tromper d’une trentaine de degrés ; des relevés saisis (✎ Modifier le vent) sont plus fiables.';
  const ALLURES = 'Près : moins de 70° du vent. Travers : de 70 à 110°. Portant : plus de 110°.';
  const surDist = d => ({ t: `Vitesse max sur ${d}`, q: `La meilleure vitesse moyenne tenue sur ${d} d’affilée.`, c: `Toutes les portions de ${d} de la trace sont comparées, virages compris. Plus la distance est longue, moins une erreur du GPS peut gonfler le chiffre.` });
  const reussite = x => ({ t: `${x}s réussis`, q: `Un ${x.toLowerCase()} est réussi si la vitesse ne descend jamais sous ${sMan()}, ${nomSeuil()}, pendant le virage et les 8 s qui suivent. Une chute plus tardive, par exemple au changement de pied, ne compte pas contre lui : voir « dont enchaînés ».`,
    c: `La vitesse est suivie de la fin du bord jusqu’à la prise du nouveau cap (${x === 'Jibe' ? '60° après le vent arrière' : '40° de l’autre côté du vent'}), puis 8 s de plus. ${x === 'Jibe' ? 'Jibe : au début du virage, tu t’éloignes du vent.' : 'Tack : au début du virage, tu viens vers le vent.'} Raté : la vitesse passe sous le seuil dans le virage ou juste après (chute, ou planche posée en foil) alors que tu as déjà tourné d’au moins 30°. Arrêt avant ces 30° : chute en ligne droite, non comptée. Arrêt dans le virage puis moins de 30 s de navigation jusqu’à la fin : descente de la planche, non comptée.`,
    n: 'Le seuil se règle dans le détail des jibes et tacks, pour le sport ou pour cette séance seulement. Si le classement semble faux, vérifie la direction du vent.' });
  // [libellé, explication] : le premier qui correspond ; x = { valeur, libelle, titre (rubrique), ligne }
  const T = [
    [/^dur[ée]e( totale)?$/i, () => ({ t: 'Durée', q: 'Du premier au dernier point de la trace, pauses comprises.', c: 'Heure de fin moins heure de début. Pour le temps passé à naviguer, voir « en déplacement ».' })],
    [/^en mer$/i, () => ({ t: 'Temps en mer', q: 'Temps passé sur l’eau. Distance, vitesses, sauts et manœuvres ne comptent que là.', c: 'La hauteur d’eau sous toi (relief du fond et marée) dit si tu es à terre : moins de 0,3 m d’eau à faible allure, ou sol sec.' })],
    [/^[àa] terre$/i, () => ({ t: 'Temps à terre', q: 'Préparation, pauses sur la plage, marche et trajets : compté dans la durée totale, pas dans les autres chiffres.', c: 'Moins de 0,3 m d’eau sous toi à faible allure, ou sol à plus de 1 m au-dessus de l’eau, d’après le relief du fond et la marée.' })],
    [/^([àa] pied|de marche|allure de marche)$/i, () => ({ t: 'Walk of shame', q: 'Le retour à pied le long de l’eau, quand tu ressors loin de ta mise à l’eau.', c: 'Comptée si tu sors à plus de 200 m de ta mise à l’eau et que la marche t’en rapproche d’au moins 150 m. Marcher vers la voiture ne compte pas.' })],
    [/^moyenne en mer$/i, () => ({ t: 'Vitesse moyenne en mer', q: 'Moyenne sur l’eau, pauses à terre exclues.', c: 'Distance en mer ÷ temps en mer. « Moyenne en déplacement » ignore aussi les arrêts sur l’eau.' })],
    [/^distance( en mer)?$/i, x => x.vol ? { t: 'Distance du saut', q: 'Longueur parcourue en l’air, du décollage à la réception.', c: 'Vitesse du GPS pendant le vol × temps en l’air ; certaines montres donnent directement la distance.' }
      : { t: 'Distance', q: 'Chemin parcouru, tous les détours compris.', c: 'Addition de la vitesse mesurée par le GPS, seconde après seconde ; sans vitesse dans le fichier, addition des écarts entre positions. Les pointes aberrantes du GPS sont écartées.' }],
    [/fr[ée]quence cardiaque|^(moyenne|maximum)$/i, x => /bpm/.test(x.valeur) ? { t: 'Fréquence cardiaque', q: /max/i.test(x.libelle) ? 'La plus haute valeur enregistrée pendant la séance.' : 'La moyenne pendant la séance, pauses comprises.', c: 'Mesures de la montre ou de la ceinture, telles qu’enregistrées dans le fichier. Au poignet, dans l’eau froide, elles peuvent décrocher.' } : null],
    [/^moyenne en d[ée]placement|^moy\. en d[ée]placement/i, () => ({ t: 'Moyenne en déplacement', q: `Ta vitesse moyenne quand tu avances vraiment, à ${sDep()} ou plus.`, c: 'Distance parcourue au-dessus de ce seuil ÷ temps passé au-dessus.', n: 'Seuil réglable : Plus → Réglages généraux.' })],
    [/^moyenne$/i, () => ({ t: 'Vitesse moyenne', q: 'Moyenne sur toute la séance, pauses comprises.', c: 'Distance ÷ durée. Elle baisse vite avec les pauses ; « moyenne en déplacement » les ignore.' })],
    [/^en d[ée]placement$/i, x => ({ t: 'En déplacement', q: `${/%/.test(x.valeur) ? 'Part de la séance passée' : 'Temps passé'} à ${sDep()} ou plus.`, c: 'Somme des intervalles entre deux points où la vitesse atteint ce seuil ; les coupures du GPS de plus de 10 s ne comptent pas.', n: 'Seuil réglable : Plus → Réglages généraux.' })],
    [/^sous .*%/i, () => ({ t: `Temps sous ${sDep()}`, q: 'Temps passé à l’arrêt ou presque : pauses, chutes, attente.', c: 'Durée moins temps en déplacement ; le pourcentage est la part de la séance.', n: 'Seuil réglable : Plus → Réglages généraux.' })],
    [/^vitesse max$|^max sur 2 s$/i, () => ({ t: 'Vitesse max sur 2 s', q: 'La meilleure vitesse tenue pendant 2 secondes.', c: 'Meilleure moyenne sur 2 s d’affilée. C’est la vitesse max retenue par l’appli : plus fiable qu’une valeur instantanée, qu’une seule erreur du GPS peut fausser.' })],
    [/^vitesse instantan[ée]e$/i, () => ({ t: 'Vitesse instantanée max', q: 'La plus haute vitesse relevée à un instant donné.', c: 'Chaque point est comparé à ses deux voisins et la valeur du milieu est gardée, pour écarter les pointes isolées du GPS.' })],
    [/^max sur 100 m$/i, () => surDist('100 m')], [/^max sur 250 m$/i, () => surDist('250 m')], [/^max sur 500 m$/i, () => surDist('500 m')], [/^max sur 1 mille$/i, () => surDist('1 mille nautique (1 852 m)')],
    [/^alertes?$/i, () => ({ t: 'Alertes', q: 'Nombre d’alertes que le radar donne sur cette trace : une roche trop peu couverte d’eau devant toi.', c: 'La séance est rejouée avec la hauteur de marée du moment et les réglages du rejeu (menu ⋮ → Réglages du rejeu). Une alerte continue compte pour une.' })],
    [/^cailloux? [ée]vit[ée]s?$/i, () => ({ t: 'Cailloux évités', q: 'Roches signalées par une alerte ou une pré-alerte, sans contact ensuite.', c: 'Les signalements à moins de 30 m les uns des autres comptent pour une seule roche.' })],
    [/^contacts? possibles?$/i, () => ({ t: 'Contacts possibles', q: 'Moments où un choc avec une roche est plausible. Ce n’est pas une certitude.', c: 'La vitesse perd au moins la moitié en 6 s ou moins, en partant d’au moins ' + V(12 / 3.6) + ', avec une roche sous moins de 2 m d’eau à 10 m ou moins.', n: 'Une chute au mauvais endroit peut donc être comptée.' })],
    // sauts
    [/^plus haut|^hauteur$|^sauts · max/i, () => ({ t: 'Hauteur de saut', q: 'Hauteur gagnée entre le décollage et le point le plus haut.', c: 'Avec les accélérations du vol, l’appli les intègre deux fois : la portance de l’aile est donc prise en compte. Sans elles, elle estime la hauteur d’après le temps en l’air, comme une chute libre : souvent trop haut avec une aile qui porte.', n: 'Mesurée là où se trouve l’appareil (corps ou poignet), pas sous la planche.' })],
    [/^plus long vol$|^en l.air$/i, () => ({ t: 'Temps en l’air', q: 'Durée entre le décollage et la réception.', c: 'Repérée sur l’accélération : elle chute au décollage et fait un pic à la réception.' })],
    [/^en l.air au total$/i, () => ({ t: 'Temps en l’air au total', q: 'Tous les temps de vol de la séance additionnés.', c: 'Somme du temps en l’air de chaque saut détecté.' })],
    [/^en 10 min|^meilleure s[ée]rie$/i, () => ({ t: 'Meilleure série', q: 'Le plus de sauts réussis à enchaîner en 10 minutes.', c: 'Toutes les fenêtres de 10 minutes de la séance sont comparées ; l’heure est celle du premier saut de la série.' })],
    [/au d[ée]collage$/i, () => ({ t: 'Vitesse au décollage', q: 'Ta vitesse juste avant de quitter l’eau.', c: 'La plus haute des vitesses du GPS relevées 0,5 s et 1,5 s avant le décollage.' })],
    [/^rotation/i, () => ({ t: 'Rotations', q: 'Nombre de tours pendant le saut.', c: 'Valeur donnée par l’appareil qui a enregistré le saut.' })],
    [/^sauts?( ·|$)/i, () => ({ t: 'Sauts', q: 'Nombre de sauts détectés pendant la séance ; « /h » donne le rythme par heure.', c: 'Un saut est reconnu à l’accélération : elle chute en l’air, puis fait un pic à la réception. Un tout petit saut peut passer inaperçu.' })],
    // jibes et tacks
    [/chutes? non compt/i, () => ({ t: 'Chutes non comptées', q: 'Chutes en ligne droite suivies d’un départ de l’autre côté : ni un jibe raté, ni un tack raté.', c: 'La planche s’arrête alors qu’elle a tourné de moins de 30° : le virage n’était pas commencé.' })],
    [/^gard[ée]s en moyenne/i, x => ({ t: 'Vitesse gardée', q: 'La vitesse la plus basse pendant le virage et les 8 s qui suivent, en moyenne.', c: `Moyenne des vitesses minimales des ${/tack/i.test(x.libelle) || x.avant === 'tack' ? 'tacks' : 'jibes'} réussis seulement. Plus elle est haute, mieux la vitesse est conservée dans le virage.` })],
    [/encha[îi]n[ée]s/i, () => ({ t: 'Dont enchaînés', q: `Manœuvres où la vitesse reste au-dessus de ${sMan()} jusqu’au bord suivant, relance comprise.`, c: 'L’écart avec les réussis, ce sont les virages bien passés suivis d’une chute ou d’un arrêt, souvent au changement de pied. La trace ne dit pas la cause.' })],
    [/^de r[ée]ussite$/i, () => ({ t: 'Taux de réussite', q: `Part des manœuvres où la vitesse reste au-dessus de ${sMan()}, ${nomSeuil()}, pendant le virage et les 8 s qui suivent.`, c: 'Manœuvres réussies ÷ manœuvres engagées (au moins 30° de virage). Les chutes en ligne droite ne comptent pas.' })],
    [/d[ée]part (b[âa]bord|tribord)/i, () => ({ t: 'Réussite selon l’amure', q: 'Manœuvres réussies parmi celles commencées sur ce bord : le côté le plus à l’aise se voit ici.', c: 'Bâbord amures : le vent arrive par la gauche. Tribord amures : par la droite. L’amure retenue est celle d’avant le virage.' })],
    [/^le meilleur/i, () => ({ t: 'Le meilleur', q: 'La manœuvre où la vitesse est le moins descendue.', c: 'La plus haute des vitesses minimales, avec l’heure de cette manœuvre.' })],
    [/^jibes? r[ée]ussis?( · \d+ %)?$/i, () => reussite('Jibe')], [/^tacks? r[ée]ussis?( · \d+ %)?$/i, () => reussite('Tack')],
    [/^entr[ée]e$/i, () => ({ t: 'Vitesse d’entrée', q: 'Ta vitesse avant de tourner.', c: 'Moyenne des 10 dernières secondes du bord stable qui précède la manœuvre.' })],
    [/^au plus bas du virage$/i, () => ({ t: 'Vitesse la plus basse du virage', q: `C’est elle qui décide : réussi si elle reste à ${sMan()} ou plus.`, c: 'Plus petite vitesse entre la fin du bord d’avant et la prise du nouveau cap, plus 8 s. La suite de la relance n’y est pas.' })],
    [/^sortie$/i, () => ({ t: 'Vitesse de sortie', q: 'Ta vitesse une fois reparti.', c: 'Moyenne des 10 premières secondes du bord stable qui suit la manœuvre.' })],
    // vent
    [/^vent moyen/i, () => ({ t: 'Vent moyen', q: 'Force moyenne du vent pendant la séance ; la direction est celle d’où il vient.', c: 'Prévision AROME de Météo-France à 10 m de hauteur, à l’endroit de la séance, ou relevés saisis à la main. La prévision est juste à 2 ou 3 nd près.' })],
    [/^rafales?/i, () => ({ t: 'Rafale max', q: 'La plus forte rafale pendant la séance.', c: 'Maximum des rafales prévues par AROME, ou des relevés saisis. Une rafale prévue n’a pas forcément soufflé là où tu étais.' })],
    [/^d[ée]but → fin/i, () => ({ t: 'Évolution du vent', q: 'Force du vent au début, puis à la fin.', c: 'Valeurs de la prévision AROME ou des relevés saisis, à ces deux instants.' })],
    [/^\d+° → \d+°$/, () => ({ t: 'Rotation du vent', q: 'Direction du vent au début, puis à la fin.', c: 'En degrés, d’où il vient : 0° nord, 90° est, 180° sud, 270° ouest.' })],
    [/^air$/i, () => ({ t: 'Température de l’air', q: 'Moyenne pendant la séance.', c: 'Modèle météo d’Open-Meteo, à l’endroit de la séance.' })],
    [/^vmg moyenne/i, () => ({ t: 'VMG moyenne au près', q: 'VMG : la vitesse à laquelle tu gagnes vraiment contre le vent. Naviguer vite mais loin du vent, ou lentement mais très près, donne une VMG faible.', c: 'Vitesse × cosinus de l’angle au vent, en moyenne sur tout le temps passé au près (moins de 70° du vent), à plus de ' + V(2.5) + '.', r: 1, n: SOURCE })],
    [/^temps de parcours$/i, () => ({ t: 'Temps de parcours', q: 'De l’heure de départ à l’heure d’arrivée de la manche.', c: 'Les deux heures se règlent dans le parcours de régate.' })],
    [/^vmg au (pr[èe]s|portant)$/i, x => ({ t: /portant/i.test(x.libelle) ? 'VMG au portant sur le parcours' : 'VMG au près sur le parcours', q: 'Vitesse à laquelle tu te rapproches vraiment de la bouée, dans l’axe du parcours.', c: 'Distance gagnée dans l’axe entre deux bouées ÷ temps du bord, virages compris ; moyenne des bords de la manche, selon leur durée.' })],
    [/^vmg pr[èe]s$/i, () => VMG('pres')],
    [/^cap \d+°/i, x => VMG(/portant/i.test(x.ligne) ? 'portant' : 'pres')],
    [/^meilleur angle/i, () => ({ t: 'Meilleur angle au près', q: 'L’angle au vent le plus serré que tu as tenu 30 s. Plus il est petit, mieux tu remontes.', c: '30 s en ligne droite, à plus de ' + V(2.5) + '. Avec les deux amures : moyenne des deux, donc une direction du vent fausse ne change presque rien. Avec une seule amure (≈), il dépend de la direction du vent.', r: 1, n: SOURCE })],
    [/^angle au vent/i, () => ({ t: 'Angle au vent au près', q: 'L’angle moyen entre ta route et le vent quand tu remontes. Plus il est petit, plus tu montes près du vent.', c: 'Moyenne du temps passé à moins de 70° du vent, sur cette amure, à plus de ' + V(2.5) + ' ; il faut au moins 20 s. Un gros écart entre les deux amures vient souvent d’une direction du vent fausse.', r: 1, n: SOURCE })],
    [/^(pr[èe]s|travers|portant) \d+ %$/i, () => ({ t: 'Allures', q: 'Part du temps passé à chaque allure, selon l’angle entre ta route et le vent.', c: ALLURES + ' Seul compte le temps à plus de ' + V(2.5) + '.', r: 1, n: SOURCE })],
  ];
  const VMG = k => ({ t: k === 'pres' ? 'Meilleure VMG au près' : 'Meilleure VMG au portant', q: k === 'pres' ? 'VMG : la vitesse à laquelle tu gagnes vraiment contre le vent, et le cap qui l’a donnée.' : 'VMG au portant : la vitesse à laquelle tu descends dans le sens du vent, et le cap qui l’a donnée.',
    c: 'Vitesse × cosinus de l’angle au vent, meilleure valeur tenue 10 s en ligne droite (les virages sont écartés). Ici, tout ce qui ' + (k === 'pres' ? 'remonte le vent (moins de 90°) compte pour le près.' : 'descend le vent (plus de 90°) compte pour le portant.'), r: 1, n: SOURCE });

  const CELLS = '.grille > div, .grilleR > div, .capsV > div, .ligneK > span, .vals > span, .tuiles > div:not([data-k])';
  function lire(el) {
    const l = [...el.children].find(x => x.tagName !== 'B' && x.tagName !== 'I'), libelle = (l || el).textContent.replace(/\s+/g, ' ').trim(); let ligne = '', p = el;
    if (el.parentNode.classList.contains('capsV')) while ((p = p.previousElementSibling)) if (p.tagName === 'SPAN' && p.textContent) { ligne = p.textContent; break; }
    const pr = el.previousElementSibling && el.previousElementSibling.previousElementSibling;   // résumé : « gardés en moyenne » suit sa manœuvre
    return { libelle, valeur: (el.querySelector('b') || el).textContent, ligne, vol: el.parentNode.classList.contains('vals'), avant: pr && /tack/i.test(pr.textContent) ? 'tack' : '' };
  }
  function trouver(el) { if (el.aide) return el.aide; const x = lire(el); for (const [r, f] of T) if (r.test(x.libelle)) { const a = f(x); if (a) return a; } return null; }

  const st = document.createElement('style');
  st.textContent = `:is(${CELLS}) { cursor: pointer; } .aideV { position: fixed; inset: 0; z-index: 4000; }
    .aideB { position: absolute; width: min(330px, calc(100vw - 20px)); max-height: 70vh; overflow: auto; background: #123a40; color: #d6f3f1; border: 1px solid #3a8f88; border-radius: 14px; padding: 11px 13px 12px; box-shadow: 0 10px 30px #000c; font-size: 13.5px; line-height: 1.45; }
    .aideB b { font-size: 15px; display: block; margin-bottom: 3px; } .aideB p { margin: 0 0 7px; } .aideB p:last-child { margin: 0; } .aideB .c { color: #a9d6d1; } .aideB .c i { font-style: normal; color: #5ee6d6; font-weight: 600; } .aideB .n { color: #8fc0ba; font-size: 12.5px; } .aideB svg { display: block; margin: 2px auto 6px; }
    .aideF { position: absolute; width: 12px; height: 12px; background: #123a40; border: 1px solid #3a8f88; transform: rotate(45deg); } .aideOn { outline: 2px solid #5ee6d6; outline-offset: -1px; border-radius: 10px; }`;
  document.head.append(st);
  let ferme = null;
  function ouvrir(el) {
    const a = trouver(el); if (!a) return false; if (ferme) ferme();
    const v = document.createElement('div'); v.className = 'aideV'; v.innerHTML = '<div class="aideF"></div><div class="aideB" role="dialog"><b></b><p class="q"></p><p class="c"><i>Calcul : </i><span></span></p><p class="n"></p></div>';
    const B = v.lastChild, F = v.firstChild; B.querySelector('b').textContent = a.t; B.querySelector('.q').textContent = a.q; B.querySelector('.c span').textContent = a.c;
    if (a.n) B.querySelector('.n').textContent = a.n; else B.querySelector('.n').remove();
    if (a.r) B.querySelector('.q').insertAdjacentHTML('afterend', rose());
    document.body.append(v); el.classList.add('aideOn');
    // au-dessus du chiffre s'il y a la place, sinon dessous, sinon là où il y a le plus de place
    const r = el.getBoundingClientRect(), w = B.offsetWidth, h = B.offsetHeight, bas = innerHeight - (document.querySelector('.barre-nav') ? 70 : 8), haut = r.top - h - 18 >= 0 || r.top > bas - r.bottom && bas - r.bottom < h + 18;
    if (haut) { B.style.maxHeight = Math.min(h, r.top - 18) + 'px'; B.style.bottom = innerHeight - r.top + 10 + 'px'; F.style.top = r.top - 17 + 'px'; F.style.borderWidth = '0 1px 1px 0'; }
    else { B.style.maxHeight = Math.min(h, bas - r.bottom - 14) + 'px'; B.style.top = r.bottom + 10 + 'px'; F.style.top = r.bottom + 4 + 'px'; F.style.borderWidth = '1px 0 0 1px'; }
    const cx = r.left + r.width / 2, g = Math.max(10, Math.min(innerWidth - w - 10, cx - w / 2)); B.style.left = g + 'px'; F.style.left = Math.max(g + 14, Math.min(g + w - 26, cx - 6)) + 'px'; F.style.zIndex = 1;
    ferme = () => { v.remove(); el.classList.remove('aideOn'); ferme = null; };
    v.onclick = e => { e.stopPropagation(); if (ferme) ferme(); };
    return true;
  }
  let larg = innerWidth; addEventListener('resize', () => { if (ferme && innerWidth !== larg) ferme(); larg = innerWidth; }); addEventListener('keydown', e => { if (e.key === 'Escape' && ferme) ferme(); });
  document.addEventListener('click', e => { const el = e.target.closest && e.target.closest(CELLS); if (el && !e.target.closest('a, button')) ouvrir(el); });
  const A = { sport: () => null, CELLS, trouver, lire, ouvrir };
  return A;
})();
