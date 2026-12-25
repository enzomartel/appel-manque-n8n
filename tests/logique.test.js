// Logique des workflows, exécutée hors de n8n. Aucun réseau : le modèle et le géocodeur sont simulés.
const test = require('node:test');
const assert = require('node:assert/strict');
const { items, donnees, executer, INSTANT } = require('./noeuds.js');

// Coordonnées [longitude, latitude], au format du géocodeur
const LIEUX = { 'Bégard': [-3.2893, 48.6357], 'Plouagat': [-2.9986, 48.537], 'Quimper': [-4.0979, 47.996], 'Paimpol': [-3.0466, 48.7787], 'Lannion': [-3.4592, 48.7322] };
const NOUVEAU_NOM = { 'Plouagat': 'Châtelaudren-Plouagat' };
const geocodeur = (c) => items({ features: LIEUX[c] ? [{ properties: { city: NOUVEAU_NOM[c] || c }, geometry: { coordinates: LIEUX[c] } }] : [] });

const details = (sortie) => JSON.parse(sortie[0].json.details);
const agenda = (instant = INSTANT) => executer('Exemples fictifs', items({}), {}, instant).map((i) => i.json);
const appel = (instant = INSTANT) => executer('Ouvrir la demande', items({ body: { numero: '06 39 98 11 11' } }), {}, instant)[0].json;

// Joue le workflow 2 pour chaque message du client. lu[i] : réponse simulée du modèle, null s'il est arrêté.
function echange(textes, lu, { ligne, instant = INSTANT, visites = agenda(instant) } = {}) {
  let sortie;
  ligne ||= appel(instant);
  textes.forEach((texte, i) => {
    const recu = executer('Ajouter le message', items(ligne), { 'Réponse du client': items({ body: { texte } }) }, instant);
    const modele = lu[i] ? { message: { content: JSON.stringify(lu[i]) } } : { error: 'arrêté' };
    sortie = executer('Vérifier les informations', items(modele), { 'Ajouter le message': donnees(...recu) }, instant);
    if (!sortie[0].json.question) {
      sortie = executer('Grouper les visites par secteur', items(...visites), {
        'Vérifier les informations': donnees(...sortie), 'Situer la commune': geocodeur(sortie[0].json.commune),
      }, instant);
    }
    ligne = sortie[0].json;
  });
  return { d: details(sortie), sortie: sortie[0].json, ligne };
}
const choisir = (ligne, numero, visites, instant = INSTANT) => executer("Vérifier que c'est libre", items(...visites), {
  'Lire la demande': items(ligne), 'Choix du créneau': items({ body: { choix: String(numero) } }),
}, instant);
const urgence = (instant = INSTANT) => echange(['Dégât des eaux au plafond, ça goutte. 25 m2 à Bégard. Mme Riou'], [{ nom: 'Mme Riou', commune: 'Bégard' }], { instant });
const fichierAgenda = (sortie) => Buffer.from(sortie[0].binary.agenda.data, 'base64').toString();

test('jours fériés, week-ends et Noël sont exclus des créneaux', () => {
  const jours = (instant) => executer("Préparer l'affichage", items({}), { 'Lire les demandes': items({}) }, instant)[0].json.jours.map((j) => j.iso);
  assert.deepEqual(jours('2026-12-24T09:00:00+01:00').slice(0, 4), ['2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30']);
  const paques = jours('2027-03-25T09:00:00+01:00');
  assert.ok(!paques.includes('2027-03-29') && paques.includes('2027-03-30'), 'lundi de Pâques');
  assert.ok(!jours('2027-05-03T09:00:00+02:00').includes('2027-05-06'), 'Ascension');
});

test('urgence : détectée, alerte envoyée, visite groupée avec le chantier voisin', () => {
  const { d, sortie } = urgence();
  assert.equal(d.fiche.travaux, 'Dégât des eaux');
  assert.ok(d.fiche.urgent && sortie.urgent);
  assert.equal(d.creneaux.length, 3);
  assert.ok(d.creneaux.some((c) => c.voisin === 'Bégard' && c.detour === 0));
});

