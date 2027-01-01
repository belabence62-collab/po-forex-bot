import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Empty, IconButton, Section, T } from '@/components/ui';
import { useStore } from '@/lib/store';
import { useTheme } from '@/lib/theme';

export default function RecipeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useTheme();
  const s = useStore();
  const { bottom } = useSafeAreaInsets();
  const [listed, setListed] = useState(false);
  const [logged, setLogged] = useState(false);
  // Megjegyezzük, hogy a könyvjelző kikapcsolása után se tűnjön el a nyitott recept.
  const [recipe] = useState(() => s.findRecipe(id));

  if (!recipe) return <Empty emoji="🔎" text="Ez a recept már nincs meg."><Button label="Vissza a heti menühöz" onPress={() => router.replace('/')} /></Empty>;

  const missing = recipe.ingredients.filter((i) => !i.have);
  const saved = s.isSaved(recipe.id);
  const facts = [['Kalória', `${recipe.kcal}`], ['Fehérje', `${recipe.protein} g`], ['Szénhidrát', `${recipe.carbs} g`], ['Zsír', `${recipe.fat} g`]];

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: bottom + 32, gap: 28, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
      <Stack.Screen options={{ headerRight: () => (
        <IconButton icon={saved ? 'bookmark' : 'bookmark-outline'} color={c.green} label={saved ? 'Mentés törlése' : 'Recept mentése'} onPress={() => s.toggleSaved(recipe)} />
      ) }} />
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 72, lineHeight: 88 }}>{recipe.emoji}</Text>
        <T v="title" accessibilityRole="header">{recipe.title}</T>
        <T soft>{recipe.summary}</T>
        <T v="strong">{recipe.minutes} perc, {recipe.servings} adag</T>
      </View>

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', backgroundColor: c.tint, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 4 }}>
          {facts.map(([k, v]) => (
            <View key={k} style={{ flex: 1, alignItems: 'center' }}>
              <T v="heading">{v}</T>
              <T v="small" soft style={{ fontSize: 13 }}>{k}</T>
            </View>
          ))}
        </View>
        <T v="small" soft>Becsült értékek egy adagra. Allergia esetén mindig nézd meg a termékek címkéjét.</T>
      </View>

      <Section title="Hozzávalók">
        <View style={{ gap: 10 }}>
          {recipe.ingredients.map((i, n) => (
            <View key={n} style={{ flexDirection: 'row', gap: 10 }}>
              <Ionicons name={i.have ? 'checkmark-circle' : 'cart-outline'} size={22} color={i.have ? c.green : c.red} accessibilityLabel={i.have ? 'Van otthon' : 'Hiányzik'} />
              <T style={{ flex: 1 }}>{i.name}</T>
              <T soft style={{ maxWidth: '45%', textAlign: 'right' }}>{i.amount}</T>
            </View>
          ))}
        </View>
        {missing.length > 0 && (
          <Button quiet icon={listed ? 'checkmark' : 'cart'} disabled={listed} label={listed ? 'A listán van' : `Hiányzók a listára (${missing.length})`}
            onPress={() => { s.addShopping(missing.map(({ name, amount }) => ({ name, amount }))); setListed(true); }} />
        )}
      </Section>

      <Section title="Elkészítés">
        <View style={{ gap: 18 }}>
          {recipe.steps.map((step, n) => (
            <View key={n} style={{ flexDirection: 'row', gap: 14 }}>
              <T v="heading" color={c.green} style={{ width: 22 }}>{n + 1}</T>
              <T style={{ flex: 1 }}>{step}</T>
            </View>
          ))}
        </View>
      </Section>

      <Button icon={logged ? 'checkmark' : 'restaurant'} disabled={logged} label={logged ? 'Bekerült a mai naplóba' : 'Megettem egy adagot'}
        onPress={() => {
          const { title, emoji, kcal, protein, carbs, fat } = recipe;
          s.addLog({ title, emoji, kcal, protein, carbs, fat });
          setLogged(true);
        }} />
    </ScrollView>
  );
}
