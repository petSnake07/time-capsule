import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import EventDateTimeField from '@/components/EventDateTimeField';
import type { CalendarEvent } from '@/types/calendar';
import { calendarDay, EVENT_COLORS, validateCalendarEvent } from '@/utils/calendar';

export default function CalendarEventEditor({ initialDay, initialEvent, onClose, onSave }: {
  initialDay: number;
  initialEvent?: CalendarEvent;
  onClose: () => void;
  onSave: (event: CalendarEvent) => Promise<void>;
}) {
  const [title, setTitle] = useState(initialEvent?.title ?? '');
  const [note, setNote] = useState(initialEvent?.note ?? '');
  const [start, setStart] = useState(() => {
    if (initialEvent) return new Date(initialEvent.startAt);
    const now = Date.now();
    if (calendarDay(initialDay) === calendarDay(now)) return new Date(Math.ceil(now / 1_800_000) * 1_800_000);
    const date = new Date(initialDay);
    date.setHours(9, 0, 0, 0);
    return date;
  });
  const [end, setEnd] = useState(() => initialEvent ? new Date(initialEvent.endAt) : new Date(start.getTime() + 3_600_000));
  const [color, setColor] = useState<string>(initialEvent?.color ?? EVENT_COLORS[0].hex);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function save() {
    if (savingRef.current) return;
    const event: CalendarEvent = { ...initialEvent, id: initialEvent?.id ?? `event-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: title.trim(), note: note.trim(), startAt: start.toISOString(), endAt: end.toISOString(), color };
    try { validateCalendarEvent(event); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the event details.'); return; }
    savingRef.current = true;
    setSaving(true);
    setError('');
    try { await onSave(event); onClose(); }
    catch (cause) { console.warn('Unable to save calendar event', cause); setError('Unable to save this event. Please try again.'); }
    finally { savingRef.current = false; setSaving(false); }
  }

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!saving) onClose(); }}>
      <SafeAreaView style={styles.screen}>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.header}>
            <Pressable disabled={saving} onPress={onClose} style={styles.headerButton} accessibilityRole="button" accessibilityLabel={initialEvent ? 'Cancel event changes' : 'Cancel new event'}><Ionicons name="close" size={26} color="#262D42" /></Pressable>
            <Text style={styles.heading}>{initialEvent ? 'Edit event' : 'New event'}</Text>
            <Pressable disabled={saving} onPress={() => { void save(); }} style={styles.headerButton} accessibilityRole="button"><Text style={styles.save}>{saving ? 'Saving…' : 'Save'}</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <View style={styles.field}>
              <Text style={styles.label}>Title</Text>
              <TextInput style={styles.input} placeholder="What's happening?" placeholderTextColor="#777D8C"
                value={title} onChangeText={setTitle} maxLength={80} editable={!saving}
                returnKeyType="done" accessibilityLabel="Event title" />
            </View>
            <EventDateTimeField label="Start date and time" value={start} disabled={saving} onChange={next => {
              if (next >= end) setEnd(new Date(next.getTime() + Math.max(3_600_000, end.getTime() - start.getTime())));
              setStart(next);
            }} />
            <EventDateTimeField label="End date and time" value={end} disabled={saving} onChange={setEnd} />
            <View style={styles.field}>
              <Text style={styles.label}>Label color</Text>
              <View style={styles.colors}>
                {EVENT_COLORS.map(option => (
                  <Pressable key={option.hex} disabled={saving} onPress={() => setColor(option.hex)}
                    style={[styles.colorButton, { backgroundColor: option.hex }, color === option.hex && styles.selectedColor]}
                    accessibilityRole="radio" accessibilityLabel={option.name} accessibilityState={{ checked: color === option.hex }}>
                    {color === option.hex && <Ionicons name="checkmark" size={23} color="#262D42" />}
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>Note</Text>
              <TextInput style={[styles.input, styles.noteInput]} placeholder="Add a note (optional)" placeholderTextColor="#777D8C"
                value={note} onChangeText={setNote} multiline editable={!saving} accessibilityLabel="Event note" />
            </View>
            {!!error && <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">{error}</Text>}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F7F6F2' }, flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 6 },
  headerButton: { minWidth: 60, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 18, fontWeight: '600', color: '#262D42' }, save: { color: '#465FA5', fontSize: 16, fontWeight: '600' },
  content: { padding: 22, paddingBottom: 40, gap: 26 }, field: { gap: 10 },
  label: { fontSize: 15, fontWeight: '600', color: '#262D42' },
  input: { minHeight: 52, padding: 14, fontSize: 17, color: '#262D42', backgroundColor: '#FFFFFF', borderRadius: 12, borderWidth: 1, borderColor: '#E1E4EC' },
  noteInput: { minHeight: 120, textAlignVertical: 'top' },
  colors: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  colorButton: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  selectedColor: { borderColor: '#465FA5' }, error: { color: '#B5414E', lineHeight: 21, fontSize: 14 },
});
