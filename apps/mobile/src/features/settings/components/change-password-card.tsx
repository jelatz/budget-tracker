import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native';

import { ThemedText } from '@/common/components/themed-text';
import { useTheme } from '@/common/hooks/use-theme';
import { useChangePassword } from '../hooks/use-change-password';

export function ChangePasswordCard() {
  const theme = useTheme();
  const changePasswordMutation = useChangePassword();

  const newPasswordRef = useRef<TextInputInstance>(null);
  const confirmPasswordRef = useRef<TextInputInstance>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [currentPasswordError, setCurrentPasswordError] = useState<string | null>(
    null,
  );
  const [newPasswordError, setNewPasswordError] = useState<string | null>(null);
  const [confirmPasswordError, setConfirmPasswordError] = useState<string | null>(
    null,
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async () => {
    const nextCurrentError =
      currentPassword.length >= 6
        ? null
        : 'Current password must be at least 6 characters long.';

    let nextNewError: string | null = null;
    if (newPassword.length < 8) {
      nextNewError = 'New password must be at least 8 characters long.';
    } else if (newPassword === currentPassword) {
      nextNewError = 'New password must be different from your current password.';
    }

    const nextConfirmError =
      confirmPassword === newPassword ? null : 'Passwords do not match.';

    setCurrentPasswordError(nextCurrentError);
    setNewPasswordError(nextNewError);
    setConfirmPasswordError(nextConfirmError);
    setFormError(null);
    setSuccessMessage(null);

    if (nextCurrentError || nextNewError || nextConfirmError) {
      return;
    }

    try {
      await changePasswordMutation.mutateAsync({
        currentPassword,
        newPassword,
      });

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setCurrentPasswordError(null);
      setNewPasswordError(null);
      setConfirmPasswordError(null);
      setFormError(null);
      setSuccessMessage('Password updated successfully.');
    } catch (error: unknown) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Failed to update password. Please try again.';
      setFormError(message);
    }
  };

  return (
    <View className="p-5 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark gap-4">
      <View className="gap-1">
        <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
          Change Password
        </ThemedText>
        <ThemedText className="text-xs leading-4 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Update your account password. Other active sessions will be signed out.
        </ThemedText>
      </View>

      {successMessage ? (
        <View className="px-4 py-3 rounded-xl bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border border-ledger-border dark:border-ledger-border-dark flex-row items-center justify-between gap-2.5">
          <ThemedText className="flex-1 text-xs font-semibold text-ledger-pine dark:text-ledger-pine-dark">
            {successMessage}
          </ThemedText>
          <Pressable
            onPress={() => setSuccessMessage(null)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss notification"
            className="min-h-[44px] px-2.5 items-center justify-center active:opacity-75">
            <ThemedText className="text-xs font-bold text-ledger-pine dark:text-ledger-pine-dark">
              Dismiss
            </ThemedText>
          </Pressable>
        </View>
      ) : null}

      {formError ? (
        <View
          accessibilityRole="alert"
          className="px-4 py-3 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-terracotta/30 dark:border-ledger-terracotta-dark/40">
          <ThemedText className="text-sm font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark leading-5">
            {formError}
          </ThemedText>
        </View>
      ) : null}

      <View className="gap-1.5">
        <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Current password
        </ThemedText>
        <View
          className={`h-12 px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border ${
            currentPasswordError
              ? 'border-ledger-terracotta dark:border-ledger-terracotta-dark'
              : 'border-ledger-border dark:border-ledger-border-dark'
          } flex-row items-center justify-between`}>
          <TextInput
            value={currentPassword}
            onChangeText={(text) => {
              setCurrentPassword(text);
              if (currentPasswordError) setCurrentPasswordError(null);
              if (formError) setFormError(null);
              if (successMessage) setSuccessMessage(null);
            }}
            placeholder="Enter current password"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Current password"
            secureTextEntry={!showCurrentPassword}
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => newPasswordRef.current?.focus()}
            editable={!changePasswordMutation.isPending}
            className="flex-1 h-full text-ledger-ink dark:text-ledger-ink-dark text-base"
          />
          <Pressable
            onPress={() => setShowCurrentPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={
              showCurrentPassword ? 'Hide current password' : 'Show current password'
            }
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="ml-2 min-h-[44px] min-w-[44px] px-1.5 items-center justify-center active:opacity-70">
            <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              {showCurrentPassword ? 'Hide' : 'Show'}
            </ThemedText>
          </Pressable>
        </View>
        {currentPasswordError ? (
          <ThemedText
            accessibilityRole="alert"
            className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark mt-0.5">
            {currentPasswordError}
          </ThemedText>
        ) : null}
      </View>

      <View className="gap-1.5">
        <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          New password
        </ThemedText>
        <View
          className={`h-12 px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border ${
            newPasswordError
              ? 'border-ledger-terracotta dark:border-ledger-terracotta-dark'
              : 'border-ledger-border dark:border-ledger-border-dark'
          } flex-row items-center justify-between`}>
          <TextInput
            ref={newPasswordRef}
            value={newPassword}
            onChangeText={(text) => {
              setNewPassword(text);
              if (newPasswordError) setNewPasswordError(null);
              if (formError) setFormError(null);
              if (successMessage) setSuccessMessage(null);
            }}
            placeholder="Enter new password"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="New password"
            secureTextEntry={!showNewPassword}
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
            editable={!changePasswordMutation.isPending}
            className="flex-1 h-full text-ledger-ink dark:text-ledger-ink-dark text-base"
          />
          <Pressable
            onPress={() => setShowNewPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={
              showNewPassword ? 'Hide new password' : 'Show new password'
            }
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="ml-2 min-h-[44px] min-w-[44px] px-1.5 items-center justify-center active:opacity-70">
            <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              {showNewPassword ? 'Hide' : 'Show'}
            </ThemedText>
          </Pressable>
        </View>
        <ThemedText className="text-xs text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
          Must be at least 8 characters.
        </ThemedText>
        {newPasswordError ? (
          <ThemedText
            accessibilityRole="alert"
            className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark mt-0.5">
            {newPasswordError}
          </ThemedText>
        ) : null}
      </View>

      <View className="gap-1.5">
        <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Confirm new password
        </ThemedText>
        <View
          className={`h-12 px-4 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border ${
            confirmPasswordError
              ? 'border-ledger-terracotta dark:border-ledger-terracotta-dark'
              : 'border-ledger-border dark:border-ledger-border-dark'
          } flex-row items-center justify-between`}>
          <TextInput
            ref={confirmPasswordRef}
            value={confirmPassword}
            onChangeText={(text) => {
              setConfirmPassword(text);
              if (confirmPasswordError) setConfirmPasswordError(null);
              if (formError) setFormError(null);
              if (successMessage) setSuccessMessage(null);
            }}
            placeholder="Re-enter new password"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Confirm new password"
            secureTextEntry={!showConfirmPassword}
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="done"
            onSubmitEditing={() => {
              void handleSubmit();
            }}
            editable={!changePasswordMutation.isPending}
            className="flex-1 h-full text-ledger-ink dark:text-ledger-ink-dark text-base"
          />
          <Pressable
            onPress={() => setShowConfirmPassword((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={
              showConfirmPassword
                ? 'Hide confirm new password'
                : 'Show confirm new password'
            }
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            className="ml-2 min-h-[44px] min-w-[44px] px-1.5 items-center justify-center active:opacity-70">
            <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              {showConfirmPassword ? 'Hide' : 'Show'}
            </ThemedText>
          </Pressable>
        </View>
        {confirmPasswordError ? (
          <ThemedText
            accessibilityRole="alert"
            className="text-xs font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark mt-0.5">
            {confirmPasswordError}
          </ThemedText>
        ) : null}
      </View>

      <Pressable
        onPress={() => {
          void handleSubmit();
        }}
        disabled={changePasswordMutation.isPending}
        accessibilityRole="button"
        accessibilityLabel="Update Password"
        className={`min-h-[44px] py-3 px-4 rounded-xl bg-brand-500 dark:bg-brand-400 active:opacity-90 items-center justify-center mt-1 ${
          changePasswordMutation.isPending ? 'opacity-70' : ''
        }`}>
        {changePasswordMutation.isPending ? (
          <ActivityIndicator color={theme.onPrimary} size="small" />
        ) : (
          <ThemedText className="text-sm font-bold text-ledger-canvas dark:text-ledger-canvas-dark tracking-wide">
            Update Password
          </ThemedText>
        )}
      </Pressable>
    </View>
  );
}