test("une seule alerte, même si le client récrit", () => {
  assert.equal(echange(["plutôt l'après-midi"], [null], { ligne: urgence().ligne }).sortie.urgent, false);
});

test('modèle arrêté : les règles trouvent la commune', () => {
  const { d } = echange(['Dégât des eaux au plafond, ça goutte, à Bégard'], [null]);
  assert.equal(d.etape, 'creneaux');
  assert.equal(d.fiche.commune, 'Bégard');
});

test('modèle arrêté : une commune seule en réponse suffit', () => {
  const { d } = echange(['Je veux repeindre ma cuisine', 'Paimpol'], [null, null]);
  assert.equal(d.etape, 'creneaux');
  assert.equal(d.fiche.commune, 'Paimpol');
});

test('réponse du modèle inutilisable : traitée comme un modèle arrêté', () => {
  const recu = executer('Ajouter le message', items(appel()), { 'Réponse du client': items({ body: { texte: 'Peindre un salon à Paimpol' } }) });
  for (const content of ['', 'null', 'pas du JSON', '{"nom": 12}']) {
    const s = executer('Vérifier les informations', items({ message: { content } }), { 'Ajouter le message': donnees(...recu) });
    assert.equal(details(s).fiche.commune, 'Paimpol', content);
    assert.equal(details(s).fiche.nom, '', content);
  }
});

test('nom et commune inventés par le modèle : rejetés, la question est posée', () => {
  const { d } = echange(["C'est pour un devis"], [{ nom: 'Dupont', commune: 'Lannion' }]);
  assert.equal(d.etape, 'question');
  assert.equal(d.fiche.nom, '');
  assert.equal(d.fiche.commune, '');
});

test('une valeur doit correspondre à des mots entiers du message', () => {
  const { d } = echange(['Peindre le parquet du salon'], [{ nom: 'Le Parq', commune: 'Salo' }]);
  assert.equal(d.fiche.nom, '');
  assert.equal(d.fiche.commune, '');
});

test('question puis réponse complète : surface et estimation', () => {
  const { d } = echange(["C'est pour un devis", 'Repeindre deux chambres à Paimpol, 45 m²'], [{ nom: '', commune: '' }, { nom: '', commune: 'Paimpol' }]);
  assert.equal(d.etape, 'creneaux');
  assert.equal(d.fiche.surface, 45);
  assert.deepEqual(d.fiche.estimation, [1100, 1800]);
});

test('préférence « plutôt le matin » respectée', () => {
  const premier = echange(['Repeindre deux chambres à Paimpol'], [{ nom: '', commune: 'Paimpol' }]);
  const { d } = echange(['plutôt le matin'], [{ nom: '', commune: 'Paimpol' }], { ligne: premier.ligne });
  assert.ok(d.creneaux.length && d.creneaux.every((c) => c.heure < '12:00'));
});

test('commune fusionnée reconnue (Plouagat devenue Châtelaudren-Plouagat), délai compris', () => {
  const { d } = echange(['Refaire la façade à Plouagat, 140 m² de murs, pour le printemps si possible. Yann Le Goff'], [{ nom: 'Yann Le Goff', commune: 'Plouagat' }]);
  assert.equal(d.etape, 'creneaux');
  assert.equal(d.fiche.commune, 'Châtelaudren-Plouagat');
  assert.equal(d.fiche.delai, 'pour le printemps');
  assert.equal(d.fiche.surface, 140);
});

test('hors secteur : rappel, pas de visite', () => {
  const { d } = echange(['Peindre un salon à Quimper'], [{ nom: '', commune: 'Quimper' }]);
  assert.equal(d.etape, 'a_rappeler');
  assert.equal(d.creneaux.length, 0);
});

test('deux questions au maximum, puis rappel', () => {
  const { d } = echange(['Bonjour', 'je sais pas', 'rien'], [null, null, null]);
  assert.equal(d.etape, 'a_rappeler');
  assert.equal(d.questions, 2);
});

