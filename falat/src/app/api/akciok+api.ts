import { CHAINS } from '@/lib/types';
import { requireUser } from '@/server/auth';
import { handler } from '@/server/http';
import { discount, listLeaflet, listOffers, refreshIfStale } from '@/server/offers';

export const GET = handler((request) => {
  const user = requireUser(request);
  const q = new URL(request.url).searchParams;
  const wanted = (q.get('boltok') ?? '').split(',');
  const chains = CHAINS.map((c) => c.id).filter((c) => wanted.includes(c));
  const offers = listOffers(chains, q.get('kartya') === '1').filter((o) => o.kind !== 'normal');
  return { ...refreshIfStale(), offers: [...listLeaflet(user), ...offers].sort((a, b) => discount(b) - discount(a)) };
});
