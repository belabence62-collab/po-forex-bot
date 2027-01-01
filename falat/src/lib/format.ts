import type { PlanItem } from './types';

const MONTHS = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];
const DAYS = ['vasárnap', 'hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat'];

export const ft = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ')} Ft`;

/** ÉÉÉÉ-HH-NN → "jan. 6." */
export function shortDate(day: string) {
  const [, m, d] = day.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}.`;
}
export function planDay(start: string, offset: number) {
  const d = new Date(`${start}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return { name: DAYS[d.getUTCDay()], date: shortDate(d.toISOString().slice(0, 10)) };
}

export const itemPrice = (i: PlanItem) => (i.offer ? Math.round(i.offer.price * i.packs) : 0);
export const itemSaving = (i: PlanItem) => (i.offer?.old ? Math.round((i.offer.old - i.offer.price) * i.packs) : 0);
export const itemQuantity = (i: PlanItem) =>
  !i.offer ? i.amount : i.offer.bulk ? `${String(Math.round(i.packs * 100) / 100).replace('.', ',')} kg` : [`${i.packs} ×`, i.offer.pack].filter(Boolean).join(' ');
