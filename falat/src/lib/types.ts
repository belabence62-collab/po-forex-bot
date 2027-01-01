import { z } from 'zod';

export const CHEFS = [
  { id: 'nagyi', emoji: '👵', name: 'Nagyi', blurb: 'Hazai klasszikusok', prompt: 'egy magyar nagymama: klasszikus, otthonos magyar fogások, bevált módszerekkel' },
  { id: 'villam', emoji: '⚡', name: 'Villám', blurb: 'Gyors, egy edényben', prompt: 'a gyorsaság mestere: kevés lépés, kevés mosogatnivaló, lehetőleg egyetlen edény' },
  { id: 'edzo', emoji: '💪', name: 'Edző', blurb: 'Sok fehérje, könnyű', prompt: 'sportos szakács: fehérjedús, zöldséggel teli, mértékletes kalóriatartalmú ételek' },
  { id: 'kalandor', emoji: '🧭', name: 'Kalandor', blurb: 'Ízek a világból', prompt: 'világjáró szakács: más országok ételei itthon is kapható hozzávalókból' },
  { id: 'sporolo', emoji: '🪙', name: 'Spóroló', blurb: 'Semmi se vész kárba', prompt: 'takarékos szakács: olcsó, maradékmentő ételek, a lehető legkevesebb vásárlással' },
] as const;

export const DIETS = ['Mindenevő', 'Vegetáriánus', 'Vegán', 'Gluténmentes', 'Laktózmentes'] as const;
export const TIMES = [15, 30, 45, 90] as const;

export const RequestSchema = z.object({
  pantry: z.array(z.string().trim().min(1).max(40)).min(1).max(60),
  chef: z.enum(CHEFS.map((c) => c.id)),
  diet: z.enum(DIETS),
  avoid: z.string().trim().max(200),
  minutes: z.number().int().min(5).max(240),
  servings: z.number().int().min(1).max(12),
  /** Az előző adag címei, hogy a következő kérés mást adjon. */
  skip: z.array(z.string().max(120)).max(12),
});
export type RecipeRequest = z.infer<typeof RequestSchema>;

export const RecipeSchema = z.object({
  title: z.string(),
  emoji: z.string().describe('Egyetlen, az ételhez illő emoji'),
  summary: z.string().describe('Egy rövid, étvágygerjesztő mondat'),
  minutes: z.number().int().describe('Teljes elkészítési idő percben'),
  servings: z.number().int(),
  kcal: z.number().int().describe('Becsült kalória egy adagban'),
  protein: z.number().int().describe('Fehérje grammban, egy adagban'),
  carbs: z.number().int().describe('Szénhidrát grammban, egy adagban'),
  fat: z.number().int().describe('Zsír grammban, egy adagban'),
  ingredients: z.array(
    z.object({
      name: z.string(),
      amount: z.string().describe('Mennyiség mértékegységgel, pl. "2 db" vagy "150 g"'),
      have: z.boolean().describe('Igaz, ha szerepel az otthoni alapanyagok közt, vagy só, bors, olaj, víz'),
    }),
  ),
  steps: z.array(z.string()),
});
export const RecipeListSchema = z.object({ recipes: z.array(RecipeSchema) });

export type Recipe = z.infer<typeof RecipeSchema> & { id: string };
export type RecipeResponse = { recipes: z.infer<typeof RecipeSchema>[]; demo: boolean };

export type LogEntry = { id: string; date: string; title: string; emoji: string; kcal: number; protein: number; carbs: number; fat: number };
export type ShoppingItem = { id: string; name: string; amount: string; done: boolean };
