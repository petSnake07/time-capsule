import type { SavedVlog } from './vlog';

export type DemoMember = { id: string; name: string; photoUri: string | null };
export type DemoProfile = DemoMember & { email: string; birthday: string };
export type DemoGroup = { id: string; name: string; code: string; creatorId: string; locked: boolean; members: DemoMember[] };
export type GroupFeed = { group: DemoGroup; posts: SavedVlog[] };
