// Fonctions communes, recopiées en tête de chaque nœud Code par build_workflows.py.
const CONFIG = __CONFIG__; // remplacé par le contenu de config.json à la génération
const ENTREPRISE = CONFIG.entreprise;
const EMAIL_ARTISAN = CONFIG.email_artisan;
const BASE = CONFIG.base;
const TZ = 'Europe/Paris';
const isoParis = (d) => d.toLocaleDateString('sv-SE', { timeZone: TZ });
const heureParis = (d) => d.toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const ajouterJours = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const jourLong = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).replace(/ 1 /, ' 1er ');
const heureTexte = (h) => h.replace(/^0/, '').replace(':', ' h ').replace(/ h 00$/, ' h');
const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
const echap = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const euros = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' €';
const surfaceTexte = (m2) => String(m2).replace('.', ',') + ' m²';

// Distance routière approchée : vol d'oiseau + 25 %
function km(a, b) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)) * 1.25);
}

// Les 11 jours fériés nationaux d'une année, au format AAAA-MM-JJ : 8 dates fixes, puis le lundi de Pâques (Pâques + 1),
// l'Ascension (+ 39) et le lundi de Pentecôte (+ 50). Pâques est calculé avec l'algorithme de Meeus/Jones/Butcher,
// valable pour toute année du calendrier grégorien ; les lettres a à m sont celles de sa forme publiée.
function joursFeries(annee) {
  const a = annee % 19, b = Math.floor(annee / 100), c = annee % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  const paques = `${annee}-${String(mois).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
  return ['01-01', '05-01', '05-08', '07-14', '08-15', '11-01', '11-11', '12-25'].map((x) => `${annee}-${x}`)
    .concat([1, 39, 50].map((n) => ajouterJours(paques, n)));
}
const estOuvre = (iso) => {
  const j = new Date(iso + 'T12:00:00Z').getUTCDay();
  return j !== 0 && j !== 6 && !joursFeries(+iso.slice(0, 4)).includes(iso);
};
function joursOuvres(depuis, nombre) {
  const liste = [];
  for (let n = 1; liste.length < nombre; n++) { const j = ajouterJours(depuis, n); if (estOuvre(j)) liste.push(j); }
  return liste;
}

// Deux visites se gênent si elles commencent à moins de 1 h 30 l'une de l'autre
const minutes = (h) => +h.slice(0, 2) * 60 + +h.slice(3);
const seGenent = (heureA, heureB) => Math.abs(minutes(heureA) - minutes(heureB)) < 90;

// Suivi d'une demande
const ligne = (d) => ({ ref: d.ref, etape: d.etape, details: JSON.stringify(d) });
const dire = (d, de, texte) => d.messages.push({ de, texte, t: Date.now(), heure: heureParis(new Date()) });
const noter = (d, titre, detail = '') => d.journal.push({ t: Date.now(), titre, detail });

// Habillage commun des emails
const emailHtml = (surtitre, titre, corps) => `
<div style="margin:0;padding:24px 12px;background:#eef1f3;font-family:'Segoe UI',Arial,sans-serif;color:#1d2b36">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden">
<div style="padding:22px 26px;background:#1f3a4d;color:#ffffff">
<div style="font-size:13px;color:#c9d8e2">${surtitre}</div>
<div style="font-size:22px;font-weight:600;margin-top:4px;line-height:1.3">${titre}</div>
</div>
<div style="padding:22px 26px;font-size:15px;line-height:1.55">${corps}</div>
<div style="padding:14px 26px;border-top:1px solid #e3e8ec;font-size:12px;color:#5d6d79">Démonstration pour ${echap(ENTREPRISE)}, entreprise fictive.</div></div></div>`;
