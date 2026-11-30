import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  formatCalendarDateShort,
  formatCalendarDateString,
  formatMinorUnits,
  getAccountTypeLabel,
  minorUnitsToDecimalInput,
  normalizeDecimalInput,
  parseDateInputToIso,
  parseDecimalToMinorUnits,
  resolveCommitmentDueDate,
  type Account,
  type RecurringCommitment,
} from '@repo/contracts';

import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import {
  useRecordCommitmentAdvance,
  useUndoCommitmentAdvance,
} from '@/features/transactions/hooks/use-transactions';

export interface CashAdvanceModalProps {
  visible: boolean;
  commitment: RecurringCommitment | null;
  accounts: readonly Account[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

/**
 * Modal for recording or undoing a cash advance ("bale") against a recurring commitment.
 */
export function CashAdvanceModal({
  visible,
  commitment,
  accounts,
  onClose,
  onSaved,
}: CashAdvanceModalProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;
  const modalWidth = Math.min(Math.max(windowWidth - 32, 280), 520);

  const recordAdvanceMutation = useRecordCommitmentAdvance();
  const undoAdvanceMutation = useUndoCommitmentAdvance();
  const isPending = recordAdvanceMutation.isPending || undoAdvanceMutation.isPending;

  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState(() =>
    formatCalendarDateString(new Date()),
  );
  const [accountId, setAccountId] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [confirmUndoAdvance, setConfirmUndoAdvance] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  const liquidAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          a.accountType !== 'CREDIT_CARD' &&
          (!commitment || a.currency === commitment.currency),
      ),
    [accounts, commitment],
  );

  useEffect(() => {
    if (!visible || !commitment) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = commitment.id;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;
    setAmountInput('');
    setDateInput(formatCalendarDateString(new Date()));
    const fallbackAccount =
      liquidAccounts.find((a) => a.id === commitment.accountId)?.id ??
      liquidAccounts[0]?.id ??
      '';
    setAccountId(fallbackAccount);
    setNoteInput('');
    setConfirmUndoAdvance(false);
    setErrorMsg(null);
  }, [visible, commitment, liquidAccounts]);

  if (!commitment) {
    return null;
  }

  const currentCreditMinor = commitment.advanceCreditMinor ?? 0;
  const parsedRawMinor = parseDecimalToMinorUnits(amountInput);
  const parsedAmountMinor =
    parsedRawMinor !== null && parsedRawMinor > 0 ? parsedRawMinor : null;
  const newCreditMinor = currentCreditMinor + (parsedAmountMinor ?? 0);
  const netDueAfter = Math.max(0, commitment.amountMinor - newCreditMinor);
  const surplusCreditAfter = Math.max(0, newCreditMinor - commitment.amountMinor);
  const nextDueDate = resolveCommitmentDueDate(commitment);
  const nextDueLabel = formatCalendarDateShort(nextDueDate);

  const quickPresets = [
    { label: '500', amountMinor: 50_000 },
    { label: '1,000', amountMinor: 100_000 },
    {
      label: `Full (${formatMinorUnits(commitment.amountMinor, commitment.currency)})`,
      amountMinor: commitment.amountMinor,
    },
  ];

