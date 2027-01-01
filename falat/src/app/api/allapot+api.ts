import { handler } from '@/server/http';
import { refreshIfStale } from '@/server/offers';

// A szerver óránként meghívja, így az akciók akkor is frissülnek, ha senki sem nyitja meg az appot.
export const GET = handler(() => refreshIfStale());
