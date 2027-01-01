import { router } from 'expo-router';
import { useState } from 'react';

import { StorePicker } from '@/components/stores';
import { Button, ErrorText, Field, Screen, Section, T } from '@/components/ui';
import { messageOf } from '@/lib/api';
import { useStore } from '@/lib/store';

export default function Me() {
  const s = useStore();
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [password, setPassword] = useState('');
  const run = (fn: () => Promise<unknown>) => { setError(''); fn().catch((e) => setError(messageOf(e))); };
  return (
    <Screen title="Én">
      <T soft>{s.email}</T>
      <Section title="Gyűjteményem">
        <Button quiet icon="bookmark" label="Mentett receptek" onPress={() => router.push('/mentett')} />
        <Button quiet icon="restaurant" label="Kalórianapló" onPress={() => router.push('/naplo')} />
      </Section>
      <Section title="Boltjaim"><StorePicker /></Section>
      <Section title="Fiók">
        <ErrorText>{error}</ErrorText>
        <Button quiet icon="log-out" label="Kilépés" onPress={() => run(s.signOut)} />
        {deleting ? (
          <>
            <T>A törlés végleges: a receptjeid, a naplód és a heti menüd is elvész. A megerősítéshez írd be a jelszavadat.</T>
            <Field value={password} onChangeText={setPassword} placeholder="Jelszó" accessibilityLabel="Jelszó a törléshez" secureTextEntry maxLength={200} autoCapitalize="none" />
            <Button label="Fiókom végleges törlése" disabled={password.length < 8} onPress={() => run(() => s.deleteAccount(password))} />
            <Button quiet label="Mégsem" onPress={() => { setDeleting(false); setPassword(''); }} />
          </>
        ) : <Button quiet icon="trash" label="Fiók törlése" onPress={() => setDeleting(true)} />}
      </Section>
    </Screen>
  );
}
