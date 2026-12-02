import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { hasDemoBackend, listGroups } from '@/services/demo-api';
import { ensureDemoProfile } from '@/storage/demo-profile';
import type { DemoGroup } from '@/types/demo';

export function useDemoGroups() {
  const [groups, setGroups] = useState<DemoGroup[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const session = useRef<{ controller: AbortController; loading: boolean; version: number } | null>(null);
  const load = useCallback(async (force = false) => {
    const current = session.current;
    if (!current || current.controller.signal.aborted || (current.loading && !force) || AppState.currentState === 'background') return;
    // GitHub Pages cannot reach the developer's Mac. Keep the static demo usable
    // without showing a backend configuration error on the Home screen.
    if (!hasDemoBackend()) {
      setGroups([]);
      setError('');
      setLoaded(true);
      return;
    }
    const version = ++current.version;
    current.loading = true;
    try {
      await ensureDemoProfile();
      const saved = await listGroups();
      if (!current.controller.signal.aborted && current.version === version) { setGroups(saved); setError(''); setLoaded(true); }
    } catch (reason) {
      if (!current.controller.signal.aborted && current.version === version) setError(reason instanceof Error ? reason.message : 'Unable to load groups.');
    } finally { if (current.version === version) current.loading = false; }
  }, []);
  const refresh = useCallback(() => load(true), [load]);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    session.current = { controller, loading: false, version: 0 };
    void load();
    const timer = setInterval(() => { void load(); }, 10_000);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void load(); });
    return () => { controller.abort(); clearInterval(timer); subscription.remove(); };
  }, [load]));
  return { groups, error, refresh, loaded };
}
