import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type ThemeMode = 'light' | 'dark';

export interface ThemeColors {
  canvas: string;
  surface: string;
  surfaceMuted: string;
  obsidian: string;
  ink: string;
  inkMuted: string;
  mint: string;
  mintText: string;
  line: string;
  dangerBg: string;
  dangerText: string;
  warningBg: string;
  warningText: string;
}

export const LIGHT_COLORS: ThemeColors = {
  canvas: '#EEF2EE',
  surface: '#FFFFFF',
  surfaceMuted: '#E4EBE5',
  obsidian: '#0D1510',
  ink: '#0D1510',
  inkMuted: '#5B6B60',
  mint: '#4ADE80',
  mintText: '#0D1510',
  line: '#D9E2DA',
  dangerBg: '#FEF2F2',
  dangerText: '#B91C1C',
  warningBg: '#FEF3C7',
  warningText: '#92400E',
};

export const DARK_COLORS: ThemeColors = {
  canvas: '#0D1510',
  surface: '#152019',
  surfaceMuted: '#1C2A21',
  obsidian: '#090F0B',
  ink: '#F4F7F4',
  inkMuted: '#98AA9E',
  mint: '#4ADE80',
  mintText: '#0D1510',
  line: '#26362C',
  dangerBg: '#450A0A',
  dangerText: '#FECACA',
  warningBg: '#451A03',
  warningText: '#FDE68A',
};

interface ThemeContextValue {
  mode: ThemeMode;
  colors: ThemeColors;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const THEME_KEY = 'mme_mobile_theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setMode] = useState<ThemeMode>(
    systemScheme === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(THEME_KEY);
        if (saved === 'light' || saved === 'dark') {
          setMode(saved);
        }
      } catch {
        // ignore secure-store unavailability
      }
    })();
  }, []);

  const toggleTheme = useCallback(() => {
    setMode((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      void SecureStore.setItemAsync(THEME_KEY, next).catch(() => {});
      return next;
    });
  }, []);

  const colors = mode === 'dark' ? DARK_COLORS : LIGHT_COLORS;

  return (
    <ThemeContext.Provider value={{ mode, colors, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}
