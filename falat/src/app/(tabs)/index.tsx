import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { StorePicker } from '@/components/stores';
import { Button, Chip, ErrorText, Field, Screen, Section, Stepper, T, Wrap } from '@/components/ui';
import { messageOf } from '@/lib/api';
import { ft, itemPrice, itemQuantity, itemSaving, planDay } from '@/lib/format';
import { useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';
import { DIETS, MEALS, TIMES, type Plan, type PlanRequest, type PlanStatus } from '@/lib/types';

function Setup({ onStart, busy }: { onStart: () => void; busy: boolean }) {
  const s = useStore();
  const chosen = s.chains.length + s.ownStores.length > 0;
  return (
    <>
      <Section title="Hol vásárolsz?"><StorePicker /></Section>
      <Section title="Mit tervezzek?">
        <Wrap>
          {MEALS.map((m) => {
            const on = s.meals.includes(m);
            return <Chip key={m} label={m[0].toUpperCase() + m.slice(1)} on={on}
              onPress={() => { if (!on || s.meals.length > 1) s.set({ meals: MEALS.filter((x) => (x === m ? !on : s.meals.includes(x))) }); }} />;
          })}
        </Wrap>
        <Stepper label="Hány főre?" value={s.servings} step={1} min={1} max={12} onChange={(servings) => s.set({ servings })} />
        <T v="small" soft>Egy étel legfeljebb ennyi idő legyen:</T>
        <Wrap>{TIMES.map((m) => <Chip key={m} label={`${m} perc`} on={s.minutes === m} onPress={() => s.set({ minutes: m })} />)}</Wrap>
      </Section>
      <Section title="Étrend">
        <Wrap>{DIETS.map((d) => <Chip key={d} label={d} on={s.diet === d} onPress={() => s.set({ diet: d })} />)}</Wrap>
        <Field value={s.avoid} onChangeText={(avoid) => s.set({ avoid })} maxLength={200} placeholder="Allergia, vagy amit nem szeretsz" accessibilityLabel="Allergia, vagy amit nem szeretsz" />
      </Section>
      <View style={{ gap: 12 }}>
        {s.pinned.length > 0 && <T v="small" soft style={{ textAlign: 'center' }}>{s.pinned.length} kiválasztott akciót biztosan belefőzök.</T>}
        <Button icon="calendar" label="Állítsd össze a hetemet" disabled={busy || !chosen} onPress={onStart} />
        {!chosen && <T v="small" soft style={{ textAlign: 'center' }}>Előbb válassz legalább egy boltot.</T>}
      </View>
    </>
  );
}

function PlanView({ plan }: { plan: Plan }) {
  const c = useTheme();
  const s = useStore();
  const [day, setDay] = useState(0);
  const [listed, setListed] = useState(false);
  const total = plan.shopping.reduce((n, i) => n + itemPrice(i), 0);
  const saving = plan.shopping.reduce((n, i) => n + itemSaving(i), 0);
  const unknown = plan.shopping.filter((i) => !i.offer).length;
  const stores = [...new Set(plan.shopping.map((i) => i.offer?.store ?? 'Bárhol'))].sort((a, b) => Number(a === 'Bárhol') - Number(b === 'Bárhol'));
  const today = planDay(plan.start, day);

  return (
    <>
      <View style={{ backgroundColor: c.green, borderRadius: 24, padding: 20, gap: 4 }}>
        <T v="small" color={c.onGreen}>{planDay(plan.start, 0).date} – {planDay(plan.start, 6).date}</T>
        {total > 0 && <Text style={{ fontSize: 40, lineHeight: 46, fontWeight: '800', letterSpacing: -1.2, color: c.onGreen }}>{ft(total)}</Text>}
        {saving > 0 && <T v="strong" color={c.onGreen}>{ft(saving)} megtakarítás az akciókkal</T>}
        {total > 0 && unknown > 0 && <T v="small" color={c.onGreen}>{unknown} tétel ára nincs benne, mert nem ismerem.</T>}
        <T v="small" color={c.onGreen} style={{ marginTop: 8 }}>{plan.note}</T>
      </View>

      <View style={{ gap: 12 }}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}>
          {Array.from({ length: 7 }, (_, d) => <Chip key={d} label={planDay(plan.start, d).name} on={d === day} onPress={() => setDay(d)} />)}
        </ScrollView>
        <T v="heading">{today.name[0].toUpperCase() + today.name.slice(1)}, {today.date}</T>
        {plan.meals.filter((m) => m.day === day).map(({ meal, recipe }) => (
          <Pressable key={recipe.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/recept/[id]', params: { id: recipe.id } })}
            style={({ pressed }) => ({ flexDirection: 'row', gap: 16, alignItems: 'center', padding: 16, borderRadius: 20, backgroundColor: c.card, opacity: pressed ? 0.75 : 1 })}>
            <Text style={{ fontSize: 36, lineHeight: 46 }}>{recipe.emoji}</Text>
            <View style={{ flex: 1 }}>
              <T v="small" color={c.green} style={{ fontWeight: '600' }}>{meal[0].toUpperCase() + meal.slice(1)}</T>
              <T v="strong">{recipe.title}</T>
              <T v="small" soft>{recipe.minutes} perc, {recipe.kcal} kcal/adag</T>
            </View>
          </Pressable>
        ))}
      </View>

      <Section title="Bevásárlás a hétre">
        {stores.map((store) => {
          const items = plan.shopping.filter((i) => (i.offer?.store ?? 'Bárhol') === store);
          const sum = items.reduce((n, i) => n + itemPrice(i), 0);
          return (
            <View key={store} style={{ backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T v="heading">{store}</T>
                {sum > 0 && <T v="heading">{ft(sum)}</T>}
              </View>
              {items.map((i, n) => (
                <View key={n} style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <T>{i.offer?.name ?? i.name}</T>
                    <T v="small" soft>{[itemQuantity(i), i.offer?.until && `eddig: ${planDay(i.offer.until, 0).date}`].filter(Boolean).join(', ')}</T>
                  </View>
                  {i.offer && (
                    <View style={{ alignItems: 'flex-end' }}>
                      <T v="strong">{ft(itemPrice(i))}</T>
                      {itemSaving(i) > 0 && <T v="small" color={c.red}>-{ft(itemSaving(i))}</T>}
                    </View>
                  )}
                </View>
              ))}
            </View>
          );
        })}
        <Button icon={listed ? 'checkmark' : 'cart'} disabled={listed} label={listed ? 'A listán van' : 'Mind a bevásárlólistára'}
          onPress={() => {
            s.addShopping(plan.shopping.map((i) => ({ name: i.name, amount: [itemQuantity(i), i.offer?.store].filter(Boolean).join(', ') })));
            setListed(true);
          }} />
        <T v="small" soft>Az árak tájékoztató jellegűek, üzletenként eltérhetnek. Allergia esetén mindig nézd meg a termékek címkéjét.</T>
      </Section>
    </>
  );
}

export default function Week() {
  const c = useTheme();
  const s = useStore();
  const { api, set } = s;
  const [running, setRunning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const currentId = s.plan?.id;

  const check = useCallback(async () => {
    const r = await api<PlanStatus>('heti');
    if (r.status === 'done' && r.plan && r.plan.id !== currentId) {
      set({ plan: r.plan, pinned: [] });
      setEditing(false);
    }
    setRunning(r.status === 'running');
    return r;
  }, [api, set, currentId]);

  // Megnyitáskor: ha közben elkészült vagy még fut egy terv, azt is észreveszi.
  useEffect(() => {
    check().catch(() => {});
  }, [check]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      check().then((r) => { if (r.status === 'error') setError(r.error ?? ''); }).catch(() => {});
    }, 3000);
    return () => clearInterval(timer);
  }, [running, check]);

  const start = async () => {
    setError('');
    setRunning(true);
    try {
      const { chains, ownStores, card, meals, servings, minutes, diet, avoid, pantry, pinned } = s;
      const body: PlanRequest = { chains, ownStores, card, meals, servings, minutes, diet, avoid, pantry, pinned };
      await api('heti', { body });
    } catch (e) {
      setRunning(false);
      setError(messageOf(e));
    }
  };

  return (
    <Screen title={s.plan && !editing ? 'A heted' : 'Mit együnk a héten?'}>
      {running ? (
        <View style={{ alignItems: 'center', gap: 16, paddingVertical: 64 }}>
          <ActivityIndicator size="large" color={c.green} />
          <T v="heading" style={{ textAlign: 'center' }}>Nézem az akciókat, és tervezem a hetet</T>
          <T soft style={{ textAlign: 'center', maxWidth: 300 }}>Ez pár percig tart. Közben nyugodtan bezárhatod az appot, itt fog várni.</T>
        </View>
      ) : s.plan && !editing ? (
        <>
          <PlanView key={s.plan.id} plan={s.plan} />
          <Button quiet icon="refresh" label="Új hetet tervezek" onPress={() => setEditing(true)} />
        </>
      ) : (
        <>
          <Setup onStart={start} busy={running} />
          {s.plan && <Button quiet label="Vissza a mostani hetemhez" onPress={() => setEditing(false)} />}
        </>
      )}
      <ErrorText>{running ? '' : error}</ErrorText>
    </Screen>
  );
}