  const handleSave = async () => {
    const parsedMinor = parseDecimalToMinorUnits(amountInput);
    if (parsedMinor === null || parsedMinor <= 0) {
      setErrorMsg('Please enter an advance amount greater than 0.');
      return;
    }

    const occurredAt = parseDateInputToIso(dateInput);
    if (!occurredAt) {
      setErrorMsg('Please enter a valid date in YYYY-MM-DD format.');
      return;
    }

    const targetAccountId = accountId || liquidAccounts[0]?.id;
    if (!targetAccountId) {
      setErrorMsg(
        `Please add a liquid account in ${commitment.currency} to record a cash advance.`,
      );
      return;
    }

    setErrorMsg(null);
    try {
      await recordAdvanceMutation.mutateAsync({
        commitmentId: commitment.id,
        amountMinor: parsedMinor,
        accountId: targetAccountId,
        occurredAt,
        ...(noteInput.trim() ? { note: noteInput.trim() } : {}),
      });
      onSaved(
        `Recorded ${formatMinorUnits(parsedMinor, commitment.currency)} cash advance for ${commitment.name}.`,
      );
      onClose();
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Could not record cash advance. Please try again.'),
      );
    }
  };

  const handleConfirmUndo = async () => {
    setErrorMsg(null);
    try {
      await undoAdvanceMutation.mutateAsync(commitment.id);
      setConfirmUndoAdvance(false);
      onSaved(`Undid last cash advance for ${commitment.name}.`);
      onClose();
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Could not undo last cash advance. Please try again.'),
      );
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isPending) onClose();
      }}
    >
      <SafeAreaView
        className="flex-1 bg-black/50"
        edges={['top', 'bottom', 'left', 'right']}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          className="flex-1 items-center justify-center p-4"
        >
          <Pressable
            onPress={() => {
              if (!isPending) onClose();
            }}
            disabled={isPending}
            accessibilityRole="button"
            accessibilityLabel="Close cash advance dialog"
            className="absolute inset-0"
          />

          <View
            style={{ width: modalWidth, maxHeight: '90%' }}
            className="relative z-10 rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden"
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                padding: isWide ? 24 : 20,
                gap: 16,
              }}
            >
              {/* Header */}
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <ThemedText
                    accessibilityRole="header"
                    className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    Record Cash Advance
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    {commitment.name}
                    {currentCreditMinor > 0
                      ? ` · Current advance: ${formatMinorUnits(currentCreditMinor, commitment.currency)}`
                      : ''}
                  </ThemedText>
                </View>

                <Pressable
                  onPress={onClose}
                  disabled={isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Close
                  </ThemedText>
                </Pressable>
              </View>

              {errorMsg ? (
                <View
                  accessibilityRole="alert"
                  className="p-3 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark"
                >
                  <ThemedText className="text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                    {errorMsg}
                  </ThemedText>
                </View>
              ) : null}

              {/* Quick Amount Chips */}
              <View className="gap-2">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Quick Amounts
                </ThemedText>
                <View className="flex-row flex-wrap items-center gap-2">
                  {quickPresets.map((preset) => {
                    const isSelected = parsedAmountMinor === preset.amountMinor;
                    return (
                      <Pressable
                        key={preset.label}
                        onPress={() => {
                          setAmountInput(minorUnitsToDecimalInput(preset.amountMinor));
                          if (errorMsg) setErrorMsg(null);
                        }}
                        disabled={isPending}
                        accessibilityRole="button"
                        accessibilityLabel={`Set advance amount ${preset.label}`}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl border items-center justify-center ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                            : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark active:opacity-75'
                        }`}
                      >
                        <ThemedText
                          numeric
                          style={TABULAR_NUMS_STYLE}
                          className={`text-xs font-bold ${
                            isSelected
                              ? 'text-brand-500 dark:text-brand-400'
                              : 'text-ledger-ink dark:text-ledger-ink-dark'
                          }`}
                        >
                          {preset.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Amount Input */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Advance Amount ({commitment.currency})
                </ThemedText>
                <TextInput
                  value={amountInput}
                  onChangeText={(text) => {
                    setAmountInput(normalizeDecimalInput(text));
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="0.00"
                  placeholderTextColor={theme.textMuted}
                  accessibilityLabel="Cash advance amount"
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  editable={!isPending}
                  style={TABULAR_NUMS_STYLE}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-base font-bold"
                />
              </View>

              {/* Live Preview Banner */}
              <View className="px-3.5 py-2.5 rounded-xl bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border border-ledger-border dark:border-ledger-border-dark gap-1">
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-xs font-bold text-ledger-pine dark:text-ledger-pine-dark"
                >
                  New advance credit:{' '}
                  {formatMinorUnits(newCreditMinor, commitment.currency)}
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-xs font-medium text-ledger-pine dark:text-ledger-pine-dark"
                >
                  {netDueAfter > 0
                    ? `Remaining cash due on ${nextDueLabel}: ${formatMinorUnits(netDueAfter, commitment.currency)}`
                    : `Covers ${nextDueLabel} in full with ${formatMinorUnits(surplusCreditAfter, commitment.currency)} remaining credit`}
                </ThemedText>
              </View>

              {/* Date Input */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Advance Date (YYYY-MM-DD)
                </ThemedText>
                <TextInput
                  value={dateInput}
                  onChangeText={(text) => {
                    setDateInput(text);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.textMuted}
                  accessibilityLabel="Advance date"
                  keyboardType="numbers-and-punctuation"
                  editable={!isPending}
                  style={TABULAR_NUMS_STYLE}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm font-medium"
                />
              </View>

              {/* Pay From Account */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Pay From Account
                </ThemedText>
                {liquidAccounts.length === 0 ? (
                  <View className="p-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
                    <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                      No liquid {commitment.currency} accounts available.
                    </ThemedText>
                  </View>
                ) : (
                  <View className="flex-row flex-wrap gap-2">
                    {liquidAccounts.map((acc) => {
                      const isSelected = accountId === acc.id;
                      return (
                        <Pressable
                          key={acc.id}
                          onPress={() => setAccountId(acc.id)}
                          disabled={isPending}
                          accessibilityRole="button"
                          accessibilityLabel={`Pay from ${acc.name}`}
                          accessibilityState={{ selected: isSelected }}
                          className={`min-h-[44px] px-3.5 py-2 rounded-xl border justify-center ${
                            isSelected
                              ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                              : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark active:opacity-75'
                          }`}
                        >
                          <ThemedText
                            className={`text-xs font-semibold ${
                              isSelected
                                ? 'text-brand-500 dark:text-brand-400'
                                : 'text-ledger-ink dark:text-ledger-ink-dark'
                            }`}
                          >
                            {acc.name} · {getAccountTypeLabel(acc.accountType)}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>

              {/* Optional Note */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Note (Optional)
                </ThemedText>
                <TextInput
                  value={noteInput}
                  onChangeText={setNoteInput}
                  placeholder="e.g. Early cash advance"
                  placeholderTextColor={theme.textMuted}
                  accessibilityLabel="Advance note"
                  maxLength={280}
                  editable={!isPending}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm"
                />
              </View>

              {/* Two-step Undo Last Advance */}
              {commitment.lastAdvanceTransactionId &&
              commitment.lastAdvanceAmountMinor ? (
                <View className="pt-2 border-t border-ledger-border dark:border-ledger-border-dark gap-2">
                  {!confirmUndoAdvance ? (
                    <Pressable
                      onPress={() => setConfirmUndoAdvance(true)}
                      disabled={isPending}
                      accessibilityRole="button"
                      accessibilityLabel={`Undo last advance of ${formatMinorUnits(commitment.lastAdvanceAmountMinor, commitment.currency)}`}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                    >
                      <ThemedText
                        numeric
                        style={TABULAR_NUMS_STYLE}
                        className="text-xs font-bold text-ledger-ochre dark:text-ledger-ochre-dark"
                      >
                        Undo Last Advance (
                        {formatMinorUnits(
                          commitment.lastAdvanceAmountMinor,
                          commitment.currency,
                        )}
                        )
                      </ThemedText>
                    </Pressable>
                  ) : (
                    <View className="flex-row gap-2.5">
                      <Pressable
                        onPress={() => setConfirmUndoAdvance(false)}
                        disabled={isPending}
                        accessibilityRole="button"
                        accessibilityLabel="Cancel undo last advance"
                        className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                      >
                        <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                          Cancel
                        </ThemedText>
                      </Pressable>
                      <Pressable
                        onPress={handleConfirmUndo}
                        disabled={isPending}
                        accessibilityRole="button"
                        accessibilityLabel="Confirm undo last advance"
                        className={`flex-1 min-h-[44px] py-2.5 rounded-xl bg-ledger-ochre dark:bg-ledger-ochre-dark items-center justify-center active:opacity-85 ${
                          isPending ? 'opacity-70' : ''
                        }`}
                      >
                        {undoAdvanceMutation.isPending ? (
                          <ActivityIndicator size="small" color={theme.onPrimary} />
                        ) : (
                          <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                            Confirm Undo
                          </ThemedText>
                        )}
                      </Pressable>
                    </View>
                  )}
                </View>
              ) : null}

              {/* Footer Actions */}
              <View className="flex-row gap-2.5 pt-2 border-t border-ledger-border dark:border-ledger-border-dark">
                <Pressable
                  onPress={onClose}
                  disabled={isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel cash advance"
                  className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                    Cancel
                  </ThemedText>
                </Pressable>

                <Pressable
                  onPress={handleSave}
                  disabled={isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Save cash advance"
                  className={`flex-1 min-h-[44px] py-2.5 rounded-xl bg-brand-500 active:bg-brand-600 dark:bg-brand-400 items-center justify-center ${
                    isPending ? 'opacity-70' : ''
                  }`}
                >
                  {recordAdvanceMutation.isPending ? (
                    <ActivityIndicator size="small" color={theme.onPrimary} />
                  ) : (
                    <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-brand-900">
                      Save Advance
                    </ThemedText>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
