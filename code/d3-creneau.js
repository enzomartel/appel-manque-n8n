//#inclure commun
// Le client a choisi : on revérifie que le créneau est libre, on réserve, on prépare la fiche de visite.
const d = JSON.parse($('Lire la demande').first().json.details || 'null');
const choix = parseInt($('Choix du créneau').first().json.body?.choix, 10);
const c = d && d.creneaux[choix - 1];
if (!c || d.rdv) return [];
const visites = $input.all().map((i) => i.json).filter((v) => v.iso);
const f = d.fiche;
dire(d, 'client', String(choix));

if (visites.some((v) => v.iso === c.iso && seGenent(v.heure, c.heure))) {
  const restants = d.creneaux.filter((x) => x !== c);
  d.creneaux = restants;
  noter(d, 'Créneau pris entre-temps', 'Double réservation évitée');
  if (!restants.length) d.etape = 'a_rappeler';
  const reste = restants.map((x, i) => `\n${i + 1}. ${x.texte}`).join('');
  dire(d, 'entreprise', "Désolé, ce créneau vient d'être pris. " + (reste ? 'Il reste :' + reste : 'Nous vous rappelons pour en trouver un autre.'));
  return [{ json: { ...ligne(d), ok: false } }];
}
d.rdv = c;
d.etape = 'rdv';
dire(d, 'entreprise', `C'est réservé : ${c.texte}, à ${f.commune}. À bientôt, ${ENTREPRISE}.`);
const detourTexte = c.detour ? `, ${c.detour} km de détour au lieu de ${f.km}` : `, il y est déjà ce jour-là`;
noter(d, 'Visite réservée', c.texte + (c.voisin ? detourTexte : ''));
noter(d, "Fiche préparée pour l'artisan", 'Email avec le rendez-vous pour son agenda');

// Heure de Paris vers heure universelle, pour le fichier d'agenda
const enUtc = (iso, h) => {
  const candidats = [1, 2].map((decalage) => new Date(Date.parse(`${iso}T${h}:00Z`) - decalage * 3600000)); // hiver, été
  return candidats.find((x) => heureParis(x) === h);
};
const ics = (x) => x.toISOString().replace(/[-:]|\.\d{3}/g, '');
const debut = enUtc(c.iso, c.heure);
// Texte d'un champ .ics : un retour à la ligne brut (\r\n, \r ou \n) y couperait le champ, il devient « \n » écrit en toutes lettres.
const propre = (t) => String(t).replace(/\r\n?/g, '\n').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n');
const agenda = [
  'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Demo//Visites//FR', 'BEGIN:VEVENT',
  `UID:${d.ref}@demo`,
  `DTSTAMP:${ics(new Date())}`,
  `DTSTART:${ics(debut)}`,
  `DTEND:${ics(new Date(+debut + 45 * 60000))}`,
  `SUMMARY:${propre(`Visite ${f.nom || d.numero}, ${f.travaux.toLowerCase()}`)}`,
  `LOCATION:${propre(f.commune)}`,
  `DESCRIPTION:${propre(`Tél. ${d.numero}\n${f.message}`)}`,
  'END:VEVENT', 'END:VCALENDAR',
].join('\r\n');

// La fiche envoyée à l'artisan : une ligne de tableau par information, les lignes vides sont omises.
const STYLE_TITRE = 'padding:7px 14px 7px 0;color:#5d6d79;vertical-align:top;white-space:nowrap';
const rang = (titre, valeur) => `<tr><td style="${STYLE_TITRE}">${titre}</td><td style="padding:7px 0">${valeur}</td></tr>`;
const travaux = echap(f.travaux) + (f.surface ? `, ${surfaceTexte(f.surface)}` : '');
const montant = f.estimation
  ? `${euros(f.estimation[0])} à ${euros(f.estimation[1])} <span style="color:#5d6d79">(grille fictive)</span>`
  : 'À chiffrer sur place';
const trajet = `Vous êtes déjà à ${echap(c.voisin)} ce jour-là${c.detour ? `, ${c.detour} km de détour` : ''}`;
const rangs = [
  rang('Client', `<b>${echap(f.nom || 'Nom non précisé')}</b>`),
  rang('Téléphone', echap(d.numero)),
  rang('Travaux', travaux),
  rang('Lieu', `${echap(f.commune)}, environ ${f.km} km`),
  f.delai ? rang('Souhait', echap(f.delai)) : '',
  rang('Montant probable', montant),
  c.voisin ? rang('Trajet', trajet) : '',
].join('');
const corps = `<table style="border-collapse:collapse;font-size:15px">${rangs}</table>
<p style="margin:16px 0 6px;color:#5d6d79">Son message</p><div style="padding:12px 16px;background:#eef1f3;border-radius:8px">${echap(f.message).replace(/\n/g, '<br>')}</div>
<p style="margin:16px 0 0">Le rendez-vous est joint : ouvrez-le pour l'ajouter à votre agenda.</p>`;
const client = f.nom || d.numero;
const titre = c.texte.charAt(0).toUpperCase() + c.texte.slice(1);
return [{
  json: {
    ...ligne(d),
    ok: true,
    visite: { ref: d.ref, iso: c.iso, heure: c.heure, commune: f.commune, lat: f.lat, lon: f.lon, client, type: 'visite' },
    destinataire: EMAIL_ARTISAN,
    sujet: `Visite réservée : ${client}, ${c.texte}`,
    html: emailHtml('Nouvelle visite', echap(titre), corps),
  },
  binary: { agenda: { data: Buffer.from(agenda, 'utf8').toString('base64'), mimeType: 'text/calendar', fileName: 'visite.ics' } },
}];
