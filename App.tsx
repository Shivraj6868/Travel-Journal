import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { initContainer } from './src/app/container';
import { RootNavigator } from './src/navigation/RootNavigator';
import { ThemeProvider, useTheme } from './src/theme/ThemeProvider';
import { useSettingsStore } from './src/store/settingsStore';
import { useSyncLifecycle } from './src/hooks/useSyncLifecycle';
import { configureNotifications } from './src/services/notifications';

configureNotifications();

function SyncLifecycle() {
  useSyncLifecycle();
  return null;
}

function Shell() {
  const { navTheme, isDark, colors } = useTheme();
  const hydrated = useSettingsStore((s) => s.hydrated);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Open SQLite + run migrations. No network involved: the app is usable immediately.
    initContainer()
      .then(() => setReady(true))
      .catch((e) => setError(String(e?.message ?? e)));
  }, []);

  if (error) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.bg }}>
        <Text style={{ color: colors.danger, textAlign: 'center' }}>Could not open the local database:{'\n'}{error}</Text>
      </View>
    );
  }
  if (!ready || !hydrated) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  return (
    <NavigationContainer theme={navTheme}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <SyncLifecycle />
      <RootNavigator />
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <Shell />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
