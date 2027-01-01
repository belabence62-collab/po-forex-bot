import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// Telefonon a rendszer titkosított tárolójában, böngészőben a localStorage-ben.
const KEY = 'falat_belepes';
export type Session = { token: string; email: string };

export async function loadSession(): Promise<Session | null> {
  const raw = Platform.OS === 'web' ? localStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY);
  return raw ? JSON.parse(raw) : null;
}
export async function saveSession(s: Session | null) {
  if (Platform.OS === 'web') return s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY);
  return s ? SecureStore.setItemAsync(KEY, JSON.stringify(s)) : SecureStore.deleteItemAsync(KEY);
}
