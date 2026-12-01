import { useVideoPlayer, VideoView } from 'expo-video';
import { StyleSheet } from 'react-native';

export default function VlogPlayback({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, instance => {
    instance.loop = true;
    instance.play();
  });
  return <VideoView pointerEvents="none" player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />;
}
