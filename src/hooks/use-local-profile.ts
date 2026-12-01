import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { readDemoProfile } from '@/storage/demo-profile';

export function useLocalProfile() {
  const [profile, setProfile] = useState<{ id?: string; name: string; photoUri: string | null }>({ name: 'Your Name', photoUri: null });
  useFocusEffect(useCallback(() => {
    let active = true;
    async function load() {
      try {
        const data = await readDemoProfile();
        if (active) setProfile({
          id: typeof data?.id === 'string' ? data.id : undefined,
          name: typeof data?.name === 'string' && data.name.trim() ? data.name : 'Your Name',
          photoUri: typeof data?.photoUri === 'string' ? data.photoUri : null,
        });
      } catch (error) {
        console.warn('Unable to load local profile', error);
      }
    }
    void load();
    return () => { active = false; };
  }, []));
  return profile;
}
