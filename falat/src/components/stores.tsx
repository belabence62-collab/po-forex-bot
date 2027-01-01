import { useStore } from '@/lib/store';
import { CHAINS } from '@/lib/types';

import { AddField, Chip, T, Toggle, Wrap } from './ui';

/** Boltválasztó: automatikusan figyelt láncok és saját boltok. */
export function StorePicker() {
  const s = useStore();
  const own = [...new Set(['Coop', ...s.ownStores])];
  const toggleOwn = (name: string) => s.set({ ownStores: s.ownStores.includes(name) ? s.ownStores.filter((x) => x !== name) : [...s.ownStores, name].slice(-10) });
  return (
    <>
      <Wrap>
        {CHAINS.map((c) => (
          <Chip key={c.id} label={c.name} on={s.chains.includes(c.id)}
            onPress={() => s.set({ chains: s.chains.includes(c.id) ? s.chains.filter((x) => x !== c.id) : [...s.chains, c.id] })} />
        ))}
        {own.map((name) => <Chip key={name} label={name} on={s.ownStores.includes(name)} onPress={() => toggleOwn(name)} />)}
      </Wrap>
      <AddField placeholder="Saját kisbolt neve" onAdd={(t) => { const n = t.trim().slice(0, 40); if (!s.ownStores.includes(n)) toggleOwn(n); }} />
      {s.ownStores.length > 0 && <T v="small" soft>{s.ownStores.join(', ')}: az árakat az Akciók fülön lefotózott újságból olvassa be az app.</T>}
      <Toggle label="Van hűségkártyám" hint="A kártyás árakkal is számolok, pl. Clubcard" on={s.card} onPress={() => s.set({ card: !s.card })} />
    </>
  );
}
