import { Text, View } from 'react-native';

export default function StepsScreen() {
  return (
    <View style={{
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    }}>
      <Text style={{ fontSize: 26, fontWeight: 'bold' }}>
        Step Counter
      </Text>
      <Text>Your daily activity will appear here.</Text>
    </View>
  );
}