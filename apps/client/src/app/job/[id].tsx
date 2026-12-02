import { CLIENT_TAGS, haversineM, isTerminal, type JobState, roughEtaMin, settleApprovedJob } from '@amrevo/domain';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, ErrorText, Field, KV, Pill, Row, Sheet, t } from '../../components/ui';
import { Api, ApiError, type Job } from '../../lib/api';
import { band, ghsShort, initials, tierLabel } from '../../lib/format';
import { usePoll } from '../../lib/hooks';
import { formatWhen, upcomingSlots } from '../../lib/slots';
import { c, radius } from '../../lib/theme';
import { AppMap, type MapPin } from '../../maps/AppMap';

/** How often to refresh, by state: fast while something is about to change, slow otherwise. */
function pollMs(s: JobState): number | null {
  if (isTerminal(s)) return null;
  if (s === 'matching' || s === 'assigned' || s === 'en_route' || s === 'arrived') return 4000;
  if (s === 'quoted' || s === 'in_progress' || s === 'paused') return 6000;
  return 15000;
}

const TAG_LABEL: Record<(typeof CLIENT_TAGS)[number], string> = {
  quality: 'Quality', on_time: 'On time', clean: 'Clean', fair_price: 'Fair price', explained: 'Explained well',
};

/** Steps 4–7 · Matching, artisan on the way, quote approval, pay and rate. One screen driven by job state. */
export default function JobScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setJob(await Api.job(id)); setError(null); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load the job'); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  usePoll(load, job ? pollMs(job.state) : null);

  /** Run an action, then refresh. Errors show inline; a 409 usually means the job moved on, so reload. */
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'); }
    finally { await load(); setBusy(false); }
  };

  if (!job) return <View style={s.center}>{error ? <ErrorText text={error} /> : <ActivityIndicator color={c.accent} />}</View>;

  const pins: MapPin[] = [{ id: 'job', at: job.location, kind: 'job' }];
  if (job.artisan?.location) pins.push({ id: 'artisan', at: job.artisan.location, kind: 'artisan', label: initials(job.artisan.name) });
  const showMap = ['requested', 'matching', 'unmatched', 'scheduled', 'assigned', 'en_route'].includes(job.state);

  return (
    <View style={{ flex: 1 }}>
      {showMap && <AppMap style={{ flex: 1, minHeight: 160 }} center={job.location} pins={pins} fitPins={pins.length > 1} />}
      <Sheet style={!showMap && { flex: 1, borderRadius: 0 }}>
        <ScrollView contentContainerStyle={{ gap: 12 }} style={{ maxHeight: showMap ? 460 : undefined }}>
          <Row>
            <Text style={t.sub}>{job.service.category} · {tierLabel(job.service.tier)}</Text>
            {job.scheduledFor ? <Pill text={formatWhen(job.scheduledFor)} /> : null}
          </Row>
          <StateBody job={job} busy={busy} act={act} reload={load} />
          <ErrorText text={error} />
        </ScrollView>
      </Sheet>
    </View>
  );
}

type Act = (fn: () => Promise<unknown>) => Promise<void>;

