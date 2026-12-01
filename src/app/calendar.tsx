import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import CalendarEventEditor from '@/components/CalendarEventEditor';
import MonthCalendar from '@/components/MonthCalendar';
import { useFocusedClock } from '@/hooks/use-focused-clock';
import { addCalendarEvent, deleteCalendarEvent, loadCalendarEvents, updateCalendarEvent } from '@/storage/calendar';
import type { CalendarEvent } from '@/types/calendar';
import { calendarDay, calendarEventRange, calendarMonth, upcomingCalendarEvents } from '@/utils/calendar';

export default function CalendarScreen() {
  const now = useFocusedClock();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [month, setMonth] = useState(() => calendarMonth(Date.now()));
  const [selectedDay, setSelectedDay] = useState(() => calendarDay(Date.now()));
  const [editing, setEditing] = useState<CalendarEvent | 'new' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const deletingRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const saved = await loadCalendarEvents();
      if (!signal?.aborted) { setEvents(saved); setLoadError(false); }
    } catch (error) {
      console.warn('Unable to load calendar', error);
      if (!signal?.aborted) setLoadError(true);
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);

  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]));

  const upcoming = useMemo(() => upcomingCalendarEvents(events, now), [events, now]);

  function selectDay(day: number) {
    setSelectedDay(day);
    setMonth(calendarMonth(day));
  }

  function showEvent(event: CalendarEvent) {
    if (deleting) return;
    Alert.alert(event.title, `${calendarEventRange(event)}${event.location ? `\n${event.location}` : ''}${event.note ? `\n\nNote\n${event.note}` : ''}`, [
      { text: 'Edit', onPress: () => setEditing(event) },
      { text: 'Delete', style: 'destructive', onPress: () => confirmDelete(event) },
      { text: 'OK', style: 'cancel' },
    ]);
  }

  function confirmDelete(event: CalendarEvent) {
    Alert.alert('Delete event?', `Delete “${event.title}” from your calendar?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void removeEvent(event.id); } },
    ]);
  }

  async function removeEvent(id: string) {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleting(true);
    try { setEvents(await deleteCalendarEvent(id)); }
    catch (error) {
      console.warn('Unable to delete calendar event', error);
      Alert.alert('Unable to delete event', 'Your event has been kept. Please try again.');
    } finally { deletingRef.current = false; setDeleting(false); }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.sectionTitle}>Upcoming events</Text>
        {loading ? <ActivityIndicator style={styles.status} color="#465FA5" /> : loadError ? (
          <View style={styles.status}>
            <Text style={styles.statusText}>Your calendar could not be loaded.</Text>
            <Pressable style={styles.navButton} onPress={() => { setLoading(true); void load(); }} accessibilityRole="button"><Text style={styles.link}>Retry</Text></Pressable>
          </View>
        ) : (
          <FlatList horizontal data={upcoming} keyExtractor={event => event.id}
            contentContainerStyle={styles.upcomingList} showsHorizontalScrollIndicator
            ListEmptyComponent={<Text style={styles.statusText}>No upcoming events yet.</Text>}
            renderItem={({ item }) => (
              <Pressable style={[styles.eventCard, { borderLeftColor: item.color }]} onPress={() => { selectDay(calendarDay(Date.parse(item.startAt))); showEvent(item); }} accessibilityRole="button" accessibilityLabel={`View ${item.title}, ${calendarEventRange(item)}`}>
                {item.isSample && <Text style={styles.sample}>SAMPLE EVENT</Text>}
                <Text style={styles.eventTitle} numberOfLines={2}>{item.title}</Text>
                <Text style={styles.eventDate}>{calendarEventRange(item)}</Text>
                {!!item.location && <Text style={styles.location}>{item.location}</Text>}
              </Pressable>
            )}
          />
        )}
        <View style={styles.monthHeader}>
          <Text style={styles.monthTitle}>{new Date(month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</Text>
          <View style={styles.monthActions}>
            <Pressable style={styles.navButton} onPress={() => selectDay(calendarMonth(month, -1))} accessibilityRole="button" accessibilityLabel="Previous month"><Ionicons name="chevron-back" size={20} color="#465FA5" /></Pressable>
            <Pressable style={styles.navButton} onPress={() => selectDay(calendarMonth(month, 1))} accessibilityRole="button" accessibilityLabel="Next month"><Ionicons name="chevron-forward" size={20} color="#465FA5" /></Pressable>
          </View>
        </View>
        <MonthCalendar month={month} events={events} today={now} selectedDay={selectedDay} onSelectDay={selectDay} onEventPress={showEvent} />
      </ScrollView>
      <View style={styles.footer}>
        <Pressable disabled={loading || loadError || deleting} style={[styles.addButton, (loading || loadError || deleting) && styles.disabled]} onPress={() => setEditing('new')} accessibilityRole="button" accessibilityLabel="Add a calendar event"><Ionicons name="add" size={30} color="#FFFFFF" /></Pressable>
      </View>
      {editing && <CalendarEventEditor initialDay={selectedDay} initialEvent={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSave={async event => {
        const saved = await (editing === 'new' ? addCalendarEvent(event) : updateCalendarEvent(event));
        setEvents(saved);
        selectDay(calendarDay(Date.parse(event.startAt)));
      }} />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F6F2' }, content: { padding: 16, paddingBottom: 20 },
  sectionTitle: { fontSize: 20, fontWeight: '600', color: '#262D42', marginTop: 8, marginBottom: 14 },
  upcomingList: { gap: 12, paddingBottom: 12, minHeight: 90 },
  eventCard: { width: 265, padding: 18, borderRadius: 18, backgroundColor: '#FFFFFF', borderLeftWidth: 5, gap: 8 },
  eventTitle: { fontSize: 17, fontWeight: '600', color: '#262D42' }, eventDate: { fontSize: 13, lineHeight: 19, color: '#677087' },
  location: { fontSize: 12, color: '#777D8C' }, sample: { fontSize: 10, fontWeight: '600', letterSpacing: 1, color: '#777D8C' },
  status: { paddingVertical: 18, alignItems: 'center', gap: 8 }, statusText: { color: '#777D8C', fontSize: 14, paddingVertical: 12 },
  monthHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, marginBottom: 12, gap: 4 },
  monthTitle: { fontSize: 19, fontWeight: '600', color: '#262D42' }, monthActions: { flexDirection: 'row', alignItems: 'center' },
  navButton: { minWidth: 38, minHeight: 44, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center' },
  link: { fontSize: 13, fontWeight: '600', color: '#465FA5' }, footer: { paddingHorizontal: 20, paddingVertical: 12, alignItems: 'flex-end' },
  addButton: { width: 58, height: 58, borderRadius: 22, backgroundColor: '#465FA5', alignItems: 'center', justifyContent: 'center' }, disabled: { opacity: 0.4 },
});
