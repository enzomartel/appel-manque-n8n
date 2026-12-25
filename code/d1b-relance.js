//#inclure commun
// Toujours pas de réponse : une seule relance, jamais plus.
const d = JSON.parse($input.first().json.details || 'null');
if (!d || d.etape !== 'sms' || d.relance) return [];
d.relance = true;
dire(d, 'entreprise', `C'est encore ${ENTREPRISE}. Si votre projet est toujours d'actualité, deux mots suffisent : les travaux et la commune. Sinon, ignorez ce message.`);
noter(d, 'Pas de réponse : une relance envoyée', 'Une seule, pour ne pas insister');
return [{ json: ligne(d) }];
