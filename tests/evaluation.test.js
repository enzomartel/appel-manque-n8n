// Jeu d'évaluation, mesures, et accord entre les résultats publiés et le code actuel.
const test = require('node:test');
const assert = require('node:assert/strict');
const { juger, simplifier } = require('../evaluation/mesures.js');
const { messages, lectures } = require('../evaluation/evaluer.js');
const { lignes } = require('../evaluation/resultats.json');

test('chaque annotation est écrite dans son message', () => {
  assert.equal(new Set(messages.map((m) => m.id)).size, messages.length);
  for (const m of messages) {
    for (const champ of ['nom', 'commune']) {
      const [ecrit] = [].concat(m[champ]); // la première valeur est celle du message, les suivantes des variantes admises
      assert.ok(simplifier(m.message).includes(simplifier(ecrit)), `n° ${m.id} ${champ}`);
    }
  }
});

test('les quatre verdicts', () => {
  const message = 'Façade à Quintin, vu avec mon voisin M. Kerleau. Mme Riou';
  assert.equal(juger('nom', 'Riou', 'Mme Riou', message), 'juste');
  assert.equal(juger('commune', 'quintin', 'Quintin', message), 'juste');
  assert.equal(juger('nom', '', '', message), 'juste');
  assert.equal(juger('commune', '', 'Quintin', message), 'manquante');
  assert.equal(juger('nom', 'M. Kerleau', 'Mme Riou', message), 'mal_lue');
  assert.equal(juger('nom', 'Dupont', '', message), 'inventee');
});

test('rejouer les réponses brutes enregistrées redonne les résultats publiés', () => {
  assert.equal(lignes.length, messages.length);
  for (const { id, brut, ...publie } of lignes) {
    assert.deepEqual(lectures(messages.find((m) => m.id === id).message, brut), publie, `n° ${id}`);
  }
});