function StateBody({ job, busy, act, reload }: { job: Job; busy: boolean; act: Act; reload: () => Promise<void> }) {
  const cancel = <CancelButton job={job} busy={busy} act={act} />;
  switch (job.state) {
    case 'requested':
      return <>
        <Text style={t.h2}>Waiting for your call-out payment</Text>
        <Text style={t.sub}>Approve the {ghsShort(job.calloutFee)} prompt on your phone. We start looking for an artisan as soon as it is paid.</Text>
        <Button title="I've paid, check again" onPress={() => act(() => Api.payCallout(job.id))} busy={busy} testID="retry-pay" />
        {cancel}
      </>;
    case 'matching':
      return <>
        <Row><Text style={t.h2}>Finding your artisan…</Text><ActivityIndicator color={c.accent} /></Row>
        <Text style={t.sub}>We offer your job to the best-matched artisan nearby, one at a time. Each has 30 seconds to accept. If nobody can come within 5 minutes, you can book a time instead.</Text>
        {cancel}
      </>;
    case 'unmatched':
      return <>
        <Text style={t.h2}>Nobody nearby could take it right now</Text>
        <Text style={t.sub}>Pick a time and we will find someone for then. Your call-out payment carries over.</Text>
        <SlotPicker busy={busy} onPick={(iso) => act(() => Api.event(job.id, 'SCHEDULE', { scheduledFor: iso }))} />
        {cancel}
      </>;
    case 'scheduled':
      return <>
        <Text style={t.h2}>Booked for {job.scheduledFor ? formatWhen(job.scheduledFor) : 'later'}</Text>
        <Text style={t.sub}>We will confirm your artisan before the visit.</Text>
        {cancel}
      </>;
    case 'assigned':
    case 'en_route':
      return <>
        <ArtisanCard job={job} />
        <StartCode code={job.startCode} />
        {cancel}
      </>;
    case 'arrived':
      return <>
        <Text style={t.h2}>{job.artisan?.name ?? 'Your artisan'} has arrived</Text>
        <StartCode code={job.startCode} />
        <Text style={t.sub}>They will inspect the problem and send you a quote here. Nothing is charged until you approve it.</Text>
      </>;
    case 'quoted':
      return <QuoteApproval job={job} busy={busy} act={act} />;
    case 'in_progress':
    case 'paused':
      return <>
        <Text style={t.h2}>{job.state === 'paused' ? 'Paused for a return visit' : 'Work in progress'}</Text>
        <QuoteSummary job={job} />
        <Text style={t.sub}>If the artisan finds more work, they must send a new quote for you to approve before continuing.</Text>
      </>;
    case 'completed':
      return <Completion job={job} busy={busy} act={act} />;
    case 'paid':
    case 'rated':
      return <Rating job={job} busy={busy} act={act} reload={reload} />;
    case 'disputed':
      return <>
        <Text style={t.h2}>We're looking into it</Text>
        <Text style={t.sub}>Our team will call you. Payment to the artisan is on hold until it is resolved.</Text>
      </>;
    case 'closed_callout_only':
      return <>
        <Text style={t.h2}>Job closed</Text>
        <Text style={t.sub}>You declined the quote, so you paid only the {ghsShort(job.calloutFee)} call-out, which covers the artisan's trip.</Text>
        <Button title="Back to home" kind="ghost" onPress={() => router.replace('/')} />
      </>;
    case 'cancelled':
      return <>
        <Text style={t.h2}>Job cancelled</Text>
        <Button title="Book again" onPress={() => router.replace('/')} />
      </>;
  }
}

function ArtisanCard({ job }: { job: Job }) {
  const a = job.artisan;
  if (!a) return null;
  const eta = a.location ? roughEtaMin(haversineM(a.location, job.location)) : null;
  return (
    <View style={{ gap: 10 }}>
      <Row>
        <Row style={{ gap: 10, justifyContent: 'flex-start', flex: 1 }}>
          <View style={s.avatar}><Text style={s.avatarText}>{initials(a.name)}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={s.name} testID="artisan-name">{a.name}</Text>
            <Text style={t.sub}>★ {a.rating.toFixed(1)} · {a.jobsDone} jobs · {a.level}</Text>
          </View>
        </Row>
        <Pill text="ID verified" tone="good" />
      </Row>
      <Pill tone="accent" text={job.state === 'assigned' ? 'Accepted, getting ready' : eta ? `On the way · about ${eta} min` : 'On the way'} />
    </View>
  );
}

function StartCode({ code }: { code?: string }) {
  if (!code) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={t.sub}>Give this code to the artisan only when they are at your gate</Text>
      <Text style={s.code} testID="start-code" accessibilityLabel={`Start code ${code.split('').join(' ')}`}>{code.split('').join(' ')}</Text>
    </View>
  );
}

