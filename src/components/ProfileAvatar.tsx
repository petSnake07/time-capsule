import Ionicons from '@expo/vector-icons/Ionicons';
import { Image, View } from 'react-native';

export default function ProfileAvatar({ uri, size = 44 }: { uri: string | null; size?: number }) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return uri ? (
    <Image source={{ uri }} style={shape} accessibilityLabel="Your profile picture" />
  ) : (
    <View style={[shape, { backgroundColor: '#E9EBF3', alignItems: 'center', justifyContent: 'center' }]}>
      <Ionicons name="person" size={size * 0.52} color="#465FA5" />
    </View>
  );
}
