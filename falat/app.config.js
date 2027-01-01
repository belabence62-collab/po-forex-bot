// Az app.json kiegészítése a szerver címével, amelyet a telepített app hív.
module.exports = ({ config }) => {
  const origin = process.env.FALAT_ORIGIN;
  if (process.env.EAS_BUILD && !/^https:\/\/\S+$/.test(origin ?? ''))
    throw new Error('Add meg a szerver https címét az eas.json fájlban (FALAT_ORIGIN).');
  if (!origin) return config;
  return { ...config, plugins: config.plugins.map((p) => (p === 'expo-router' ? ['expo-router', { origin }] : p)) };
};
