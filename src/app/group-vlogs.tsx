import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import GroupDetails from '@/components/GroupDetails';
import ProfileAvatar from '@/components/ProfileAvatar';
import VlogPlayback from '@/components/VlogPlayback';
import { useFocusedClock } from '@/hooks/use-focused-clock';
import { DemoApiError, getGroupFeed } from '@/services/demo-api';
import { ensureDemoProfile } from '@/storage/demo-profile';
import type { GroupFeed } from '@/types/demo';
import { dayLabel, dayStart, groupDayHours, hourStart, moveDay, moveHour, vlogGesture } from '@/utils/vlog-timeline';

export default function GroupVlogsScreen() {
  const { groupId, capturedAt } = useLocalSearchParams<{ groupId?: string; capturedAt?: string }>();
  const focused = useIsFocused();
  const now = useFocusedClock();
  const [viewerId, setViewerId] = useState<string>();
  const [feed, setFeed] = useState<GroupFeed | null>(null);
  const [error, setError] = useState('');
  const [details, setDetails] = useState(false);
  const [frameWidth, setFrameWidth] = useState(0);
  const [selection, setSelection] = useState<{ day: number | null; hour: number | null }>({ day: null, hour: null });
  const [toast, setToast] = useState('');

  useFocusEffect(useCallback(() => {
    let active = true;
    let pending = false;
    let initial = true;
    async function load() {
      if (!groupId || pending || AppState.currentState === 'background') return;
      pending = true;
      try {
        const profile = await ensureDemoProfile();
        const result = await getGroupFeed(groupId);
        if (!active) return;
        setViewerId(profile.id); setFeed(result); setError('');
        if (initial) {
          const requested = capturedAt ? Date.parse(capturedAt) : NaN;
          const current = Date.now();
          setSelection(Number.isFinite(requested) && requested <= current ? {
            day: dayStart(requested) === dayStart(current) ? null : dayStart(requested),
            hour: hourStart(requested) === hourStart(current) ? null : hourStart(requested),
          } : { day: null, hour: null });
          initial = false;
        }
      } catch (reason) {
        if (!active) return;
        if (reason instanceof DemoApiError && (reason.status === 404 || reason.status === 401)) { router.dismissTo('/home'); return; }
        setError(reason instanceof Error ? reason.message : 'Unable to load this group.');
      } finally { pending = false; }
    }
    void load();
    const timer = setInterval(() => { void load(); }, 5000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => { active = false; clearInterval(timer); subscription.remove(); };
  }, [groupId, capturedAt]));

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 1200);
    return () => clearTimeout(timer);
  }, [toast]);

  const selectedDay = Math.min(selection.day ?? dayStart(now), dayStart(now));
  const hours = useMemo(() => groupDayHours(feed?.posts ?? [], feed?.group.members.map(member => member.id) ?? [], selectedDay, now), [feed, selectedDay, now]);
  const requestedIndex = hours.findIndex(slot => slot.hour === selection.hour);
  const index = requestedIndex < 0 ? hours.length - 1 : requestedIndex;
  const slot = hours[index];
  const changeDay = useCallback((direction: -1 | 1) => {
    const current = Date.now();
    const next = moveDay(selectedDay, direction, current);
    if (next === selectedDay) return;
    setSelection({ day: next === dayStart(current) ? null : next, hour: null });
    setToast(dayLabel(next, current));
  }, [selectedDay]);
  const changeHour = useCallback((direction: -1 | 1) => {
    const next = moveHour(index, direction, hours.length);
    if (next === index) return;
    setSelection({ day: selectedDay === dayStart(now) ? null : selectedDay, hour: hours[next].hour === hourStart(now) ? null : hours[next].hour });
  }, [hours, index, now, selectedDay]);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => !details && Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderRelease: (_, gesture) => {
      const action = vlogGesture(gesture.dx, gesture.dy, 0, 0);
      if (action?.kind === 'day') changeDay(action.direction);
    },
    onPanResponderTerminationRequest: () => true,
  }), [changeDay, details]);
  const clock = (value: string | number) => new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').toLowerCase();

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable style={styles.headerButton} onPress={() => router.dismissTo('/home')} accessibilityRole="button" accessibilityLabel="Return Home"><Ionicons name="arrow-back" size={27} color="#262D42" /></Pressable>
        <Pressable disabled={!feed} style={styles.groupTitle} onPress={() => setDetails(true)} accessibilityRole="button" accessibilityLabel="Open group details">
          <Text style={styles.title} numberOfLines={1}>{feed?.group.name ?? 'Group'}</Text>
          <Ionicons name="chevron-forward" size={18} color="#858B9B" accessible={false} />
        </Pressable>
        <View style={styles.headerButton} />
      </View>
      {!!toast && <View pointerEvents="none" style={styles.toast}><Text style={styles.toastText}>{toast}</Text></View>}
      {!!error && <Text style={styles.error}>{error}</Text>}
      {!feed ? <View style={styles.loading}>{!error && <ActivityIndicator color="#465FA5" />}</View> : (
        <View style={styles.stage} {...pan.panHandlers}>
          <ScrollView contentContainerStyle={styles.content}>
            <View style={styles.dots} accessibilityLabel={`Hour ${index + 1} of ${hours.length}${slot.complete ? ', all members posted' : ''}`}>
              {hours.map((hour, dotIndex) => <View key={hour.hour} style={[styles.dot, hour.complete && styles.completeDot, dotIndex === index && styles.activeDot, dotIndex === index && !hour.complete && styles.selectedDot]} />)}
            </View>
            {feed.group.members.map(member => {
              const post = slot.posts[member.id];
              return <View key={member.id} style={styles.card}>
                <View style={styles.profileRow}><ProfileAvatar uri={member.photoUri} size={42} /><Text style={styles.name} numberOfLines={1}>{member.name}</Text>
                </View>
                <Pressable style={[styles.frame, !post && styles.empty]} onPress={event => {
                  const action = vlogGesture(0, 0, event.nativeEvent.locationX, frameWidth);
                  if (action) changeHour(action.direction);
                }} onLayout={event => setFrameWidth(event.nativeEvent.layout.width)} accessibilityRole="button" accessibilityLabel={`${member.name}, ${clock(slot.hour)}${post ? '' : ', no vlog'}, tap left or right for hours`}>
                  {post && focused && !details && <VlogPlayback key={post.id} uri={post.uri} />}
                  <View pointerEvents="none" style={styles.annotations}>
                    {(post || Object.keys(slot.posts).length > 0 || slot.hour === hourStart(now)) && <Text style={post ? styles.clock : styles.blankClock}>{clock(post?.capturedAt ?? slot.hour)}</Text>}
                    {!!post?.caption && <Text style={styles.caption}>{post.caption}</Text>}
                  </View>
                </Pressable>
              </View>;
            })}
          </ScrollView>
        </View>
      )}
      <View style={styles.footer}><Pressable disabled={!feed} style={styles.camera} onPress={() => router.push({ pathname: '/vlog', params: { groupId } })} accessibilityRole="button" accessibilityLabel="Record a group vlog"><Ionicons name="camera-outline" size={30} color="#FFFFFF" /></Pressable></View>
      {details && feed && <GroupDetails group={feed.group} userId={viewerId} onClose={() => setDetails(false)} onChanged={group => setFeed(current => current ? { ...current, group } : current)} onExited={() => router.dismissTo('/home')} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F6F2' }, header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 56 }, headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, groupTitle: { flex: 1, padding: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, title: { flexShrink: 1, textAlign: 'center', fontSize: 19, fontWeight: '600', color: '#262D42' },
  loading: { flex: 1, justifyContent: 'center' }, error: { color: '#B5414E', padding: 14, textAlign: 'center' }, stage: { flex: 1 }, content: { padding: 18, gap: 16, paddingBottom: 24 },
  dots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 6, minHeight: 15, marginBottom: 2 }, dot: { height: 7, width: 7, borderRadius: 4, backgroundColor: '#C6CAD5' }, completeDot: { backgroundColor: '#E5B832' }, selectedDot: { backgroundColor: '#465FA5' }, activeDot: { transform: [{ scale: 1.4 }], borderWidth: 1, borderColor: '#262D42' },
  card: { borderRadius: 22, backgroundColor: '#FFFFFF', paddingBottom: 12, overflow: 'hidden' }, profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }, name: { flex: 1, color: '#262D42', fontSize: 16, fontWeight: '600' },
  frame: { aspectRatio: 16 / 9, marginHorizontal: 12, borderRadius: 14, overflow: 'hidden', backgroundColor: '#151825' }, empty: { backgroundColor: '#CDD0D8' }, annotations: { position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', gap: 7 }, clock: { fontSize: 19, color: '#FFFFFF', fontWeight: '600', textShadowColor: '#000000', textShadowRadius: 7 }, blankClock: { fontSize: 24, color: 'rgba(38,45,66,0.28)' }, caption: { color: '#FFFFFF', fontSize: 14, textAlign: 'center', paddingHorizontal: 16, textShadowColor: '#000000', textShadowRadius: 7 },
  footer: { paddingHorizontal: 20, paddingVertical: 12, alignItems: 'flex-end' }, camera: { width: 62, height: 62, borderRadius: 24, backgroundColor: '#465FA5', alignItems: 'center', justifyContent: 'center' }, toast: { position: 'absolute', alignSelf: 'center', top: 110, zIndex: 10, backgroundColor: '#262D42', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 22 }, toastText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
});
