// Sorrend számít: a hosszabb, pontosabb szavak elöl ("fokhagyma" a "hagyma" előtt).
const EMOJI: [string, string][] = [
  ['fokhagyma', '🧄'], ['hagyma', '🧅'], ['tojás', '🥚'], ['csirke', '🍗'], ['paprika', '🫑'], ['paradicsom', '🍅'],
  ['krumpli', '🥔'], ['burgonya', '🥔'], ['rizs', '🍚'], ['tészta', '🍝'], ['sajt', '🧀'], ['túró', '🧀'], ['tejföl', '🥣'],
  ['joghurt', '🥣'], ['tej', '🥛'], ['vaj', '🧈'], ['répa', '🥕'], ['uborka', '🥒'], ['gomba', '🍄'], ['kenyér', '🍞'],
  ['brokkoli', '🥦'], ['káposzta', '🥬'], ['saláta', '🥬'], ['spenót', '🥬'], ['bab', '🫘'], ['lencse', '🫘'], ['kukorica', '🌽'],
  ['hal', '🐟'], ['lazac', '🐟'], ['tonhal', '🐟'], ['garnéla', '🦐'], ['szalonna', '🥓'], ['bacon', '🥓'], ['sonka', '🥓'],
  ['kolbász', '🌭'], ['virsli', '🌭'], ['marha', '🥩'], ['sertés', '🥩'], ['hús', '🥩'], ['alma', '🍎'], ['banán', '🍌'],
  ['citrom', '🍋'], ['liszt', '🌾'], ['méz', '🍯'], ['padlizsán', '🍆'], ['avokádó', '🥑'], ['dió', '🌰'],
];
export function foodEmoji(name: string) {
  const n = name.toLowerCase();
  return EMOJI.find(([k]) => n.includes(k))?.[1] ?? '🫙';
}
export const QUICK_ADD = ['tojás', 'krumpli', 'hagyma', 'csirkemell', 'paradicsom', 'paprika', 'rizs', 'tészta', 'sajt', 'tejföl', 'fokhagyma', 'répa', 'gomba', 'tej'];
