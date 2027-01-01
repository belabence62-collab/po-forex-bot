import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, Empty, Field, IconButton, Screen, Section, Stepper, T } from '@/components/ui';
import { dayKey, useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';

function dayLabel(offset: number) {
  if (offset === 0) return 'Ma';
  if (offset === -1) return 'Tegnap';
  const [, m, d] = dayKey(offset).split('-').map(Number);
  return `${['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'][m - 1]} ${d}.`;
}

export default function Log() {
  const c = useTheme();
  const s = useStore();
  const [offset, setOffset] = useState(0);
  const [title, setTitle] = useState('');
  const [kcal, setKcal] = useState('');
  const day = dayKey(offset);
  const entries = s.log.filter((e) => e.date === day);
  const sum = (k: 'kcal' | 'protein' | 'carbs' | 'fat') => entries.reduce((n, e) => n + e[k], 0);
  const total = sum('kcal');
  const left = s.goal - total;
  const value = Number(kcal);
  const valid = title.trim() !== '' && kcal !== '' && Number.isInteger(value) && value >= 0 && value <= 9999;

  const add = () => {
    if (!valid) return;
    s.addLog({ title: title.trim(), emoji: '🍽️', kcal: value, protein: 0, carbs: 0, fat: 0 }, day);
    setTitle('');
    setKcal('');
  };

  return (
    <Screen stacked title="Mit ettem?">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <IconButton icon="chevron-back" label="Előző nap" onPress={() => setOffset(offset - 1)} />
        <T v="heading">{dayLabel(offset)}</T>
        {offset < 0 ? <IconButton icon="chevron-forward" label="Következő nap" onPress={() => setOffset(offset + 1)} /> : <View style={{ width: 44 }} />}
      </View>

      <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text style={{ fontSize: 44, lineHeight: 50, fontWeight: '800', letterSpacing: -1.5, color: c.ink }}>{total}</Text>
          <T soft>/ {s.goal} kcal</T>
        </View>
        <View style={{ height: 12, borderRadius: 6, backgroundColor: c.tint, overflow: 'hidden' }}>
          <View style={{ height: 12, borderRadius: 6, width: `${Math.min(100, (total / s.goal) * 100)}%`, backgroundColor: left < 0 ? c.red : c.green }} />
        </View>
        <T v="small" soft>{left >= 0 ? `Még ${left} kcal fér bele.` : `${-left} kcal-val a cél felett.`}</T>
        <T v="small">Fehérje {sum('protein')} g, szénhidrát {sum('carbs')} g, zsír {sum('fat')} g</T>
        <Stepper label="Napi cél" value={s.goal} step={100} min={1000} max={5000} onChange={(goal) => s.set({ goal })} />
      </View>

      <Section title="Étkezések">
        {entries.length ? entries.map((e) => (
          <View key={e.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ fontSize: 26 }}>{e.emoji}</Text>
            <T style={{ flex: 1 }}>{e.title}</T>
            <T v="strong">{e.kcal} kcal</T>
            <IconButton icon="close" label={`${e.title} törlése`} onPress={() => s.removeLog(e.id)} />
          </View>
        )) : <Empty emoji="🍽️" text="Még nincs étkezés. Írd be itt, vagy a receptnél koppints arra, hogy megetted." />}
      </Section>

      <Section title="Gyors felvitel">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field value={title} onChangeText={setTitle} maxLength={80} placeholder="Étel neve" accessibilityLabel="Étel neve" style={{ flex: 1, minWidth: 0 }} />
          <Field value={kcal} onChangeText={setKcal} maxLength={4} keyboardType="number-pad" placeholder="kcal" accessibilityLabel="Kalória" style={{ width: 92 }} />
        </View>
        <Button quiet icon="add" label="Hozzáadás a naplóhoz" disabled={!valid} onPress={add} />
      </Section>
    </Screen>
  );
}
