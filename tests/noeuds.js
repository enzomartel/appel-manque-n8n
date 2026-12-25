// Exécute hors de n8n le code des nœuds tel qu'il est livré dans workflows/*.json.
// Utilisé par les tests et par l'évaluation : il n'existe pas de seconde copie de la logique.
const fs = require('node:fs');
const path = require('node:path');

const DOSSIER = path.join(__dirname, '../workflows');
const workflows = fs.readdirSync(DOSSIER).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(DOSSIER, f), 'utf8')));

const INSTANT = '2027-03-10T09:00:00+01:00'; // un mercredi, heure par défaut de toute exécution hors n8n

// Imite les données d'un nœud n8n : .first() et .all()
const donnees = (...elements) => ({ first: () => elements[0], all: () => elements });
const items = (...jsons) => donnees(...jsons.map((json) => ({ json })));

// Horloge figée : new Date() et Date.now() donnent toujours l'instant choisi.
function horlogeFigee(instant) {
  const maintenant = new Date(instant).getTime();
  return class extends Date {
    constructor(...args) { if (args.length) super(...args); else super(maintenant); }
    static now() { return maintenant; }
  };
}

// nom : nœud Code à exécuter. entree : ce qui arrive dans $input. refs : ce que renvoie $('Autre nœud').
function executer(nom, entree, refs = {}, instant = INSTANT) {
  const noeud = workflows.flatMap((w) => w.nodes).find((n) => n.name === nom && n.type.endsWith('.code'));
  if (!noeud) throw new Error('nœud Code introuvable : ' + nom);
  const $ = (autre) => { if (!refs[autre]) throw new Error('nœud absent : ' + autre); return refs[autre]; };
  return new Function('$input', '$', 'Date', noeud.parameters.jsCode)(entree, $, horlogeFigee(instant));
}

module.exports = { workflows, donnees, items, executer, INSTANT };
