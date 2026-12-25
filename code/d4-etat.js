//#inclure commun
// Ce que la page de démonstration affiche.
const demandes = $('Lire les demandes').all().map((i) => i.json).filter((r) => r.details).map((r) => JSON.parse(r.details)).sort((a, b) => b.debut - a.debut);
const visites = $input.all().map((i) => i.json).filter((v) => v.iso);
const duJour = (iso) => visites.filter((v) => v.iso === iso).sort((a, b) => (a.heure < b.heure ? -1 : 1))
  .map(({ ref, heure, commune, client, type }) => ({ ref, heure: heureTexte(heure), commune, client, type }));
const jours = [isoParis(new Date()), ...joursOuvres(isoParis(new Date()), 8)].filter(estOuvre)
  .map((iso) => ({ iso, titre: jourLong(iso), visites: duJour(iso) }));
return [{ json: { demandes: demandes.slice(0, 6), jours } }];
