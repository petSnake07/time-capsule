import { StyleSheet, View } from 'react-native';

export default function VlogPill({ yellow = false }: { yellow?: boolean }) {
  return <View style={styles.pill} accessible={false}><View style={[styles.right, yellow && styles.yellow]} /></View>;
}
const styles = StyleSheet.create({
  pill: { width: 56, height: 25, flexShrink: 0, borderRadius: 12.5, backgroundColor: '#EC5A62', overflow: 'hidden' },
  right: { position: 'absolute', left: '50%', right: 1.5, top: 1.5, bottom: 1.5, borderTopRightRadius: 11, borderBottomRightRadius: 11, backgroundColor: '#FFFFFF' },
  yellow: { backgroundColor: '#F4CE5C' },
});
