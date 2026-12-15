import type { ComponentProps } from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/theme/tokens';

function renderTabIcon(name: ComponentProps<typeof Ionicons>['name']) {
  return ({ color, size }: { color: unknown; size: number }) => (
    <Ionicons
      name={name}
      size={size}
      color={typeof color === 'string' ? color : undefined}
    />
  );
}

export default function TabsLayout() {
  const { colors } = useTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.inkMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.line,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Discover',
          tabBarIcon: renderTabIcon('compass-outline'),
        }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: 'Bookings',
          tabBarIcon: renderTabIcon('calendar-outline'),
        }}
      />
      <Tabs.Screen
        name="tickets"
        options={{
          title: 'Tickets',
          tabBarStyle: {
            backgroundColor: '#0D1510',
            borderTopColor: 'rgba(255,255,255,0.1)',
            height: 62,
            paddingBottom: 8,
            paddingTop: 6,
          },
          tabBarActiveTintColor: '#4ADE80',
          tabBarInactiveTintColor: 'rgba(255,255,255,0.55)',
          tabBarIcon: renderTabIcon('ticket-outline'),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: renderTabIcon('person-outline'),
        }}
      />
    </Tabs>
  );
}