// Un seul message, avec une façade à Paimpol : renvoie la fiche et le dernier texte envoyé au client
const facade = (suite, options) => {
  const { d, sortie } = echange(['Façade à refaire à Paimpol, ' + suite], [{ nom: '', commune: 'Paimpol' }], options);
  return { ...d.fiche, d, sortie, reponse: d.messages.at(-1).texte };
};

test('absence d’urgence : chaque formulation est comprise séparément', () => {
  for (const suite of ['ce n’est pas urgent', 'pas du tout urgent', 'ce n’est pas très urgent', 'non urgent', 'rien d’urgent', 'rien de très urgent',
    'sans urgence', 'aucune urgence', 'pas pressé', 'pas de fuite ni infiltration']) {
    const { urgent, travaux, sortie } = facade(suite);
    assert.equal(urgent, false, suite);
    assert.equal(sortie.urgent, false, suite);
    assert.equal(travaux, 'Façade', suite);
  }
});

test('vraie urgence : une négation sans rapport ne l’annule pas', () => {
  for (const suite of ['urgent', 'non c’est urgent', 'je ne peux pas attendre c’est urgent', 'l’eau coule', 'pas de danger mais une fuite']) assert.equal(facade(suite).urgent, true, suite);
});

// Un test par formulation : celle qui casse se lit dans le nom du test
for (const [texte, commune] of [['Dégât des eaux chez moi à Lannion, rappelez-moi vite', 'Lannion'], ["J'ai un dégât des eaux dans ma cuisine à Bégard", 'Bégard']]) {
  test(`urgent, message entier : « ${texte} »`, () => {
    const { d, sortie } = echange([texte], [{ nom: '', commune }]);
    assert.equal(d.fiche.travaux, 'Dégât des eaux');
    assert.equal(d.fiche.urgent, true);
    assert.equal(sortie.urgent, true, 'alerte envoyée');
  });
}
for (const suite of ['rappelez-moi vite', 'merci de me rappeler vite', 'à faire rapidement', 'le plus vite possible', 'au plus vite', 'dégât des eaux',
  'dégât des eaux au dernier étage', 'dégât des eaux il y a une heure', 'dégât des eaux, rien n’est sec', 'dégât des eaux l’an dernier et ça goutte encore',
  'pas de dégât des eaux mais une fuite']) {
  test(`urgent : « ${suite} »`, () => assert.equal(facade(suite).urgent, true));
}
for (const suite of ['pas de dégât des eaux', 'ce n’est pas un dégât des eaux', 'dégât des eaux mais rien d’urgent', 'pas urgent, rappelez-moi vite si possible',
  'pas rapidement', 'assez vite si possible', 'après un dégât des eaux l’an dernier', 'dégât des eaux il y a deux ans', 'suite à un dégât des eaux, tout est sec']) {
  test(`pas urgent : « ${suite} »`, () => assert.equal(facade(suite).urgent, false));
}
test('limite connue : un dégât ancien sans date ni « tout est sec » reste urgent', () => {
  assert.equal(facade('suite à un dégât des eaux, plafond à repeindre').urgent, true);
});

