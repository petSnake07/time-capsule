export type SavedVlog = {
  id: string;
  userId?: string;
  // Optional legacy metadata; new clips belong only to the personal vlog.
  groupId?: string;
  author: string;
  uri: string;
  capturedAt: string;
  caption: string;
};
