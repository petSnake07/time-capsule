
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

export default function PhotosScreen() {

  // Receive the moment sent from Home
  const { moment } = useLocalSearchParams<{
    moment?: string;
  }>();

  return (
    <View style={styles.container}>

      <Text style={styles.title}>
        Photo Library
      </Text>

      <Text style={styles.subtitle}>
        Your moment:
      </Text>

      <Text style={styles.momentText}>
        {moment || 'No moment entered yet'}
      </Text>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    padding: 20,
  },
  title: {
    fontSize: 30,
    fontWeight: 'bold',
    color: '#333333',
  },
  subtitle: {
    fontSize: 16,
    marginTop: 15,
    color: '#777777',
  },
  momentText: {
    fontSize: 22,
    marginTop: 10,
    fontWeight: 'bold',
    color: '#465FA5',
  },
});
