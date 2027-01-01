import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, View } from 'react-native';

import { AddField, Button, Empty, IconButton, Screen, T } from '@/components/ui';
import { parseItems, useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';

export default function Shopping() {
  const c = useTheme();
  const s = useStore();
  const done = s.shopping.filter((i) => i.done).length;
  const items = [...s.shopping].sort((a, b) => Number(a.done) - Number(b.done));
  return (
    <Screen title="Bevásárlólista">
      <AddField placeholder="Mit vegyél még?" onAdd={(t) => s.addShopping(parseItems(t).map((name) => ({ name, amount: '' })))} />
      {items.length ? (
        <View style={{ backgroundColor: c.card, borderRadius: 24, paddingVertical: 8, paddingLeft: 16, paddingRight: 4 }}>
          {items.map((i) => (
            <View key={i.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: i.done }} aria-checked={i.done} onPress={() => s.toggleShopping(i.id)}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
                <Ionicons name={i.done ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={i.done ? c.green : c.soft} />
                <T soft={i.done} style={{ flex: 1, textDecorationLine: i.done ? 'line-through' : 'none' }}>{i.name}</T>
                <T v="small" soft style={{ maxWidth: 120 }}>{i.amount}</T>
              </Pressable>
              <IconButton icon="close" label={`${i.name} törlése`} onPress={() => s.removeShopping(i.id)} />
            </View>
          ))}
        </View>
      ) : <Empty emoji="🛒" text="Üres a lista. A receptek hiányzó hozzávalóit egy koppintással ide teheted." />}
      {done > 0 && <Button icon="basket" label={`Bepakolom a kamrába (${done})`} onPress={s.unpackShopping} />}
    </Screen>
  );
}
