import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { fetch } from 'expo/fetch';
import { DEMO_PROFILE_KEY } from '@/constants/storage';
import type { DemoGroup, DemoProfile, GroupFeed } from '@/types/demo';
import type { SavedVlog } from '@/types/vlog';
import { hourStart } from '@/utils/vlog-timeline';

export class DemoApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export function hasDemoBackend(): boolean {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim();
  return Boolean(value && /^https?:\/\//i.test(value));
}

export function demoBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  if (!value || !/^https?:\/\//i.test(value)) throw new Error('Set EXPO_PUBLIC_API_URL to your Mac’s backend address in .env.local.');
  return value;
}

export function mediaUrl(uri: string): string {
  const relative = uri.startsWith('/') ? uri : /^https?:\/\/[^/]+(\/demo\/.*)$/.exec(uri)?.[1];
  return relative ? `${demoBaseUrl()}${relative}` : uri;
}

export async function demoRequest<T>(path: string, options: { method?: string; body?: unknown; userId?: string | null } = {}): Promise<T> {
  const saved = options.userId === undefined ? await AsyncStorage.getItem(DEMO_PROFILE_KEY) : null;
  const userId = options.userId === undefined ? (saved ? JSON.parse(saved).id as string | undefined : undefined) : options.userId;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.body instanceof FormData ? 90_000 : 20_000);
  try {
    const response = await fetch(`${demoBaseUrl()}/demo${path}`, {
      method: options.method ?? 'GET', signal: controller.signal,
      headers: { ...(userId ? { 'X-Demo-User': userId } : {}), ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
      body: options.body instanceof FormData ? options.body : options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const payload = await response.json().catch(() => null) as (T & { detail?: unknown }) | null;
    if (!response.ok) throw new DemoApiError(typeof payload?.detail === 'string' ? payload.detail : `The demo service returned ${response.status}. Check the Mac's backend terminal.`, response.status);
    if (payload === null) throw new Error('The demo service returned an invalid response. Check the backend address.');
    return payload;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('The demo service timed out. Check your Wi-Fi and try again.');
    if (error instanceof TypeError) throw new Error('Cannot reach the demo service. Keep FastAPI running on your Mac and connect both phones to the same Wi-Fi.');
    throw error;
  } finally { clearTimeout(timer); }
}

export const normalizeProfile = (profile: DemoProfile): DemoProfile => ({ ...profile, photoUri: profile.photoUri ? mediaUrl(profile.photoUri) : null });
export const normalizeGroup = (group: DemoGroup): DemoGroup => ({ ...group, members: group.members.map(member => ({ ...member, photoUri: member.photoUri ? mediaUrl(member.photoUri) : null })) });
export const normalizeVlog = (post: SavedVlog): SavedVlog => ({ ...post, uri: mediaUrl(post.uri) });

export async function listGroups(): Promise<DemoGroup[]> {
  return (await demoRequest<DemoGroup[]>('/groups')).map(normalizeGroup);
}
export async function createGroup(name: string): Promise<DemoGroup> {
  return normalizeGroup(await demoRequest<DemoGroup>('/groups', { method: 'POST', body: { name } }));
}
export async function joinGroup(code: string): Promise<DemoGroup> {
  return normalizeGroup(await demoRequest<DemoGroup>('/groups/join', { method: 'POST', body: { code } }));
}
export type GroupInviteResult = { groupId: string; code: string; invited: number; sent: number; emailConfigured: boolean };
export async function inviteToGroup(groupId: string, emails: string[]): Promise<GroupInviteResult> {
  return demoRequest<GroupInviteResult>(`/groups/${groupId}/invites`, { method: 'POST', body: { emails } });
}
export async function updateGroup(id: string, changes: { name?: string; locked?: boolean }): Promise<DemoGroup> {
  return normalizeGroup(await demoRequest<DemoGroup>(`/groups/${id}`, { method: 'PATCH', body: changes }));
}
export async function getGroupFeed(id: string): Promise<GroupFeed> {
  const feed = await demoRequest<GroupFeed>(`/groups/${id}/vlogs`);
  return { group: normalizeGroup(feed.group), posts: feed.posts.map(normalizeVlog) };
}
export async function uploadSharedVlog(post: SavedVlog, groupIds: string[], userId: string): Promise<SavedVlog> {
  const form = new FormData();
  form.append('file', new File(post.uri));
  form.append('id', post.id);
  form.append('capturedAt', post.capturedAt);
  form.append('hourKey', new Date(hourStart(Date.parse(post.capturedAt))).toISOString());
  form.append('utcOffsetMinutes', String(new Date(post.capturedAt).getTimezoneOffset()));
  form.append('caption', post.caption);
  form.append('groupIds', JSON.stringify(groupIds));
  return normalizeVlog(await demoRequest<SavedVlog>('/vlogs', { method: 'POST', body: form, userId }));
}
