import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, ErrorText, Field, Screen, T } from '@/components/ui';
import { ApiError, callApi, messageOf } from '@/lib/api';
import { useStore } from '@/lib/store';
import type { Session } from '@/lib/token';

export default function SignIn() {
  const { signIn } = useStore();
  const [isNew, setIsNew] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [askInvite, setAskInvite] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Adj meg egy érvényes e-mail-címet.');
    if (password.length < 8) return setError('A jelszó legalább 8 karakter legyen.');
    setBusy(true);
    setError('');
    try {
      await signIn(await callApi<Session>('fiok', null, { body: isNew ? { action: 'register', email, password, invite } : { action: 'login', email, password } }));
    } catch (e) {
      if (isNew && e instanceof ApiError && e.status === 403) setAskInvite(true);
      setError(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <Screen title="Falat">
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 64, lineHeight: 78 }}>🛒</Text>
        <T v="heading">Heti menü a boltod akcióiból</T>
        <T soft>Kiválasztod, hol vásárolsz, a Falat pedig az ottani akciókból összeállítja a hetedet, bevásárlólistával.</T>
      </View>
      <View style={{ gap: 12 }}>
        <Field value={email} onChangeText={setEmail} placeholder="E-mail-cím" accessibilityLabel="E-mail-cím" maxLength={200}
          keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" />
        <Field value={password} onChangeText={setPassword} placeholder={isNew ? 'Jelszó (legalább 8 karakter)' : 'Jelszó'} accessibilityLabel="Jelszó" maxLength={200}
          secureTextEntry autoCapitalize="none" autoComplete={isNew ? 'new-password' : 'current-password'} textContentType={isNew ? 'newPassword' : 'password'} onSubmitEditing={submit} />
        {isNew && askInvite && <Field value={invite} onChangeText={setInvite} placeholder="Meghívókód" accessibilityLabel="Meghívókód" maxLength={100} autoCapitalize="none" autoCorrect={false} />}
        <ErrorText>{error}</ErrorText>
        <Button label={busy ? 'Egy pillanat…' : isNew ? 'Regisztrálok' : 'Belépek'} disabled={busy} onPress={submit} />
        <Button quiet label={isNew ? 'Már van fiókom' : 'Új fiókot hozok létre'} disabled={busy} onPress={() => { setIsNew(!isNew); setError(''); }} />
      </View>
    </Screen>
  );
}
