import { Redirect, router } from 'expo-router';
import { DEFAULT_CURRENCY_SYMBOL } from '@repo/contracts';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/common/components/themed-text';
import { LoginForm } from '@/features/auth/components/login-form';
import { useAuth } from '@/features/auth/context/auth-context';
import { useTheme } from '@/hooks/use-theme';

export function LoginScreen() {
  const { isAuthenticated, isHydrating } = useAuth();
  const theme = useTheme();

  if (isHydrating) {
    return (
      <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark items-center justify-center">
        <SafeAreaView className="flex-1 items-center justify-center">
          <ActivityIndicator color={theme.primary} size="large" />
        </SafeAreaView>
      </View>
    );
  }

  if (isAuthenticated) {
    return <Redirect href="/dashboard" />;
  }

  return (
    <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      <SafeAreaView className="flex-1" style={{ flex: 1 }} edges={['top', 'bottom', 'left', 'right']}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          className="flex-1">
          <ScrollView
            className="flex-1"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: 'center',
              alignItems: 'center',
              paddingVertical: 24,
              paddingHorizontal: 16,
            }}
            keyboardShouldPersistTaps="handled">
            <View
              className="w-full max-w-[440px] self-center rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark p-6 sm:p-8 border border-ledger-border dark:border-ledger-border-dark"
              style={{ width: '100%', maxWidth: 440, alignSelf: 'center' }}>
              <View className="items-center mb-6">
                <View className="w-14 h-14 rounded-2xl bg-brand-500 dark:bg-brand-400 items-center justify-center mb-4">
                  <ThemedText className="text-ledger-canvas dark:text-ledger-canvas-dark text-2xl font-bold leading-none">
                    {DEFAULT_CURRENCY_SYMBOL}
                  </ThemedText>
                </View>

                <ThemedText
                  accessibilityRole="header"
                  className="text-2xl font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark text-center">
                  Welcome back
                </ThemedText>
                <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center mt-1">
                  Sign in to your personal ledger
                </ThemedText>
              </View>

              <LoginForm
                onSuccess={() => {
                  router.replace('/dashboard');
                }}
              />

              <View className="flex-row items-center justify-center mt-5 pt-3 border-t border-ledger-border dark:border-ledger-border-dark">
                <ThemedText className="text-sm text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Don&apos;t have an account?{' '}
                </ThemedText>
                <Pressable
                  onPress={() => router.push('/register')}
                  accessibilityRole="button"
                  accessibilityLabel="Create one"
                  hitSlop={{ top: 12, bottom: 12, left: 10, right: 10 }}
                  className="min-h-[44px] min-w-[44px] px-1.5 justify-center active:opacity-75">
                  <ThemedText className="text-sm font-semibold text-brand-500 dark:text-brand-400">
                    Create one
                  </ThemedText>
                </Pressable>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}