test('« couleur » n’est pas une fuite', () => {
  const { d, sortie } = echange(['Je voudrais changer la couleur de mon salon, 30 m² à Bégard. Mme Riou'], [{ nom: 'Mme Riou', commune: 'Bégard' }]);
  assert.equal(d.fiche.travaux, 'Peinture intérieure');
  assert.equal(d.fiche.urgent, false);
  assert.equal(sortie.urgent, false);
  assert.doesNotMatch(d.messages.at(-1).texte, /urgence|arrivée d'eau/);
});

test('couper l’eau : conseillé pour un dégât des eaux, pas pour une façade urgente', () => {
  assert.match(urgence().d.messages.at(-1).texte, /coupez l'arrivée d'eau/);
  const { reponse } = facade('urgent');
  assert.match(reponse, /Nous notons l'urgence/);
  assert.doesNotMatch(reponse, /arrivée d'eau/);
});

test('surface : milliers, décimales, nombre voisin sans rapport', () => {
  for (const [ecrit, attendu] of [['140 m²', 140], ['1200 m2', 1200], ['1 200 m²', 1200], ['1\u202f200 m²', 1200], ['1.200 m²', 1200],
    ['12,5 m²', 12.5], ['12.5 mètres carrés', 12.5], ['T3 120 m²', 120], ['22200 120 m²', 120], ['sans mesure', 0]]) assert.equal(facade(ecrit).surface, attendu, ecrit);
  assert.ok(facade('12,5 m²').d.journal.some((j) => j.titre.includes('12,5 m²')), 'affichée avec une virgule');
});

test('estimation de chaque type de travaux, avec la grille fictive', () => {
  assert.deepEqual(facade('100 m²').estimation, [3500, 6000]);
  assert.deepEqual(facade('1 200 m²').estimation, [42000, 72000]);
  for (const [texte, attendu] of [['Chambre de 12,5 m² à Paimpol', [300, 500]], ['Papier peint, 100 m² à Paimpol', [2500, 4500]], ['Parquet, 100 m² à Paimpol', [3000, 6000]],
    ['Fuite au plafond, 100 m² à Paimpol', null]]) assert.deepEqual(echange([texte], [{ nom: '', commune: 'Paimpol' }]).d.fiche.estimation, attendu, texte);
});

test('agenda plein : rappel annoncé, et l’artisan reste alerté si c’est urgent', () => {
  const visites = Array.from({ length: 30 }, (_, n) => ['08:30', '11:30', '13:30', '17:00'].map((heure) => ({
    iso: new Date(Date.UTC(2027, 2, 10 + n)).toISOString().slice(0, 10), heure, commune: 'Bégard', lat: 48.6357, lon: -3.2893 }))).flat();
  const calme = facade('au printemps', { visites });
  assert.equal(calme.d.etape, 'a_rappeler');
  assert.match(calme.reponse, /nous vous rappelons/);
  assert.equal(calme.sortie.urgent, false);
  const presse = facade('une fuite', { visites });
  assert.equal(presse.d.etape, 'a_rappeler');
  assert.equal(presse.sortie.urgent, true);
  assert.match(presse.sortie.html, /Aucun créneau libre/);
});

test('jour ou moment refusé : jamais pris pour une préférence', () => {
  const preferences = (...reponses) => {
    let { d, ligne } = echange(['Façade à Paimpol'], [null]);
    for (const texte of reponses) ({ d, ligne } = echange([texte], [null], { ligne }));
    return d.preferences;
  };
  assert.deepEqual(preferences('pas le lundi, je travaille'), {});
  assert.deepEqual(preferences('pas le matin'), {});
  assert.deepEqual(preferences('ni lundi ni mardi'), {});
  assert.deepEqual(preferences('sauf lundi, plutôt mardi'), { jour: 'mardi' });
  assert.deepEqual(preferences('pourquoi pas lundi'), { jour: 'lundi' });
  assert.deepEqual(preferences('lundi après-midi', 'finalement pas le lundi'), { moment: 'après-midi' });
});

test('nom identique à la commune : écarté', () => {
  assert.equal(echange(['Façade à Bégard'], [{ nom: 'Bégard', commune: 'Bégard' }]).d.fiche.nom, '');
});

test('nom absent : pas de question, « Nom non précisé » sur la fiche', () => {
  const { d, ligne } = echange(['Façade à Paimpol'], [{ nom: '', commune: 'Paimpol' }]);
  assert.equal(d.etape, 'creneaux');
  assert.equal(d.questions, 0);
  assert.match(choisir(ligne, 1, agenda())[0].json.html, /Nom non précisé/);
});

test('HTML dans un message neutralisé dans les deux emails : alerte et fiche de visite', () => {
  const { sortie, ligne } = echange(['<img src=x onerror=alert(1)> fuite à Bégard'], [{ nom: '<img src=x onerror=alert(1)>', commune: 'Bégard' }]);
  const fiche = choisir(ligne, 1, agenda())[0].json;
  assert.match(fiche.sujet, /img src=x/); // le nom piégé arrive bien jusqu'à la fiche
  for (const { html } of [sortie, fiche]) {
    assert.ok(!html.includes('<img'));
    assert.equal(html.split('&lt;img').length - 1, 2); // une fois dans le nom, une fois dans le message
  }
});

test('relance seulement sans réponse, et une seule fois', () => {
  const relancer = (ligne) => executer('Relancer une seule fois', items(ligne));
  assert.equal(relancer(urgence().ligne).length, 0);
  const premiere = relancer(appel());
  assert.equal(premiere.length, 1);
  assert.equal(relancer(premiere[0].json).length, 0);
});

test('choix d’un créneau : visite réservée, double clic sans effet', () => {
  const s = choisir(urgence().ligne, 1, agenda());
  assert.ok(s[0].json.ok && details(s).rdv);
  assert.equal(choisir(s[0].json, 1, agenda()).length, 0);
});

test('fichier agenda : heure de Paris convertie en UTC, hiver comme été', () => {
  for (const [instant, decalage] of [['2027-01-13T09:00:00+01:00', 1], ['2027-07-07T09:00:00+02:00', 2]]) {
    const s = choisir(urgence(instant).ligne, 1, agenda(instant), instant);
    const { iso, heure } = details(s).rdv;
    const attendu = new Date(Date.parse(`${iso}T${heure}:00Z`) - decalage * 3600000).toISOString().replace(/[-:]|\.\d{3}/g, '');
    assert.ok(fichierAgenda(s).includes('DTSTART:' + attendu), attendu);
  }
});

test('fichier agenda : aucun retour à la ligne du client ne coupe un champ', () => {
  const { ligne } = echange(['Façade à Bégard\rpuis\r\nle pignon\nmerci'], [{ nom: '', commune: 'Bégard' }]);
  const fichier = fichierAgenda(choisir(ligne, 1, agenda()));
  assert.ok(fichier.includes('Façade à Bégard\\npuis\\nle pignon\\nmerci'));
  for (const champ of fichier.split('\r\n')) assert.match(champ, /^[A-Z]+:[^\r\n]*$/);
});

test('créneau pris entre-temps : les autres sont proposés, ou un rappel s’il n’en reste pas', () => {
  const { d, ligne } = urgence();
  const { iso, heure } = d.creneaux[0];
  const s = choisir(ligne, 1, [...agenda(), { iso, heure }]);
  assert.equal(s[0].json.ok, false);
  assert.equal(details(s).creneaux.length, 2);
  const dernier = { details: JSON.stringify({ ...d, creneaux: [d.creneaux[0]] }) };
  assert.equal(details(choisir(dernier, 1, [{ iso, heure }])).etape, 'a_rappeler');
});

test('quel que soit le jour de 2027 : 3 visites, en semaine, sans chevauchement', () => {
  const minutes = (h) => +h.slice(0, 2) * 60 + +h.slice(3);
  for (let n = 0; n < 365; n++) {
    const instant = Date.UTC(2027, 0, 1 + n, 8);
    const aujourdhui = new Date(instant).toISOString().slice(0, 10);
    const occupe = agenda(instant);
    const { creneaux } = urgence(instant).d;
    assert.equal(creneaux.length, 3, aujourdhui);
    for (const c of creneaux) {
      assert.ok(c.iso > aujourdhui, aujourdhui);
      assert.ok(![0, 6].includes(new Date(c.iso + 'T12:00:00Z').getUTCDay()), aujourdhui);
      assert.ok(occupe.every((v) => v.iso !== c.iso || Math.abs(minutes(v.heure) - minutes(c.heure)) >= 90), aujourdhui);
    }
  }
});

test('délai : « pour l\'été » et « pour cet été » reconnus malgré l\'accent final', () => {
  const lire = (texte) => echange([texte], [{ nom: '', commune: 'Paimpol' }]).d.fiche.delai;
  assert.equal(lire("Façade à Paimpol pour l'été"), "pour l'été");
  assert.equal(lire('Façade à Paimpol, pour cet été si possible'), 'pour cet été');
  assert.equal(lire('Façade à Paimpol pour mars'), 'pour mars');
  assert.equal(lire('Façade à Paimpol pour marsouin'), '');
});
