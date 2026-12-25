//#inclure commun
// Un appel n'a pas été décroché : on ouvre une demande et on écrit tout de suite au client.
const numero = String($input.first().json.body?.numero || '06 39 98 00 00').replace(/[^\d+ ]/g, '').slice(0, 20);
const d = {
  ref: 'D' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
  numero, debut: Date.now(), etape: 'sms', messages: [], journal: [], questions: 0,
  fiche: null, creneaux: [], rdv: null, preferences: {},
};
noter(d, 'Appel manqué repéré', numero);
dire(d, 'entreprise', `Bonjour, ici ${ENTREPRISE}. Nous sommes sur un chantier et n'avons pas pu décrocher. `
  + 'Dites-nous ici quels travaux vous prévoyez et dans quelle commune, nous nous en occupons.');
noter(d, 'Message envoyé au client', 'Sans intervention de l\'artisan');
return [{ json: ligne(d) }];
