// Que deviennent les communes lues par « modèle + règles » une fois envoyées au vrai géocodeur ?
//   node evaluation/geocoder.js   (réseau nécessaire, hors tests, n'écrit aucun fichier)
// Repart des réponses de resultats.json, puis exécute les nœuds du workflow 2 qui suivent la lecture.
const { workflows, items, donnees, executer } = require('../tests/noeuds.js');
const { messages, preparer } = require('./evaluer.js');
const { juger } = require('./mesures.js');
const { lignes } = require('./resultats.json');

const { url, queryParameters } = workflows.flatMap((w) => w.nodes).find((n) => n.name === 'Situer la commune').parameters;
const agenda = donnees(...executer('Exemples fictifs', items({})));

// La même requête que le nœud « Situer la commune », où q vaut la commune à chercher
async function geocoder(commune) {
  const parametres = queryParameters.parameters.map(({ name, value }) => [name, name === 'q' ? commune : value]);
  const r = await fetch(`${url}?${new URLSearchParams(parametres)}`, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`le géocodeur a répondu ${r.status} pour « ${commune} »`);
  return r.json();
}

async function suivre(m) {
  const { brut } = lignes.find((l) => l.id === m.id);
  const verifie = executer('Vérifier les informations', items({ message: { content: brut } }), { 'Ajouter le message': donnees(...preparer(m.message)) });
  const { commune } = JSON.parse(verifie[0].json.details).fiche;
  if (!commune) return null; // rien à chercher : la question est posée au client
  const verdict = juger('commune', commune, m.commune, m.message);
  if (verifie[0].json.question) return { id: m.id, commune, verdict, fin: 'question', motif: 'type de travaux manquant', trouve: '' };
  const reponse = await geocoder(commune);
  const sortie = executer('Grouper les visites par secteur', agenda, { 'Vérifier les informations': donnees(...verifie), 'Situer la commune': items(reponse) });
  const d = JSON.parse(sortie[0].json.details);
  const trouve = reponse.features[0]?.properties.city || 'rien';
  return { id: m.id, commune, verdict, fin: d.etape === 'a_rappeler' ? 'rappel' : 'visites', motif: d.journal.at(-1).detail, trouve };
}

async function main() {
  const suivis = [];
  for (const m of messages) suivis.push(await suivre(m)); // l'un après l'autre, pour ménager un service public
  for (const verdict of ['juste', 'mal_lue']) {
    const lus = suivis.filter((s) => s && s.verdict === verdict);
    const total = (fin) => lus.filter((s) => s.fin === fin).length;
    console.log(`\nCommune ${verdict} : ${lus.length} (visites ${total('visites')}, rappel ${total('rappel')}, question ${total('question')})`);
    for (const s of lus.filter((x) => x.fin !== 'visites')) console.log(`  n° ${s.id} « ${s.commune} » : ${s.fin}, ${s.motif}. Premier résultat du géocodeur : ${s.trouve}`);
  }
}

main().catch((e) => { console.error('Vérification interrompue :', e.message); process.exit(1); });
