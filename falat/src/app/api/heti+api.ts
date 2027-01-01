import { PlanRequestSchema } from '@/lib/types';
import { requireUser } from '@/server/auth';
import { body, handler } from '@/server/http';
import { planStatus, startPlan } from '@/server/plan';

export const GET = handler((request) => planStatus(requireUser(request)));

export const POST = handler(async (request) => {
  const user = requireUser(request);
  startPlan(user, await body(request, PlanRequestSchema));
  return { status: 'running' };
});