function CancelButton({ job, busy, act }: { job: Job; busy: boolean; act: Act }) {
  const [confirm, setConfirm] = useState(false);
  const free = job.state === 'requested' || job.state === 'matching' || job.state === 'unmatched';
  if (!confirm) return <Button title={free ? 'Cancel (free)' : 'Cancel job'} kind="ghost" onPress={() => setConfirm(true)} testID="cancel" />;
  return (
    <View style={{ gap: 8 }}>
      <Text style={t.sub}>{free ? 'Your call-out payment will be refunded.' : 'The artisan is already on the way. The call-out fee may not be refunded.'}</Text>
      <Row>
        <View style={{ flex: 1 }}><Button title="Keep job" kind="ghost" onPress={() => setConfirm(false)} /></View>
        <View style={{ flex: 1 }}><Button title="Yes, cancel" kind="danger" busy={busy} onPress={() => act(() => Api.event(job.id, 'CANCEL'))} testID="confirm-cancel" /></View>
      </Row>
    </View>
  );
}

function SlotPicker({ busy, onPick }: { busy: boolean; onPick(iso: string): void }) {
  const slots = useMemo(() => upcomingSlots().slice(0, 6), []);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {slots.map((sl) => (
        <Pressable key={sl.iso} disabled={busy} onPress={() => onPick(sl.iso)} style={s.slot}><Text style={{ fontWeight: '600', color: c.ink }}>{sl.label}</Text></Pressable>
      ))}
    </View>
  );
}

function money(job: Job) {
  const q = job.latestQuote!;
  return settleApprovedJob({ callout: job.calloutFee, labour: q.labour, materials: q.materials, takeRateBps: 0, method: job.paymentMethod });
}

function QuoteSummary({ job }: { job: Job }) {
  const q = job.latestQuote;
  if (!q) return null;
  const m = money(job);
  return (
    <KV rows={[
      ...q.items.map((it): [string, string] => [`${it.kind === 'labour' ? 'Labour' : 'Material'}: ${it.description}${it.qty > 1 ? ` × ${it.qty}` : ''}`, ghsShort(it.qty * it.unitPrice)]),
      ['Call-out already paid', `− ${ghsShort(m.calloutPaid)}`],
      ['To pay on completion', ghsShort(m.balanceDue), true],
    ]} />
  );
}

function QuoteApproval({ job, busy, act }: { job: Job; busy: boolean; act: Act }) {
  const [declining, setDeclining] = useState(false);
  const q = job.latestQuote!;
  return <>
    <Row>
      <Text style={t.h2}>Quote from {job.artisan?.name ?? 'your artisan'}</Text>
      <Pill tone={q.within_band ? 'good' : 'warn'} text={q.within_band ? 'Within usual price' : 'Above usual price'} />
    </Row>
    {q.version > 1 && <Pill text={`Revised quote (version ${q.version})`} />}
    <QuoteSummary job={job} />
    <Text style={t.sub}>
      Usual labour for {tierLabel(job.service.tier)}: {band(job.service.bandMin, job.service.bandMax)}. Materials are charged at cost; receipts come with the job.
      {!q.within_band ? ' This quote is outside that range. Ask the artisan to explain before approving.' : ''}
    </Text>
    {!declining ? <>
      <Button title="Approve and start work" onPress={() => act(() => Api.approveQuote(job.id, q.version))} busy={busy} testID="approve" />
      <Button title="Decline (pay call-out only)" kind="ghost" onPress={() => setDeclining(true)} testID="decline" />
    </> : <>
      <Text style={t.sub}>The artisan leaves without doing the work, and keeps the {ghsShort(job.calloutFee)} call-out for the trip.</Text>
      <Row>
        <View style={{ flex: 1 }}><Button title="Back" kind="ghost" onPress={() => setDeclining(false)} /></View>
        <View style={{ flex: 1 }}><Button title="Decline quote" kind="danger" busy={busy} onPress={() => act(() => Api.event(job.id, 'DECLINE_QUOTE'))} testID="confirm-decline" /></View>
      </Row>
    </>}
  </>;
}

