import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import ProfileAvatar from '@/components/ProfileAvatar';
import VlogPill from '@/components/VlogPill';
import { useDemoGroups } from '@/hooks/use-demo-groups';
import { createGroup, inviteToGroup, joinGroup } from '@/services/demo-api';
import { ensureDemoProfile } from '@/storage/demo-profile';

export default function HomeGroups({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { groups, error, refresh } = useDemoGroups();
  const [mode, setMode] = useState<'options' | 'create' | 'join' | 'invite'>('options');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [inviteEmails, setInviteEmails] = useState('');
  const [createdGroup, setCreatedGroup] = useState<{ id: string; name: string; code: string } | null>(null);
  const [inviteStatus, setInviteStatus] = useState('');
  function close() {
    if (saving) return;
    setMode('options'); setName(''); setCode(''); setSaveError(''); setInviteEmails(''); setCreatedGroup(null); setInviteStatus(''); onClose();
  }
  async function save() {
    if (saving || mode === 'options') return;
    setSaving(true); setSaveError('');
    try {
      await ensureDemoProfile();
      if (mode === 'create') {
        const group = await createGroup(name);
        setCreatedGroup(group);
        setMode('invite');
        setInviteStatus('');
        await refresh();
        return;
      }
      if (mode === 'join') await joinGroup(code);
      await refresh();
      setMode('options'); setName(''); setCode(''); onClose();
    } catch (reason) { setSaveError(reason instanceof Error ? reason.message : 'Please try again.'); }
    finally { setSaving(false); }
  }
  async function sendInvites() {
    if (!createdGroup || saving) return;
    const emails = inviteEmails.split(/[\s,;]+/).map(email => email.trim()).filter(Boolean);
    if (!emails.length) { setInviteStatus('Enter one or more email addresses, or choose Done.'); return; }
    setSaving(true); setInviteStatus('');
    try {
      const result = await inviteToGroup(createdGroup.id, emails);
      setInviteStatus(result.sent ? `Sent ${result.sent} invitation${result.sent === 1 ? '' : 's'}.` : `Saved ${result.invited} invite${result.invited === 1 ? '' : 's'}. Configure SMTP on the backend to send email.`);
      setInviteEmails('');
    } catch (reason) { setInviteStatus(reason instanceof Error ? reason.message : 'Could not send invitations.'); }
    finally { setSaving(false); }
  }
  function finishCreate() { setMode('options'); setName(''); setCode(''); setSaveError(''); setInviteEmails(''); setCreatedGroup(null); setInviteStatus(''); onClose(); }
  return (
    <>
      {groups.map(group => (
        <Pressable key={group.id} style={styles.groupCard} accessibilityRole="button" accessibilityLabel={`Open ${group.name} group vlogs`} onPress={() => router.push({ pathname: '/group-vlogs', params: { groupId: group.id } })}>
          <View style={styles.avatars}>
            {group.members.length === 1 ? <ProfileAvatar uri={null} size={44} /> : group.members.slice(0, 3).map((member, index) => <View key={member.id} style={{ marginLeft: index ? -18 : 0 }}><ProfileAvatar uri={member.photoUri} size={44} /></View>)}
          </View>
          <View style={styles.groupText}><Text style={styles.name} numberOfLines={1}>{group.name}</Text><Text style={styles.small}>vlog{group.locked ? ' · locked' : ''}</Text></View>
          <VlogPill />
        </Pressable>
      ))}
      {!!error && <Pressable style={styles.errorBox} onPress={refresh} accessibilityRole="button"><Text style={styles.error}>{error}</Text><Text style={styles.link}>Retry groups</Text></Pressable>}
      <Modal transparent visible={open} animationType="slide" onRequestClose={close}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={styles.sheet} accessibilityViewIsModal>
            <View style={styles.header}>
              <Pressable disabled={saving} style={styles.button} onPress={close} accessibilityRole="button" accessibilityLabel="Cancel"><Ionicons name="close" size={26} color="#262D42" /></Pressable>
              {mode !== 'options' && mode !== 'invite' && <Pressable disabled={saving || (mode === 'join' && !code.trim())} style={styles.button} onPress={() => { void save(); }} accessibilityRole="button"><Text style={styles.link}>{saving ? 'Saving...' : mode === 'create' ? 'Create' : 'Join'}</Text></Pressable>}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
              {mode === 'options' ? (
                <>
                  <Text style={styles.title}>Vlog groups</Text>
                  <Pressable style={styles.option} onPress={() => setMode('create')} accessibilityRole="button"><Ionicons name="add-circle-outline" size={25} color="#465FA5" /><Text style={styles.optionText}>Create a group</Text><Ionicons name="chevron-forward" size={20} color="#858B9B" /></Pressable>
                  <Pressable style={styles.option} onPress={() => setMode('join')} accessibilityRole="button"><Text style={styles.hash}>#</Text><Text style={styles.optionText}>Join with code</Text><Ionicons name="chevron-forward" size={20} color="#858B9B" /></Pressable>
                </>
              ) : mode === 'invite' && createdGroup ? (
                <>
                  <View style={styles.titleRow}><VlogPill yellow /><Text style={styles.title}>Group Created</Text></View>
                  <Text style={styles.label}>Share this Group ID with friends</Text>
                  <Pressable style={styles.codeBox} onPress={() => { void Clipboard.setStringAsync(createdGroup.code); setInviteStatus('Group ID copied.'); }} accessibilityRole="button" accessibilityLabel="Copy group ID">
                    <Text style={styles.code}>{createdGroup.code}</Text><Ionicons name="copy-outline" size={22} color="#465FA5" />
                  </Pressable>
                  <Text style={styles.label}>Invite by email (separate addresses with commas)</Text>
                  <TextInput editable={!saving} style={[styles.input, styles.multiline]} value={inviteEmails} onChangeText={setInviteEmails} placeholder="friend@example.com, teammate@example.com" placeholderTextColor="#858B9B" autoCapitalize="none" autoCorrect={false} multiline accessibilityLabel="Invite email addresses" />
                  {!!inviteStatus && <Text style={styles.status}>{inviteStatus}</Text>}
                  <Pressable disabled={saving} style={styles.primaryButton} onPress={() => { void sendInvites(); }} accessibilityRole="button"><Text style={styles.primaryText}>{saving ? 'Sending...' : 'Send Invitations'}</Text></Pressable>
                  <Pressable disabled={saving} style={styles.doneButton} onPress={finishCreate} accessibilityRole="button"><Text style={styles.link}>Done</Text></Pressable>
                </>
              ) : (
                <>
                  <View style={styles.titleRow}><VlogPill yellow /><Text style={styles.title}>{mode === 'create' ? 'New Group' : 'Join Group'}</Text></View>
                  <Text style={styles.label}>{mode === 'create' ? 'Group name (optional)' : 'Group code'}</Text>
                  <TextInput autoFocus editable={!saving} style={styles.input} value={mode === 'create' ? name : code} onChangeText={mode === 'create' ? setName : setCode} placeholder={mode === 'create' ? 'Group' : 'Enter code'} placeholderTextColor="#858B9B" maxLength={mode === 'create' ? 80 : 6} autoCapitalize={mode === 'create' ? 'sentences' : 'characters'} autoCorrect={false} onSubmitEditing={() => { void save(); }} accessibilityLabel={mode === 'create' ? 'Group name' : 'Group code'} />
                  {!!saveError && <Text style={styles.error}>{saveError}</Text>}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  groupCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 999, backgroundColor: '#FFFFFF', padding: 20, marginBottom: 16 },
  avatars: { flexDirection: 'row', minWidth: 44 }, groupText: { flex: 1, gap: 3 }, name: { fontSize: 17, fontWeight: '600', color: '#262D42' }, small: { fontSize: 12, color: '#777D8C' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.3)' }, sheet: { maxHeight: '85%', minHeight: 350, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: '#F7F6F2', paddingBottom: 35 },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 10 }, button: { minWidth: 60, minHeight: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  sheetContent: { paddingHorizontal: 24, paddingBottom: 24, gap: 15 }, titleRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginVertical: 12 }, title: { fontSize: 24, fontWeight: 'bold', color: '#262D42' },
  label: { color: '#777D8C', fontSize: 14 }, input: { padding: 16, borderRadius: 14, backgroundColor: '#FFFFFF', color: '#262D42', fontSize: 17 },
  multiline: { minHeight: 86, textAlignVertical: 'top' }, codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 18, borderRadius: 14, backgroundColor: '#E9EBF3' }, code: { color: '#262D42', fontSize: 28, fontWeight: 'bold', letterSpacing: 4 },
  primaryButton: { alignItems: 'center', padding: 16, borderRadius: 14, backgroundColor: '#465FA5' }, primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' }, doneButton: { alignItems: 'center', padding: 10 }, status: { color: '#465FA5', fontSize: 14, lineHeight: 20 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, padding: 12, backgroundColor: '#FFFFFF', borderRadius: 15 }, optionText: { flex: 1, fontSize: 17, color: '#262D42' }, hash: { width: 25, textAlign: 'center', fontSize: 25, color: '#465FA5' },
  link: { color: '#465FA5', fontSize: 16, fontWeight: '600' }, errorBox: { padding: 12, gap: 8, marginBottom: 12 }, error: { color: '#B5414E', fontSize: 13, lineHeight: 19 },
});
