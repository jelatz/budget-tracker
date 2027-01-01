import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  computeCommitmentNetPayment,
  computeInstallmentProgress,
  formatCalendarDateShort,
  formatCommitmentCycleUnit,
  formatCommitmentFrequencyLabel,
  formatCommitmentRateSuffix,
  formatMinorUnits,
  formatPeriodMonthShort,
  getCommitmentDueStatus,
  getRemainingCommitmentDueDatesInMonth,
  isSubMonthlyFrequency,
  resolveCommitmentDueDate,
  type Account,
  type RecurringCommitment,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export interface ObligationDetailSheetProps {
  visible: boolean;
  commitment: RecurringCommitment;
  account?: Account;
  nextPaydayDate: string | null;
  isDeleting?: boolean;
  isUnpaying?: boolean;
  onClose: () => void;
  onPay: () => void;
  onAdvancePay: () => void;
  onCashAdvance?: () => void;
  onUnpay: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function ObligationDetailSheet({
  visible,
  commitment,
  account,
  nextPaydayDate,
  isDeleting = false,
  isUnpaying = false,
  onClose,
  onPay,
  onAdvancePay,
  onCashAdvance,
  onUnpay,
  onEdit,
  onDelete,
}: ObligationDetailSheetProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUndo, setConfirmUndo] = useState(false);
  const handoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      setConfirmDelete(false);
      setConfirmUndo(false);
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      if (handoffTimerRef.current) {
        clearTimeout(handoffTimerRef.current);
      }
    };
  }, []);

  const runAfterClose = (action: () => void) => {
    onClose();
    if (handoffTimerRef.current) {
      clearTimeout(handoffTimerRef.current);
    }
    const delay = Platform.OS === 'ios' ? 160 : 0;
    handoffTimerRef.current = setTimeout(() => {
      handoffTimerRef.current = null;
      action();
    }, delay);
  };

  const dueStatus = getCommitmentDueStatus(commitment);
  const dueDate = resolveCommitmentDueDate(commitment);
  const isLoan = commitment.kind === 'LOAN';
  const remainingDates = isSubMonthlyFrequency(commitment.frequency)
    ? getRemainingCommitmentDueDatesInMonth(commitment)
    : [];

  const isDueBeforePayday =
    !dueStatus.isPaid &&
    !dueStatus.isPaidOff &&
    Boolean(!nextPaydayDate || dueDate <= nextPaydayDate);

  const hasPaidHistory = Boolean(
    commitment.lastPaidPeriod ||
      commitment.lastPaidTransactionId ||
      commitment.previousAdvanceCreditMinor !== undefined,
  );
  const canUndoPaid =
    (dueStatus.isPaid ||
      dueStatus.isPaidOff ||
      (isSubMonthlyFrequency(commitment.frequency) &&
        Boolean(
          commitment.lastPaidTransactionId ||
            commitment.previousNextDueDate !== undefined ||
            commitment.previousAdvanceCreditMinor !== undefined,
        ))) &&
    hasPaidHistory;

  const progress =
    commitment.totalInstallments && commitment.totalInstallments > 0
      ? computeInstallmentProgress(commitment)
      : null;

  let statusLabel = `Due ${formatCalendarDateShort(dueDate)}`;
  let statusBg = 'bg-ledger-subtle dark:bg-ledger-subtle-dark';
  let statusText = 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary';

  if (dueStatus.isPaidOff) {
    statusLabel = 'Paid Off';
    statusBg = 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft';
    statusText = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isPaidAhead && dueStatus.paidThroughPeriod) {
    statusLabel = `Paid thru ${formatPeriodMonthShort(dueStatus.paidThroughPeriod)}`;
    statusBg = 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft';
    statusText = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isPaid) {
    statusLabel = isSubMonthlyFrequency(commitment.frequency)
      ? `Paid · Next ${formatCalendarDateShort(dueDate)}`
      : 'Paid This Month';
    statusBg = 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft';
    statusText = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isOverdue) {
    statusLabel = `Overdue · ${formatCalendarDateShort(dueDate)}`;
    statusBg = 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft';
    statusText = 'text-ledger-terracotta dark:text-ledger-terracotta-dark';
  } else if (dueStatus.isDueToday) {
    statusLabel = 'Due Today';
    statusBg = 'bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft';
    statusText = 'text-ledger-ochre dark:text-ledger-ochre-dark';
  } else if (isDueBeforePayday) {
    statusLabel = `Due Before Payday · ${formatCalendarDateShort(dueDate)}`;
    statusBg = 'bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft';
    statusText = 'text-ledger-ochre dark:text-ledger-ochre-dark';
  }

  const canPayNow =
    !dueStatus.isPaid &&
    !dueStatus.isPaidOff &&
    dueStatus.state !== 'FUTURE_MONTH';
  const canAdvancePay =
    !dueStatus.isPaidOff &&
    (dueStatus.isPaid || dueStatus.state === 'FUTURE_MONTH');

  const sheetWidth = isDesktop
    ? Math.min(Math.max(windowWidth - 32, 320), 480)
    : undefined;

  const isBusy = isDeleting || isUnpaying;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isDesktop ? 'fade' : 'slide'}
      onRequestClose={() => {
        if (!isBusy) onClose();
      }}
    >
      <View
        className={`flex-1 bg-black/50 ${
          isDesktop ? 'items-center justify-center p-4' : 'justify-end'
        }`}
      >
        <Pressable
          onPress={() => {
            if (!isBusy) onClose();
          }}
          disabled={isBusy}
          accessibilityRole="button"
          accessibilityLabel="Close obligation details"
          className="absolute inset-0"
        />

        <SafeAreaView
          edges={isDesktop ? [] : ['bottom', 'left', 'right']}
          style={sheetWidth ? { width: sheetWidth } : undefined}
          className={`relative z-10 w-full max-h-[88%] bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden ${
            isDesktop ? 'rounded-2xl' : 'rounded-t-3xl'
          }`}
        >
          {!isDesktop ? (
            <View className="items-center pt-2.5 pb-1">
              <View className="w-9 h-1 rounded-full bg-ledger-border-strong dark:bg-ledger-border-strong-dark" />
            </View>
          ) : null}

          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ padding: 20, gap: 16 }}
          >
            {/* Header */}
            <View className="flex-row items-start justify-between gap-3">
              <View className="flex-1 min-w-0 gap-1">
                <ThemedText
                  accessibilityRole="header"
                  className="text-lg font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {commitment.name}
                </ThemedText>
                <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  {account?.name ?? 'Account'} ·{' '}
                  {formatCommitmentFrequencyLabel(commitment.frequency)}
                </ThemedText>
              </View>

              <Pressable
                onPress={onClose}
                disabled={isBusy}
                accessibilityRole="button"
                accessibilityLabel="Close dialog"
                className="w-11 h-11 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
              >
                <AppIcon name="close" size={18} color={theme.textSecondary} />
              </Pressable>
            </View>

            {/* Amount + Status */}
            <View className="gap-2.5">
              <View className="flex-row items-baseline gap-2 flex-wrap">
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-[32px] leading-[38px] font-bold tracking-tight text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {formatMinorUnits(commitment.amountMinor, commitment.currency)}
                </ThemedText>
                <ThemedText className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  {formatCommitmentRateSuffix(commitment.frequency, !isLoan)}
                </ThemedText>
              </View>

              <View className="flex-row flex-wrap items-center gap-2">
                <View className={`px-2.5 py-1 rounded-full ${statusBg}`}>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className={`text-xs font-semibold ${statusText}`}
                  >
                    {statusLabel}
                  </ThemedText>
                </View>

                {commitment.isAutoPaid ? (
                  <View className="px-2.5 py-1 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark flex-row items-center gap-1">
                    <AppIcon name="autopay" size={12} color={theme.textSecondary} />
                    <ThemedText className="text-xs font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                      Auto-pay
                    </ThemedText>
                  </View>
                ) : null}
              </View>
            </View>

            {/* Loan / Term Payoff Progress */}
            {progress ? (
              <View className="p-3.5 rounded-2xl bg-ledger-subtle dark:bg-ledger-subtle-dark gap-2">
                <View className="flex-row items-center justify-between gap-2">
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                  >
                    {progress.paidCount} of {progress.totalCount}{' '}
                    {formatCommitmentCycleUnit(commitment.frequency, progress.totalCount)}{' '}
                    paid
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {formatMinorUnits(
                      progress.remainingBalanceMinor,
                      commitment.currency,
                    )}{' '}
                    left
                  </ThemedText>
                </View>
                <View className="h-1.5 rounded-full bg-ledger-border dark:bg-ledger-border-dark overflow-hidden">
                  <View
                    className="h-full rounded-full bg-brand-500 dark:bg-brand-400"
                    style={{ width: `${progress.progressPercent}%` }}
                  />
                </View>
              </View>
            ) : null}

            {/* Advance Credit */}
            {(commitment.advanceCreditMinor ?? 0) > 0 ? (() => {
              const netNext = computeCommitmentNetPayment(commitment, 1);
              return (
                <View className="px-3.5 py-3 rounded-2xl bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft">
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[13px] font-semibold text-ledger-pine dark:text-ledger-pine-dark"
                  >
                    Advance credit:{' '}
                    {formatMinorUnits(
                      commitment.advanceCreditMinor ?? 0,
                      commitment.currency,
                    )}{' '}
                    ·{' '}
                    {netNext.netCashMinor === 0
                      ? 'Next cycle covered'
                      : `Next net due ${formatMinorUnits(
                          netNext.netCashMinor,
                          commitment.currency,
                        )}`}
                  </ThemedText>
                </View>
              );
            })() : null}

            {/* Remaining Sub-Monthly Dates */}
            {remainingDates.length > 0 ? (
              <View className="p-3.5 rounded-2xl bg-ledger-subtle dark:bg-ledger-subtle-dark gap-1.5">
                <View className="flex-row items-center justify-between gap-2">
                  <ThemedText className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Remaining this month
                  </ThemedText>
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {remainingDates.length}{' '}
                    {remainingDates.length === 1 ? 'date' : 'dates'} ·{' '}
                    {formatMinorUnits(
                      commitment.amountMinor * remainingDates.length,
                      commitment.currency,
                    )}
                  </ThemedText>
                </View>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                >
                  {remainingDates.map(formatCalendarDateShort).join(' · ')}
                </ThemedText>
              </View>
            ) : null}

            {/* Notes */}
            {commitment.notes && commitment.notes.trim().length > 0 ? (
              <View className="p-3.5 rounded-2xl bg-ledger-subtle dark:bg-ledger-subtle-dark gap-1">
                <ThemedText className="text-[12px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Notes
                </ThemedText>
                <ThemedText className="text-[14px] leading-[20px] text-ledger-ink dark:text-ledger-ink-dark">
                  {commitment.notes.trim()}
                </ThemedText>
              </View>
            ) : null}

            {/* Actions */}
            <View className="gap-2.5 pt-2 border-t border-ledger-border dark:border-ledger-border-dark">
              {confirmUndo ? (
                <View className="gap-2">
                  <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center">
                    Reverse the last recorded payment for {commitment.name}?
                  </ThemedText>
                  <View className="flex-row gap-2.5">
                    <Pressable
                      onPress={() => setConfirmUndo(false)}
                      disabled={isUnpaying}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel undo payment"
                      className="flex-1 min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                    >
                      <ThemedText className="text-[14px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                        Cancel
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setConfirmUndo(false);
                        runAfterClose(onUnpay);
                      }}
                      disabled={isUnpaying}
                      accessibilityRole="button"
                      accessibilityLabel={`Confirm undo payment for ${commitment.name}`}
                      className="flex-1 min-h-[44px] rounded-xl bg-ledger-ochre dark:bg-ledger-ochre-dark items-center justify-center active:opacity-85"
                    >
                      <ThemedText className="text-[14px] font-semibold text-ledger-canvas dark:text-ledger-canvas-dark">
                        Confirm Undo
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              ) : confirmDelete ? (
                <View className="gap-2">
                  <ThemedText className="text-[13px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary text-center">
                    Remove {commitment.name}? Existing payment history stays in your ledger.
                  </ThemedText>
                  <View className="flex-row gap-2.5">
                    <Pressable
                      onPress={() => setConfirmDelete(false)}
                      disabled={isDeleting}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel delete"
                      className="flex-1 min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                    >
                      <ThemedText className="text-[14px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                        Cancel
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setConfirmDelete(false);
                        runAfterClose(onDelete);
                      }}
                      disabled={isDeleting}
                      accessibilityRole="button"
                      accessibilityLabel={`Confirm delete ${commitment.name}`}
                      className="flex-1 min-h-[44px] rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center active:opacity-85"
                    >
                      <ThemedText className="text-[14px] font-semibold text-ledger-canvas dark:text-ledger-canvas-dark">
                        Confirm Delete
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <>
                  {canPayNow ? (
                    <Pressable
                      onPress={() => runAfterClose(onPay)}
                      accessibilityRole="button"
                      accessibilityLabel={`Pay ${commitment.name}`}
                      className="w-full min-h-[48px] rounded-xl bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-90"
                    >
                      <ThemedText className="text-[15px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                        Pay Now
                      </ThemedText>
                    </Pressable>
                  ) : canAdvancePay ? (
                    <Pressable
                      onPress={() => runAfterClose(onAdvancePay)}
                      accessibilityRole="button"
                      accessibilityLabel={`Advance pay ${commitment.name}`}
                      className="w-full min-h-[48px] rounded-xl bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-90"
                    >
                      <ThemedText className="text-[15px] font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                        Advance Pay
                      </ThemedText>
                    </Pressable>
                  ) : null}

                  <View className="flex-row flex-wrap gap-2">
                    {commitment.kind === 'BILL' &&
                    !dueStatus.isPaidOff &&
                    onCashAdvance ? (
                      <Pressable
                        onPress={() => runAfterClose(onCashAdvance)}
                        accessibilityRole="button"
                        accessibilityLabel={`Cash advance for ${commitment.name}`}
                        className="flex-1 min-w-[110px] min-h-[44px] px-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center active:opacity-75"
                      >
                        <ThemedText className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                          Cash Advance
                        </ThemedText>
                      </Pressable>
                    ) : null}

                    {canUndoPaid ? (
                      <Pressable
                        onPress={() => {
                          setConfirmDelete(false);
                          setConfirmUndo(true);
                        }}
                        disabled={isUnpaying}
                        accessibilityRole="button"
                        accessibilityLabel={`Undo payment for ${commitment.name}`}
                        className="flex-1 min-w-[100px] min-h-[44px] px-3 rounded-xl bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft flex-row items-center justify-center gap-1.5 active:opacity-75"
                      >
                        <AppIcon name="undo" size={14} color={theme.warning} />
                        <ThemedText className="text-[13px] font-semibold text-ledger-ochre dark:text-ledger-ochre-dark">
                          Undo Paid
                        </ThemedText>
                      </Pressable>
                    ) : null}

                    <Pressable
                      onPress={() => runAfterClose(onEdit)}
                      accessibilityRole="button"
                      accessibilityLabel={`Edit ${commitment.name}`}
                      className="flex-1 min-w-[76px] min-h-[44px] px-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark flex-row items-center justify-center gap-1.5 active:opacity-75"
                    >
                      <AppIcon name="edit" size={14} color={theme.textSecondary} />
                      <ThemedText className="text-[13px] font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                        Edit
                      </ThemedText>
                    </Pressable>

                    <Pressable
                      onPress={() => {
                        setConfirmUndo(false);
                        setConfirmDelete(true);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${commitment.name}`}
                      className="flex-1 min-w-[84px] min-h-[44px] px-3 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft flex-row items-center justify-center gap-1.5 active:opacity-75"
                    >
                      <AppIcon name="delete" size={14} color={theme.negative} />
                      <ThemedText className="text-[13px] font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                        Delete
                      </ThemedText>
                    </Pressable>
                  </View>
                </>
              )}
            </View>
          </ScrollView>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
