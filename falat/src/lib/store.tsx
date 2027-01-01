import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ApiError, callApi } from './api';
import { loadSession, saveSession, type Session } from './token';
import type { ChainId, CHEFS, DIETS, LogEntry, Meal, Plan, Recipe, ShoppingItem } from './types';

type State = {
  pantry: string[];
  chef: (typeof CHEFS)[number]['id'];
  diet: (typeof DIETS)[number];
  avoid: string;
  minutes: number;
  servings: number;
  goal: number;
  results: Recipe[];
  resultsDemo: boolean;
  saved: Recipe[];
  log: LogEntry[];
  shopping: ShoppingItem[];
  chains: ChainId[];
  /** Saját boltok (Coop, kisbolt): ezek árait fotózott újságból tudjuk. */
  ownStores: string[];
  card: boolean;
  meals: Meal[];
  /** Akciók, amelyeket mindenképp bele kell főzni a hétbe. */
  pinned: string[];
  plan: Plan | null;
};

const INITIAL: State = {
  pantry: [], chef: 'nagyi', diet: 'Mindenevő', avoid: '', minutes: 45, servings: 2, goal: 2000,
  results: [], resultsDemo: false, saved: [], log: [], shopping: [],
  chains: [], ownStores: [], card: false, meals: ['ebéd', 'vacsora'], pinned: [], plan: null,
};
const KEY = 'falat:v2';
type Saved = { state: State; rev: number; dirty: boolean };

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
  const [{ state, rev, dirty }, setAll] = useState<Saved>({ state: INITIAL, rev: 0, dirty: false });
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const token = session?.token ?? null;

  const setState = useCallback((fn: (s: State) => State) => setAll((cur) => ({ ...cur, state: fn(cur.state), dirty: true })), []);
  const set = useCallback((patch: Partial<State>) => setState((s) => ({ ...s, ...patch })), [setState]);

  const clear = useCallback(() => {
    setSession(null);
    setAll({ state: INITIAL, rev: 0, dirty: false });
    saveSession(null).catch((e) => console.warn('Kilépés mentése', e));
  }, []);

  /** Hívás a belépett felhasználó nevében. Lejárt belépésnél kiléptet. */
  const api = useCallback(
    async <T,>(path: string, init?: Parameters<typeof callApi>[2]) => {
      try {
        return await callApi<T>(path, token, init);
      } catch (e) {
        if (token && e instanceof ApiError && e.status === 401) clear();
        throw e;
      }
    },
    [token, clear],
  );

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(KEY), loadSession()])
      .then(([raw, s]) => {
        if (!s) return;
        const saved = raw ? (JSON.parse(raw) as Saved) : null;
        if (saved) setAll({ ...saved, state: { ...INITIAL, ...saved.state } });
        setSession(s);
      })
      .catch((e) => console.warn('Nem sikerült betölteni a mentett adatokat', e))
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(KEY, JSON.stringify({ state, rev, dirty })).catch((e) => console.warn('Nem sikerült menteni', e));
  }, [state, rev, dirty, ready]);

  // Induláskor: ha a szerveren frissebb adat van, és itt nincs feltöltetlen változás, azt vesszük át.
  useEffect(() => {
    if (!token) return;
    api<{ data: Partial<State> | null; rev: number }>('adat')
      .then((r) => setAll((cur) => (r.data && !cur.dirty && r.rev > cur.rev ? { state: { ...INITIAL, ...r.data }, rev: r.rev, dirty: false } : cur)))
      .catch((e) => console.warn('Szinkron', e.message));
  }, [token, api]);

  useEffect(() => {
    if (!token || !dirty) return;
    const timer = setTimeout(() => {
      api<{ rev: number }>('adat', { method: 'PUT', body: { data: state } })
        .then((r) => setAll((cur) => ({ ...cur, rev: r.rev, dirty: cur.state !== state })))
        .catch((e) => console.warn('Szinkron', e.message));
    }, 1500);
    return () => clearTimeout(timer);
  }, [token, dirty, state, api]);

  return useMemo(() => {
    return {
      ...state,
      ready,
      email: session?.email ?? null,
      api,
      set,
      signIn: async (s: Session) => {
        // Előbb a szerveren lévő adatok, hogy egy új telefon ne írja felül őket üressel.
        const r = await callApi<{ data: Partial<State> | null; rev: number }>('adat', s.token);
        await saveSession(s);
        setAll({ state: { ...INITIAL, ...r.data }, rev: r.rev, dirty: false });
        setSession(s);
      },
      signOut: async () => {
        if (dirty) await api('adat', { method: 'PUT', body: { data: state } });
        await api('fiok', { body: { action: 'logout' } });
        clear();
      },
      deleteAccount: async (password: string) => {
        await api('fiok', { body: { action: 'delete', password } });
        clear();
      },
      togglePin: (id: string) =>
        setState((s) => ({ ...s, pinned: s.pinned.includes(id) ? s.pinned.filter((p) => p !== id) : [...s.pinned, id].slice(-30) })),
      addPantry: (items: string[]) => setState((s) => ({ ...s, pantry: mergePantry(s.pantry, items) })),
      removePantry: (item: string) => setState((s) => ({ ...s, pantry: s.pantry.filter((p) => p !== item) })),
      findRecipe: (id: string) => [...state.results, ...state.saved, ...(state.plan?.meals.map((m) => m.recipe) ?? [])].find((r) => r.id === id),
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
  }, [state, ready, session, api, clear, dirty, set, setState]);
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
