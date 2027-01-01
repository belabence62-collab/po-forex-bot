import { View } from 'react-native';

import { Empty, RecipeCard, Screen } from '@/components/ui';
import { useStore } from '@/lib/store';

export default function Saved() {
  const { saved } = useStore();
  return (
    <Screen stacked title="Receptjeim">
      {saved.length ? <View style={{ gap: 12 }}>{saved.map((r) => <RecipeCard key={r.id} recipe={r} />)}</View>
        : <Empty emoji="🔖" text="Nyiss meg egy receptet, és mentsd el a könyvjelzővel. Itt internet nélkül is eléred." />}
    </Screen>
  );
}
