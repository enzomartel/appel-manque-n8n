//#inclure commun
// Situe la demande, l'estime, et propose les visites les jours où l'artisan est déjà dans le secteur.
// Grille de prix FICTIVE, en euros par m² : à remplacer par celle du client.
const PRIX_M2 = { 'Façade': [35, 60], 'Peinture intérieure': [25, 40], 'Papier peint': [25, 45], 'Sol': [30, 60] };
const HEURES = ['08:30', '11:30', '13:30', '17:00'];
const RAYON_KM = 60;

const d = JSON.parse($('Vérifier les informations').first().json.details);
const f = d.fiche;
const visites = $input.all().map((i) => i.json).filter((v) => v.iso);

// Même nom dans plusieurs départements : on garde la plus proche. Commune fusionnée (Plouagat, devenue
// Châtelaudren-Plouagat) : acceptée si le nom demandé est contenu en entier et que c'est dans le secteur.
const cleLieu = (t) => ` ${sansAccent(t).replace(/\bst\b/g, 'saint').replace(/\bste\b/g, 'sainte')} `;
const lieux = ($('Situer la commune').first().json.features || [])
  .map((x) => ({ commune: x.properties.city || x.properties.name, lat: x.geometry.coordinates[1], lon: x.geometry.coordinates[0] }))
  .map((x) => ({ ...x, exact: cleLieu(x.commune) === cleLieu(f.commune) }))
  .filter((x) => x.exact || (cleLieu(x.commune).includes(cleLieu(f.commune)) && km(BASE, x) <= RAYON_KM))
  .sort((a, b) => b.exact - a.exact || km(BASE, a) - km(BASE, b));
const lieu = lieux[0] || null;
if (lieu) { f.commune = lieu.commune; f.km = km(BASE, lieu); f.lat = lieu.lat; f.lon = lieu.lon; }

const prix = PRIX_M2[f.travaux];
f.estimation = prix && f.surface ? prix.map((p) => Math.round((p * f.surface) / 100) * 100) : null;
const politesse = f.nom ? ` ${f.nom}` : '';

if (!lieu || !f.travaux || f.km > RAYON_KM) {
  d.etape = 'a_rappeler';
  const motif = f.km > RAYON_KM ? `${f.commune} est à environ ${f.km} km, hors secteur habituel` : 'Informations incomplètes';
  dire(d, 'entreprise', `Merci${politesse}. Votre demande est bien transmise, nous vous rappelons pour en parler.`);
  noter(d, "Transmis à l'artisan pour rappel", motif);
  return [{ json: { ...ligne(d), urgent: false } }];
}
noter(d, `${f.commune} situé à environ ${f.km} km`, f.estimation ? `Montant probable : ${euros(f.estimation[0])} à ${euros(f.estimation[1])}` : 'Montant à chiffrer sur place');

// Une visite au plus par jour ouvré (4 jours si urgent, sinon 10 en sautant le premier), avec un coût
// en « kilomètres » : détour depuis l'intervention voisine, pénalité si la visite est isolée, attente.
function chercher(pref) {
  const jours = f.urgent ? joursOuvres(isoParis(new Date()), 4) : joursOuvres(isoParis(new Date()), 10).slice(1);
  return jours.map((iso, rang) => {
    if (pref.jour && !jourLong(iso).startsWith(pref.jour)) return null;
    const duJour = visites.filter((v) => v.iso === iso);
    const libres = HEURES.filter((h) => duJour.every((v) => !seGenent(v.heure, h)))
      .filter((h) => !pref.moment || (pref.moment === 'matin') === (h < '12:00'));
    if (!libres.length) return null;
    const voisin = duJour.map((v) => ({ commune: v.commune, km: km(lieu, v) })).sort((a, b) => a.km - b.km)[0];
    const regroupe = voisin && voisin.km < f.km;
    const detour = regroupe ? voisin.km : f.km;
    // Visite groupée : l'heure libre la plus proche de l'intervention voisine
    const ancre = regroupe ? minutes(duJour.find((v) => v.commune === voisin.commune).heure) : 0;
    const heure = libres.slice().sort((a, b) => (regroupe ? Math.abs(minutes(a) - ancre) - Math.abs(minutes(b) - ancre) : 0))[0];
    const cout = detour + (regroupe ? 0 : 8) + rang * (f.urgent ? 15 : 1);
    return { iso, heure, detour, voisin: regroupe ? voisin.commune : '', cout };
  }).filter(Boolean)
    .sort((a, b) => a.cout - b.cout).slice(0, 3) // les 3 moins coûteuses
    .sort((a, b) => (a.iso < b.iso ? -1 : 1)); // présentées dans l'ordre des dates
}
let creneaux = chercher(d.preferences);
const adapte = Boolean(d.preferences.jour || d.preferences.moment);
if (!creneaux.length) creneaux = chercher({});
d.creneaux = creneaux.map((c) => ({ ...c, texte: `${jourLong(c.iso)} à ${heureTexte(c.heure)}` }));

const eau = f.travaux === 'Dégât des eaux' ? "Si vous le pouvez sans risque, coupez l'arrivée d'eau en attendant. " : '';
const accueil = `Merci${politesse}. ${f.urgent ? `Nous notons l'urgence. ${eau}` : ''}`;
if (!creneaux.length) {
  d.etape = 'a_rappeler';
  dire(d, 'entreprise', `${accueil}Votre demande est bien transmise, nous vous rappelons pour en parler.`);
  noter(d, "Transmis à l'artisan pour rappel", 'Aucun créneau libre sur la période');
} else {
  d.etape = 'creneaux';
  const groupes = d.creneaux.filter((c) => c.voisin);
  const enTournee = groupes.map((c) => `${jourLong(c.iso).split(' ')[0]} : déjà à ${c.voisin}, ${c.detour ? `${c.detour} km de là` : 'sur place'}`);
  noter(d, 'Visites proposées', enTournee.join(' · ') || 'Aucune tournée proche, créneaux libres');
  dire(d, 'entreprise', (adapte ? "D'accord, voici ce qui peut convenir :" : `${accueil}Nous pouvons passer voir les travaux à ${f.commune} :`)
    + d.creneaux.map((c, i) => `\n${i + 1}. ${c.texte}`).join('') + '\nRépondez avec le numéro qui vous convient.');
}

const alerte = f.urgent && !d.alerte;
if (alerte) { d.alerte = true; noter(d, "Alerte préparée pour l'artisan", 'Par email, sans attendre'); }
const suite = creneaux.length
  ? "Des visites lui ont déjà été proposées. Vous pouvez aussi l'appeler tout de suite."
  : 'Aucun créneau libre à lui proposer : il attend votre appel.';
const corps = `<p style="margin:0 0 14px">${echap(f.nom || 'Un client')} signale un problème urgent à <b>${echap(f.commune)}</b>, à environ ${f.km} km.</p>
<div style="padding:12px 16px;background:#fbeae6;border-radius:8px">${echap(f.message).replace(/\n/g, '<br>')}</div>
<p style="margin:14px 0 0">Téléphone : <b>${echap(d.numero)}</b><br>${suite}</p>`;
return [{
  json: {
    ...ligne(d),
    urgent: Boolean(alerte),
    destinataire: EMAIL_ARTISAN,
    sujet: `Urgent : ${f.travaux.toLowerCase()} à ${f.commune}`,
    html: emailHtml('Demande urgente', `${echap(f.travaux)} à ${echap(f.commune)}`, corps),
  },
}];
