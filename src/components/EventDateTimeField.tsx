import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { EventDateTimeFieldProps } from '@/types/calendar';

export default function EventDateTimeField({ label, value, onChange, disabled }: EventDateTimeFieldProps) {
  const [mode, setMode] = useState<'date' | 'time' | null>(null);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.buttons}>
        <Pressable disabled={disabled} style={[styles.button, styles.dateButton]} onPress={() => setMode('date')} accessibilityRole="button" accessibilityLabel={`${label} date, ${value.toLocaleDateString()}`}>
          <Text style={styles.value}>{value.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</Text>
        </Pressable>
        <Pressable disabled={disabled} style={styles.button} onPress={() => setMode('time')} accessibilityRole="button" accessibilityLabel={`${label} time, ${value.toLocaleTimeString()}`}>
          <Text style={styles.value}>{value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })}</Text>
        </Pressable>
      </View>
      {mode && !disabled && (
        <View>
          <DateTimePicker key={mode} value={value} mode={mode}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'} presentation="dialog"
            themeVariant="light" accentColor="#465FA5" onDismiss={() => setMode(null)}
            onValueChange={(_event, selected) => {
              const next = new Date(value);
              if (mode === 'date') next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
              else next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
              onChange(next);
              if (Platform.OS === 'android') setMode(null);
            }}
          />
          {Platform.OS === 'ios' && <Pressable style={styles.done} onPress={() => setMode(null)} accessibilityRole="button"><Text style={styles.doneText}>Done</Text></Pressable>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: { fontSize: 15, fontWeight: '600', color: '#262D42' },
  buttons: { flexDirection: 'row', gap: 10 },
  button: { minHeight: 48, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 12, backgroundColor: '#EEF0F5' },
  dateButton: { flex: 1 },
  value: { color: '#262D42', fontSize: 15 },
  done: { alignSelf: 'flex-end', minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  doneText: { color: '#465FA5', fontSize: 15, fontWeight: '600' },
});
