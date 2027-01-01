import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, type TextProps, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/lib/theme';
import type { Recipe } from '@/lib/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const TYPE = {
  title: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  heading: { fontSize: 19, lineHeight: 25, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23 },
  strong: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 19 },
} as const;

export function T({ v = 'body', soft, color, style, ...p }: TextProps & { v?: keyof typeof TYPE; soft?: boolean; color?: string }) {
  const c = useTheme();
  return <Text {...p} style={[TYPE[v], { color: color ?? (soft ? c.soft : c.ink) }, style]} />;
}

/** `stacked`: fejléccel nyíló képernyő, ahol a felső távolságot már a fejléc adja. */
export function Screen({ title, stacked, children }: { title: string; stacked?: boolean; children: ReactNode }) {
  const c = useTheme();
  const { top } = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: stacked ? 8 : top + 20, paddingHorizontal: 20, paddingBottom: 40, gap: 24, width: '100%', maxWidth: 640, alignSelf: 'center' }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <T v="title" accessibilityRole="header">{title}</T>
      {children}
    </ScrollView>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <T v="heading" accessibilityRole="header" style={{ flexShrink: 1 }}>{title}</T>
        {aside}
      </View>
      {children}
    </View>
  );
}

export function Button({ label, icon, onPress, quiet, disabled }: { label: string; icon?: IconName; onPress: () => void; quiet?: boolean; disabled?: boolean }) {
  const c = useTheme();
  const fg = quiet ? c.green : c.onGreen;
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52, borderRadius: 16, paddingHorizontal: 20, paddingVertical: 12, flexDirection: 'row', gap: 8,
        alignItems: 'center', justifyContent: 'center', backgroundColor: quiet ? c.tint : c.green, opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
      })}>
      {icon && <Ionicons name={icon} size={20} color={fg} />}
      <T v="strong" color={fg} style={{ flexShrink: 1, textAlign: 'center' }}>{label}</T>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color }: { icon: IconName; label: string; onPress: () => void; color?: string }) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
      <Ionicons name={icon} size={22} color={color ?? c.soft} />
    </Pressable>
  );
}

export function Chip({ label, on, onPress, hint }: { label: string; on?: boolean; onPress: () => void; hint?: string }) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on }} accessibilityHint={hint} onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44, paddingHorizontal: 16, borderRadius: 22, justifyContent: 'center', borderWidth: 1,
        borderColor: on ? c.green : c.line, backgroundColor: on ? c.green : c.card, opacity: pressed ? 0.7 : 1,
      })}>
      <T v="small" color={on ? c.onGreen : c.ink} style={{ fontWeight: '600' }}>{label}</T>
    </Pressable>
  );
}

export function Toggle({ label, hint, on, onPress }: { label: string; hint?: string; on: boolean; onPress: () => void }) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} aria-checked={on} onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={26} color={on ? c.green : c.soft} />
      <View style={{ flex: 1 }}>
        <T>{label}</T>
        {hint && <T v="small" soft>{hint}</T>}
      </View>
    </Pressable>
  );
}

export function ErrorText({ children }: { children: string }) {
  const c = useTheme();
  return children ? <T color={c.red} accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{children}</T> : null;
}

export const Wrap = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;

export function Field({ style, ...p }: TextInputProps) {
  const c = useTheme();
  return (
    <TextInput placeholderTextColor={c.soft} {...p}
      style={[{ minHeight: 52, borderRadius: 16, borderWidth: 1, borderColor: c.line, backgroundColor: c.card, color: c.ink, paddingHorizontal: 16, fontSize: 16 }, style]} />
  );
}

/** Szövegmező hozzáadás gombbal. */
export function AddField({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  const c = useTheme();
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    onAdd(text);
    setText('');
  };
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Field value={text} onChangeText={setText} onSubmitEditing={submit} submitBehavior="submit" returnKeyType="done"
        placeholder={placeholder} accessibilityLabel={placeholder} style={{ flex: 1, minWidth: 0 }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Hozzáadás" onPress={submit}
        style={({ pressed }) => ({ width: 52, height: 52, borderRadius: 16, backgroundColor: c.green, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.8 : 1 })}>
        <Ionicons name="add" size={26} color={c.onGreen} />
      </Pressable>
    </View>
  );
}

export function Stepper({ label, value, onChange, step, min, max }: { label: string; value: number; onChange: (n: number) => void; step: number; min: number; max: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <T style={{ flex: 1 }}>{label}</T>
      <IconButton icon="remove-circle-outline" label={`${label}: kevesebb`} onPress={() => onChange(Math.max(min, value - step))} />
      <T v="strong" style={{ minWidth: 44, textAlign: 'center', fontVariant: ['tabular-nums'] }}>{value}</T>
      <IconButton icon="add-circle-outline" label={`${label}: több`} onPress={() => onChange(Math.min(max, value + step))} />
    </View>
  );
}

export function Empty({ emoji, text, children }: { emoji: string; text: string; children?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: 16, paddingVertical: 48 }}>
      <Text style={{ fontSize: 52 }}>{emoji}</Text>
      <T soft style={{ textAlign: 'center', maxWidth: 300 }}>{text}</T>
      {children}
    </View>
  );
}

export function RecipeCard({ recipe }: { recipe: Recipe }) {
  const c = useTheme();
  const missing = recipe.ingredients.filter((i) => !i.have).length;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/recept/[id]', params: { id: recipe.id } })}
      style={({ pressed }) => ({ flexDirection: 'row', gap: 16, padding: 16, borderRadius: 20, backgroundColor: c.card, opacity: pressed ? 0.75 : 1 })}>
      <Text style={{ fontSize: 40, lineHeight: 50 }}>{recipe.emoji}</Text>
      <View style={{ flex: 1, gap: 4 }}>
        <T v="heading">{recipe.title}</T>
        <T v="small" soft>{recipe.summary}</T>
        <T v="small" style={{ marginTop: 4 }}>{recipe.minutes} perc, {recipe.kcal} kcal/adag</T>
        <T v="small" color={missing ? c.red : c.green} style={{ fontWeight: '600' }}>
          {missing ? `${missing} dolog hiányzik hozzá` : 'Minden megvan hozzá'}
        </T>
      </View>
    </Pressable>
  );
}
