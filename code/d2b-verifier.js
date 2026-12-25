//#inclure commun
// La lecture propose, les règles vérifient : rien n'est gardé s'il n'est pas écrit dans le message.
const d = JSON.parse($('Ajouter le message').first().json.details);
const texte = d.messages.filter((m) => m.de === 'client').map((m) => m.texte).join('\n');
const n = sansAccent(texte);
let lu = {};
try { lu = JSON.parse($input.first().json.message.content) || {}; } catch (e) { lu = {}; } // moteur éteint : on continue avec les règles

// Vrai si la valeur est écrite dans le message, mots entiers, sans tenir compte des accents ni de la casse
const enMots = (t) => ` ${t.replace(/[^a-z0-9]+/g, ' ').trim()} `;
const present = (valeur) => { const x = sansAccent(valeur); return x.length > 1 && enMots(n).includes(enMots(x)); };

let commune = present(lu.commune) ? String(lu.commune).trim() : '';
if (!commune) {
  // Repli sans modèle : « à Bégard », « sur Lannion », ou une réponse qui n'est qu'un nom propre
  const LIAISON = '(?:(?:sur|lès|le|la|les|du|de)[ -])?';
  const FIN = "[\\wÀ-ÿ'’-]+"; // la suite d'un mot, après sa majuscule
  // Accepté : « Bégard », « La Roche-Jaudy », « Belle-Isle-en-Terre ». Refusé : « bégard », sans majuscule.
  const NOM = `((?:Saint|Sainte|St|Le|La|Les)?[ -]?[A-ZÉÈ]${FIN}(?:[ -]${LIAISON}[A-ZÉ]${FIN})*)`;
  const court = texte.split('\n').reverse().find((l) => l.trim().split(/\s+/).length <= 4) || ''; // réponse du type « Paimpol »
  const APRES_LIEU = new RegExp('(?:^|\\s)(?:à|À|sur|commune de)\\s+' + NOM); // accepté : « à Bégard ». Refusé : « vers Bégard »
  const SEUL = new RegExp('^\\s*' + NOM + '[ .!]*$'); // accepté : « Paimpol. ». Refusé : « Paimpol merci »
  commune = ((texte.match(APRES_LIEU) || court.match(SEUL) || [])[1] || '').trim();
}
if (/^(bonjour|bjr|bonsoir|salut|merci|c['’]est|urgent|je|on|nous)\b/i.test(commune)) commune = '';
let nom = present(lu.nom) ? String(lu.nom).trim() : '';
if (sansAccent(nom) === sansAccent(commune)) nom = '';

// Une chose niée ne compte pas : « rien de très urgent », « pas de fuite ». Seuls de petits mots connus peuvent
// séparer la négation du mot nié, pour que « non c'est urgent » reste une urgence.
const PETITS_MOTS = 'du|tout|de|d|une?|tres|trop|si|vraiment|forcement|specialement|particulierement';
const NON = `\\b(?:pas|rien|non|sans|aucune?|ni)(?: (?:${PETITS_MOTS}))* `;
const affirme = n.replace(new RegExp(NON + '(?:degat|fuite|infiltr|goutte|inond|danger|rapidement)\\w*', 'g'), ' ');
const TYPES = [
  ['Dégât des eaux', /degat|fuite|infiltr|goutte|\bcoule(nt)?\b|cloque|inond/],
  ['Façade', /facade|ravalement|pignon|crepi|murs? exterieur|peinture exterieure/],
  ['Papier peint', /papier peint|tapisserie/],
  ['Sol', /parquet|\bsols?\b|lino|moquette/],
  ['Peinture intérieure', /peinture|peindre|repeindre|salon|chambre|cuisine|plafond|couloir|cage d escalier/],
];
const travaux = (TYPES.find(([, r]) => r.test(affirme)) || [''])[0];

// Un dégât des eaux est urgent, sauf si la même phrase le dit ancien ou sec. Dans le doute, il reste urgent :
// une alerte de trop coûte moins cher qu'une fuite ignorée.
const DEGAT = 'degats? d(?:es?)? eaux?';
const ANCIEN = [
  `${DEGAT}(?: \\w+){0,4} (?:an|annee|mois|ete|hiver) (?:dernier|derniere|passee?)\\b`, // « l'an dernier », pas « au dernier étage »
  `${DEGAT}(?: \\w+){0,4} il y a \\w+ (?:ans?|mois)\\b`, // « il y a deux ans », pas « il y a une heure »
  `${DEGAT}[^.!?]* tout est sec\\b`, // « tout est sec », pas « rien n'est sec »
].join('|');
const degatActuel = new RegExp(DEGAT).test(affirme.replace(new RegExp(ANCIEN, 'g'), ' '));
// Le client presse. Accepté : « rappelez-moi vite », « le plus vite possible ». Refusé : « assez vite si possible ».
const PRESSE = /\brappel\w*(?: moi| nous)? vite\b|\brapidement\b|\b(?:au|le) plus vite\b/;
// « coule » en mot entier, sinon « couleur » déclencherait une urgence
const EAU_OU_DANGER = /urgen|goutte|\bcoule(nt)?\b|inond|fuite|infiltr|danger/;
const pasUrgent = new RegExp(NON + '(?:urgen|press)').test(n); // « pas urgent » l'emporte sur tout le reste
const urgent = !pasUrgent && (degatActuel || PRESSE.test(affirme) || EAU_OU_DANGER.test(affirme));

// « 45 m² », « 12,5 m² », « 1 200 m² ». Dans « T3 120 m² » ou « 22200 120 m² », le premier nombre n'est pas un millier.
const NOMBRE = '((?<!\\w|\\d )[1-9]\\d{0,2}[ .]\\d{3}|\\d+)(?:[.,](\\d+))?';
const METRES_CARRES = '(?:m2|m²|metres? carres?|m carres?)';
// Accepté : « 12,5 m² ». Refusé : « 6 mètres », qui n'est pas une surface.
const [, entier = '0', decimales = '0'] = n.match(new RegExp(`${NOMBRE}\\s*${METRES_CARRES}`)) || [];
const surface = Number(`${entier.replace(/\D/g, '')}.${decimales}`);
const AVANT_DATE = "(avant|pour|d['’]ici|courant|en|au)";
const ARTICLES = "(?:(?:le|la|les|l['’]|cet|cette|fin|début|mi)\\s*)*";
const SAISONS = 'printemps|été|automne|hiver|noël|pâques';
const MOIS = 'janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre';
const PERIODES = 'semaine prochaine|mois prochain|fin du mois';
// Accepté : « pour le printemps », « avant fin mars ». Refusé : « au plus vite », qui ne nomme aucune période.
// Fin de mot écrite à la main : \b ne voit pas de limite après le « é » de « été »
const DELAI = new RegExp(`\\b${AVANT_DATE}\\s+${ARTICLES}(${SAISONS}|${MOIS}|${PERIODES})(?![\\wÀ-ÿ])`, 'i');
const delai = (texte.match(DELAI) || [''])[0];

d.fiche = { nom, commune, travaux, surface, delai, urgent, message: texte };
const trouve = [travaux, surface ? surfaceTexte(surface) : '', commune, delai].filter(Boolean).join(', ');
let question = false;
if ((!travaux || !commune) && d.questions < 2) {
  question = true;
  d.questions += 1;
  d.etape = 'question';
  const q = !travaux && !commune ? "Avec plaisir. De quels travaux s'agit-il, et dans quelle commune ?"
    : !commune ? 'Merci, c\'est noté. Dans quelle commune se trouvent les travaux ?'
      : `Merci. Et quels travaux souhaitez-vous faire à ${commune} ?`;
  const manque = !travaux && !commune ? 'les travaux et la commune' : !commune ? 'la commune' : 'le type de travaux';
  noter(d, trouve ? `Compris : ${trouve}` : 'Demande trop vague', 'Il manque ' + manque);
  dire(d, 'entreprise', q);
  noter(d, 'Question posée au client');
} else {
  noter(d, trouve ? `Compris : ${trouve}` : 'Demande à préciser par téléphone', urgent ? 'Urgence détectée' : '');
}
return [{ json: { ...ligne(d), question, commune: commune || BASE.commune } }];
