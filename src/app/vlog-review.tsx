import Ionicons from '@expo/vector-icons/Ionicons';
import { Directory, File, Paths } from 'expo-file-system';
import { router, useLocalSearchParams } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { deleteTemporaryVideo, rotateVideo } from '@/services/rotate-video';
import ProfileAvatar from '@/components/ProfileAvatar';
import { useLocalProfile } from '@/hooks/use-local-profile';
import { savePersonalVlog } from '@/storage/vlogs';
import { useDemoGroups } from '@/hooks/use-demo-groups';

function formatClock(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric', minute: '2-digit', hour12: true,
  }).replace(/\s?(AM|PM)/, (_, ampm: string) => ampm.toLowerCase());
}

// Kept as a component so the player is always created by a React hook.
function RecordedVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, instance => {
    instance.loop = true;
    instance.play();
  });
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} />;
}

export default function VlogReviewScreen() {
  const { uri, capturedAt, groupId } = useLocalSearchParams<{uri?: string; capturedAt?: string; groupId?: string}>();
  const profile = useLocalProfile();
  const { groups, error: groupError, refresh: refreshGroups, loaded: groupsLoaded } = useDemoGroups();
  const [selectedGroups, setSelectedGroups] = useState<string[]>(() => groupId ? [groupId] : []);
  const [clipId] = useState(() => `vlog-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [caption, setCaption] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [processed, setProcessed] = useState<{ source?: string; attempt?: number; uri?: string; error?: string }>({});
  const currentResult = processed.source === uri && processed.attempt === attempt;
  const processedUri = currentResult ? processed.uri : undefined;
  const processingError = currentResult ? processed.error : undefined;
  const availableGroups = selectedGroups.filter(id => groups.some(group => group.id === id));
  const canSave = Boolean(processedUri && capturedAt && !saving && groupsLoaded);

  useEffect(() => {
    if (!uri) return;
    const controller = new AbortController();
    let temporaryUri: string | undefined;
    void rotateVideo(uri, controller.signal).then(result => {
      if (controller.signal.aborted) {
        deleteTemporaryVideo(result);
        return;
      }
      temporaryUri = result;
      setProcessed({ source: uri, attempt, uri: result });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setProcessed({ source: uri, attempt, error: error instanceof Error ? error.message : 'Unable to prepare the video. Please try again.' });
      }
    });
    return () => {
      controller.abort();
      if (temporaryUri) deleteTemporaryVideo(temporaryUri);
    };
  }, [uri, attempt]);

  async function addToVlog() {
    if (!processedUri || !capturedAt || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    let destination: File | undefined;
    try {
      const result = await savePersonalVlog(capturedAt, async () => {
        // The hourly check runs before retaining any new video file.
        const folder = new Directory(Paths.document, 'timecapsule-vlogs');
        folder.create({ idempotent: true, intermediates: true });
        destination = new File(folder, `vlog-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`);
        new File(processedUri).copy(destination);
        return {
          id: clipId,
          author: 'You',
          uri: destination.uri,
          capturedAt,
          caption: caption.trim(),
        };
      }, availableGroups, clipId);
      if (!result.saved) {
        Alert.alert("Vlog taken for this hour, Let's wait a bit~", undefined, [
          { text: 'Close', onPress: () => router.dismissTo('/home') },
        ], { cancelable: false });
        return;
      }
      if (groupId && availableGroups.includes(groupId)) router.dismissTo({ pathname: '/group-vlogs', params: { groupId, capturedAt } });
      else router.dismissTo({ pathname: '/my-vlogs', params: { capturedAt } });
    } catch (error) {
      console.log(error);
      Alert.alert('Unable to add clip', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      // The server retains the saved MP4; this intermediate local copy is disposable.
      if (destination) deleteTemporaryVideo(destination.uri);
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <Pressable disabled={saving} onPress={() => router.replace({ pathname: '/vlog', params: groupId ? { groupId } : {} })} accessibilityLabel="Discard and retake">
            <Ionicons name="close" size={30} color="#262D42" />
          </Pressable>
          <Pressable disabled={!canSave} onPress={() => { void addToVlog(); }} accessibilityLabel="Add clip to your vlogs">
            <Text style={[styles.addText, !canSave && styles.faded]}>{saving ? 'Adding...' : 'Add'}</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* Preview the actual rotated file; text stays horizontal above it. */}
          <View style={styles.landscapeFrame}>
            {processedUri && <RecordedVideo key={processedUri} uri={processedUri} />}
            {!uri && <Text style={styles.errorText}>No clip selected</Text>}
            <View style={styles.clockAndCaption}>
              <Text style={styles.clock}>{capturedAt ? formatClock(capturedAt) : ''}</Text>
              <TextInput
                autoFocus
                style={styles.captionOnVideo}
                placeholder="Add a caption..."
                placeholderTextColor="#E3E3E3"
                value={caption}
                onChangeText={setCaption}
                maxLength={70}
                returnKeyType="done"
                autoCorrect
              />
            </View>
          </View>
          {uri && !processedUri && (
            <View style={styles.processingStatus} accessibilityLiveRegion="polite">
              {processingError ? (
                <>
                  <Text style={styles.processingError}>{processingError}</Text>
                  <Pressable style={styles.retryButton} onPress={() => setAttempt(current => current + 1)} accessibilityRole="button">
                    <Text style={styles.addText}>Retry</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <ActivityIndicator color="#465FA5" />
                  <Text style={styles.note}>Preparing your horizontal video…</Text>
                </>
              )}
            </View>
          )}
          <Text style={styles.sectionTitle}>Send to:</Text>
          <View style={styles.destinationRow}>
            <ProfileAvatar uri={profile.photoUri} size={40} />
            <View style={styles.destinationText}>
              <Text style={styles.destinationTitle}>My vlog</Text>
              <Text style={styles.destinationName}>{profile.name}</Text>
            </View>
            <Ionicons name="checkmark-circle" size={24} color="#465FA5" />
          </View>
          <Text style={styles.note}>Saved to My vlog. Select any groups to share this clip with.</Text>
          {groupsLoaded && selectedGroups.length > availableGroups.length && <Text style={styles.note}>A previously selected group is no longer available. Your clip will be added to My vlog and the remaining selected groups.</Text>}
          {groups.map(group => (
            <Pressable key={group.id} disabled={saving} style={[styles.destinationRow, styles.groupDestination, !selectedGroups.includes(group.id) && styles.unselected]} onPress={() => setSelectedGroups(current => current.includes(group.id) ? current.filter(id => id !== group.id) : [...current, group.id])} accessibilityRole="checkbox" accessibilityState={{ checked: selectedGroups.includes(group.id) }} accessibilityLabel={`Share with ${group.name}`}>
              <Ionicons name="people-outline" size={30} color="#465FA5" />
              <View style={styles.destinationText}><Text style={styles.destinationTitle}>{group.name}</Text><Text style={styles.destinationName}>{group.members.length} members</Text></View>
              <Ionicons name={selectedGroups.includes(group.id) ? 'checkmark-circle' : 'ellipse-outline'} size={24} color="#465FA5" />
            </Pressable>
          ))}
          {!!groupError && <Pressable onPress={refreshGroups} accessibilityRole="button"><Text style={styles.processingError}>{groupError} Tap to retry groups.</Text></Pressable>}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F6F2' },
  flex: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 17, paddingTop: 5, paddingBottom: 5 },
  addText: { color: '#465FA5', fontSize: 17, fontWeight: 'bold' },
  faded: { opacity: 0.5 },
  content: { paddingHorizontal: 18, paddingTop: 4, paddingBottom: 45 },
  landscapeFrame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#151825', borderRadius: 14, overflow: 'hidden', justifyContent: 'center' },
  video: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  errorText: { color: '#FFFFFF', textAlign: 'center' },
  processingStatus: { alignItems: 'center', gap: 8, paddingVertical: 14 },
  processingError: { color: '#A52F3B', textAlign: 'center', lineHeight: 20 },
  retryButton: { paddingHorizontal: 22, paddingVertical: 10, borderRadius: 10, backgroundColor: '#EEF1FA' },
  clockAndCaption: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
  clock: { color: '#FFFFFF', fontSize: 19, fontWeight: 'bold', textShadowColor: '#000000', textShadowRadius: 7 },
  captionOnVideo: { width: '80%', minHeight: 34, color: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.26)', borderBottomWidth: 1, borderBottomColor: '#EDEDED', borderRadius: 5, textAlign: 'center', fontSize: 14, padding: 4 },
  sectionTitle: { fontWeight: 'bold', fontSize: 17, color: '#262D42', marginTop: 17, marginBottom: 10 },
  destinationRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#EEF1FA', borderWidth: 1, borderColor: '#465FA5', padding: 13, borderRadius: 15 },
  destinationText: { flex: 1, gap: 3 },
  groupDestination: { marginTop: 10 },
  unselected: { backgroundColor: '#FFFFFF', borderColor: '#D7DBE5' },
  destinationTitle: { fontSize: 14, fontWeight: '600', color: '#262D42' },
  destinationName: { fontSize: 12, color: '#777D8C' },
  note: { fontSize: 12, color: '#777D8C', marginTop: 6, lineHeight: 18 },
});
