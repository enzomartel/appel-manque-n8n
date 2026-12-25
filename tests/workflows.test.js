// Structure des fichiers livrés dans workflows/, et accord avec le code source.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { workflows } = require('./noeuds.js');

const RACINE = path.join(__dirname, '..');

test('les workflows versionnés correspondent à config.json, code/ et page.html', () => {
  const lancer = (python) => spawnSync(python, ['build_workflows.py', '--verifier'], { cwd: RACINE, encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
  let r = lancer('python');
  if (r.error) r = lancer('python3');
  assert.ok(!r.error, 'Python est nécessaire pour ce test');
  assert.equal(r.status, 0, r.stderr);
});

test('quatre workflows, livrés inactifs, noms et identifiants uniques', () => {
  assert.equal(workflows.length, 4);
  for (const w of workflows) {
    assert.equal(w.active, false);
    for (const cle of ['name', 'id']) assert.equal(new Set(w.nodes.map((n) => n[cle])).size, w.nodes.length, w.name);
  }
});

test('chaque connexion relie deux nœuds existants, chaque nœud est atteint', () => {
  for (const w of workflows) {
    const noms = new Set(w.nodes.map((n) => n.name));
    const atteints = new Set(w.nodes.filter((n) => n.type.endsWith('.webhook')).map((n) => n.name));
    for (const [source, { main }] of Object.entries(w.connections)) {
      assert.ok(noms.has(source), `${w.name} : ${source}`);
      for (const { node } of main.flat()) { assert.ok(noms.has(node), `${w.name} : ${node}`); atteints.add(node); }
    }
    assert.deepEqual([...noms].filter((n) => !atteints.has(n)), [], w.name);
  }
});

test('chaque condition mène aux bons nœuds, sortie vraie puis sortie fausse', () => {
  const attendu = {
    'Il manque une information ?': [['Attendre le client'], ['Situer la commune']],
    'Urgent ?': [["Alerter l'artisan"], []],
    'Réservé ?': [["Ajouter à l'agenda", 'Envoyer la fiche de visite'], []],
  };
  const obtenu = {};
  for (const w of workflows) {
    for (const { name } of w.nodes.filter((n) => n.type.endsWith('.if'))) {
      const { main } = w.connections[name];
      obtenu[name] = [0, 1].map((sortie) => (main[sortie] || []).map((c) => c.node).sort());
    }
  }
  assert.deepEqual(obtenu, attendu);
});

test('aucun email ne part sans passer par sa condition', () => {
  const sources = {};
  for (const w of workflows) {
    for (const { name } of w.nodes.filter((n) => n.type.endsWith('.gmail'))) {
      sources[name] = Object.entries(w.connections).filter(([, { main }]) => main.flat().some((c) => c.node === name)).map(([source]) => source);
    }
  }
  assert.deepEqual(sources, { "Alerter l'artisan": ['Urgent ?'], 'Envoyer la fiche de visite': ['Réservé ?'] });
});

test("chaque $('Nœud') cité dans le code ou une expression existe dans le même workflow", () => {
  for (const w of workflows) {
    const noms = new Set(w.nodes.map((n) => n.name));
    for (const n of w.nodes.filter((x) => x.name !== 'Afficher la page')) { // la page a son propre $()
      const textes = JSON.stringify(n.parameters);
      for (const [, cite] of textes.matchAll(/\$\('([^']+)'\)/g)) assert.ok(noms.has(cite), `${w.name} : ${n.name} cite « ${cite} »`);
    }
  }
});

test('aucun credential, aucune adresse email hors example.com', () => {
  for (const w of workflows) {
    const texte = JSON.stringify(w);
    assert.ok(!texte.includes('"credentials"'), w.name);
    for (const [email] of texte.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) assert.match(email, /@example\.com$/);
  }
});

test('le code des nœuds est du JavaScript valide, sans marqueur oublié', () => {
  for (const n of workflows.flatMap((w) => w.nodes).filter((x) => x.type.endsWith('.code'))) {
    assert.doesNotThrow(() => new Function('$input', '$', n.parameters.jsCode), n.name);
    assert.doesNotMatch(n.parameters.jsCode, /__CONFIG__|#inclure/, n.name);
  }
});

test('chaque adresse appelée par la page a son webhook', () => {
  const page = fs.readFileSync(path.join(RACINE, 'page.html'), 'utf8');
  const webhooks = workflows.flatMap((w) => w.nodes).filter((n) => n.type.endsWith('.webhook')).map((n) => `${n.parameters.httpMethod} ${n.parameters.path}`);
  const appels = [...page.matchAll(/poster\('([^']+)'/g)].map((m) => `POST appel-manque/${m[1]}`)
    .concat([...page.matchAll(/fetch\(API \+ '([^']+)'/g)].map((m) => `GET appel-manque/${m[1]}`));
  assert.equal(appels.length, 5);
  for (const a of appels) assert.ok(webhooks.includes(a), a);
});
