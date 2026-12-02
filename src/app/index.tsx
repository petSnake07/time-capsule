import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import { formatBirthdayInput } from '@/utils/birthday';
import { loginDemoProfile, registerDemoProfile } from '@/storage/demo-profile';
import {
  createFirebaseAccount,
  isFirebaseEmailVerified,
  loginFirebaseAccount,
  loginWithGoogle,
  resendFirebaseVerification,
} from '@/services/firebase';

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

// These represent the different stages of signup.
type Step = 'email' | 'verify' | 'profile' | 'done' | 'login' | null;

// Reusable button
function MainButton({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable style={[styles.mainButton, disabled && { opacity: 0.55 }]} onPress={onPress} disabled={disabled}>
      <Text style={styles.mainButtonText}>{title}</Text>
    </Pressable>
  );
}

export default function WelcomeScreen() {
  const [step, setStep] = useState<Step>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');
  const [verificationSent, setVerificationSent] = useState(false);

  // Start a fresh signup
  function startSignup() {
    setEmail('');
    setPassword('');
    setName('');
    setBirthday('');
    setPhotoUri(null);
    setAuthError('');
    setVerificationSent(false);
    setStep('email');
  }

  // STEP 1: Email
  function nextFromEmail() {
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

    if (!valid) {
      Alert.alert('Invalid Email', 'Enter a valid email format.');
      return;
    }

    setAuthError('');
    setStep('verify');
  }

  // STEP 2: Password authentication and email verification
  function nextFromPassword() {
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      Alert.alert(
        'Invalid Password',
        'Use at least 8 characters with both letters and numbers.'
      );
      return;
    }

    if (verificationSent) {
      setSubmitting(true);
      void isFirebaseEmailVerified()
        .then(verified => {
          if (!verified) {
            setAuthError('Your email is not verified yet. Open the Firebase email, then try again.');
            return;
          }
          setPassword('');
          setAuthError('');
          setStep('profile');
        })
        .catch(error => setAuthError(error instanceof Error ? error.message : 'Could not check email verification.'))
        .finally(() => setSubmitting(false));
      return;
    }

    setSubmitting(true);
    void createFirebaseAccount(email, password)
      .then(() => {
        setVerificationSent(true);
        setAuthError('');
      })
      .catch(error => {
        const message = error instanceof Error ? error.message : 'Please try again.';
        setAuthError(message);
        Alert.alert('Could not create account', message);
      })
      .finally(() => setSubmitting(false));
  }

  function resendVerification() {
    if (submitting) return;
    setSubmitting(true);
    void resendFirebaseVerification()
      .then(() => setAuthError('A new verification email was sent.'))
      .catch(error => setAuthError(error instanceof Error ? error.message : 'Could not resend the email.'))
      .finally(() => setSubmitting(false));
  }

  // Choose profile picture
  async function choosePhoto() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets.length > 0) {
        setPhotoUri(result.assets[0].uri);
      }
    } catch {
      Alert.alert('Error', 'Unable to select a photo.');
    }
  }

  // STEP 3: Profile details

