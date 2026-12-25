// Compare trois lectures du même message : modèle seul, modèle suivi des règles, règles seules (modèle arrêté).
//   node evaluation/evaluer.js            interroge Ollama puis enregistre evaluation/resultats.json
//   node evaluation/evaluer.js --relire   recalcule tout à partir des réponses enregistrées, sans Ollama
const fs = require('node:fs');
const path = require('node:path');
const { items, donnees, executer } = require('../tests/noeuds.js');
const { CHAMPS, juger, compter } = require('./mesures.js');

const OLLAMA = process.env.OLLAMA_URL || 'http://localhost:11434';
const FICHIER = path.join(__dirname, 'resultats.json');
const messages = JSON.parse(fs.readFileSync(path.join(__dirname, 'messages.json'), 'utf8'));
const MODES = { modele_seul: 'Modèle seul', modele_et_regles: 'Modèle + règles', regles_seules: 'Règles seules' };

// Les deux nœuds du workflow 2 qui entourent l'appel au modèle
function preparer(message) {
  const demande = executer('Ouvrir la demande', items({ body: {} }))[0].json;
  return executer('Ajouter le message', items(demande), { 'Réponse du client': items({ body: { texte: message } }) });
}
function verifier(prepare, sortieModele) {
  const sortie = executer('Vérifier les informations', items(sortieModele), { 'Ajouter le message': donnees(...prepare) });
  const { nom, commune } = JSON.parse(sortie[0].json.details).fiche;
  return { nom, commune };
}

// Les trois lectures d'un message, à partir de la réponse brute du modèle
function lectures(message, brut) {
  const prepare = preparer(message);
  let lu = {};
  try { lu = JSON.parse(brut) || {}; } catch (e) { /* réponse illisible : comptée comme vide */ }
  return {
    modele_seul: { nom: String(lu.nom || '').trim(), commune: String(lu.commune || '').trim() },
    modele_et_regles: verifier(prepare, { message: { content: brut } }),
    regles_seules: verifier(prepare, { error: 'modèle arrêté' }),
  };
}

async function interroger(message) {
  const requete = preparer(message)[0].json.requete; // exactement la requête envoyée par le workflow
  const r = await fetch(OLLAMA + '/api/chat', { method: 'POST', body: JSON.stringify(requete), signal: AbortSignal.timeout(280000) });
  if (!r.ok) throw new Error(`Ollama a répondu ${r.status} : ${await r.text()}`);
  return (await r.json()).message.content;
}

function afficher(lignes) {
  console.log(`\n${lignes.length} messages\n`);
  console.log('| Champ | Lecture | Juste | Manquante | Mal lue | Inventée |\n|---|---|---|---|---|---|');
  for (const champ of CHAMPS) {
    for (const [mode, titre] of Object.entries(MODES)) {
      const t = compter(lignes, messages, mode)[champ];
      console.log(`| ${champ} | ${titre} | ${t.juste} | ${t.manquante} | ${t.mal_lue} | ${t.inventee} |`);
    }
  }
  const absents = lignes.flatMap((l) => CHAMPS.filter((c) => messages.find((m) => m.id === l.id)[c] === '').map((c) => [l, c]));
  console.log(`\nInformation absente du message (${absents.length} cas), mais une valeur est donnée :`);
  for (const [mode, titre] of Object.entries(MODES)) console.log(`  ${titre} : ${absents.filter(([l, c]) => l[mode][c]).length}`);
  for (const mode of ['modele_seul', 'modele_et_regles']) {
    console.log(`\nErreurs, ${MODES[mode].toLowerCase()} :`);
    for (const l of lignes) {
      const m = messages.find((x) => x.id === l.id);
      for (const champ of CHAMPS) {
        const verdict = juger(champ, l[mode][champ], m[champ], m.message);
        if (verdict !== 'juste') console.log(`  n° ${l.id} (${m.categorie}) ${champ} ${verdict} : « ${l[mode][champ]} », attendu « ${[].concat(m[champ]).join(' / ')} »`);
      }
    }
  }
}

async function main() {
  if (process.argv.includes('--relire')) {
    const { lignes } = JSON.parse(fs.readFileSync(FICHIER, 'utf8'));
    return afficher(lignes.map((l) => ({ ...l, ...lectures(messages.find((m) => m.id === l.id).message, l.brut) })));
  }
  const modele = preparer('test')[0].json.requete.model;
  const { version } = await (await fetch(OLLAMA + '/api/version')).json();
  const { models } = await (await fetch(OLLAMA + '/api/tags')).json();
  const installe = models.find((m) => m.name === modele || m.name === modele + ':latest');
  if (!installe) throw new Error(`modèle « ${modele} » absent, lancez : ollama pull ${modele}`);

  const lignes = [];
  for (const m of messages) {
    const brut = await interroger(m.message);
    lignes.push({ id: m.id, brut, ...lectures(m.message, brut) });
    console.log(`${lignes.length}/${messages.length}`);
  }
  const { parameter_size: taille, quantization_level: quantification } = installe.details;
  const resultats = { date: new Date().toISOString().slice(0, 10), ollama: version, modele: installe.name, digest: installe.digest, taille, quantification, lignes };
  fs.writeFileSync(FICHIER, JSON.stringify(resultats, null, 2) + '\n');
  return afficher(lignes);
}

if (require.main === module) main().catch((e) => { console.error('Évaluation interrompue :', e.message, e.cause ? `(${e.cause.code})` : ''); process.exit(1); });
module.exports = { messages, preparer, lectures };
