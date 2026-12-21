import { useEffect, useRef, useState } from 'react';
import {
  Tabs,
  TabList,
  TabTrigger,
  TabSlot,
  type TabTriggerSlotProps,
  type TabListProps,
} from 'expo-router/ui';
import { router, Slot, usePathname } from 'expo-router';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/context/auth-context';
import { shouldWarnBeforeSignOut } from '@/features/auth/lib/signout-guard';
import { QuickAddTransactionFab } from '@/features/transactions/components/quick-add-transaction-fab';
import {
  getSyncStatusSnapshot,
  syncNow,
} from '@/features/transactions/sync-engine';
import { useTheme } from '@/hooks/use-theme';
import { AppIcon, type AppIconName } from './app-icon';
import { SyncStatusBadge } from './sync-status-badge';
import { ThemedText } from './themed-text';
import { UnsyncedSignOutModal } from './unsynced-signout-modal';

export default function AppTabs() {
  const { isAuthenticated, user, logout } = useAuth();
  const theme = useTheme();
  const pathname = usePathname();
  const isSettingsActive = pathname === '/settings';
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutWarningCount, setSignOutWarningCount] = useState<number | null>(null);
  const [isSyncingSignOut, setIsSyncingSignOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const signOutInFlightRef = useRef(false);
  const pendingSignOutCheckRef = useRef(false);

  const isDesktop = width >= 768;
  const topNavExtraPadding = Platform.OS === 'web' && insets.top > 0 ? 14 : 0;
  const avatarInitial = (user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase();

  useEffect(() => {
    setMenuOpen(false);
  }, [isDesktop, pathname]);

  useEffect(() => {
    if (!isAuthenticated) {
      setMenuOpen(false);
      setSignOutWarningCount(null);
      setSignOutError(null);
      setIsSyncingSignOut(false);
      pendingSignOutCheckRef.current = false;
      signOutInFlightRef.current = false;
    }
  }, [isAuthenticated]);

  const executeSignOut = async () => {
    if (signOutInFlightRef.current) {
      return;
    }
    signOutInFlightRef.current = true;
    setSignOutWarningCount(null);
    setSignOutError(null);
    try {
      await logout();
      router.replace('/');
    } catch (_error: unknown) {
      router.replace('/');
    } finally {
      signOutInFlightRef.current = false;
    }
  };

  const evaluateSignOut = () => {
    const snapshot = getSyncStatusSnapshot();
    if (!shouldWarnBeforeSignOut(snapshot)) {
      void executeSignOut();
      return;
    }
    setSignOutError(null);
    setSignOutWarningCount(snapshot.pendingCount);
  };

  const requestSignOut = (fromMenu = false) => {
    if (fromMenu && menuOpen) {
      if (Platform.OS === 'ios') {
        pendingSignOutCheckRef.current = true;
        setMenuOpen(false);
        return;
      }
      setMenuOpen(false);
      setTimeout(() => {
        evaluateSignOut();
      }, 0);
      return;
    }
    setMenuOpen(false);
    evaluateSignOut();
  };

  const handleSyncAndSignOut = async () => {
    if (signOutInFlightRef.current) {
      return;
    }
    signOutInFlightRef.current = true;
    setIsSyncingSignOut(true);
    setSignOutError(null);
    try {
      await syncNow();
      const after = getSyncStatusSnapshot();
      if (after.pendingCount === 0 && after.phase !== 'error') {
        setSignOutWarningCount(null);
        setSignOutError(null);
        try {
          await logout();
          router.replace('/');
        } catch (_error: unknown) {
          router.replace('/');
        }
        return;
      }
      setSignOutWarningCount(after.pendingCount);
      setSignOutError(
        after.errorMessage ?? 'Still offline — could not upload pending changes.',
      );
    } finally {
      setIsSyncingSignOut(false);
      signOutInFlightRef.current = false;
    }
  };

  if (!isAuthenticated) {
    return (
      <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
        <Slot />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-ledger-canvas dark:bg-ledger-canvas-dark">
      {!isDesktop && (
        <View
          style={{
            paddingTop: insets.top + topNavExtraPadding,
            paddingLeft: insets.left,
            paddingRight: insets.right,
            backgroundColor: theme.surface,
            borderBottomColor: theme.border,
          }}
          className="bg-ledger-surface dark:bg-ledger-surface-dark border-b border-ledger-border dark:border-ledger-border-dark z-30">
          <View className="min-h-[56px] px-4 py-1.5 flex-row items-center justify-between gap-3">
            <View className="flex-row items-center gap-2 flex-1 min-w-0">
              <AppIcon name="wallet" size={20} color={theme.primary} />
              <ThemedText
                className="text-base font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark flex-1"
                numberOfLines={1}>
                Budget Tracker
              </ThemedText>
            </View>

            <View className="flex-row items-center gap-2 shrink-0">
              <SyncStatusBadge iconOnly />
              <Pressable
                onPress={() => {
                  setMenuOpen((prev) => !prev);
                }}
                accessibilityRole="button"
                accessibilityLabel={
                  menuOpen ? 'Close navigation menu' : 'Open navigation menu'
                }
                accessibilityState={{ expanded: menuOpen }}
                className={`w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl border items-center justify-center active:opacity-75 ${
                  menuOpen || isSettingsActive
                    ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                    : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                }`}>
                <AppIcon
                  name={menuOpen ? 'close' : 'menu'}
                  size={20}
                  color={menuOpen || isSettingsActive ? theme.primary : theme.text}
                />
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {!isDesktop && (
        <Modal
          visible={menuOpen}
          transparent
          animationType="fade"
          onDismiss={() => {
            if (pendingSignOutCheckRef.current) {
              pendingSignOutCheckRef.current = false;
              evaluateSignOut();
            }
          }}
          onRequestClose={() => {
            setMenuOpen(false);
          }}>
          <View className="flex-1">
            <Pressable
              onPress={() => {
                setMenuOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Close navigation menu"
              className="flex-1 bg-black/20 dark:bg-black/45"
            />
            <View
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                top: insets.top + topNavExtraPadding + 62,
                right: Math.max(16, insets.right + 16),
                left: Math.max(16, insets.left + 16),
                alignItems: 'flex-end',
              }}>
              <View
                style={[
                  {
                    backgroundColor: theme.surface,
                    borderColor: theme.border,
                  },
                  Platform.OS === 'web'
                    ? {
                        boxShadow: '0 10px 28px rgba(0, 0, 0, 0.14)',
                      }
                    : {
                        shadowColor: theme.text,
                        shadowOffset: { width: 0, height: 6 },
                        shadowOpacity: 0.16,
                        shadowRadius: 14,
                        elevation: 8,
                      },
                ]}
                className="w-[224px] rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
                {(user?.name || user?.email) && (
                  <View className="px-3.5 py-3 border-b border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-2.5">
                    <View className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-ledger-border-dark items-center justify-center shrink-0">
                      <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
                        {avatarInitial}
                      </ThemedText>
                    </View>
                    <View className="flex-1 min-w-0">
                      <ThemedText
                        className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                        numberOfLines={1}>
                        {user?.name ?? 'Signed in'}
                      </ThemedText>
                      <ThemedText
                        className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
                        numberOfLines={1}>
                        {user?.email ?? 'User'}
                      </ThemedText>
                    </View>
                  </View>
                )}

                <View className="p-1.5 gap-1">
                  <Pressable
                    onPress={() => {
                      setMenuOpen(false);
                      if (!isSettingsActive) {
                        router.navigate('/settings');
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Settings"
                    accessibilityState={{ selected: isSettingsActive }}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl flex-row items-center gap-3 active:opacity-75 ${
                      isSettingsActive
                        ? 'bg-brand-50 dark:bg-brand-950'
                        : 'hover:bg-ledger-subtle dark:hover:bg-ledger-subtle-dark'
                    }`}>
                    <AppIcon
                      name="settings"
                      size={18}
                      color={isSettingsActive ? theme.primary : theme.textSecondary}
                    />
                    <ThemedText
                      className={`text-sm font-semibold ${
                        isSettingsActive
                          ? 'text-brand-500 dark:text-brand-400'
                          : 'text-ledger-ink dark:text-ledger-ink-dark'
                      }`}>
                      Settings
                    </ThemedText>
                  </Pressable>

                  <Pressable
                    onPress={() => requestSignOut(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Sign Out"
                    className="min-h-[44px] px-3 py-2.5 rounded-xl flex-row items-center gap-3 hover:bg-ledger-terracotta-soft dark:hover:bg-ledger-terracotta-dark-soft active:opacity-75">
                    <AppIcon name="logout" size={18} color={theme.negative} />
                    <ThemedText className="text-sm font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                      Sign Out
                    </ThemedText>
                  </Pressable>
                </View>
              </View>
            </View>
          </View>
        </Modal>
      )}

      <Tabs
        key="auth-tabs"
        options={{ backBehavior: 'history' }}
        style={{
          flex: 1,
          flexDirection: isDesktop ? 'row' : 'column-reverse',
        }}>
        <TabList asChild>
          <NavigationTabList
            isDesktop={isDesktop}
            onRequestSignOut={() => requestSignOut(false)}
          >
            <TabTrigger name="dashboard" href="/dashboard" asChild>
              <NavTabItem
                label="Home"
                icon="dashboard"
                isDesktop={isDesktop}
              />
            </TabTrigger>
            <TabTrigger name="transactions" href="/transactions" asChild>
              <NavTabItem
                label="Spending"
                icon="expenses"
                isDesktop={isDesktop}
              />
            </TabTrigger>
            <TabTrigger name="debts" href="/debts" asChild>
              <NavTabItem
                label="Debts"
                icon="loan"
                isDesktop={isDesktop}
              />
            </TabTrigger>
            <TabTrigger name="accounts" href="/accounts" asChild>
              <NavTabItem
                label="Accounts"
                icon="accounts"
                isDesktop={isDesktop}
              />
            </TabTrigger>
          </NavigationTabList>
        </TabList>

        <TabList asChild style={{ display: 'none' }}>
          <View
            style={{ display: 'none' }}
            pointerEvents="none"
            accessible={false}
            importantForAccessibility="no-hide-descendants">
            <TabTrigger name="settings" href="/settings" />
          </View>
        </TabList>

        <TabSlot style={{ flex: 1, minWidth: 0, minHeight: 0 }} />
      </Tabs>

      <QuickAddTransactionFab hidden={isSettingsActive} />

      <UnsyncedSignOutModal
        visible={signOutWarningCount !== null}
        pendingCount={signOutWarningCount ?? 0}
        isSyncing={isSyncingSignOut}
        errorMessage={signOutError}
        onSyncAndSignOut={() => {
          void handleSyncAndSignOut();
        }}
        onDiscardAndSignOut={() => {
          void executeSignOut();
        }}
        onCancel={() => {
          if (!isSyncingSignOut) {
            setSignOutWarningCount(null);
            setSignOutError(null);
          }
        }}
      />
    </View>
  );
}

type NavTabItemProps = TabTriggerSlotProps & {
  label: string;
  icon: AppIconName;
  isDesktop: boolean;
};

export function NavTabItem({
  isFocused,
  label,
  icon,
  isDesktop,
  onPress,
  style,
  ...rest
}: NavTabItemProps) {
  const theme = useTheme();
  const { ref: _ref, ...pressableProps } = rest as Omit<
    NavTabItemProps,
    'isFocused' | 'label' | 'icon' | 'isDesktop' | 'onPress' | 'style'
  >;

  const focused = Boolean(isFocused);
  const iconColor = focused ? theme.primary : theme.textSecondary;
  const slotStyle = typeof style === 'function' ? undefined : style;

  if (!isDesktop) {
    return (
      <Pressable
        {...pressableProps}
        onPress={onPress}
        accessibilityRole="tab"
        accessibilityLabel={label}
        accessibilityState={{ selected: focused }}
        style={StyleSheet.flatten([
          slotStyle,
          {
            flex: 1,
            flexBasis: 0,
            minWidth: 0,
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          },
        ])}
        className={`flex-1 min-w-0 min-h-[52px] py-1.5 px-1.5 rounded-xl flex-col items-center justify-center gap-1 ${
          focused
            ? 'bg-brand-50 dark:bg-brand-950'
            : 'active:opacity-75'
        }`}>
        <AppIcon name={icon} size={20} color={iconColor} />
        <ThemedText
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          className={`text-[11px] text-center ${
            focused
              ? 'font-bold text-brand-500 dark:text-brand-400'
              : 'font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
          }`}>
          {label}
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <Pressable
      {...pressableProps}
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: focused }}
      style={StyleSheet.flatten([
        slotStyle,
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-start',
        },
      ])}
      className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl flex-row items-center justify-start gap-2.5 ${
        focused
          ? 'bg-brand-50 dark:bg-brand-950 border border-brand-200/70 dark:border-ledger-border-dark'
          : 'border border-transparent hover:bg-ledger-selected/70 dark:hover:bg-ledger-selected-dark active:opacity-75'
      }`}>
      <AppIcon name={icon} size={18} color={iconColor} />
      <ThemedText
        className={`text-sm ${
          focused
            ? 'font-semibold text-brand-500 dark:text-brand-400'
            : 'font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
        }`}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

type NavigationTabListProps = TabListProps & {
  isDesktop: boolean;
  onRequestSignOut: () => void;
};

export function NavigationTabList({
  style,
  children,
  isDesktop,
  onRequestSignOut,
  ...restProps
}: NavigationTabListProps) {
  const { user } = useAuth();
  const theme = useTheme();
  const pathname = usePathname();
  const isSettingsActive = pathname === '/settings';
  const insets = useSafeAreaInsets();
  const avatarInitial = (user?.name?.[0] ?? user?.email?.[0] ?? 'U').toUpperCase();

  if (!isDesktop) {
    return (
      <View
        {...restProps}
        style={StyleSheet.flatten([
          style,
          {
            width: '100%',
            paddingBottom: Math.max(12, insets.bottom),
            paddingLeft: Math.max(12, insets.left + 12),
            paddingRight: Math.max(12, insets.right + 12),
            paddingTop: 8,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
          },
        ])}
        className="bg-ledger-surface dark:bg-ledger-surface-dark border-t border-ledger-border dark:border-ledger-border-dark z-20">
        {children}
      </View>
    );
  }

  return (
    <View
      {...restProps}
      style={StyleSheet.flatten([
        style,
        {
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: 240,
          flexShrink: 0,
          height: '100%',
        },
      ])}
      className="bg-ledger-subtle dark:bg-ledger-surface-dark border-r border-ledger-border dark:border-ledger-border-dark">
      {/* Brand Header */}
      <View className="px-4 pt-5 pb-4 border-b border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-2.5">
        <View className="w-8 h-8 rounded-xl bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-ledger-border-dark items-center justify-center shrink-0">
          <AppIcon name="wallet" size={16} color={theme.primary} />
        </View>
        <View className="flex-1 min-w-0">
          <ThemedText
            className="text-sm font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}>
            Budget Tracker
          </ThemedText>
          <ThemedText
            className="text-xs text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
            numberOfLines={1}>
            Money & Debts
          </ThemedText>
        </View>
      </View>

      {/* Navigation Links */}
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 16, gap: 4 }}>
        {children}
      </ScrollView>

      {/* Account & Sign Out Footer */}
      <View className="p-3 border-t border-ledger-border dark:border-ledger-border-dark gap-2.5">
        <View className="items-start">
          <SyncStatusBadge />
        </View>

        <View className="px-3 py-2.5 rounded-xl bg-ledger-surface dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-2.5">
          <View className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-ledger-border-dark items-center justify-center shrink-0">
            <ThemedText className="text-xs font-bold text-brand-500 dark:text-brand-400">
              {avatarInitial}
            </ThemedText>
          </View>
          <View className="flex-1 min-w-0">
            <ThemedText
              className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark"
              numberOfLines={1}>
              {user?.name ?? 'Signed in'}
            </ThemedText>
            <ThemedText
              className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted"
              numberOfLines={1}>
              {user?.email ?? 'User'}
            </ThemedText>
          </View>
        </View>

        <Pressable
          onPress={() => {
            if (!isSettingsActive) {
              router.navigate('/settings');
            }
          }}
          accessibilityRole="button"
          accessibilityLabel="Settings"
          accessibilityState={{ selected: isSettingsActive }}
          className={`w-full min-h-[44px] px-3 py-2 rounded-xl flex-row items-center justify-center gap-2 active:opacity-75 ${
            isSettingsActive
              ? 'bg-brand-50 dark:bg-brand-950 border border-brand-500 dark:border-brand-400'
              : 'bg-ledger-surface dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark'
          }`}>
          <AppIcon
            name="settings"
            size={14}
            color={isSettingsActive ? theme.primary : theme.textSecondary}
          />
          <ThemedText
            className={`text-xs font-semibold ${
              isSettingsActive
                ? 'text-brand-500 dark:text-brand-400'
                : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
            }`}>
            Settings
          </ThemedText>
        </Pressable>

        <Pressable
          onPress={onRequestSignOut}
          accessibilityRole="button"
          accessibilityLabel="Sign Out"
          className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-ledger-border dark:border-ledger-border-dark bg-ledger-surface dark:bg-ledger-subtle-dark flex-row items-center justify-center gap-2 active:opacity-75">
          <AppIcon name="logout" size={14} color={theme.textSecondary} />
          <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Sign Out
          </ThemedText>
        </Pressable>
      </View>
    </View>
  );
}
