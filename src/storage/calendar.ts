import AsyncStorage from '@react-native-async-storage/async-storage';
import { CALENDAR_EVENTS_KEY } from '@/constants/storage';
import { createCalendarStore, sampleCalendarEvents } from '@/utils/calendar';
import { userStorageKey } from '@/storage/demo-profile';

const stores = new Map<string, ReturnType<typeof createCalendarStore>>();
async function calendarStore() {
  const key = await userStorageKey(CALENDAR_EVENTS_KEY);
  let store = stores.get(key);
  if (!store) {
    store = createCalendarStore(() => AsyncStorage.getItem(key), value => AsyncStorage.setItem(key, value), () => sampleCalendarEvents(Date.now()));
    stores.set(key, store);
  }
  return store;
}

export const loadCalendarEvents = async () => (await calendarStore()).load();
export const addCalendarEvent = async (...args: Parameters<ReturnType<typeof createCalendarStore>['add']>) => (await calendarStore()).add(...args);
export const updateCalendarEvent = async (...args: Parameters<ReturnType<typeof createCalendarStore>['update']>) => (await calendarStore()).update(...args);
export const deleteCalendarEvent = async (id: string) => (await calendarStore()).remove(id);
