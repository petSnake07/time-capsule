import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import ProfileAvatar from '@/components/ProfileAvatar';
import { demoRequest, updateGroup } from '@/services/demo-api';
import type { DemoGroup } from '@/types/demo';

function DetailRow({ icon, title, subtitle, onPress, disabled, danger = false }: { icon: keyof typeof Ionicons.glyphMap | '#'; title: string; subtitle?: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const color = danger ? '#B5414E' : '#465FA5';
  return <Pressable disabled={disabled} style={styles.row} onPress={onPress} accessibilityRole="button">
    {icon === '#' ? <Text style={styles.hash}>#</Text> : <Ionicons name={icon} size={23} color={color} />}
    <View style={styles.rowText}><Text style={[styles.rowTitle, danger && styles.danger]}>{title}</Text>{!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}</View>
    <Ionicons name="chevron-forward" size={19} color="#858B9B" />
  </Pressable>;
}

export default function GroupDetails({ group, userId, onClose, onChanged, onExited }: { group: DemoGroup; userId?: string; onClose: () => void; onChanged: (group: DemoGroup) => void; onExited: () => void }) {
  const [page, setPage] = useState<'main' | 'name' | 'members'>('main');
  const [name, setName] = useState(group.name);
  const [busy, setBusy] = useState(false);
  const [pendingLock, setPendingLock] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);

  async function change(changes: { name?: string; locked?: boolean }) {
    if (busy) return;
    setBusy(true); setError('');
    if (changes.locked !== undefined) setPendingLock(changes.locked);
    try { onChanged(await updateGroup(group.id, changes)); setPage('main'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save changes.'); }
    finally { setPendingLock(null); setBusy(false); }
  }
  async function exit(remove: boolean) {
    if (busy) return;
    setBusy(true); setError('');
    try {
      await demoRequest(`/groups/${group.id}${remove ? '' : '/leave'}`, { method: remove ? 'DELETE' : 'POST' });
      onExited();
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Please try again.'); }
    finally { setBusy(false); }
  }
  function confirmExit(remove: boolean) {
    Alert.alert(remove ? 'Delete group?' : 'Leave group?', remove ? 'This removes the group for everyone. Personal vlogs are kept.' : 'Your shared vlogs will leave this group with you. Your personal vlogs are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: remove ? 'Delete' : 'Leave', style: 'destructive', onPress: () => { void exit(remove); } },
    ]);
  }
  async function copy() {
    try { await Clipboard.setStringAsync(group.code); setCopied(true); }
    catch { setError('Could not copy the code. Please try again.'); }
  }
  return (
    <Modal transparent animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.header}>
            <Pressable disabled={busy} style={styles.headerButton} onPress={() => page === 'main' ? onClose() : setPage('main')} accessibilityRole="button" accessibilityLabel={page === 'main' ? 'Close group details' : 'Back to group details'}><Ionicons name={page === 'main' ? 'close' : 'chevron-back'} size={26} color="#262D42" /></Pressable>
            <Text style={styles.heading}>{page === 'name' ? 'Group name' : page === 'members' ? 'Members' : 'Group details'}</Text>
            <Pressable disabled={busy || page !== 'name'} style={styles.headerButton} onPress={() => { void change({ name }); }} accessibilityRole="button"><Text style={styles.link}>{page === 'name' ? busy ? 'Saving...' : 'Save' : ''}</Text></Pressable>
          </View>
          {copied && <Text style={styles.toast} accessibilityLiveRegion="polite">Copied</Text>}
          {!!error && <Text style={styles.error}>{error}</Text>}
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
            {page === 'name' ? <TextInput autoFocus editable={!busy} style={styles.input} value={name} onChangeText={setName} maxLength={80} placeholder="Group" placeholderTextColor="#858B9B" accessibilityLabel="Group name" /> : page === 'members' ? group.members.map(member => (
              <View key={member.id} style={styles.row}><ProfileAvatar uri={member.photoUri} size={42} /><View style={styles.rowText}><Text style={styles.rowTitle}>{member.name}{member.id === userId ? ' (you)' : ''}</Text>{member.id === group.creatorId && <Text style={styles.subtitle}>Creator</Text>}</View></View>
            )) : (
              <>
                <Text style={styles.label}>Group detail options</Text>
                <View style={styles.box}>
                  <DetailRow disabled={busy} icon="pencil-outline" title="Group name" subtitle={group.name} onPress={() => { setName(group.name); setPage('name'); }} />
                  <View style={styles.row}>
                    <Ionicons name={(pendingLock ?? group.locked) ? 'lock-closed-outline' : 'lock-open-outline'} size={23} color="#465FA5" />
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle}>Lock group</Text>
                      <Text style={styles.subtitle}>{pendingLock !== null ? 'Saving lock setting…' : group.locked ? 'On · new members cannot join' : 'Off · members can join with the code'}</Text>
                    </View>
                    <Switch
                      value={pendingLock ?? group.locked}
                      onValueChange={locked => { void change({ locked }); }}
                      disabled={busy}
                      trackColor={{ false: '#D7DBE5', true: '#465FA5' }}
                      thumbColor="#FFFFFF"
                      ios_backgroundColor="#D7DBE5"
                      accessibilityLabel="Lock group"
                      accessibilityHint="When on, new members cannot join. Any group member can change this setting."
                    />
                  </View>
                </View>
                <Text style={styles.label}>Member details</Text>
                <View style={styles.box}>
                  <DetailRow disabled={busy} icon="people-outline" title="Members" subtitle={`${group.members.length} members`} onPress={() => setPage('members')} />
                  <DetailRow disabled={busy} icon="#" title={group.code} subtitle="Group code · tap to copy" onPress={() => { void copy(); }} />
                </View>
                <View style={styles.spacer} />
                <View style={styles.box}>
                  <DetailRow disabled={busy} danger icon="exit-outline" title="Leave group" onPress={() => confirmExit(false)} />
                  {group.creatorId === userId && <DetailRow disabled={busy} danger icon="trash-outline" title="Delete group" onPress={() => confirmExit(true)} />}
                </View>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }, sheet: { height: '84%', backgroundColor: '#F7F6F2', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingBottom: 30 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingTop: 10 }, headerButton: { minWidth: 65, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '600', color: '#262D42' }, content: { padding: 20, gap: 12, flexGrow: 1 }, label: { fontSize: 14, color: '#777D8C', marginTop: 12 },
  box: { backgroundColor: '#FFFFFF', borderRadius: 18, overflow: 'hidden' }, row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 17, minHeight: 64 }, rowText: { flex: 1, gap: 4 }, rowTitle: { fontSize: 16, color: '#262D42' },
  subtitle: { fontSize: 12, color: '#777D8C' }, hash: { width: 23, textAlign: 'center', fontSize: 25, color: '#465FA5' }, spacer: { flex: 1, minHeight: 25 }, link: { color: '#465FA5', fontWeight: '600', fontSize: 16 },
  danger: { color: '#B5414E' }, error: { color: '#B5414E', paddingHorizontal: 22, paddingTop: 10 }, input: { backgroundColor: '#FFFFFF', borderRadius: 14, padding: 17, color: '#262D42', fontSize: 17 },
  toast: { alignSelf: 'center', backgroundColor: '#262D42', color: '#FFFFFF', paddingHorizontal: 20, paddingVertical: 9, borderRadius: 18, overflow: 'hidden' },
});
