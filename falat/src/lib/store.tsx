import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { CHEFS, DIETS, LogEntry, Recipe, ShoppingItem } from './types';

type State = {
  pantry: string[];
  chef: (typeof CHEFS)[number]['id'];
  diet: (typeof DIETS)[number];
  avoid: string;
  minutes: number;
  servings: number;
  goal: number;
  accessCode: string;
  results: Recipe[];
  resultsDemo: boolean;
  saved: Recipe[];
  log: LogEntry[];
  shopping: ShoppingItem[];
};

const INITIAL: State = {
  pantry: [], chef: 'nagyi', diet: 'Mindenevő', avoid: '', minutes: 30, servings: 2, goal: 2000, accessCode: '',
  results: [], resultsDemo: false, saved: [], log: [], shopping: [],
};
const KEY = 'falat:v1';

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Helyi naptári nap ÉÉÉÉ-HH-NN alakban. */
export function dayKey(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

export function parseItems(text: string) {
  return text.split(/[,;\n]/).map((s) => s.trim().slice(0, 40)).filter(Boolean);
}

function mergePantry(pantry: string[], items: string[]) {
  const next = [...pantry];
  for (const i of items) if (next.length < 60 && !next.some((p) => same(p, i))) next.push(i);
  return next;
}

function useStoreValue() {
  const [state, setState] = useState(INITIAL);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((raw) => raw && setState({ ...INITIAL, ...JSON.parse(raw) }))
      .catch((e) => console.warn('Nem sikerült betölteni a mentett adatokat', e))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(KEY, JSON.stringify(state)).catch((e) => console.warn('Nem sikerült menteni', e));
  }, [state, ready]);

  return useMemo(() => {
    const set = (patch: Partial<State>) => setState((s) => ({ ...s, ...patch }));
    return {
      ...state,
      ready,
      set,
      addPantry: (items: string[]) => setState((s) => ({ ...s, pantry: mergePantry(s.pantry, items) })),
      removePantry: (item: string) => setState((s) => ({ ...s, pantry: s.pantry.filter((p) => p !== item) })),
      findRecipe: (id: string) => [...state.results, ...state.saved].find((r) => r.id === id),
      isSaved: (id: string) => state.saved.some((r) => r.id === id),
      toggleSaved: (r: Recipe) =>
        setState((s) => ({ ...s, saved: s.saved.some((x) => x.id === r.id) ? s.saved.filter((x) => x.id !== r.id) : [r, ...s.saved] })),
      addLog: (e: Omit<LogEntry, 'id' | 'date'>, date = dayKey()) =>
        setState((s) => ({ ...s, log: [...s.log, { ...e, id: newId(), date }] })),
      removeLog: (id: string) => setState((s) => ({ ...s, log: s.log.filter((e) => e.id !== id) })),
      addShopping: (items: { name: string; amount: string }[]) =>
        setState((s) => {
          const next = [...s.shopping];
          for (const i of items) {
            const at = next.findIndex((x) => !x.done && same(x.name, i.name));
            if (at < 0) next.push({ ...i, id: newId(), done: false });
            else if (i.amount && next[at].amount !== i.amount)
              next[at] = { ...next[at], amount: [next[at].amount, i.amount].filter(Boolean).join(' + ') };
          }
          return { ...s, shopping: next };
        }),
      toggleShopping: (id: string) =>
        setState((s) => ({ ...s, shopping: s.shopping.map((i) => (i.id === id ? { ...i, done: !i.done } : i)) })),
      removeShopping: (id: string) => setState((s) => ({ ...s, shopping: s.shopping.filter((i) => i.id !== id) })),
      /** A megvett tételek átkerülnek a kamrába. */
      unpackShopping: () =>
        setState((s) => ({
          ...s,
          pantry: mergePantry(s.pantry, s.shopping.filter((i) => i.done).map((i) => i.name.slice(0, 40))),
          shopping: s.shopping.filter((i) => !i.done),
        })),
    };
  }, [state, ready]);
}

const Ctx = createContext<ReturnType<typeof useStoreValue> | null>(null);
export function StoreProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={useStoreValue()}>{children}</Ctx.Provider>;
}
export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore csak StoreProvideren belül használható');
  return v;
}
