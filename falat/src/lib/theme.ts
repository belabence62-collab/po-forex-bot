import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

const light = {
  bg: '#EEF3EC', card: '#FFFFFF', ink: '#14261B', soft: '#566A5C', line: '#D3DED2',
  green: '#1F6B45', onGreen: '#FFFFFF', tint: '#DCEBDD', red: '#C2321F', shelf: '#B9CDBB',
};
const dark: typeof light = {
  bg: '#0F1812', card: '#19251D', ink: '#EAF2EA', soft: '#9DB2A2', line: '#2C3B31',
  green: '#7FCB9B', onGreen: '#0B1C12', tint: '#22382A', red: '#FF8B78', shelf: '#3D5444',
};
const noop = () => () => {};
export function useTheme() {
  const scheme = useColorScheme();
  // Weben a szerver nem ismeri a sötét módot, ezért az első rajzolás mindig világos.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return hydrated && scheme === 'dark' ? dark : light;
}
