import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { VLOG_POSTS_KEY } from '@/constants/storage';
import type { SavedVlog } from '@/types/vlog';
import { createVlogStore, hasVlogForHour } from '@/utils/vlog-timeline';
import { ensureDemoProfile, userStorageKey } from '@/storage/demo-profile';
import { DemoApiError, demoRequest, normalizeVlog, uploadSharedVlog } from '@/services/demo-api';

async function loadLocalVlogs(key: string): Promise<SavedVlog[]> {
  const saved = await AsyncStorage.getItem(key);
  if (!saved) return [];
  const posts: unknown = JSON.parse(saved);
  if (!Array.isArray(posts)) throw new Error('Saved vlogs could not be read.');
  return posts.filter((post): post is SavedVlog => post !== null && typeof post === 'object'
    && typeof post.id === 'string' && typeof post.uri === 'string'
    && typeof post.capturedAt === 'string' && typeof post.caption === 'string'
    && typeof post.author === 'string' && (post.groupId === undefined || typeof post.groupId === 'string'));
}

function localStore(key: string) {
  return createVlogStore(
  () => loadLocalVlogs(key),
  posts => AsyncStorage.setItem(key, JSON.stringify(posts)),
  uri => {
    try {
      if (!uri.startsWith('file://')) return;
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch (error) {
      // Metadata is already deleted; do not make the user retry a completed deletion.
      console.warn('Unable to remove deleted vlog file', error);
    }
  },
);
}

export async function loadSavedVlogs(): Promise<SavedVlog[]> {
  const profile = await ensureDemoProfile();
  const key = `${VLOG_POSTS_KEY}:${profile.id}`;
  const [remote, legacy] = await Promise.all([
    demoRequest<SavedVlog[]>('/vlogs', { userId: profile.id }), loadLocalVlogs(key),
  ]);
  return [...remote.map(normalizeVlog), ...legacy];
}

export async function savePersonalVlog(capturedAt: string, createPost: () => Promise<SavedVlog>, groupIds: string[] = [], requestId?: string) {
  const profile = await ensureDemoProfile();
  if (hasVlogForHour((await loadSavedVlogs()).filter(post => post.id !== requestId), capturedAt)) return { saved: false } as const;
  const post = await createPost();
  try {
    return { saved: true, post: await uploadSharedVlog(post, groupIds, profile.id) } as const;
  } catch (error) {
    if (error instanceof DemoApiError && error.status === 409 && error.message.includes('Vlog taken')) return { saved: false } as const;
    throw error;
  }
}

// Keep the legacy mutation queue per owner so existing local clips stay editable.
const localStores = new Map<string, ReturnType<typeof localStore>>();
async function currentLocalStore() {
  const key = await userStorageKey(VLOG_POSTS_KEY);
  let store = localStores.get(key);
  if (!store) { store = localStore(key); localStores.set(key, store); }
  return { key, store };
}
export async function updateVlogCaption(id: string, caption: string): Promise<SavedVlog[]> {
  const { key, store } = await currentLocalStore();
  if ((await loadLocalVlogs(key)).some(post => post.id === id)) await store.updateCaption(id, caption);
  else await demoRequest(`/vlogs/${id}`, { method: 'PATCH', body: { caption } });
  return loadSavedVlogs();
}
export async function deletePersonalVlog(id: string): Promise<SavedVlog[]> {
  const { key, store } = await currentLocalStore();
  if ((await loadLocalVlogs(key)).some(post => post.id === id)) await store.remove(id);
  else await demoRequest(`/vlogs/${id}`, { method: 'DELETE' });
  return loadSavedVlogs();
}
