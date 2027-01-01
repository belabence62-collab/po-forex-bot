import type { Plan, PlanRequest, RecipeRequest, RecipeResponse } from '@/lib/types';

// Előre megírt minták a FALAT_DEMO=1 módhoz: nem AI készíti őket.
const ing = (name: string, amount: string) => ({ name, amount, have: false });
const BASICS = ['só', 'bors', 'olaj', 'víz'];

const SAMPLES: RecipeResponse['recipes'] = [
  {
    title: 'Lecsó tojással', emoji: '🍳', summary: 'Szaftos paprika és paradicsom, a végén lágyra fogott tojással.',
    minutes: 30, servings: 2, kcal: 340, protein: 17, carbs: 20, fat: 21,
    ingredients: [ing('paprika', '4 db'), ing('paradicsom', '3 db'), ing('hagyma', '1 db'), ing('tojás', '4 db'), ing('pirospaprika', '1 tk'), ing('olaj', '2 ek'), ing('só', 'ízlés szerint')],
    steps: ['Szeleteld fel a hagymát, és dinszteld üvegesre az olajon.', 'Húzd le a tűzről, keverd bele a pirospaprikát, majd add hozzá a felcsíkozott paprikát.', 'Fedő alatt párold 10 percig, aztán jöhet a felkockázott paradicsom és a só.', 'Főzd még 10 percig, amíg besűrűsödik.', 'Üsd rá a tojásokat, lazán keverd át, és vedd le, amikor épp megszilárdult.'],
  },
  {
    title: 'Sajtos-tejfölös rakott krumpli', emoji: '🥔', summary: 'Serpenyőben készülő, gyorsabb változat, ropogós aljjal.',
    minutes: 40, servings: 2, kcal: 560, protein: 24, carbs: 52, fat: 28,
    ingredients: [ing('krumpli', '600 g'), ing('tojás', '3 db'), ing('tejföl', '200 g'), ing('sajt', '80 g'), ing('olaj', '1 ek'), ing('só', 'ízlés szerint')],
    steps: ['A tojást főzd keményre, a krumplit vékonyan karikázd fel, és főzd sós vízben 8 percig.', 'Kend ki olajjal a serpenyőt, és rakd le a krumpli felét.', 'Jöhet a karikázott tojás és a tejföl fele, majd a többi krumpli és tejföl.', 'Szórd meg sajttal, és fedő alatt, kis lángon süsd 15 percig.'],
  },
  {
    title: 'Csirkés rizstál', emoji: '🍚', summary: 'Pirított csirke fokhagymás rizzsel és friss uborkával.',
    minutes: 30, servings: 2, kcal: 510, protein: 41, carbs: 58, fat: 12,
    ingredients: [ing('csirkemell', '300 g'), ing('rizs', '150 g'), ing('fokhagyma', '2 gerezd'), ing('uborka', '1 db'), ing('olaj', '1 ek'), ing('só', 'ízlés szerint')],
    steps: ['Tedd fel a rizst dupla mennyiségű sós vízben, és főzd puhára.', 'A csirkét csíkozd fel, sózd meg, és forró olajon süsd át teljesen, 8 perc alatt.', 'Az utolsó percben add hozzá a zúzott fokhagymát.', 'Tálald a rizsen, vékonyra szelt uborkával.'],
  },
];

export function demoRecipes(req: RecipeRequest): RecipeResponse {
  const home = new Set([...BASICS, ...req.pantry.map((p) => p.toLowerCase())]);
  const count = (r: RecipeResponse['recipes'][number]) => r.ingredients.filter((i) => i.have).length;
  const recipes = SAMPLES.map((r) => ({
    ...r,
    ingredients: r.ingredients.map((i) => ({ ...i, have: home.has(i.name) })),
  })).sort((a, b) => count(b) - count(a));
  return { recipes, demo: true };
}

export function demoPlan(req: PlanRequest, start: string): Plan {
  const meals = Array.from({ length: 7 }, (_, day) =>
    req.meals.map((meal, i) => ({ day, meal, recipe: { ...SAMPLES[(day + i) % SAMPLES.length], id: `minta-${day}-${i}` } })),
  ).flat();
  const names = new Set(SAMPLES.flatMap((r) => r.ingredients.map((i) => i.name)).filter((n) => !BASICS.includes(n)));
  return {
    id: `minta-${Date.now()}`, start, demo: true, note: 'Próbaüzem: három mintarecept ismétlődik, nem az AI tervezte.', meals,
    shopping: [...names].map((name) => ({ name, amount: '', packs: 1, offer: null })),
  };
}
