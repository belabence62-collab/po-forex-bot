import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';

import { UserError } from './http';

type Ask<S extends z.ZodType> = {
  system: string;
  content: string | Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  effort: 'low' | 'medium';
  maxTokens: number;
  timeoutMs: number;
};

/** Egyetlen kérés a Claude-hoz, sémának megfelelő válasszal. */
export async function ask<S extends z.ZodType>({ system, content, schema, effort, maxTokens, timeoutMs }: Ask<S>): Promise<z.output<S>> {
  const stuck = new UserError(502, 'A séf most elakadt. Próbáld újra.');
  try {
    const client = new Anthropic({ timeout: timeoutMs, maxRetries: 1 });
    const message = await client.beta.messages
      .stream({
        model: 'claude-opus-5-6',
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system,
        messages: [{ role: 'user', content }],
        output_config: { effort, format: betaZodOutputFormat(schema) },
      })
      .finalMessage();
    if (message.stop_reason === 'refusal') throw new UserError(422, 'Ezekből az adatokból nem tudok választ adni. Módosítsd a beállításokat.');
    if (message.stop_reason !== 'end_turn') throw stuck;
    const text = message.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const parsed = schema.safeParse(JSON.parse(text));
    if (!parsed.success) throw stuck;
    return parsed.data;
  } catch (e) {
    if (e instanceof UserError) throw e;
    console.error('AI-hiba:', e instanceof Error ? e.message : e);
    if (e instanceof Anthropic.AuthenticationError || (e instanceof Error && e.message.includes('Could not resolve authentication')))
      throw new UserError(503, 'Hiányzik vagy hibás a Claude API-kulcs a szerveren. Állítsd be, majd indítsd újra.');
    if (e instanceof Anthropic.RateLimitError) throw new UserError(429, 'Most túl sok a kérés. Várj egy percet, és próbáld újra.');
    if (e instanceof Anthropic.APIConnectionError) throw new UserError(504, 'Nem érem el az AI-szolgáltatást. Próbáld újra kicsit később.');
    throw stuck;
  }
}
