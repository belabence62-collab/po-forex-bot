import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';

import { demoRecipes } from '@/lib/demo';
import { admit } from '@/lib/limits';
import { CHEFS, RecipeListSchema, RequestSchema, type RecipeRequest, type RecipeResponse } from '@/lib/types';

// Ez a fájl csak a szerveren fut, így az API-kulcs nem kerül be a telefonos alkalmazásba.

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

const fail = (status: number, error: string) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const parsed = RequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, 'Hibás kérés. Ellenőrizd az alapanyagokat, és próbáld újra.');
  if (process.env.FALAT_DEMO === '1') return Response.json(demoRecipes(parsed.data));

  const denied = admit(request);
  if (denied) return Response.json({ error: denied.error, code: denied.code }, { status: denied.status });

  try {
    const client = new Anthropic({ timeout: 110_000, maxRetries: 1 });
    const message = await client.beta.messages.parse({
      model: 'claude-opus-5-6',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt(parsed.data) }],
      output_config: { effort: 'low', format: betaZodOutputFormat(RecipeListSchema) },
    });
    if (message.stop_reason === 'refusal') return fail(422, 'Ezekből az alapanyagokból nem tudok receptet adni. Módosítsd a listát.');
    const recipes = message.parsed_output?.recipes;
    if (message.stop_reason !== 'end_turn' || !recipes?.length) return fail(502, 'A séf most elakadt. Próbáld újra.');
    const body: RecipeResponse = { recipes, demo: false };
    return Response.json(body);
  } catch (e) {
    console.error('Receptkérés hiba:', e instanceof Error ? e.message : e);
    if (e instanceof Anthropic.AuthenticationError || (e instanceof Error && e.message.includes('Could not resolve authentication')))
      return fail(503, 'Hiányzik vagy hibás a Claude API-kulcs a szerveren. Állítsd be a .env fájlban, majd indítsd újra.');
    if (e instanceof Anthropic.RateLimitError) return fail(429, 'Most túl sok a kérés. Várj egy percet, és próbáld újra.');
    if (e instanceof Anthropic.APIConnectionError) return fail(504, 'Nem érem el az AI-szolgáltatást. Próbáld újra kicsit később.');
    return fail(502, 'A séf most elakadt. Próbáld újra.');
  }
}