async function completeProfile() {
  if (submitting) return;
  if (!name.trim()) {
    Alert.alert('Name Required', 'Please enter a display name.');
    return;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday)) {
    Alert.alert(
      'Birthday',
      'Use the format YYYY-MM-DD.'
    );
    return;
  }

  // Demo profile information — no password stored.
  const profile = {
    name: name.trim(),
    email: email.trim(),
    birthday: birthday,
    photoUri: photoUri,
  };

  try {
    setSubmitting(true);
    const saved = await registerDemoProfile(profile);
    if (photoUri && !saved.photoUri) Alert.alert('Profile created', 'The photo could not be uploaded. You can choose it again in Profile.');

    setStep('done');
  } catch (error) {
    console.log(error);
    Alert.alert('Could not create demo profile', error instanceof Error ? error.message : 'Please try again.');
  } finally { setSubmitting(false); }
}

  async function resumeOrCreateDemoProfile(user: { email: string | null; displayName: string | null; photoURL: string | null }) {
    if (!user.email) throw new Error('Your Firebase account does not have an email address.');
    try {
      return await loginDemoProfile(user.email);
    } catch {
      // Firebase authentication and the shared FastAPI demo profile are
      // separate systems. Create the missing demo record automatically so
      // groups and calendar storage work immediately after login.
      const fallbackName = user.displayName?.trim() || user.email.split('@')[0] || 'TimeCapsule user';
      return registerDemoProfile({
        name: fallbackName,
        email: user.email,
        birthday: '',
        photoUri: user.photoURL,
      });
    }
  }

  async function login() {
    if (submitting) return;
    if (!email.trim() || !password) {
      Alert.alert('Email and password required', 'Enter both fields to log in.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await loginFirebaseAccount(email, password);
      await resumeOrCreateDemoProfile(user);
      setStep(null);
      router.replace('/home');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      setAuthError(message);
      Alert.alert('Could not log in', message);
    }
    finally { setSubmitting(false); }
  }

  async function loginGoogle() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const user = await loginWithGoogle();
      await resumeOrCreateDemoProfile(user);
      setStep(null);
      router.replace('/home');
    } catch (error) {
      Alert.alert('Google sign-in failed', error instanceof Error ? error.message : 'Please try again.');
    } finally { setSubmitting(false); }
  }

  async function createWithGoogle() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const user = await loginWithGoogle();
      setEmail(user.email ?? '');
      setName(user.displayName ?? '');
      setPhotoUri(user.photoURL ?? null);
      setPassword('');
      setAuthError('');
      setStep('profile');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      setAuthError(message);
      Alert.alert('Google account creation failed', message);
    } finally { setSubmitting(false); }
  }


  return (
    <SafeAreaView style={styles.container}>

      {/* COLORFUL BACKGROUND PILLS */}
      <View
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
      >
        <View style={[
          styles.pill,
          styles.pillOne,
        ]} />
        <View style={[
          styles.pill,
          styles.pillTwo,
        ]} />
        <View style={[
          styles.pill,
          styles.pillThree,
        ]} />
        <View style={[
          styles.pill,
          styles.pillFour,
        ]} />
        <View style={[
          styles.pill,
          styles.pillFive,
        ]} />
      </View>

      {/* WELCOME TITLE */}
      <View style={styles.hero}>
        <Image
          source={require('../../assets/images/timecapsule-logo.png')}
          style={styles.brandLogo}
          resizeMode="contain"
          accessibilityLabel="TimeCapsule"
        />
        <Text style={styles.tagline}>
          Keep the little moments.
        </Text>
      </View>

      {/* BOTTOM ACTIONS */}
      <View style={styles.welcomeActions}>
        <MainButton
          title="Create Account"
          onPress={startSignup}
          disabled={submitting}
        />

        <Pressable
          style={styles.loginButton}
          disabled={submitting}
          onPress={() => {
            setEmail('');
            setPassword('');
            setStep('login');
          }}
        >
          <Text style={styles.loginText}>Log In</Text>
        </Pressable>
      </View>

      {/* ANIMATED SIGNUP / LOGIN POPUP */}
      <Modal
        visible={step !== null}
        transparent
        animationType="slide"
        onRequestClose={() => { if (!submitting) setStep(null); }}
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.sheet}>
            <ScrollView
              contentContainerStyle={styles.sheetContent}
              keyboardShouldPersistTaps="handled"
            >

              {/* Close popup */}
              <Pressable
                style={styles.closeButton}
                disabled={submitting}
                onPress={() => setStep(null)}
              >
                <Ionicons
                  name="close"
                  size={25}
                  color="#262D42"
                />
              </Pressable>

              {/* EMAIL STEP */}
              {step === 'email' && (
                <>
                  <Text style={styles.stepLabel}>
                    CREATE ACCOUNT · 1 OF 3
                  </Text>

                  <Text style={styles.sheetTitle}>
                    What&apos;s your email?
                  </Text>

                  <Text style={styles.description}>
                    We&apos;ll use this address for your account.
                  </Text>

                  <TextInput
                    style={styles.input}
                    placeholder="Email address"
                    placeholderTextColor="#737B8C"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={setEmail}
                  />

                  <MainButton
                    title="Next"
                    onPress={nextFromEmail}
                  />

                  <Text style={styles.orText}>or</Text>

                  <Pressable
                    style={styles.googleButton}
                    disabled={submitting}
                    onPress={() => { void createWithGoogle(); }}
                  >
                    <Text style={styles.googleButtonText}>Create account with Google</Text>
                  </Pressable>
                </>
              )}

              {/* PASSWORD */}
              {step === 'verify' && (
                <>
                  <Text style={styles.stepLabel}>
                    CREATE ACCOUNT · 2 OF 3
                  </Text>

                  <Text style={styles.sheetTitle}>
                    {verificationSent ? 'Verify your email' : 'Create a password'}
                  </Text>

                  <Text style={styles.description}>
                    {verificationSent
                      ? 'Open the verification link we sent, then return here.'
                      : 'Use at least 8 characters with both letters and numbers.'}
                  </Text>

                  {!verificationSent && (
                    <TextInput
                      style={styles.input}
                      placeholder="At least 8 characters"
                      secureTextEntry
                      value={password}
                      onChangeText={setPassword}
                    />
                  )}

                  {verificationSent && (
                    <Text style={styles.demoHint}>
                      Check your inbox and spam folder for the Firebase verification email.
                    </Text>
                  )}

                  {!!authError && <Text style={styles.authError}>{authError}</Text>}

                  <MainButton
                    title={submitting ? 'Checking...' : verificationSent ? 'I verified my email — Next' : 'Create account'}
                    onPress={nextFromPassword}
                    disabled={submitting}
                  />

                  {verificationSent && (
                    <Pressable disabled={submitting} onPress={resendVerification}>
                      <Text style={styles.resendText}>Resend verification email</Text>
                    </Pressable>
                  )}
                </>
              )}

              {/* PROFILE SETUP */}
              {step === 'profile' && (
                <>
                  <Text style={styles.stepLabel}>
                    CREATE ACCOUNT · 3 OF 3
                  </Text>

                  <Text style={styles.sheetTitle}>
                    Tell us about yourself!
                  </Text>

                  <Pressable
                    style={styles.profilePhoto}
                    onPress={() => { void choosePhoto(); }}
                  >
                    {photoUri ? (
                      <Image
                        source={{ uri: photoUri }}
                        style={styles.photoImage}
                      />
                    ) : (
                      <Ionicons
                        name="person-outline"
                        size={42}
                        color="#465FA5"
                      />
                    )}
                  </Pressable>

                  <Pressable onPress={() => { void choosePhoto(); }}>
                    <Text style={styles.chooseText}>
                      Choose Profile Photo
                    </Text>
                  </Pressable>

                  <Text style={styles.fieldLabel}>Name</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Your name"
                    value={name}
                    onChangeText={setName}
                  />

                  <Text style={styles.fieldLabel}>Email</Text>
                  <View style={styles.readonlyBox}>
                    <Text style={styles.readonlyText}>{email}</Text>
                  </View>

                  <Text style={styles.fieldLabel}>Birthday</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor="#626B7A"
                    value={birthday}
                    onChangeText={value => setBirthday(previous => formatBirthdayInput(value, previous))}
                    maxLength={10}
                    keyboardType="number-pad"
                  />

                  <MainButton
                    title={submitting ? 'Creating...' : 'Finish'}
                    onPress={completeProfile}
                    disabled={submitting}
                  />
                </>
              )}

              {/* SUCCESS SCREEN */}
              {step === 'done' && (
                <View style={styles.successContainer}>
                  <Ionicons
                    name="checkmark-circle"
                    size={72}
                    color="#465FA5"
                  />

                  <Text style={styles.sheetTitle}>
                    You&apos;re all done!
                  </Text>

                  <Text style={styles.successMessage}>
                    Start recording your life~
                  </Text>

                  <MainButton
                    title="Let's Go!"
                    onPress={() => {
                      setStep(null);
                      router.replace('/home');
                    }}
                  />
                </View>
              )}

              {/* Resume an existing Firebase account. */}
              {step === 'login' && (
                <>
                  <Text style={styles.stepLabel}>WELCOME BACK</Text>

                  <Text style={styles.sheetTitle}>
                    Log In
                  </Text>

                  <TextInput
                    style={styles.input}
                    placeholder="Email address"
                    placeholderTextColor="#626B7A"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={email}
                    onChangeText={setEmail}
                  />

                  <TextInput
                    style={styles.input}
                    placeholder="Password"
                    placeholderTextColor="#626B7A"
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                  />

                  <Text style={styles.stepLabel}>Use the password you created.</Text>

                  <MainButton
                    title={submitting ? 'Opening...' : 'Log In'}
                    onPress={() => { void login(); }}
                    disabled={submitting}
                  />

                  {!!authError && <Text style={styles.authError}>{authError}</Text>}

                  <Text style={styles.orText}>or</Text>

                  <Pressable
                    style={styles.googleButton}
                    disabled={submitting}
                    onPress={() => { void loginGoogle(); }}
                  >
                    <Text style={styles.googleButtonText}>Continue with Google</Text>
                  </Pressable>
                </>
              )}

            </ScrollView>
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

  // Decorative capsules
  pill: {
    position: 'absolute',
    borderRadius: 100,
  },
  pillOne: {
    width: 120,
    height: 43,
    backgroundColor: '#F4AAB5',
    top: '12%',
    left: '-5%',
    transform: [{ rotate: '-35deg' }],
  },
  pillTwo: {
    width: 100,
    height: 35,
    backgroundColor: '#B8C9EC',
    top: '16%',
    right: '9%',
    transform: [{ rotate: '40deg' }],
  },
  pillThree: {
    width: 135,
    height: 47,
    backgroundColor: '#F1D48D',
    top: '49%',
    left: '-13%',
    transform: [{ rotate: '25deg' }],
  },
  pillFour: {
    width: 105,
    height: 38,
    backgroundColor: '#B6DCCB',
    top: '57%',
    right: '-8%',
    transform: [{ rotate: '-30deg' }],
  },
  pillFive: {
    width: 75,
    height: 26,
    backgroundColor: '#D9C4EC',
    top: '73%',
    right: '18%',
    transform: [{ rotate: '30deg' }],
  },

  // Welcome screen
  hero: {
    position: 'absolute',
    top: '30%',
    width: '100%',
    alignItems: 'center',
  },
  brand: {
    fontSize: 33,
    fontFamily: Platform.select({
      ios: 'Georgia-Bold',
      android: 'serif',
    }),
    color: '#262D42',
    letterSpacing: -1,
  },
  brandLogo: {
    width: 310,
    height: 165,
  },
  tagline: {
    marginTop: 12,
    fontSize: 14,
    color: '#777D8C',
  },
  welcomeActions: {
    position: 'absolute',
    bottom: '18%',
    left: 30,
    right: 30,
    gap: 13,
  },
  mainButton: {
    backgroundColor: '#465FA5',
    padding: 17,
    borderRadius: 15,
    alignItems: 'center',
    marginTop: 10,
  },
  mainButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  loginButton: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    padding: 16,
    alignItems: 'center',
  },
  loginText: {
    color: '#465FA5',
    fontSize: 16,
    fontWeight: 'bold',
  },

  // Popup
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(20,25,40,0.35)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#F7F6F2',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '90%',
    minHeight: 370,
  },
  sheetContent: {
    padding: 26,
    paddingBottom: 55,
  },
  closeButton: {
    alignSelf: 'flex-end',
    padding: 6,
    marginBottom: 10,
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#465FA5',
    letterSpacing: 1,
    marginBottom: 12,
  },
  sheetTitle: {
    fontSize: 27,
    fontWeight: 'bold',
    color: '#262D42',
    marginBottom: 12,
  },
  description: {
    fontSize: 15,
    color: '#777D8C',
    lineHeight: 22,
    marginBottom: 16,
  },
  demoHint: {
    color: '#465FA5',
    fontSize: 13,
    marginBottom: 12,
  },
  authError: {
    color: '#B5414E',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  resendText: {
    color: '#465FA5',
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    paddingVertical: 14,
  },
  orText: {
    color: '#777D8C',
    textAlign: 'center',
    marginVertical: 12,
  },
  googleButton: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#B8BECA',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleButtonText: {
    color: '#262D42',
    fontSize: 16,
    fontWeight: '600',
  },
  fieldLabel: {
    color: '#262D42',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  input: {
  backgroundColor: '#F0F1F5',
  borderWidth: 1,
  borderColor: '#B8BECA',
  borderRadius: 13,
  padding: 15,
  fontSize: 16,
  color: '#262D42',
  marginBottom: 10,
  },
  readonlyBox: {
    backgroundColor: '#ECECF0',
    padding: 15,
    borderRadius: 13,
  },
  readonlyText: {
    fontSize: 15,
    color: '#777D8C',
  },

  // Profile photo
  profilePhoto: {
    width: 105,
    height: 105,
    borderRadius: 53,
    backgroundColor: '#E9EBF3',
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    marginTop: 12,
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  chooseText: {
    color: '#465FA5',
    textAlign: 'center',
    fontWeight: '600',
    marginTop: 12,
    marginBottom: 10,
  },

  // Completion
  successContainer: {
    alignItems: 'center',
    paddingVertical: 55,
    gap: 10,
  },
  successMessage: {
    color: '#777D8C',
    fontSize: 17,
    marginBottom: 22,
  },
});
