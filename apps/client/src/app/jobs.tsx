import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, ErrorText, Row, t } from '../components/ui';
import { Api, ApiError, type JobSummary } from '../lib/api';
import { tierLabel } from '../lib/format';
import { DEMO } from '../lib/config';
import { resetDemo } from '../demo/server';
import { useSession } from '../lib/session';
import { c } from '../lib/theme';

export default function Jobs() {
  const { signOut } = useSession();
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { Api.jobs().then(setJobs).catch((e: ApiError) => setError(e.message)); }, []);

  return (
    <View style={{ flex: 1, backgroundColor: c.surface }}>
      {!jobs && !error && <ActivityIndicator style={{ marginTop: 24 }} color={c.accent} />}
      <ErrorText text={error} />
      <FlatList data={jobs ?? []} keyExtractor={(j) => j.id} contentContainerStyle={{ padding: 16 }}
        ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.line }} />}
        ListEmptyComponent={jobs ? <Text style={t.sub}>No jobs yet.</Text> : undefined}
        renderItem={({ item }) => (
          <Pressable style={s.row} onPress={() => router.push(`/job/${item.id}`)}>
            <Row>
              <Text style={s.title}>{item.category} · {tierLabel(item.tier)}</Text>
              <Text style={t.sub}>{new Date(item.createdAt).toLocaleDateString('en-GH', { day: 'numeric', month: 'short' })}</Text>
            </Row>
            <Text style={t.sub} numberOfLines={1}>{item.state.replace(/_/g, ' ')}{item.artisanName ? ` · ${item.artisanName}` : ''} · {item.addressText}</Text>
          </Pressable>
        )}
        ListFooterComponent={<View style={{ marginTop: 24, gap: 8 }}>
          <Button title="Sign out" kind="ghost" onPress={() => void signOut()} />
          {DEMO && <Button title="Reset demo data" kind="danger" onPress={() => { resetDemo(); void signOut(); }} />}
        </View>}
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { paddingVertical: 12, gap: 4 },
  title: { fontWeight: '700', color: c.ink, fontSize: 15 },
});
