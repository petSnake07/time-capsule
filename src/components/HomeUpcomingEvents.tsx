import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusedClock } from '@/hooks/use-focused-clock';
import { loadCalendarEvents } from '@/storage/calendar';
import type { CalendarEvent } from '@/types/calendar';
import { calendarEventRange, upcomingCalendarEvents } from '@/utils/calendar';

const DAY_IN_MS = 24 * 60 * 60 * 1000;

export default function HomeUpcomingEvents() {
  const now = useFocusedClock();
  const { width } = useWindowDimensions();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const loadController = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    const controller = loadController.current;
    if (!controller || controller.signal.aborted) return;
    setLoading(true);
    try {
      const saved = await loadCalendarEvents();
      if (!controller.signal.aborted) { setEvents(saved); setLoadError(false); }
    } catch (error) {
      console.warn('Unable to load upcoming calendar events', error);
      if (!controller.signal.aborted) setLoadError(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    loadController.current = controller;
    void load();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void load();
    });
    return () => { controller.abort(); subscription.remove(); };
  }, [load]));

  const upcoming = upcomingCalendarEvents(events, now, now + DAY_IN_MS);

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Coming Up</Text>
      {loading ? (
        <View style={styles.status}><ActivityIndicator color="#465FA5" accessibilityLabel="Loading upcoming events" /></View>
      ) : loadError ? (
        <View style={styles.status}>
          <Text style={styles.statusText}>Your calendar could not be loaded.</Text>
          <Pressable style={styles.retry} onPress={() => { void load(); }} accessibilityRole="button">
            <Text style={styles.link}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          horizontal
          data={upcoming}
          keyExtractor={event => event.id}
          showsHorizontalScrollIndicator
          contentContainerStyle={styles.list}
          ListEmptyComponent={(
            <Pressable style={styles.status} onPress={() => router.push('/calendar')} accessibilityRole="button" accessibilityLabel="No events in the next 24 hours. Open Calendar">
              <Text style={styles.statusText}>No events in the next 24 hours.</Text>
              <Text style={styles.link}>Open Calendar</Text>
            </Pressable>
          )}
          renderItem={({ item }) => (
            <Pressable
              style={[styles.card, { width: Math.min(width - 56, 340), borderLeftColor: item.color }]}
              onPress={() => router.push('/calendar')}
              accessibilityRole="button"
              accessibilityLabel={`Open Calendar for ${item.title}, ${calendarEventRange(item)}`}
            >
              {item.isSample && <Text style={styles.sample}>SAMPLE EVENT</Text>}
              <View style={styles.titleRow}>
                <Ionicons name="calendar-outline" size={22} color="#465FA5" />
                <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
              </View>
              <Text style={styles.date}>{calendarEventRange(item)}</Text>
              {!!item.location && <Text style={styles.location} numberOfLines={1}>{item.location}</Text>}
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 16 },
  heading: { fontSize: 21, fontWeight: 'bold', color: '#262D42', marginBottom: 15 },
  list: { gap: 12, paddingBottom: 8, flexGrow: 1 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, borderLeftWidth: 5, gap: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { flex: 1, fontSize: 18, fontWeight: 'bold', color: '#262D42' },
  date: { fontSize: 14, lineHeight: 20, color: '#777D8C' },
  location: { fontSize: 12, color: '#777D8C' },
  sample: { fontSize: 11, color: '#9296A3', letterSpacing: 1 },
  status: { flex: 1, minHeight: 100, backgroundColor: '#FFFFFF', borderRadius: 18, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 8 },
  statusText: { fontSize: 14, color: '#777D8C' },
  retry: { minHeight: 44, minWidth: 70, alignItems: 'center', justifyContent: 'center' },
  link: { color: '#465FA5', fontSize: 14, fontWeight: '600' },
});