function Completion({ job, busy, act }: { job: Job; busy: boolean; act: Act }) {
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const m = money(job);
  const how = { momo: 'Mobile Money', card: 'card', cash: 'cash to the artisan' }[job.paymentMethod];
  return <>
    <Pill tone="good" text="Work completed" />
    <Text style={t.h2}>Check the work, then pay</Text>
    <QuoteSummary job={job} />
    {!disputing ? <>
      <Button title={`Confirm and pay ${ghsShort(m.balanceDue)} by ${how}`} onPress={() => act(() => Api.event(job.id, 'CONFIRM'))} busy={busy} testID="confirm-pay" />
      <Text style={t.sub}>If you do nothing, the job is confirmed automatically after 24 hours.</Text>
      <Button title="Report a problem" kind="ghost" onPress={() => setDisputing(true)} testID="dispute" />
    </> : <>
      <Field label="What's wrong with the work?" value={reason} onChangeText={setReason} multiline maxLength={500} />
      <Row>
        <View style={{ flex: 1 }}><Button title="Back" kind="ghost" onPress={() => setDisputing(false)} /></View>
        <View style={{ flex: 1 }}><Button title="Send to support" kind="danger" busy={busy} disabled={reason.trim().length < 5}
          onPress={() => act(() => Api.event(job.id, 'DISPUTE', { reason: reason.trim() }))} /></View>
      </Row>
    </>}
  </>;
}

function Rating({ job, busy, act, reload }: { job: Job; busy: boolean; act: Act; reload: () => Promise<void> }) {
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [mine, setMine] = useState<null | { stars: number }>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    // Our own rating is always visible to us, so it tells us whether we've rated yet.
    fetchRatings(job.id).then((rs) => { setMine(rs.find((r) => r.direction === 'client_to_artisan') ?? null); setChecked(true); }).catch(() => setChecked(true));
  }, [job.id, job.state]);

  if (!checked) return <ActivityIndicator color={c.accent} />;
  if (mine) return <>
    <Pill tone="good" text="Paid · 14-day workmanship guarantee" />
    <Text style={t.h2}>Thanks for rating</Text>
    <Text style={t.sub}>You gave {mine.stars} ★. Ratings stay hidden from both sides until you have both rated, or 72 hours pass.</Text>
    <Button title="Back to home" kind="ghost" onPress={() => router.replace('/')} testID="home" />
  </>;

  const toggle = (tag: string) => setTags((ts) => (ts.includes(tag) ? ts.filter((x) => x !== tag) : [...ts, tag]));
  return <>
    <Pill tone="good" text="Paid · 14-day workmanship guarantee" />
    <Text style={[t.h2, { textAlign: 'center' }]}>How was {job.artisan?.name ?? 'your artisan'}?</Text>
    <View style={s.stars} accessibilityRole="adjustable" accessibilityLabel={`Rating, ${stars} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Pressable key={i} onPress={() => setStars(i)} hitSlop={6} accessibilityLabel={`${i} star${i > 1 ? 's' : ''}`} testID={`star-${i}`}>
          <Text style={[s.star, i <= stars && { color: c.accent }]}>★</Text>
        </Pressable>
      ))}
    </View>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
      {CLIENT_TAGS.map((tag) => (
        <Pressable key={tag} onPress={() => toggle(tag)} style={[s.tag, tags.includes(tag) && s.tagOn]} testID={`tag-${tag}`}>
          <Text style={[{ color: c.ink, fontWeight: '600' }, tags.includes(tag) && { color: c.surface }]}>{TAG_LABEL[tag]}</Text>
        </Pressable>
      ))}
    </View>
    <Field label="Anything else? (optional)" value={comment} onChangeText={setComment} multiline maxLength={500} />
    <Button title="Submit rating" disabled={stars === 0} busy={busy} testID="submit-rating"
      onPress={() => act(async () => { await Api.rate(job.id, stars, tags, comment.trim() || undefined); await reload(); setMine({ stars }); })} />
    <Text style={t.sub}>The artisan rates you too. Neither of you sees the other's rating until both are in.</Text>
  </>;
}

const fetchRatings = (id: string) => Api.ratings(id);

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: c.blue, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: c.surface, fontWeight: '800' },
  name: { fontWeight: '700', fontSize: 16, color: c.ink },
  code: { fontSize: 32, fontWeight: '800', letterSpacing: 8, textAlign: 'center', backgroundColor: c.bg, borderRadius: radius.md, paddingVertical: 10, color: c.ink, fontVariant: ['tabular-nums'] },
  slot: { borderWidth: 1.5, borderColor: c.line, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 8 },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  star: { fontSize: 36, color: c.line },
  tag: { borderWidth: 1, borderColor: c.line, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  tagOn: { backgroundColor: c.ink, borderColor: c.ink },
});
