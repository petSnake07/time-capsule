import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { CalendarEvent } from '@/types/calendar';
import { calendarBarTime, calendarDay, calendarEventRange, calendarMonth, calendarWeeks } from '@/utils/calendar';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function MonthCalendar({ month, events, today, selectedDay, onSelectDay, onEventPress }: {
  month: number; events: CalendarEvent[]; today: number; selectedDay: number;
  onSelectDay: (day: number) => void; onEventPress: (event: CalendarEvent) => void;
}) {
  const weeks = useMemo(() => calendarWeeks(month, events), [month, events]);
  return (
    <View style={styles.calendar}>
      <View style={styles.weekdays}>{WEEKDAYS.map(day => <Text key={day} style={styles.weekday}>{day}</Text>)}</View>
      {weeks.map(week => (
        <View key={week.days[0]} style={[styles.week, { height: Math.max(100, 38 + week.lanes * 40) }]}>
          <View style={styles.dayColumns}>
            {week.days.map(day => {
              const isToday = calendarDay(today) === day;
              const isSelected = day === selectedDay;
              return (
                <Pressable key={day} style={[styles.dayCell, isSelected && styles.selectedDay]} onPress={() => onSelectDay(day)} accessibilityRole="button"
                  accessibilityLabel={new Date(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
                  accessibilityState={{ selected: isSelected }}>
                  <View style={[styles.dayNumber, isToday && styles.today]}>
                    <Text style={[styles.dayText, calendarMonth(day) !== month && styles.outsideMonth, isToday && styles.todayText]}>{new Date(day).getDate()}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {week.segments.map(segment => (
            <View key={segment.event.id} style={[styles.segment, { top: 34 + segment.lane * 40,
              left: `${segment.startColumn * 100 / 7}%`, width: `${(segment.endColumn - segment.startColumn + 1) * 100 / 7}%` }]}>
              <Pressable style={[styles.bar, { backgroundColor: segment.event.color,
                borderTopLeftRadius: segment.continuesBefore ? 3 : 12, borderBottomLeftRadius: segment.continuesBefore ? 3 : 12,
                borderTopRightRadius: segment.continuesAfter ? 3 : 12, borderBottomRightRadius: segment.continuesAfter ? 3 : 12 }]}
                onPress={() => onEventPress(segment.event)} accessibilityRole="button" accessibilityLabel={`${segment.event.title}, ${calendarEventRange(segment.event)}`}>
                <Text style={styles.eventTitle} numberOfLines={1}>{segment.event.title}</Text>
                <Text style={styles.eventTime} numberOfLines={1}>{calendarBarTime(segment.event)}</Text>
              </Pressable>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  calendar: { borderWidth: 1, borderColor: '#E5E6EC', borderRadius: 16, overflow: 'hidden', backgroundColor: '#FFFFFF' },
  weekdays: { flexDirection: 'row', paddingVertical: 12, backgroundColor: '#F0F1F6' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 11, fontWeight: '600', color: '#777D8C' },
  week: { borderTopWidth: 1, borderTopColor: '#E5E6EC' },
  dayColumns: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' },
  dayCell: { flex: 1, alignItems: 'center', paddingTop: 4, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: '#E5E6EC' },
  selectedDay: { backgroundColor: '#F3F5FB' },
  dayNumber: { width: 25, height: 25, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  today: { backgroundColor: '#465FA5' }, dayText: { fontSize: 12, color: '#262D42', fontWeight: '500' },
  outsideMonth: { color: '#B0B5C3' }, todayText: { color: '#FFFFFF' },
  segment: { position: 'absolute', paddingHorizontal: 2 },
  bar: { height: 36, justifyContent: 'center', paddingHorizontal: 5, gap: 1, overflow: 'hidden' },
  eventTitle: { fontSize: 10, fontWeight: '600', color: '#262D42' }, eventTime: { fontSize: 8, color: '#414A60' },
});
