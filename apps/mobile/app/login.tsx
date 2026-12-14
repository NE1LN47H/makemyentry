import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '../src/context/AuthContext';
import { ApiError } from '../src/lib/api';
import { useTheme } from '../src/theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const { login } = useAuth();
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin() {
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.replace('/(tabs)');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.canvas }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.line },
        ]}
      >
        <Text style={[styles.title, { color: colors.ink }]}>Welcome back</Text>
        <Text style={[styles.sub, { color: colors.inkMuted }]}>
          Sign in to access your QR tickets and bookings.
        </Text>

        {error && (
          <View style={[styles.alert, { backgroundColor: colors.dangerBg }]}>
            <Text style={{ color: colors.dangerText, fontSize: 13 }}>
              {error}
            </Text>
          </View>
        )}

        <TextInput
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={colors.inkMuted}
          style={[
            styles.input,
            {
              backgroundColor: colors.canvas,
              borderColor: colors.line,
              color: colors.ink,
            },
          ]}
        />

        <TextInput
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.inkMuted}
          style={[
            styles.input,
            {
              backgroundColor: colors.canvas,
              borderColor: colors.line,
              color: colors.ink,
            },
          ]}
        />

        <Pressable
          disabled={submitting}
          onPress={() => void handleLogin()}
          style={styles.mintBtn}
        >
          <Text style={styles.mintBtnText}>
            {submitting ? 'Signing in...' : 'Sign In'}
          </Text>
        </Pressable>

        <Pressable onPress={() => router.replace('/register')}>
          <Text style={[styles.linkText, { color: colors.inkMuted }]}>
            New to MakeMyEntry? Create an account
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, justifyContent: 'center', padding: 18 },
  card: { borderRadius: 24, borderWidth: 1, padding: 24, gap: 14 },
  title: { fontSize: 24, fontWeight: '800' },
  sub: { fontSize: 13 },
  alert: { padding: 12, borderRadius: 14 },
  input: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  mintBtn: {
    backgroundColor: '#4ADE80',
    paddingVertical: 14,
    borderRadius: 999,
    alignItems: 'center',
    marginTop: 4,
  },
  mintBtnText: { color: '#0D1510', fontSize: 14, fontWeight: '700' },
  linkText: { fontSize: 13, textAlign: 'center', marginTop: 6 },
});
