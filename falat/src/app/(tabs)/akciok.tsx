import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Chip, Empty, ErrorText, Field, IconButton, T, Wrap } from '@/components/ui';
import { messageOf } from '@/lib/api';
import { ft, shortDate } from '@/lib/format';
import { useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';
import type { Offer } from '@/lib/types';

type Answer = { updated: number; refreshing: boolean; offers: Offer[] };
const NOTE = { akcio: '', kartya: 'hűségkártyával', csokkent: 'olcsóbb lett', normal: '' };

function OfferRow({ o, pinned, onPin, onRemove }: { o: Offer; pinned: boolean; onPin: () => void; onRemove?: () => void }) {
  const c = useTheme();
  const details = [o.store, o.bulk ? 'kimért, kg' : o.pack, NOTE[o.kind], o.until && `eddig: ${shortDate(o.until)}`, o.varies && 'boltonként eltérhet'];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: pinned ? c.tint : c.card, borderRadius: 18, marginBottom: 8 }}>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: pinned }} aria-checked={pinned} accessibilityLabel={`${o.name}, ${ft(o.price)}`} onPress={onPin}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        <Ionicons name={pinned ? 'checkmark-circle' : 'add-circle-outline'} size={26} color={pinned ? c.green : c.soft} />
        <View style={{ flex: 1 }}>
          <T v="strong">{o.name}</T>
          <T v="small" soft>{details.filter(Boolean).join(', ')}</T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T v="heading" color={c.red}>{ft(o.price)}</T>
          {o.old && <T v="small" soft><T v="small" soft style={{ textDecorationLine: 'line-through' }}>{ft(o.old)}</T>  -{Math.round((1 - o.price / o.old) * 100)}%</T>}
        </View>
      </Pressable>
      {onRemove && <IconButton icon="close" label={`${o.name} törlése`} onPress={onRemove} />}
    </View>
  );
}

export default function Deals() {
  const c = useTheme();
  const s = useStore();
  const { api } = s;
  const { top } = useSafeAreaInsets();
  const [data, setData] = useState<Answer | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [reading, setReading] = useState('');
  const [query, setQuery] = useState('');
  const [store, setStore] = useState('');
  const path = `akciok?boltok=${s.chains.join(',')}&kartya=${s.card ? 1 : 0}`;
  const nothing = !s.chains.length && !s.ownStores.length;

  const load = useCallback(() => api<Answer>(path).then((d) => { setData(d); setError(''); }).catch((e) => setError(messageOf(e))), [api, path]);
  useEffect(() => { load(); }, [load]);
  // Amíg a szerver gyűjti a friss árakat, újra megkérdezzük.
  const refreshing = data?.refreshing;
  useEffect(() => {
    if (!refreshing) return;
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [refreshing, load]);

  const photo = async (name: string, camera: boolean) => {
    setError('');
    setInfo('');
    try {
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setError('A fotózáshoz engedélyezd a kamerát a telefon beállításaiban.');
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.5 };
      const r = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const image = r.assets?.[0]?.base64;
      if (r.canceled || !image) return;
      if (image.length > 6_400_000) return setError('Túl nagy a kép. Fotózz egyszerre csak egy oldalt.');
      setReading(name);
      const { added, until } = await api<{ added: number; until: string }>('ujsag', { body: { store: name, image: image.replace(/^data:[^,]+,/, '') }, timeoutMs: 130_000 });
      setInfo(`${name}: ${added} tételt olvastam le, ${shortDate(until)} napig érvényesek. Nézd át, és töröld, ami nem stimmel.`);
      setStore(name);
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setReading('');
    }
  };

  const remove = async (id: string) => {
    try {
      await api(`ujsag?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const offers = data?.offers ?? [];
  const stores = [...new Set(offers.map((o) => o.store))];
  const active = stores.includes(store) ? store : '';
  const q = query.trim().toLowerCase();
  const shown = offers.filter((o) => (!active || o.store === active) && (!q || o.name.toLowerCase().includes(q)));

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: top + 20, paddingHorizontal: 20, paddingBottom: 40, width: '100%', maxWidth: 640, alignSelf: 'center' }}
      keyboardShouldPersistTaps="handled"
      data={shown}
      keyExtractor={(o) => o.id}
      renderItem={({ item }) => (
        <OfferRow o={item} pinned={s.pinned.includes(item.id)} onPin={() => s.togglePin(item.id)} onRemove={item.id.startsWith('ujsag:') ? () => remove(item.id) : undefined} />
      )}
      ListHeaderComponent={
        <View style={{ gap: 16, marginBottom: 16 }}>
          <T v="title" accessibilityRole="header">Akciók</T>
          {!nothing && <T soft>Koppints arra, amit mindenképp bele szeretnél főzni a hetedbe.</T>}
          {s.ownStores.map((name) => (
            <View key={name} style={{ backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 12 }}>
              <T v="strong">{name}: fotózd le az akciós újságot vagy a polccímkéket</T>
              {reading === name ? (
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center', minHeight: 52 }}><ActivityIndicator color={c.green} /><T soft>Olvasom az árakat…</T></View>
              ) : (
                <Wrap>
                  {Platform.OS !== 'web' && <Button quiet icon="camera" label="Fotózok" disabled={!!reading} onPress={() => photo(name, true)} />}
                  <Button quiet icon="image" label="Kép kiválasztása" disabled={!!reading} onPress={() => photo(name, false)} />
                </Wrap>
              )}
            </View>
          ))}
          {!!info && <T>{info}</T>}
          <ErrorText>{error}</ErrorText>
          {offers.length > 0 && (
            <>
              <Field value={query} onChangeText={setQuery} placeholder="Keresés, pl. csirke" accessibilityLabel="Keresés az akciókban" autoCorrect={false} />
              {stores.length > 1 && <Wrap><Chip label="Mind" on={!active} onPress={() => setStore('')} />{stores.map((n) => <Chip key={n} label={n} on={n === active} onPress={() => setStore(n)} />)}</Wrap>}
            </>
          )}
          {s.chains.includes('spar') && <T v="small" soft>A SPAR nem jelöli külön az akciót az adataiban, ezért ott azt mutatom, ami az utóbbi 30 napban olcsóbb lett.</T>}
          {data?.refreshing && <T v="small" soft>Gyűjtöm a mai árakat, pár perc múlva teljes a lista.</T>}
        </View>
      }
      ListEmptyComponent={
        nothing ? <Empty emoji="🏪" text="Először válaszd ki, hol vásárolsz."><Button label="Boltok kiválasztása" onPress={() => router.navigate('/en')} /></Empty>
        : !data ? (error ? undefined : <ActivityIndicator size="large" color={c.green} style={{ marginTop: 40 }} />)
        : <Empty emoji="🏷️" text={q ? 'Erre nincs akció.' : 'Most nincs akció a kiválasztott boltokban.'} />
      }
      ListFooterComponent={
        data?.updated && shown.length ? <T v="small" soft style={{ marginTop: 12 }}>Forrás: GVH Árfigyelő és lidl.hu. Frissítve: {new Date(data.updated).toLocaleString('hu-HU', { dateStyle: 'medium', timeStyle: 'short' })}. Az árak tájékoztató jellegűek.</T> : undefined
      }
    />
  );
}
