import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';

import { StoreProvider, useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';

function Root() {
  const c = useTheme();
  const { ready, email } = useStore();
  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <Stack screenOptions={{ headerStyle: { backgroundColor: c.bg }, headerTintColor: c.green, headerShadowVisible: false, contentStyle: { backgroundColor: c.bg } }}>
      <Stack.Protected guard={!!email}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Falat' }} />
        <Stack.Screen name="recept/[id]" options={{ title: '', headerBackTitle: 'Vissza' }} />
        <Stack.Screen name="mentett" options={{ title: '', headerBackTitle: 'Vissza' }} />
        <Stack.Screen name="naplo" options={{ title: '', headerBackTitle: 'Vissza' }} />
      </Stack.Protected>
      <Stack.Protected guard={!email}>
        <Stack.Screen name="belepes" options={{ headerShown: false, title: 'Belépés' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function Layout() {
  return (
    <StoreProvider>
      <StatusBar style="auto" />
      <Root />
    </StoreProvider>
  );
}
