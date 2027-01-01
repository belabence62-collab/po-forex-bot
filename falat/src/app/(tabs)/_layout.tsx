import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { IconName } from '@/components/ui';
import { useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';

const icon = (name: IconName) =>
  function TabIcon({ color }: { color: unknown }) {
    return <Ionicons name={name} size={24} color={color as string} />;
  };

export default function TabLayout() {
  const c = useTheme();
  const { bottom } = useSafeAreaInsets();
  const open = useStore().shopping.filter((i) => !i.done).length;
  return (
    <Tabs screenOptions={{
      headerShown: false, tabBarActiveTintColor: c.green, tabBarInactiveTintColor: c.soft,
      tabBarStyle: { height: 62 + bottom, paddingTop: 4, backgroundColor: c.card, borderTopColor: c.line }, tabBarLabelStyle: { fontSize: 12, fontWeight: '600' },
    }}>
      <Tabs.Screen name="index" options={{ title: 'Kamra', tabBarIcon: icon('basket') }} />
      <Tabs.Screen name="mentett" options={{ title: 'Receptek', tabBarIcon: icon('bookmark') }} />
      <Tabs.Screen name="naplo" options={{ title: 'Napló', tabBarIcon: icon('restaurant') }} />
      <Tabs.Screen name="lista" options={{ title: 'Lista', tabBarIcon: icon('checkbox'), tabBarBadge: open || undefined }} />
    </Tabs>
  );
}
