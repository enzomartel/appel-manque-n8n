//#inclure commun
// Données de départ, toutes fictives : quelques interventions déjà inscrites à l'agenda.
const j = joursOuvres(isoParis(new Date()), 8);
const v = (iso, heure, commune, lat, lon, client, type) => ({ json: { ref: 'exemple', iso, heure, commune, lat, lon, client, type } });
return [
  v(j[0], '10:00', 'Guingamp', 48.5626, -3.1505, 'Mme Le Bihan', 'chantier'),
  v(j[1], '10:00', 'Bégard', 48.6357, -3.2893, 'M. Martin', 'chantier'),
  v(j[2], '09:30', 'Paimpol', 48.7787, -3.0466, 'SCI Kerjean', 'chantier'),
  v(j[4], '14:30', 'Lannion', 48.7326, -3.4566, 'M. Prigent', 'visite'),
  v(j[5], '10:00', 'Châtelaudren-Plouagat', 48.537, -2.9986, 'Mme Corre', 'chantier'),
  v(j[7], '14:00', 'Callac', 48.4046, -3.427, 'M. Hamon', 'visite'),
];
