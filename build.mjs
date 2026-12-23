// Fabrique le fichier de prix du jour à partir du guide des prix public de Cardmarket.
// Publie seulement, pour les produits listés dans products.json :
//   la tendance (trend) et la tendance de la version reverse (trend-holo).
// Un produit dont une tendance vaut moins du dixième de l'annonce la moins chère (ex. 0,02 € pour une carte
// en vente à partir de 7 €) n'est pas publié : prix douteux, aucun prix plutôt qu'un prix faux.
// S'arrête en erreur si le fichier reçu semble incomplet ou trop ancien :
// le site garde alors le fichier de la veille, rien de faux n'est publié.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const GUIDE_URL = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json';
const MIN_GUIDES = 50000; // le guide Pokémon compte plus de 80 000 produits
const MAX_AGE_DAYS = 3;
const MIN_COVERAGE = 0.9; // part minimale de nos produits présents dans le guide

const { products } = JSON.parse(readFileSync('products.json', 'utf8'));

async function download() {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(GUIDE_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      lastError = e;
      console.warn(`Essai ${attempt} échoué : ${e.message}`);
      await new Promise((r) => setTimeout(r, 15000 * attempt));
    }
  }
  throw lastError;
}

const guide = await download();
const guides = guide.priceGuides;
if (!Array.isArray(guides) || guides.length < MIN_GUIDES) {
  throw new Error(`Guide incomplet : ${guides?.length ?? 0} produits reçus`);
}
const created = new Date(guide.createdAt);
const ageDays = (Date.now() - created.getTime()) / 86400000;
if (!(ageDays >= 0 && ageDays <= MAX_AGE_DAYS)) {
  throw new Error(`Guide trop ancien ou date illisible : ${guide.createdAt}`);
}

const byId = new Map(guides.map((g) => [g.idProduct, g]));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

const p = {};
let found = 0;
let doubtful = 0;
const isDoubtful = (trend, low) => trend !== null && low !== null && trend < low / 10;
for (const id of products) {
  const g = byId.get(id);
  if (!g) continue;
  found++;
  const trend = num(g.trend);
  const trendHolo = num(g['trend-holo']);
  if (trend === null && trendHolo === null) continue;
  if (isDoubtful(trend, num(g.low)) || isDoubtful(trendHolo, num(g['low-holo']))) {
    doubtful++;
    continue;
  }
  p[id] = [trend, trendHolo];
}

const coverage = found / products.length;
if (coverage < MIN_COVERAGE) {
  throw new Error(`Seulement ${(coverage * 100).toFixed(1)} % de nos produits dans le guide`);
}

mkdirSync('site', { recursive: true });
const out = {
  source: 'Cardmarket',
  createdAt: guide.createdAt,
  fields: ['trend', 'trend-holo'],
  p,
};
writeFileSync('site/prices.json', JSON.stringify(out));
writeFileSync('site/index.html', '<!doctype html><meta charset="utf-8"><title>Prix</title><p>Prix : Cardmarket. Fichier : <a href="prices.json">prices.json</a></p>\n');
console.log(`${Object.keys(p).length} prix publiés (${found}/${products.length} produits trouvés, ${doubtful} écartés car douteux), guide du ${guide.createdAt}`);
