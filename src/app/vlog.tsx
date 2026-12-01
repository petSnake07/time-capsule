import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CameraType,
  CameraView,
  useCameraPermissions,
  useMicrophonePermissions,
} from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type ZoomPreset = '0.5' | '1' | '2';
type TimerDelay = 0 | 3 | 5;

function formatClock(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).replace(/\s?(AM|PM)/, (_, ampm: string) => ampm.toLowerCase());
}

function NavItem({
  icon,
  label,
  active = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={active}
      onPress={onPress}
      style={[styles.navItem, active && styles.activeNav]}
    >
      <Ionicons name={icon} size={26} color={active ? '#465FA5' : '#858B9B'} />
    </Pressable>
  );
}

export default function VlogScreen() {
  const { groupId } = useLocalSearchParams<{ groupId?: string }>();
  const cameraRef = useRef<CameraView>(null);
  const requested = useRef(false);
  const recordingRef = useRef(false);
  const fillAnimationRef = useRef<Animated.CompositeAnimation | null>(null);
  const [progress] = useState(() => new Animated.Value(0));
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [clock, setClock] = useState(new Date());
  const [captureTime, setCaptureTime] = useState<Date | null>(null);
  const [zoom, setZoom] = useState<ZoomPreset>('1');
  const [ultraWide, setUltraWide] = useState<string | null>(null);
  const [wide, setWide] = useState<string | null>(null);
  const [torch, setTorch] = useState(false);
  const [delay, setDelay] = useState<TimerDelay>(0);
  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    const clockInterval = setInterval(() => setClock(new Date()), 1000);
    return () => {
      clearInterval(clockInterval);
      fillAnimationRef.current?.stop();
      if (countdownRef.current) clearInterval(countdownRef.current);
    };
  }, []);

  useEffect(() => {
    if (!cameraPermission || !micPermission || requested.current) return;
    requested.current = true;
    async function ask() {
      if (cameraPermission?.status === 'undetermined') await requestCameraPermission();
      if (micPermission?.status === 'undetermined') await requestMicPermission();
    }
    void ask();
  }, [cameraPermission, micPermission, requestCameraPermission, requestMicPermission]);

  async function onCameraReady() {
    setReady(true);
    if (facing !== 'back' || Platform.OS !== 'ios' || !cameraRef.current) return;
    try {
      const lenses = await cameraRef.current.getAvailableLensesAsync();
      setUltraWide(lenses.find(item => /ultra.?wide/i.test(item)) ?? null);
      setWide(lenses.find(item => /wide.?angle/i.test(item) && !/ultra/i.test(item)) ?? null);
    } catch (error) {
      console.log('Unable to detect optional lenses', error);
    }
  }

  const selectedLens = facing === 'back'
    ? zoom === '0.5' ? ultraWide ?? undefined : wide ?? undefined
    : undefined;
  // Expo's 0..1 zoom scale is not an exact 2x multiplier.
  const cameraZoom = zoom === '2' ? 0.12 : 0;
  const busy = recording || countdown !== null;

  async function recordNow() {
    if (!ready || !cameraRef.current || recordingRef.current) return;

    const start = new Date();
    recordingRef.current = true;
    setRecording(true);
    setCaptureTime(start);
    progress.stopAnimation();
    progress.setValue(0);

    try {
      // The native camera creates the file. The visual 3-second fill
      // runs in parallel, and we navigate only after BOTH are finished.
      const recordingPromise = cameraRef.current.recordAsync({ maxDuration: 3 });
      const fillPromise = new Promise<boolean>((resolve) => {
        const animation = Animated.timing(progress, {
          toValue: 1,
          duration: 3000,
          easing: Easing.linear,
          useNativeDriver: false, // Width animations require the JS driver.
        });
        fillAnimationRef.current = animation;
        animation.start(({ finished }) => resolve(finished));
      });

      const [video, fillCompleted] = await Promise.all([recordingPromise, fillPromise]);
      if (!fillCompleted) return;

      if (video?.uri) {
        router.replace({
          pathname: '/vlog-review',
          params: { uri: video.uri, capturedAt: start.toISOString(), ...(groupId ? { groupId } : {}) },
        });
      } else {
        Alert.alert('No recording', 'Please try again.');
      }
    } catch (error) {
      console.log(error);
      Alert.alert('Recording failed', 'Please try again.');
    } finally {
      fillAnimationRef.current?.stop();
      fillAnimationRef.current = null;
      recordingRef.current = false;
      setRecording(false);
    }
  }

  function startCapture() {
    if (!ready || busy) return;
    if (!delay) {
      void recordNow();
      return;
    }
    let remaining = delay;
    setCountdown(remaining);
    countdownRef.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownRef.current) clearInterval(countdownRef.current);
        countdownRef.current = null;
        setCountdown(null);
        void recordNow();
      } else {
        setCountdown(remaining);
      }
    }, 1000);
  }

  function cycleTimer() {
    setDelay(current => current === 0 ? 3 : current === 3 ? 5 : 0);
  }

  function flipCamera() {
    // Expo Camera stops an active recording if facing changes.
    if (busy) return;
    setReady(false);
    setTorch(false);
    setZoom('1');
    setUltraWide(null);
    setWide(null);
    setFacing(current => current === 'back' ? 'front' : 'back');
  }

  async function retryPermissions() {
    if (cameraPermission?.canAskAgain && !cameraPermission.granted) {
      await requestCameraPermission();
    }
    if (micPermission?.canAskAgain && !micPermission.granted) {
      await requestMicPermission();
    }
  }

  const permissionsGranted = cameraPermission?.granted && micPermission?.granted;
  // First 1.5s: red fills the first half. Next 1.5s: yellow fills the other.
  const redWidth = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0%', '100%', '100%'],
  });
  const yellowWidth = progress.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0%', '0%', '100%'],
  });

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <StatusBar style="light" />
      <View style={styles.cameraArea}>
        {!cameraPermission || !micPermission ? (
          <View style={styles.permissionPane}><Text style={styles.permissionText}>Preparing camera...</Text></View>
        ) : !permissionsGranted ? (
          <View style={styles.permissionPane}>
            <Ionicons name="videocam-outline" size={54} color="white" />
            <Text style={styles.permissionText}>Camera and microphone are needed for 3-second vlogs.</Text>
            <Pressable style={styles.permissionButton} onPress={() => { void retryPermissions(); }}>
              <Text style={styles.permissionButtonText}>Allow Camera & Microphone</Text>
            </Pressable>
            <Text style={styles.permissionNote}>If denied previously, enable permissions in iPhone Settings.</Text>
          </View>
        ) : (
          <>
            <CameraView
              key={facing}
              ref={cameraRef}
              style={styles.fill}
              facing={facing}
              mode="video"
              mute={false}
              zoom={cameraZoom}
              selectedLens={selectedLens}
              enableTorch={torch && facing === 'back'}
              videoQuality="720p"
              responsiveOrientationWhenOrientationLocked
              onCameraReady={() => { void onCameraReady(); }}
              onMountError={e => Alert.alert('Camera error', e.message)}
            />

            {/* Rotated clock stays centered. The pill sits above it
                in landscape coordinates (screen-right in portrait).
                These are UI overlays; neither is written to the MP4. */}
            <View pointerEvents="none" style={styles.clockOverlay}>
              <View style={styles.rotatedClockGroup}>
                <Text style={styles.clockText}>
                  {countdown !== null ? String(countdown) : formatClock(captureTime && recording ? captureTime : clock)}
                </Text>
                {recording && (
                  <View style={styles.progressTrack}>
                    <View style={styles.progressHalf}>
                      <Animated.View style={[styles.redProgress, { width: redWidth }]} />
                    </View>
                    <View style={styles.progressHalf}>
                      <Animated.View style={[styles.yellowProgress, { width: yellowWidth }]} />
                    </View>
                  </View>
                )}
              </View>
            </View>

            <View style={styles.cameraControls}>
              <View style={styles.zoomRow}>
                {(['0.5', '1', '2'] as const).map(preset => {
                  const available = preset !== '0.5' || (facing === 'back' && ultraWide !== null);
                  return (
                    <Pressable
                      key={preset}
                      disabled={!available || busy}
                      onPress={() => setZoom(preset)}
                      style={[styles.zoomButton, zoom === preset && styles.zoomSelected]}
                    >
                      <Text style={[styles.zoomText, zoom === preset && styles.zoomSelectedText, !available && styles.zoomUnavailable]}>
                        {preset}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={styles.captureRow}>
                <Pressable
                  style={styles.toolButton}
                  disabled={busy || facing === 'front'}
                  onPress={() => setTorch(current => !current)}
                  accessibilityLabel="Toggle torch"
                >
                  <Ionicons name={torch ? 'flash' : 'flash-off-outline'} size={27} color={torch ? '#FFD570' : 'white'} />
                </Pressable>
                <Pressable style={styles.toolButton} disabled={busy} onPress={cycleTimer} accessibilityLabel="Set timer">
                  <Ionicons name="timer-outline" size={27} color="white" />
                  {delay !== 0 && <Text style={styles.timerText}>{delay}s</Text>}
                </Pressable>
                <Pressable
                  style={[styles.shutter, (!ready || busy) && styles.disabled]}
                  disabled={!ready || busy}
                  onPress={startCapture}
                  accessibilityLabel="Record 3-second vlog"
                >
                  <View style={styles.pillMark}><View style={styles.pillRed} /><View style={styles.pillWhite} /></View>
                </Pressable>
                <Pressable
                  style={styles.flipButton}
                  disabled={busy}
                  onPress={flipCamera}
                  accessibilityLabel="Switch camera"
                >
                  <Ionicons name="camera-reverse-outline" size={31} color={busy ? '#777777' : 'white'} />
                </Pressable>
              </View>
            </View>
          </>
        )}
      </View>

      <View style={styles.bottomNav}>
        <NavItem icon="home-outline" label="Home" onPress={() => router.dismissTo('/home')} />
        <NavItem icon="images-outline" label="Photos" onPress={() => router.push('/photos')} />
        <NavItem icon="camera" label="Vlog" active />
        <NavItem icon="calendar-outline" label="Calendar" onPress={() => router.push('/calendar')} />
        <NavItem icon="person-circle-outline" label="Profile" onPress={() => router.push('/profile')} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  cameraArea: { flex: 1, backgroundColor: '#181C26', overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  permissionPane: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 25 },
  permissionText: { color: '#FFFFFF', fontSize: 19, textAlign: 'center' },
  permissionNote: { color: '#BCC3D1', textAlign: 'center', fontSize: 12 },
  permissionButton: { backgroundColor: '#465FA5', borderRadius: 15, padding: 15 },
  permissionButtonText: { color: '#FFFFFF', fontWeight: 'bold' },
  clockOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  rotatedClockGroup: { width: 160, height: 52, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '90deg' }] },
  clockText: { fontSize: 24, fontWeight: 'bold', color: '#FFFFFF', textShadowColor: '#000000', textShadowRadius: 9 },
  // Above clock before rotation means screen-right after 90-degree rotation.
  progressTrack: { position: 'absolute', top: -30, width: 114, height: 23, borderRadius: 12, backgroundColor: 'rgba(20,20,20,0.65)', flexDirection: 'row', overflow: 'hidden', borderWidth: 1.5, borderColor: '#FFFFFF' },
  progressHalf: { width: '50%', height: '100%' },
  redProgress: { height: '100%', backgroundColor: '#E74E5B' },
  yellowProgress: { height: '100%', backgroundColor: '#FFD661' },
  cameraControls: { position: 'absolute', bottom: 22, left: 0, right: 0 },
  zoomRow: { flexDirection: 'row', justifyContent: 'center', gap: 13, marginBottom: 22 },
  zoomButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' },
  zoomSelected: { backgroundColor: '#FFFFFF' },
  zoomText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },
  zoomSelectedText: { color: '#262D42' },
  zoomUnavailable: { color: '#8C8C8C' },
  captureRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 8 },
  toolButton: { width: 38, height: 56, alignItems: 'center', justifyContent: 'center' },
  timerText: { color: '#FFFFFF', fontSize: 10 },
  shutter: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, borderColor: '#FFFFFF', backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.5 },
  pillMark: { width: 46, height: 24, borderRadius: 12, flexDirection: 'row', overflow: 'hidden', borderWidth: 2, borderColor: '#FFFFFF', transform: [{ rotate: '-35deg' }] },
  pillRed: { backgroundColor: '#DC4A55', width: '50%' },
  pillWhite: { backgroundColor: '#FFFFFF', flex: 1 },
  flipButton: { width: 44, height: 56, alignItems: 'center', justifyContent: 'center' },
  bottomNav: { height: 68, backgroundColor: '#FFFFFF', borderTopWidth: 2, borderTopColor: '#D8DBE2', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  navItem: { width: 48, height: 48, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  activeNav: { backgroundColor: '#E9EBF3' },
});
