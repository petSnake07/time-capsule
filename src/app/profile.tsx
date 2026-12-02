
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { deleteFirebaseAccount, logoutFirebaseAccount } from '@/services/firebase';
import { deleteDemoProfile, ensureDemoProfile, logoutDemoProfile, updateDemoProfile } from '@/storage/demo-profile';
import { useEffect, useState } from 'react';

import {
    Alert,
    Image,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

type ProfileData = {
  name: string;
  email: string;
  birthday: string;
  photoUri: string | null;
};

const emptyProfile: ProfileData = {
  name: 'Your Name',
  email: '',
  birthday: '',
  photoUri: null,
};

type Editor = 'name' | 'email' | null;

export default function ProfileScreen() {

  const [profile, setProfile] =
    useState<ProfileData>(emptyProfile);

  const [editor, setEditor] = useState<Editor>(null);

  const [draftName, setDraftName] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [verificationCode, setVerificationCode] =
    useState('');

  const [emailStage, setEmailStage] =
    useState<'enter' | 'verify'>('enter');

  // Load profile details saved during signup.
  useEffect(() => {
    async function loadProfile() {
      try {
        setProfile(await ensureDemoProfile());
      } catch (error) {
        console.log('Failed to load profile:', error);
      }
    }

    void loadProfile();
  }, []);

  // Save updated profile information on the phone.
  async function updateProfile(
    changes: Partial<ProfileData>
  ): Promise<boolean> {

    try {
      setProfile(await updateDemoProfile(changes));
      return true;
    } catch (error) {
      console.log(error);
      Alert.alert('Error', error instanceof Error ? error.message : 'Could not save your changes.');
      return false;
    }
  }

  // Open name editor.
  function openNameEditor() {
    setDraftName(profile.name === 'Your Name' ? '' : profile.name);
    setEditor('name');
  }

  // Save new name.
  async function saveName() {
    if (!draftName.trim()) {
      Alert.alert('Invalid Name', 'Please enter a name.');
      return;
    }

    const saved = await updateProfile({
      name: draftName.trim(),
    });

    if (saved) {
      setEditor(null);
    }
  }

  // Open email editor.
  function openEmailEditor() {
    setDraftEmail(profile.email);
    setVerificationCode('');
    setEmailStage('enter');
    setEditor('email');
  }

  // Continue to demo email verification.
  function nextEmailStep() {
    const newEmail = draftEmail.trim().toLowerCase();

    const valid =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail);

    if (!valid) {
      Alert.alert(
        'Invalid Email',
        'Enter a valid email address.'
      );
      return;
    }

    if (newEmail === profile.email.toLowerCase()) {
      Alert.alert(
        'Same Email',
        'Please enter a different email address.'
      );
      return;
    }

    setEmailStage('verify');
  }

  // Confirm demo verification and update email.
  async function confirmEmail() {
    if (verificationCode.trim() !== '123456') {
      Alert.alert(
        'Incorrect Code',
        'For this demo, use 123456.'
      );
      return;
    }

    const saved = await updateProfile({
      email: draftEmail.trim().toLowerCase(),
    });

    if (saved) {
      setEditor(null);
    }
  }

  // Choose a profile photo.
  async function choosePhoto() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets?.length) {
        await updateProfile({
          photoUri: result.assets[0].uri,
        });
      }
    } catch (error) {
      console.log(error);
      Alert.alert('Error', 'Unable to select a photo.');
    }
  }

  function showPhotoOptions() {
    Alert.alert(
      'Profile Photo',
      'Choose an option',
      [
        {
          text: 'Choose Photo',
          onPress: () => { void choosePhoto(); },
        },
        {
          text: 'Remove Photo',
          style: 'destructive',
          onPress: () => {
            void updateProfile({ photoUri: null });
          },
        },
        {
          text: 'Cancel',
          style: 'cancel',
        },
      ]
    );
  }

  async function performLogout() {
    await logoutFirebaseAccount();
    await logoutDemoProfile();
    // Clear the current stack so Back cannot return to Home after logout.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  }

  function confirmLogout() {
    if (Platform.OS === 'web') {
      if (window.confirm('Log out? Return to the signup screen?')) {
        void performLogout().catch(() => window.alert('Unable to log out. Please try again.'));
      }
      return;
    }
    Alert.alert('Log out?', 'Return to the signup screen?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        onPress: () => { void performLogout().catch(() => Alert.alert('Unable to log out', 'Please try again.')); },
      },
    ]);
  }

  async function performDeleteAccount() {
    await deleteFirebaseAccount();
    await deleteDemoProfile();
    if (router.canDismiss()) router.dismissAll();
    router.replace('/');
  }

  function confirmDeleteAccount() {
    const message = 'Delete this account and its saved demo data? This cannot be undone.';
    if (Platform.OS === 'web') {
      if (window.confirm(message)) {
        void performDeleteAccount().catch((error) => window.alert(error instanceof Error ? error.message : 'Unable to delete account.'));
      }
      return;
    }
    Alert.alert('Delete account?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { void performDeleteAccount().catch((error) => Alert.alert('Unable to delete account', error instanceof Error ? error.message : 'Please try again.')); } },
    ]);
  }

  return (
    <SafeAreaView
      style={styles.container}
      edges={['bottom']}
    >
      <ScrollView contentContainerStyle={styles.content}>

        {/* PROFILE PHOTO AND NAME */}
        <View style={styles.profileSection}>
          <Pressable
            style={styles.avatarTouchable}
            onPress={showPhotoOptions}
          >
            <View style={styles.avatarCircle}>
              {profile.photoUri ? (
                <Image
                  source={{ uri: profile.photoUri }}
                  style={styles.avatarImage}
                />
              ) : (
                <Ionicons
                  name="person"
                  size={54}
                  color="#465FA5"
                />
              )}
            </View>

            <View style={styles.editBadge}>
              <Ionicons
                name="camera"
                size={17}
                color="#FFFFFF"
              />
            </View>
          </Pressable>

          <Pressable
            style={styles.nameSection}
            onPress={openNameEditor}
          >
            <Text style={styles.name}>
              {profile.name}
            </Text>
            <Ionicons
              name="pencil-outline"
              size={17}
              color="#465FA5"
            />
          </Pressable>
        </View>

        {/* ACCOUNT */}
        <Text style={styles.sectionTitle}>Account</Text>

        <View style={styles.settingsCard}>

          {/* EMAIL */}
          <Pressable
            style={styles.settingsRow}
            onPress={openEmailEditor}
          >
            <Ionicons
              name="mail-outline"
              size={23}
              color="#465FA5"
            />

            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>Email</Text>
              <Text style={styles.rowSubtitle}>
                {profile.email || 'Not connected yet'}
              </Text>
            </View>

            <Ionicons
              name="chevron-forward"
              size={18}
              color="#9CA3AF"
            />
          </Pressable>

          <View style={styles.divider} />

          {/* BIRTHDAY */}
          <View style={styles.settingsRow}>
            <Ionicons
              name="gift-outline"
              size={23}
              color="#465FA5"
            />

            <View style={styles.rowTextContainer}>
              <Text style={styles.rowTitle}>Birthday</Text>
              <Text style={styles.rowSubtitle}>
                {profile.birthday || 'Not set yet'}
              </Text>
            </View>
          </View>

          <View style={styles.divider} />

          {/* LOG OUT */}
          <Pressable
            style={styles.settingsRow}
            onPress={confirmLogout}
            accessibilityRole="button"
            accessibilityLabel="Log out"
          >
            <Ionicons
              name="log-out-outline"
              size={23}
              color="#465FA5"
            />
            <Text style={styles.rowTitle}>Log Out</Text>
          </Pressable>

          <View style={styles.divider} />

          {/* DELETE ACCOUNT */}
          <Pressable
            style={styles.settingsRow}
            onPress={confirmDeleteAccount}
            accessibilityRole="button"
            accessibilityLabel="Delete account"
          >
            <Ionicons
              name="trash-outline"
              size={23}
              color="#C94B55"
            />
            <Text style={styles.deleteText}>
              Delete Account
            </Text>
          </Pressable>
        </View>

      </ScrollView>

      {/* EDIT NAME / EMAIL POPUP */}
      <Modal
        visible={editor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditor(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.modalCard}>

            {/* POPUP HEADER */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {editor === 'name'
                  ? 'Edit Your Name'
                  : emailStage === 'enter'
                    ? 'Change Email'
                    : 'Verify New Email'}
              </Text>

              <Pressable onPress={() => setEditor(null)}>
                <Ionicons
                  name="close"
                  size={24}
                  color="#262D42"
                />
              </Pressable>
            </View>

            {/* NAME EDITOR */}
            {editor === 'name' && (
              <>
                <Text style={styles.modalDescription}>
                  What would you like to be called?
                </Text>

                <TextInput
                  style={styles.input}
                  placeholder="Enter your name"
                  placeholderTextColor="#626B7A"
                  value={draftName}
                  onChangeText={setDraftName}
                  maxLength={50}
                  autoFocus
                />

                <Pressable
                  style={styles.saveButton}
                  onPress={() => { void saveName(); }}
                >
                  <Text style={styles.saveButtonText}>
                    Save Name
                  </Text>
                </Pressable>
              </>
            )}

            {/* EMAIL EDITOR */}
            {editor === 'email' && emailStage === 'enter' && (
              <>
                <Text style={styles.modalDescription}>
                  Enter the new email address you&apos;d like to use.
                </Text>

                <TextInput
                  style={styles.input}
                  placeholder="New email address"
                  placeholderTextColor="#626B7A"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={draftEmail}
                  onChangeText={setDraftEmail}
                />

                <Pressable
                  style={styles.saveButton}
                  onPress={nextEmailStep}
                >
                  <Text style={styles.saveButtonText}>
                    Next
                  </Text>
                </Pressable>
              </>
            )}

            {/* DEMO EMAIL VERIFICATION */}
            {editor === 'email' && emailStage === 'verify' && (
              <>
                <Text style={styles.modalDescription}>
                  Verify the new email address:
                </Text>

                <Text style={styles.emailPreview}>
                  {draftEmail.trim()}
                </Text>

                <Text style={styles.demoNote}>
                  Demo code: 123456 (no email is sent)
                </Text>

                <TextInput
                  style={styles.input}
                  placeholder="6-digit verification code"
                  placeholderTextColor="#626B7A"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={verificationCode}
                  onChangeText={setVerificationCode}
                />

                <Pressable
                  style={styles.saveButton}
                  onPress={() => { void confirmEmail(); }}
                >
                  <Text style={styles.saveButtonText}>
                    Confirm Email
                  </Text>
                </Pressable>

                <Pressable
                  style={styles.backButton}
                  onPress={() => setEmailStage('enter')}
                >
                  <Text style={styles.backText}>
                    Back
                  </Text>
                </Pressable>
              </>
            )}

          </View>
        </KeyboardAvoidingView>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F6F2',
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 50,
  },

  // PROFILE PHOTO
  profileSection: {
    alignItems: 'center',
    marginBottom: 34,
  },
  avatarTouchable: {
    width: 116,
    height: 116,
    position: 'relative',
  },
  avatarCircle: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: '#E9EBF3',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  editBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#465FA5',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#F7F6F2',
  },

  // NAME
  nameSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 26,
    padding: 8,
  },
  name: {
    fontSize: 25,
    fontWeight: 'bold',
    color: '#262D42',
  },

  // ACCOUNT
  sectionTitle: {
    fontSize: 19,
    fontWeight: 'bold',
    color: '#262D42',
    marginBottom: 15,
  },
  settingsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingHorizontal: 18,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 68,
    paddingVertical: 12,
  },
  rowTextContainer: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '500',
    color: '#262D42',
  },
  rowSubtitle: {
    fontSize: 13,
    color: '#777D8C',
    marginTop: 5,
  },
  divider: {
    height: 1,
    backgroundColor: '#EEEEEE',
  },
  deleteText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#C94B55',
  },

  // EDIT POPUP
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(20,25,40,0.45)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  modalCard: {
    backgroundColor: '#F7F6F2',
    borderRadius: 24,
    padding: 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
    gap: 12,
  },
  modalTitle: {
    flex: 1,
    fontSize: 22,
    fontWeight: 'bold',
    color: '#262D42',
  },
  modalDescription: {
    fontSize: 14,
    color: '#777D8C',
    lineHeight: 21,
    marginBottom: 17,
  },
  input: {
    backgroundColor: '#F0F1F5',
    borderWidth: 1,
    borderColor: '#B8BECA',
    borderRadius: 13,
    padding: 15,
    fontSize: 16,
    color: '#262D42',
  },
  saveButton: {
    backgroundColor: '#465FA5',
    padding: 16,
    borderRadius: 13,
    alignItems: 'center',
    marginTop: 20,
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  emailPreview: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#262D42',
    marginBottom: 16,
  },
  demoNote: {
    fontSize: 13,
    color: '#465FA5',
    marginBottom: 14,
  },
  backButton: {
    padding: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  backText: {
    color: '#465FA5',
    fontSize: 15,
    fontWeight: '600',
  },
});
