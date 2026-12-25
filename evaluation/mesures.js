// Mesures de l'évaluation. Écrites séparément des règles du workflow pour ne pas se juger elles-mêmes.
const CHAMPS = ['nom', 'commune'];

const simplifier = (t) => String(t || '').toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ').trim();
// « Mme Riou » et « Riou » comptent comme le même nom
const sansCivilite = (t) => t.replace(/^(?:(?:m|mr|mme|mlle|dr|monsieur|madame|famille|et) )+/, '');
const cle = (champ, valeur) => (champ === 'nom' ? sansCivilite(simplifier(valeur)) : simplifier(valeur));

// juste    : valeur attendue, ou rien quand l'information est absente
// manquante : l'information est dans le message, rien n'est donné
// inventee : valeur fausse qui n'est écrite nulle part dans le message
// mal_lue  : valeur fausse, mais présente dans le message (voisin, autre commune, texte quelconque)
function juger(champ, valeur, attendu, message) {
  const donne = cle(champ, valeur);
  const attendus = [].concat(attendu).map((a) => cle(champ, a));
  if (attendus.includes(donne)) return 'juste';
  if (!donne) return 'manquante';
  return ` ${simplifier(message)} `.includes(` ${donne} `) ? 'mal_lue' : 'inventee';
}

// Compte les verdicts d'un mode de lecture (« modele_seul »...) sur toutes les lignes
function compter(lignes, messages, mode) {
  return Object.fromEntries(CHAMPS.map((champ) => {
    const total = { juste: 0, manquante: 0, mal_lue: 0, inventee: 0 };
    for (const l of lignes) {
      const m = messages.find((x) => x.id === l.id);
      total[juger(champ, l[mode][champ], m[champ], m.message)] += 1;
    }
    return [champ, total];
  }));
}

module.exports = { CHAMPS, simplifier, juger, compter };
