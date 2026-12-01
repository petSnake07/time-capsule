import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

export default function RootLayout() {
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      process.env.NODE_ENV !== 'production' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    const baseUrl = process.env.EXPO_BASE_URL ?? '';
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register(`${baseUrl}/service-worker.js`).catch(error => {
        console.warn('TimeCapsule service worker registration failed', error);
      });
    }, { once: true });
  }, []);

  return (
    <Stack>
      <Stack.Screen
        name="index"
        options={{ headerShown: false }}
      />

      <Stack.Screen
        name="home"
        options={{ headerShown: false }}
      />

      <Stack.Screen
        name="photos"
        options={{ title: 'Photo Library' }}
      />

      <Stack.Screen
        name="vlog"
        options={{ headerShown: false }}
      />

      <Stack.Screen
        name="calendar"
        options={{ title: 'Calendar' }}
      />

      <Stack.Screen
        name="steps"
        options={{ title: 'Step Counter' }}
      />

      <Stack.Screen
        name="profile"
        options={{ title: 'Profile' }}
      />

      <Stack.Screen
        name="vlog-review"
        options={{ headerShown: false }}
      />

      <Stack.Screen
        name="my-vlogs"
        options={{ headerShown: false, gestureEnabled: false }}
      />

      <Stack.Screen name="group-vlogs" options={{ headerShown: false, gestureEnabled: false }} />

    </Stack>
  );
}
