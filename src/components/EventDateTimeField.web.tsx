import { StyleSheet, Text, View } from 'react-native';
import type { EventDateTimeFieldProps } from '@/types/calendar';

export default function EventDateTimeField({ label, value, onChange, disabled }: EventDateTimeFieldProps) {
  const pad = (number: number) => String(number).padStart(2, '0');
  const local = `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <input type="datetime-local" aria-label={label} value={local} disabled={disabled}
        onChange={event => { const next = new Date(event.target.value); if (Number.isFinite(next.getTime())) onChange(next); }}
        style={{ minHeight: 48, padding: '0 14px', borderRadius: 12, border: '1px solid #DDE0E8', background: '#EEF0F5', color: '#262D42', fontSize: 15 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({ field: { gap: 8 }, label: { fontSize: 15, fontWeight: '600', color: '#262D42' } });
