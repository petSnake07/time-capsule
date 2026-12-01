import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Alert, Animated, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import ProfileAvatar from '@/components/ProfileAvatar';
import { useFocusedClock } from '@/hooks/use-focused-clock';
import { useLocalProfile } from '@/hooks/use-local-profile';
import { deletePersonalVlog, loadSavedVlogs, updateVlogCaption } from '@/storage/vlogs';
import type { SavedVlog } from '@/types/vlog';
import { dayHours, dayLabel, dayStart, hourStart, moveDay, moveHour, vlogGesture } from '@/utils/vlog-timeline';

function VlogVideo({ uri }: { uri: string }) {
  // Mounted only while focused. Expo releases the player on unmount;
  // a focus cleanup must not call pause() after that native release.
  const player = useVideoPlayer(uri, instance => {
    instance.loop = true;
    instance.play();
  });
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} />;
}

export default function MyVlogsScreen() {
  const isFocused = useIsFocused();
  const { capturedAt } = useLocalSearchParams<{ capturedAt?: string }>();
  const profile = useLocalProfile();
  const now = useFocusedClock();
  const [posts, setPosts] = useState<SavedVlog[]>([]);
  const [editor, setEditor] = useState<{ id: string; caption: string } | null>(null);
  const [mutating, setMutating] = useState(false);
  const mutationRef = useRef(false);
  // null follows the current day/hour as the clock advances.
  const [selection, setSelection] = useState<{ day: number | null; hour: number | null }>({ day: null, hour: null });
  const [stageWidth, setStageWidth] = useState(0);
  const [toastLabel, setToastLabel] = useState('');
  const [toastOpacity] = useState(() => new Animated.Value(0));
  const [toastAnimation] = useState(() => Animated.sequence([
    Animated.timing(toastOpacity, { toValue: 1, duration: 120, useNativeDriver: true }),
    Animated.delay(950),
    Animated.timing(toastOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
  ]));

  useFocusEffect(useCallback(() => {
    let active = true;
    async function load() {
      try {
        const saved = await loadSavedVlogs();
        if (!active) return;
        const current = Date.now();
        const requested = capturedAt ? Date.parse(capturedAt) : NaN;
        setPosts(saved);
        setSelection(Number.isFinite(requested) && requested <= current ? {
          day: dayStart(requested) === dayStart(current) ? null : dayStart(requested),
          hour: hourStart(requested) === hourStart(current) ? null : hourStart(requested),
        } : { day: null, hour: null });
      } catch (error) {
        console.warn('Unable to load personal vlogs', error);
        if (active) Alert.alert('Unable to load vlogs', 'Your saved clips could not be loaded.', [
          { text: 'Cancel', style: 'cancel' }, { text: 'Retry', onPress: () => { void load(); } },
        ]);
      }
    }
    void load();
    return () => { active = false; };
  }, [capturedAt]));

  useFocusEffect(useCallback(() => () => {
    toastAnimation.stop();
    toastOpacity.setValue(0);
  }, [toastAnimation, toastOpacity]));

  const selectedDay = Math.min(selection.day ?? dayStart(now), dayStart(now));
  const hours = useMemo(() => dayHours(posts, selectedDay, now), [posts, selectedDay, now]);
  const requestedIndex = hours.findIndex(slot => slot.hour === selection.hour);
  const index = requestedIndex >= 0 ? requestedIndex : hours.length - 1;
  const slot = hours[index];
  const post = slot.post;
  const isCurrentBlank = !post && slot.hour === hourStart(now);

  async function changeSavedVlog(action: () => Promise<SavedVlog[]>): Promise<boolean> {
    if (mutationRef.current) return false;
    mutationRef.current = true;
    setMutating(true);
    try {
      setPosts(await action());
      return true;
    } catch (error) {
      console.warn('Unable to update personal vlog', error);
      Alert.alert('Unable to update vlog', 'Your changes could not be saved. Please try again.');
      return false;
    } finally {
      mutationRef.current = false;
      setMutating(false);
    }
  }

  async function saveCaption() {
    if (!editor) return;
    if (await changeSavedVlog(() => updateVlogCaption(editor.id, editor.caption))) setEditor(null);
  }

  function confirmDelete() {
    if (!post || mutating) return;
    const id = post.id;
    Alert.alert('Delete vlog?', 'This clip and its caption will be deleted from your personal vlog and any groups it was shared with.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void changeSavedVlog(() => deletePersonalVlog(id)); } },
    ]);
  }

  const changeHour = useCallback((direction: -1 | 1) => {
    const next = moveHour(index, direction, hours.length);
    if (next === index) return;
    const current = Date.now();
    setSelection({
      day: selectedDay === dayStart(current) ? null : selectedDay,
      hour: hours[next].hour === hourStart(current) ? null : hours[next].hour,
    });
  }, [hours, index, selectedDay]);

  const changeDay = useCallback((direction: -1 | 1) => {
    const current = Date.now();
    const next = moveDay(selectedDay, direction, current);
    if (next === selectedDay) return;
    setSelection({ day: next === dayStart(current) ? null : next, hour: null });
    setToastLabel(dayLabel(next, current));
    toastAnimation.stop();
    toastAnimation.reset();
    toastOpacity.setValue(0);
    toastAnimation.start();
  }, [selectedDay, toastAnimation, toastOpacity]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: event => !mutating && !editor && event.nativeEvent.touches.length === 1,
    onPanResponderRelease: (event, gesture) => {
      const action = vlogGesture(gesture.dx, gesture.dy, event.nativeEvent.locationX, stageWidth);
      if (action?.kind === 'day') changeDay(action.direction);
      if (action?.kind === 'hour') changeHour(action.direction);
    },
    onPanResponderTerminationRequest: () => true,
  }), [changeDay, changeHour, editor, mutating, stageWidth]);

  const clock = new Date(post?.capturedAt ?? slot.hour).toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const blankClock = clock.replace(/\s/g, '').toLowerCase();

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.topBar}>
        <Pressable disabled={mutating} style={styles.backButton} onPress={() => router.dismissTo('/home')} accessibilityRole="button" accessibilityLabel="Return Home">
          <Ionicons name="arrow-back" size={27} color="#262D42" />
        </Pressable>
        <Animated.View pointerEvents="none" style={[styles.dateToast, { opacity: toastOpacity }]}>
          <Text style={styles.dateToastText}>{toastLabel}</Text>
        </Animated.View>
      </View>

      <View
        {...panResponder.panHandlers}
        pointerEvents="box-only"
        style={styles.stage}
        onLayout={event => setStageWidth(event.nativeEvent.layout.width)}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={`${profile.name}, ${dayLabel(selectedDay, now)}, ${clock}${post ? '' : ', no vlog for this hour'}, page ${index + 1} of ${hours.length}`}
        accessibilityHint="Tap left or right for recorded hours. Swipe right for previous days, or left to return toward today."
        accessibilityActions={[
          { name: 'decrement', label: 'Previous recorded hour' },
          { name: 'increment', label: 'Next recorded hour' },
          { name: 'previousDay', label: 'Previous day' },
          { name: 'nextDay', label: 'Next day' },
        ]}
        onAccessibilityAction={event => {
          switch (event.nativeEvent.actionName) {
            case 'decrement': changeHour(-1); break;
            case 'increment': changeHour(1); break;
            case 'previousDay': changeDay(-1); break;
            case 'nextDay': changeDay(1); break;
          }
        }}
      >
        <View style={styles.counterRow} pointerEvents="none" accessible={false}>
          {hours.map((hour, dotIndex) => (
            <View key={hour.hour} style={[styles.counterDot, dotIndex === index && styles.activeCounterDot]} />
          ))}
        </View>
        <View style={styles.card}>
          <View style={styles.profileRow}>
            <ProfileAvatar uri={profile.photoUri} size={42} />
            <Text style={styles.name} numberOfLines={1}>{profile.name}</Text>
          </View>
          <View style={[styles.videoFrame, !post && styles.emptyFrame, isCurrentBlank && styles.currentEmptyFrame]}>
            {post && isFocused && !editor && <VlogVideo key={post.id + post.uri} uri={post.uri} />}
            {isCurrentBlank && <Text style={styles.blankClock}>{blankClock}</Text>}
            {post && (
              <View pointerEvents="none" style={styles.annotations}>
                <Text style={styles.clock}>{clock}</Text>
                {!!post.caption && <Text style={styles.caption}>{post.caption}</Text>}
              </View>
            )}
          </View>
        </View>
      </View>

      <View style={styles.footer}>
        {post && (
          <View style={styles.savedActions}>
            <Pressable disabled={mutating} style={styles.actionButton} onPress={() => setEditor({ id: post.id, caption: post.caption })} accessibilityRole="button" accessibilityLabel="Edit vlog caption">
              <Ionicons name="create-outline" size={22} color="#465FA5" />
              <Text style={styles.actionText}>Edit caption</Text>
            </Pressable>
            <Pressable disabled={mutating} style={styles.actionButton} onPress={confirmDelete} accessibilityRole="button" accessibilityLabel="Delete this vlog">
              <Ionicons name="trash-outline" size={22} color="#B5414E" />
              <Text style={styles.deleteText}>Delete</Text>
            </Pressable>
          </View>
        )}
        <Pressable disabled={mutating} style={styles.cameraButton} onPress={() => router.push('/vlog')} accessibilityRole="button" accessibilityLabel="Record a 3-second vlog">
          <Ionicons name="camera-outline" size={30} color="#FFFFFF" />
        </Pressable>
      </View>

      <Modal transparent animationType="fade" visible={editor !== null && isFocused} onRequestClose={() => { if (!mutating) setEditor(null); }}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.editorCard} accessibilityViewIsModal>
            <Text style={styles.editorTitle}>Edit caption</Text>
            <TextInput
              autoFocus
              style={styles.captionInput}
              value={editor?.caption ?? ''}
              onChangeText={caption => setEditor(current => current ? { ...current, caption } : null)}
              maxLength={70}
              placeholder="Add a caption..."
              placeholderTextColor="#777D8C"
              accessibilityLabel="Vlog caption"
              editable={!mutating}
              returnKeyType="done"
              onSubmitEditing={() => { void saveCaption(); }}
            />
            <Text style={styles.characterCount}>{editor?.caption.length ?? 0}/70</Text>
            <View style={styles.editorActions}>
              <Pressable disabled={mutating} style={styles.actionButton} onPress={() => setEditor(null)} accessibilityRole="button">
                <Text style={styles.actionText}>Cancel</Text>
              </Pressable>
              <Pressable disabled={mutating} style={styles.actionButton} onPress={() => { void saveCaption(); }} accessibilityRole="button">
                <Text style={styles.actionText}>{mutating ? 'Saving...' : 'Save'}</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F6F2' },
  topBar: { height: 56, marginHorizontal: 14, justifyContent: 'center' },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  dateToast: { position: 'absolute', top: 8, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 22, backgroundColor: '#262D42' },
  dateToastText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  stage: { flex: 1, paddingHorizontal: 18, paddingTop: 22 },
  counterRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 4, minHeight: 12, marginBottom: 14 },
  counterDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#C6CAD5' },
  activeCounterDot: { backgroundColor: '#465FA5', transform: [{ scale: 1.3 }] },
  card: { borderRadius: 22, backgroundColor: '#FFFFFF', paddingBottom: 12, overflow: 'hidden' },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  name: { flex: 1, color: '#262D42', fontSize: 16, fontWeight: '600' },
  videoFrame: { aspectRatio: 16 / 9, marginHorizontal: 12, borderRadius: 14, overflow: 'hidden', backgroundColor: '#151825' },
  emptyFrame: { backgroundColor: '#EFF0F4' },
  currentEmptyFrame: { backgroundColor: '#CDD0D8', alignItems: 'center', justifyContent: 'center' },
  blankClock: { fontSize: 24, color: 'rgba(38,45,66,0.36)', fontWeight: '500' },
  video: { width: '100%', height: '100%' },
  annotations: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
  clock: { color: '#FFFFFF', fontSize: 19, fontWeight: 'bold', textShadowColor: '#000000', textShadowRadius: 7 },
  caption: { color: '#FFFFFF', fontSize: 14, textAlign: 'center', paddingHorizontal: 20, textShadowColor: '#000000', textShadowRadius: 7 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14 },
  savedActions: { flex: 1, alignItems: 'flex-start', gap: 4 },
  actionButton: { minHeight: 44, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  actionText: { fontSize: 14, fontWeight: '600', color: '#465FA5' },
  deleteText: { fontSize: 14, color: '#B5414E' },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(21,24,37,0.4)' },
  editorCard: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: 20, borderRadius: 20, backgroundColor: '#F7F6F2' },
  editorTitle: { fontSize: 18, fontWeight: '600', color: '#262D42', marginBottom: 16 },
  captionInput: { minHeight: 48, borderWidth: 1, borderColor: '#CDD0D8', borderRadius: 10, padding: 12, fontSize: 16, color: '#262D42', backgroundColor: '#FFFFFF' },
  characterCount: { textAlign: 'right', color: '#777D8C', fontSize: 12, marginTop: 6 },
  editorActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 16, marginTop: 10 },
  cameraButton: { marginLeft: 'auto', width: 62, height: 62, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#465FA5' },
});
