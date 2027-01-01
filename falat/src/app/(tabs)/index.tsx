import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { AddField, Button, Chip, Field, RecipeCard, Screen, Section, Stepper, T, Wrap } from '@/components/ui';
import { foodEmoji, QUICK_ADD } from '@/lib/food';
import { newId, parseItems, useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';
import { CHEFS, DIETS, TIMES, type RecipeRequest, type RecipeResponse } from '@/lib/types';

const PER_SHELF = 4;

function Shelves({ items, onRemove }: { items: string[]; onRemove: (i: string) => void }) {
  const c = useTheme();
  const rows = Array.from({ length: Math.max(1, Math.ceil(items.length / PER_SHELF)) }, (_, i) => items.slice(i * PER_SHELF, (i + 1) * PER_SHELF));
  return (
    <View style={{ backgroundColor: c.card, borderRadius: 24, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 16 }}>
      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', minHeight: 88, borderBottomWidth: 4, borderBottomColor: c.shelf, alignItems: 'flex-end' }}>
          {row.map((item) => (
            <Pressable key={item} accessibilityRole="button" accessibilityLabel={`${item} levétele a polcról`} onPress={() => onRemove(item)}
              style={({ pressed }) => ({ width: '25%', alignItems: 'center', paddingTop: 12, paddingBottom: 4, paddingHorizontal: 2, opacity: pressed ? 0.4 : 1 })}>
              <Text style={{ fontSize: 32, lineHeight: 40 }}>{foodEmoji(item)}</Text>
              <T v="small" numberOfLines={1} style={{ fontSize: 13 }}>{item}</T>
            </Pressable>
          ))}
          {!items.length && <T soft style={{ flex: 1, textAlign: 'center', paddingBottom: 20 }}>Üres a polc. Mi van otthon?</T>}
        </View>
      ))}
    </View>
  );
}

class AccessError extends Error {}

async function fetchRecipes(body: RecipeRequest, accessCode: string): Promise<RecipeResponse> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 120_000);
  try {
    const res = await fetch('/api/receptek', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessCode && { 'X-Falat-Code': encodeURIComponent(accessCode) }) },
      body: JSON.stringify(body), signal: abort.signal,
    });
    const data = await res.json().catch(() => null);
    if (data?.code === 'access') throw new AccessError(data.error);
    if (!res.ok || !data?.recipes) throw new Error(data?.error ?? 'A szerver váratlan választ adott. Próbáld újra.');
    return data;
  } catch (e) {
    if (abort.signal.aborted) throw new Error('Túl sokáig tartott a válasz. Próbáld újra.');
    if (e instanceof TypeError) throw new Error('Nem érem el a szervert. Ellenőrizd az internetkapcsolatot.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export default function Pantry() {
  const c = useTheme();
  const s = useStore();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [askCode, setAskCode] = useState(false);
  const chef = CHEFS.find((x) => x.id === s.chef)!;
  const quick = QUICK_ADD.filter((q) => !s.pantry.some((p) => p.toLowerCase() === q)).slice(0, 8);

  const cook = async () => {
    setLoading(true);
    setError('');
    try {
      const { pantry, diet, avoid, minutes, servings } = s;
      const data = await fetchRecipes({ pantry, chef: s.chef, diet, avoid, minutes, servings, skip: s.results.map((r) => r.title.slice(0, 120)) }, s.accessCode.trim());
      setAskCode(false);
      s.set({ results: data.recipes.map((r) => ({ ...r, id: newId() })), resultsDemo: data.demo });
    } catch (e) {
      if (e instanceof AccessError) setAskCode(true);
      setError(e instanceof Error ? e.message : 'Valami elromlott. Próbáld újra.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen title="Mi van otthon?">
      <View style={{ gap: 12 }}>
        <Shelves items={s.pantry} onRemove={s.removePantry} />
        {s.pantry.length > 0 && <T v="small" soft>Koppints arra, ami elfogyott.</T>}
        <AddField placeholder="Pl. tojás, sajt, paprika" onAdd={(t) => s.addPantry(parseItems(t))} />
        {quick.length > 0 && <Wrap>{quick.map((q) => <Chip key={q} label={`+ ${q}`} onPress={() => s.addPantry([q])} />)}</Wrap>}
      </View>

      <Section title="Ki főzzön?">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 10 }}>
          {CHEFS.map((x) => {
            const on = x.id === s.chef;
            return (
              <Pressable key={x.id} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => s.set({ chef: x.id })}
                style={{ width: 128, padding: 14, borderRadius: 20, backgroundColor: on ? c.tint : c.card, borderWidth: 2, borderColor: on ? c.green : c.card }}>
                <Text style={{ fontSize: 30, lineHeight: 38 }}>{x.emoji}</Text>
                <T v="strong">{x.name}</T>
                <T v="small" soft>{x.blurb}</T>
              </Pressable>
            );
          })}
        </ScrollView>
      </Section>

      <Section title="Mennyi időd van?">
        <Wrap>{TIMES.map((m) => <Chip key={m} label={`${m} perc`} on={s.minutes === m} onPress={() => s.set({ minutes: m })} />)}</Wrap>
        <Stepper label="Adagok" value={s.servings} step={1} min={1} max={12} onChange={(servings) => s.set({ servings })} />
      </Section>

      <Section title="Étrend">
        <Wrap>{DIETS.map((d) => <Chip key={d} label={d} on={s.diet === d} onPress={() => s.set({ diet: d })} />)}</Wrap>
        <Field value={s.avoid} onChangeText={(avoid) => s.set({ avoid })} maxLength={200} placeholder="Allergia, vagy amit nem szeretsz" accessibilityLabel="Allergia, vagy amit nem szeretsz" />
      </Section>

      <View style={{ gap: 12 }}>
        {askCode && (
          <Field value={s.accessCode} onChangeText={(accessCode) => s.set({ accessCode })} onSubmitEditing={cook} maxLength={64}
            autoCapitalize="none" autoCorrect={false} placeholder="Belépőkód" accessibilityLabel="Belépőkód" />
        )}
        <Button icon="flame" disabled={loading || !s.pantry.length} onPress={cook}
          label={loading ? `${chef.name} gondolkodik…` : s.results.length ? 'Kérek három másikat' : 'Mit főzzek ebből?'} />
        {loading && (
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator color={c.green} />
            <T v="small" soft>Ez fél percig is eltarthat.</T>
          </View>
        )}
        {!s.pantry.length && <T v="small" soft style={{ textAlign: 'center' }}>Előbb tegyél legalább egy alapanyagot a polcra.</T>}
        {!!error && <T color={c.red} accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{error}</T>}
      </View>

      {s.results.length > 0 && (
        <Section title="Ezt főzheted">
          {s.resultsDemo && <T v="small" soft>Próbaüzem: ezek előre megírt minták, nem az AI receptjei, és az étrendedet sem veszik figyelembe.</T>}
          {s.results.map((r) => <RecipeCard key={r.id} recipe={r} />)}
        </Section>
      )}
    </Screen>
  );
}
