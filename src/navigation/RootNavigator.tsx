import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import type { RootStackParamList, TabParamList } from './types';
import { useTheme } from '../theme/ThemeProvider';
import { fonts } from '../theme/colors';
import { useSyncStore } from '../store/syncStore';
import HomeScreen from '../screens/HomeScreen';
import TripListScreen from '../screens/TripListScreen';
import PhotoMapScreen from '../screens/PhotoMapScreen';
import SettingsScreen from '../screens/SettingsScreen';
import TripDetailScreen from '../screens/TripDetailScreen';
import TripFormScreen from '../screens/TripFormScreen';
import PhotoDetailScreen from '../screens/PhotoDetailScreen';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

const TAB_ICONS: Record<keyof TabParamList, [React.ComponentProps<typeof Ionicons>['name'], React.ComponentProps<typeof Ionicons>['name']]> = {
  Home: ['compass', 'compass-outline'],
  Trips: ['book', 'book-outline'],
  Map: ['map', 'map-outline'],
  Settings: ['settings', 'settings-outline'],
};

function Tabs() {
  const { colors } = useTheme();
  const pending = useSyncStore((s) => s.pending);
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerTitleStyle: { fontFamily: fonts.heading, fontSize: 20 },
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarIcon: ({ focused, color, size }) => <Ionicons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={size} color={color} />,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'TravelJournal' }} />
      <Tab.Screen name="Trips" component={TripListScreen} options={{ title: 'Trip Logs' }} />
      <Tab.Screen name="Map" component={PhotoMapScreen} options={{ title: 'Photo Map', headerShown: false }} />
      <Tab.Screen
        name="Settings"
        component={SettingsScreen}
        options={{ tabBarBadge: pending > 0 ? pending : undefined, tabBarBadgeStyle: { backgroundColor: colors.warning } }}
      />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { colors } = useTheme();
  return (
    <Stack.Navigator
      screenOptions={{
        headerTitleStyle: { fontFamily: fonts.heading },
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.primary,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
      <Stack.Screen name="TripDetail" component={TripDetailScreen} options={{ title: 'Trip' }} />
      <Stack.Screen name="TripForm" component={TripFormScreen} options={{ presentation: 'modal', title: 'Trip' }} />
      <Stack.Screen name="PhotoDetail" component={PhotoDetailScreen} options={{ title: 'Photo' }} />
    </Stack.Navigator>
  );
}
