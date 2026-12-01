import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { CALENDAR_EVENTS_KEY, DEMO_PROFILE_KEY, VLOG_POSTS_KEY } from '@/constants/storage';
import { DemoApiError, demoRequest, normalizeProfile } from '@/services/demo-api';
import type { DemoProfile } from '@/types/demo';

export async function readDemoProfile(): Promise<DemoProfile | null> {
  const raw = await AsyncStorage.getItem(DEMO_PROFILE_KEY);
  return raw ? normalizeProfile(JSON.parse(raw)) : null;
}

export async function userStorageKey(base: string): Promise<string> {
  const profile = await ensureDemoProfile();
  return `${base}:${profile.id}`;
}

async function storeProfile(profile: DemoProfile, expectedId?: string): Promise<DemoProfile> {
  if (expectedId && (await readDemoProfile())?.id !== expectedId) throw new Error('This demo profile is no longer active.');
  const normalized = normalizeProfile(profile);
  await AsyncStorage.setItem(DEMO_PROFILE_KEY, JSON.stringify(normalized));
  return normalized;
}

async function savePhoto(profile: DemoProfile, uri: string | null): Promise<DemoProfile> {
  if (!uri) return normalizeProfile(await demoRequest<DemoProfile>('/profiles/me/photo', { method: 'DELETE', userId: profile.id }));
  const form = new FormData();
  form.append('file', new File(uri));
  return normalizeProfile(await demoRequest<DemoProfile>('/profiles/me/photo', { method: 'PUT', body: form, userId: profile.id }));
}

export async function registerDemoProfile(input: Omit<DemoProfile, 'id'>): Promise<DemoProfile> {
  // Store the assigned identity immediately so a failed photo upload can be retried.
  let profile = await storeProfile(await demoRequest<DemoProfile>('/profiles', { method: 'POST', body: input, userId: null }));
  if (input.photoUri) {
    try { profile = await storeProfile(await savePhoto(profile, input.photoUri)); }
    catch (error) { console.warn('Demo profile created, but the photo could not be uploaded. Choose it again in Profile.', error); }
  }
  return profile;
}

export async function loginDemoProfile(email: string): Promise<DemoProfile> {
  return storeProfile(await demoRequest<DemoProfile>('/profiles/login', { method: 'POST', body: { email }, userId: null }));
}

let migration: Promise<DemoProfile> | null = null;
export async function ensureDemoProfile(): Promise<DemoProfile> {
  const existing = await readDemoProfile();
  if (!existing) throw new Error('Create an account or log in to a demo profile first.');
  if (existing.id) return existing;
  // Claim the legacy installation's data once, without exposing it to new accounts.
  if (!migration) migration = (async () => {
    let profile: DemoProfile;
    try { profile = normalizeProfile(await demoRequest<DemoProfile>('/profiles', { method: 'POST', body: existing, userId: null })); }
    catch (error) {
      if (!(error instanceof DemoApiError) || error.status !== 409) throw error;
      profile = normalizeProfile(await demoRequest<DemoProfile>('/profiles/login', { method: 'POST', body: { email: existing.email }, userId: null }));
    }
    for (const base of [VLOG_POSTS_KEY, CALENDAR_EVENTS_KEY]) {
      const legacy = await AsyncStorage.getItem(base);
      if (legacy !== null && await AsyncStorage.getItem(`${base}:${profile.id}`) === null) await AsyncStorage.setItem(`${base}:${profile.id}`, legacy);
    }
    if (existing.photoUri && !profile.photoUri) {
      try { profile = await savePhoto(profile, existing.photoUri); } catch { profile = { ...profile, photoUri: existing.photoUri }; }
    }
    return storeProfile(profile);
  })().finally(() => { migration = null; });
  return migration;
}

export async function updateDemoProfile(changes: Partial<Omit<DemoProfile, 'id'>>): Promise<DemoProfile> {
  const current = await ensureDemoProfile();
  let updated = normalizeProfile(await demoRequest<DemoProfile>('/profiles/me', { method: 'PATCH', body: { ...current, ...changes }, userId: current.id }));
  if ('photoUri' in changes) updated = await savePhoto(updated, changes.photoUri ?? null);
  return storeProfile(updated, current.id);
}

export async function logoutDemoProfile() {
  await migration?.catch(() => undefined);
  await AsyncStorage.removeItem(DEMO_PROFILE_KEY);
}
