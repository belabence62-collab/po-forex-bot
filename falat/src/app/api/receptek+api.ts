import { CHEFS, RecipeListSchema, RequestSchema, type RecipeRequest, type RecipeResponse } from '@/lib/types';
import { ask } from '@/server/ai';
import { requireUser } from '@/server/auth';
import { demoRecipes } from '@/server/demo';
import { body, handler, UserError } from '@/server/http';
import { spend } from '@/server/limits';

const SYSTEM = `Otthoni szakács vagy, aki abból főz, ami a konyhában van. Mindig magyarul válaszolsz, tegezve.

Pontosan három, egymástól jól megkülönböztethető receptet adsz.
- Főleg a megadott otthoni alapanyagokra építs. Nem kell mindet felhasználnod. Só, bors, olaj és víz mindig van otthon.
- Hiányzó hozzávalóból receptenként legfeljebb három legyen, és legalább az egyik recepthez lehetőleg semmit se kelljen venni.
- Az étrend és a kerülendő hozzávalók kötelezőek: ezek semmilyen formában nem szerepelhetnek, összetett termékek részeként sem, akkor sem, ha az otthoni listán ott vannak.
- A lépések legyenek rövidek és egyértelműek, idővel és hőfokkal. Húsnál, tojásnál jelezd, mikor van biztonságosan átsülve.
- A tápértéket a megadott mennyiségekből számold, egy adagra.
- Ha valamelyik megadott tétel nem ehető, hagyd figyelmen kívül.`;

function prompt(r: RecipeRequest) {
  const chef = CHEFS.find((c) => c.id === r.chef)!;
  return [
    `Otthon van: ${r.pantry.join(', ')}`,
    `Stílus: ${chef.prompt}`,
    `Étrend: ${r.diet}`,
    `Kerülendő (allergia vagy nem szereti): ${r.avoid || 'nincs'}`,
    `Legfeljebb ${r.minutes} perc, ${r.servings} adag.`,
    r.skip.length ? `Ezeket már láttam, mást kérek: ${r.skip.join('; ')}` : '',
  ].filter(Boolean).join('\n');
}

export const POST = handler(async (request): Promise<RecipeResponse> => {
  const user = requireUser(request);
  const req = await body(request, RequestSchema);
  if (process.env.FALAT_DEMO === '1') return demoRecipes(req);
  spend(user, 'recept');
  const { recipes } = await ask({ system: SYSTEM, content: prompt(req), schema: RecipeListSchema, effort: 'low', maxTokens: 16_000, timeoutMs: 110_000 });
  if (!recipes.length) throw new UserError(502, 'A séf most elakadt. Próbáld újra.');
  return { recipes, demo: false };
});
