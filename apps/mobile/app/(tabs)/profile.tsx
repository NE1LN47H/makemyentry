import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../../src/context/AuthContext';
import { ApiError, apiFetch } from '../../src/lib/api';
import { useTheme } from '../../src/theme/tokens';

export default function ProfileScreen() {
  const router = useRouter();
  const { user, loading, refreshProfile, logout } = useAuth();
  const { mode, colors, toggleTheme } = useTheme();
  const [nameInput, setNameInput] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const displayName = nameInput ?? user?.name ?? '';

  async function handleSave() {
    if (!displayName.trim()) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await apiFetch('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: displayName.trim() }),
      });
      await refreshProfile();
      setMessage('Profile updated.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to update profile',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={[styles.title, { color: colors.ink }]}>Account</Text>

        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.line },
          ]}
        >
          <View style={styles.rowBetween}>
            <Text style={[styles.label, { color: colors.ink }]}>
              Appearance ({mode === 'dark' ? 'Dark' : 'Light'})
            </Text>
            <Pressable
              onPress={toggleTheme}
              style={[
                styles.secondaryBtn,
                { backgroundColor: colors.surfaceMuted },
              ]}
            >
              <Text style={[styles.secondaryText, { color: colors.ink }]}>
                Switch Theme
              </Text>
            </Pressable>
          </View>
        </View>

        {!loading && !user ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.sub, { color: colors.inkMuted }]}>
              Sign in to manage your profile, bookings, and QR passes.
            </Text>
            <View style={styles.authBtns}>
              <Pressable
                onPress={() => router.push('/login')}
                style={styles.mintBtn}
              >
                <Text style={styles.mintBtnText}>Sign In</Text>
              </Pressable>
              <Pressable
                onPress={() => router.push('/register')}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Text style={[styles.secondaryText, { color: colors.ink }]}>
                  Create Account
                </Text>
              </Pressable>
            </View>
          </View>
        ) : user ? (
          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.muted, { color: colors.inkMuted }]}>Email</Text>
            <Text style={[styles.emailText, { color: colors.ink }]}>
              {user.email}
            </Text>

            {error && (
              <View
                style={[
                  styles.alert,
                  { backgroundColor: colors.dangerBg },
                ]}
              >
                <Text style={{ color: colors.dangerText, fontSize: 13 }}>
                  {error}
                </Text>
              </View>
            )}
            {message && (
              <View
                style={[
                  styles.alert,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Text style={{ color: colors.ink, fontSize: 13 }}>
                  {message}
                </Text>
              </View>
            )}

            <Text style={[styles.muted, { color: colors.inkMuted }]}>
              Full Name
            </Text>
            <TextInput
              value={displayName}
              onChangeText={setNameInput}
              style={[
                styles.input,
                {
                  backgroundColor: colors.canvas,
                  borderColor: colors.line,
                  color: colors.ink,
                },
              ]}
            />

            <View style={styles.authBtns}>
              <Pressable
                disabled={saving}
                onPress={() => void handleSave()}
                style={styles.mintBtn}
              >
                <Text style={styles.mintBtnText}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void logout()}
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: colors.surfaceMuted },
                ]}
              >
                <Text style={[styles.secondaryText, { color: colors.ink }]}>
                  Sign Out
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { padding: 16, gap: 14 },
  title: { fontSize: 26, fontWeight: '800' },
  card: { borderRadius: 24, borderWidth: 1, padding: 18, gap: 12 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  label: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 14 },
  muted: { fontSize: 12, fontWeight: '600' },
  emailText: { fontSize: 15, fontWeight: '600', marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  alert: { padding: 12, borderRadius: 14 },
  authBtns: { flexDirection: 'row', gap: 10, marginTop: 4 },
  mintBtn: {
    backgroundColor: '#4ADE80',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
  },
  mintBtnText: { color: '#0D1510', fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 999,
  },
  secondaryText: { fontSize: 13, fontWeight: '700' },
});
