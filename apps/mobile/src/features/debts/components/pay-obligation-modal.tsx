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
  advanceNextDueDateByCycles,
  computeCommitmentNetPayment,
  formatCalendarDateShort,
  formatCalendarDateString,
  formatCommitmentCycleUnit,
  formatMinorUnits,
  formatPeriodMonthShort,
  getAccountTypeLabel,
  isSubMonthlyFrequency,
  MAX_SAFE_MONEY_MINOR,
  minorUnitsToDecimalInput,
  normalizeDecimalInput,
  parseDateInputToIso,
  parseDecimalToMinorUnits,
  resolveEffectiveCommitmentCycles,
  resolveTargetPeriodForCommitmentPay,
  type Account,
  type RecurringCommitment,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import { usePayRecurringCommitment } from '@/features/transactions/hooks/use-transactions';

export interface PayObligationModalProps {
  visible: boolean;
  commitment: RecurringCommitment | null;
  mode?: 'pay' | 'advance';
  accounts: readonly Account[];
  onClose: () => void;
  onPaid: (message: string) => void;
}

export function PayObligationModal({
  visible,
  commitment,
  mode = 'pay',
  accounts,
  onClose,
  onPaid,
}: PayObligationModalProps) {
  const theme = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;
  const modalWidth = Math.min(Math.max(windowWidth - 32, 280), 520);

  const payMutation = usePayRecurringCommitment();

  const [cyclesCount, setCyclesCount] = useState(1);
  const [advanceDeductionInput, setAdvanceDeductionInput] = useState('0');
  const [amountInput, setAmountInput] = useState('');
  const [dateInput, setDateInput] = useState(() =>
    formatCalendarDateString(new Date()),
  );
  const [accountId, setAccountId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  const payAccounts = useMemo(
    () =>
      accounts.filter((a) =>
        commitment?.kind === 'CREDIT_CARD_INSTALLMENT'
          ? a.id === commitment.accountId
          : a.accountType !== 'CREDIT_CARD' || a.id === commitment?.accountId,
      ),
    [accounts, commitment],
  );

  useEffect(() => {
    if (!visible || !commitment) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = `${commitment.id}:${mode}`;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;
    const net = computeCommitmentNetPayment(commitment, 1);
    setCyclesCount(1);
    setAdvanceDeductionInput(
      net.appliedAdvanceMinor > 0
        ? minorUnitsToDecimalInput(net.appliedAdvanceMinor)
        : '0',
    );
    setAmountInput(minorUnitsToDecimalInput(net.netCashMinor));
    setDateInput(formatCalendarDateString(new Date()));
    const fallbackAccount =
      payAccounts.find((a) => a.id === commitment.accountId)?.id ??
      payAccounts[0]?.id ??
      commitment.accountId;
    setAccountId(fallbackAccount);
    setErrorMsg(null);
  }, [visible, commitment, mode, payAccounts]);

  if (!commitment) {
    return null;
  }

  const isSubMonthly = isSubMonthlyFrequency(commitment.frequency);
  const isVariableBill = commitment.kind === 'BILL';
  const remainingTerms =
    typeof commitment.totalInstallments === 'number' &&
    commitment.totalInstallments > 0
      ? Math.max(0, commitment.totalInstallments - commitment.paidInstallments)
      : null;
  const maxCycles = remainingTerms !== null ? Math.max(1, remainingTerms) : 120;
  const effectiveCycles = Math.min(cyclesCount, maxCycles);
  const isAdvanceMode = mode === 'advance' || effectiveCycles > 1;
  const cyclePresets = (isSubMonthly ? [1, 2, 3, 4] : [1, 2, 3, 6]).filter(
    (n) => n <= maxCycles,
  );

  const parsedDateIso = parseDateInputToIso(dateInput);
  const basePeriod = formatCalendarDateString(
    parsedDateIso ? new Date(parsedDateIso) : new Date(),
  ).slice(0, 7);
  const resolvedEffective = Math.max(
    1,
    resolveEffectiveCommitmentCycles(commitment, effectiveCycles),
  );
  const targetPeriod = resolveTargetPeriodForCommitmentPay(
    commitment,
    basePeriod,
    resolvedEffective,
  );
  const willPayOff =
    remainingTerms !== null && resolvedEffective >= remainingTerms;
  const previewNextDue =
    commitment.nextDueDate && !willPayOff
      ? advanceNextDueDateByCycles(
          commitment.nextDueDate,
          commitment.frequency,
          resolvedEffective,
          commitment.dueDay,
        )
      : null;
  const lastCoveredDate =
    isSubMonthly && commitment.nextDueDate && !willPayOff
      ? resolvedEffective > 1
        ? advanceNextDueDateByCycles(
            commitment.nextDueDate,
            commitment.frequency,
            resolvedEffective - 1,
            commitment.dueDay,
          )
        : commitment.nextDueDate
      : null;
  const estimateScopeLabel =
    commitment.frequency === 'MONTHLY' ? 'monthly estimate' : 'baseline estimate';

  const availableAdvanceMinor = commitment.advanceCreditMinor ?? 0;
  const grossMinor = Math.min(
    MAX_SAFE_MONEY_MINOR,
    commitment.amountMinor * effectiveCycles,
  );
  const maxApplicableMinor = Math.min(availableAdvanceMinor, grossMinor);

  const parseAdvanceDeduction = (rawInput: string): number => {
    const trimmed = rawInput.trim();
    if (trimmed === '' || trimmed === '0' || trimmed === '0.00') {
      return 0;
    }
    const parsed = parseDecimalToMinorUnits(trimmed);
    if (parsed === null) {
      return 0;
    }
    return Math.max(0, Math.min(maxApplicableMinor, parsed));
  };

  const appliedAdvanceMinor =
    availableAdvanceMinor > 0 ? parseAdvanceDeduction(advanceDeductionInput) : 0;

  const handleSelectCycles = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(maxCycles, Math.trunc(nextCount)));
    const net = computeCommitmentNetPayment(commitment, clamped);
    setCyclesCount(clamped);
    setAdvanceDeductionInput(
      net.appliedAdvanceMinor > 0
        ? minorUnitsToDecimalInput(net.appliedAdvanceMinor)
        : '0',
    );
    setAmountInput(
      minorUnitsToDecimalInput(Math.min(MAX_SAFE_MONEY_MINOR, net.netCashMinor)),
    );
    if (errorMsg) setErrorMsg(null);
  };

  const handleApplyAdvanceDeduction = (nextDeductionMinor: number) => {
    const clamped = Math.max(0, Math.min(maxApplicableMinor, Math.trunc(nextDeductionMinor)));
    setAdvanceDeductionInput(
      clamped > 0 ? minorUnitsToDecimalInput(clamped) : '0',
    );
    setAmountInput(
      minorUnitsToDecimalInput(Math.max(0, grossMinor - clamped)),
    );
    if (errorMsg) setErrorMsg(null);
  };

  const parsedInputMinor = parseDecimalToMinorUnits(amountInput);
  const expectedMultiMinor = Math.min(
    MAX_SAFE_MONEY_MINOR,
    commitment.amountMinor * effectiveCycles,
  );
  const isSettledByAdvanceOnly =
    parsedInputMinor === 0 && appliedAdvanceMinor > 0;
  const showPerCycleEquivalent =
    effectiveCycles > 1 &&
    parsedInputMinor !== null &&
    parsedInputMinor > 0 &&
    parsedInputMinor !== expectedMultiMinor;

  const handleConfirm = async () => {
    const parsedCashMinor = parseDecimalToMinorUnits(amountInput);
    if (
      parsedCashMinor === null ||
      parsedCashMinor < 0 ||
      (parsedCashMinor === 0 && appliedAdvanceMinor === 0)
    ) {
      setErrorMsg('Please enter an amount greater than 0.');
      return;
    }

    const paidIso = parseDateInputToIso(dateInput);
    if (!paidIso) {
      setErrorMsg('Please enter a valid date in YYYY-MM-DD format.');
      return;
    }

    const expectedNetCashMinor = Math.max(
      0,
      commitment.amountMinor * effectiveCycles - appliedAdvanceMinor,
    );
    setErrorMsg(null);
    try {
      await payMutation.mutateAsync({
        commitmentId: commitment.id,
        paidAtIso: paidIso,
        accountId: accountId || commitment.accountId,
        cyclesCount: effectiveCycles,
        isAdvancePayment: isAdvanceMode,
        advanceAppliedMinor:
          appliedAdvanceMinor > 0 ? appliedAdvanceMinor : undefined,
        actualAmountMinor:
          parsedCashMinor > 0 && parsedCashMinor !== expectedNetCashMinor
            ? parsedCashMinor
            : undefined,
      });
      if (parsedCashMinor === 0 && appliedAdvanceMinor > 0) {
        onPaid(
          `Settled ${commitment.name} using ${formatMinorUnits(
            appliedAdvanceMinor,
            commitment.currency,
          )} advance credit.`,
        );
      } else if (appliedAdvanceMinor > 0) {
        onPaid(
          `Paid ${commitment.name} (${formatMinorUnits(
            parsedCashMinor,
            commitment.currency,
          )} cash + ${formatMinorUnits(
            appliedAdvanceMinor,
            commitment.currency,
          )} advance).`,
        );
      } else {
        onPaid(
          isAdvanceMode
            ? `Advance paid ${commitment.name} (${effectiveCycles} ${
                effectiveCycles === 1 ? 'cycle' : 'cycles'
              } · ${formatMinorUnits(parsedCashMinor, commitment.currency)}).`
            : `Paid ${commitment.name} (${formatMinorUnits(
                parsedCashMinor,
                commitment.currency,
              )}).`,
        );
      }
      onClose();
    } catch (error: unknown) {
      setErrorMsg(
        getUserErrorMessage(error, 'Could not record payment. Please try again.'),
      );
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!payMutation.isPending) onClose();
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
              if (!payMutation.isPending) onClose();
            }}
            disabled={payMutation.isPending}
            accessibilityRole="button"
            accessibilityLabel="Close payment dialog"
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
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <ThemedText
                    accessibilityRole="header"
                    className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark"
                  >
                    {mode === 'advance' ? 'Advance Pay' : 'Record Payment'}
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    {commitment.name}
                    {mode === 'advance' ? ' · Pay upcoming cycle(s) ahead' : ''}
                  </ThemedText>
                </View>

                <Pressable
                  onPress={onClose}
                  disabled={payMutation.isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Close dialog"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <AppIcon name="close" size={18} color={theme.textSecondary} />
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

              {/* Cycles / Months Selector */}
              <View className="gap-2">
                <View className="flex-row items-center justify-between gap-2">
                  <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    {mode === 'advance'
                      ? 'Cycles to Advance Pay'
                      : isSubMonthly
                        ? 'Cycles to Pay'
                        : 'Cycles / Months to Pay'}
                  </ThemedText>
                  {remainingTerms !== null ? (
                    <ThemedText
                      numeric
                      className="text-[11px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                    >
                      {remainingTerms} left
                    </ThemedText>
                  ) : null}
                </View>

                <View className="flex-row flex-wrap items-center gap-2">
                  {cyclePresets.map((preset) => {
                    const isSelected = effectiveCycles === preset;
                    const presetAccessibilityLabel =
                      commitment.frequency === 'BIWEEKLY'
                        ? `Pay ${preset} ${preset === 1 ? 'biweekly payment' : 'biweekly payments'}`
                        : `Pay ${preset} ${formatCommitmentCycleUnit(commitment.frequency, preset)}`;
                    const presetLabel =
                      commitment.frequency === 'BIWEEKLY'
                        ? `${preset}x`
                        : `${preset} ${formatCommitmentCycleUnit(commitment.frequency, preset, true)}`;
                    return (
                      <Pressable
                        key={preset}
                        onPress={() => handleSelectCycles(preset)}
                        disabled={payMutation.isPending}
                        accessibilityRole="button"
                        accessibilityLabel={presetAccessibilityLabel}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                            : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark active:opacity-75'
                        }`}
                      >
                        <ThemedText
                          numeric
                          className={`text-xs font-bold ${
                            isSelected
                              ? 'text-brand-500 dark:text-brand-400'
                              : 'text-ledger-ink dark:text-ledger-ink-dark'
                          }`}
                        >
                          {presetLabel}
                        </ThemedText>
                      </Pressable>
                    );
                  })}

                  {remainingTerms !== null && remainingTerms > 1 ? (
                    <Pressable
                      onPress={() => handleSelectCycles(remainingTerms)}
                      disabled={payMutation.isPending}
                      accessibilityRole="button"
                      accessibilityLabel={`Pay off all ${remainingTerms} remaining ${formatCommitmentCycleUnit(commitment.frequency, remainingTerms)}`}
                      accessibilityState={{
                        selected: effectiveCycles === remainingTerms,
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                        effectiveCycles === remainingTerms
                          ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark active:opacity-75'
                      }`}
                    >
                      <ThemedText
                        numeric
                        className={`text-xs font-bold ${
                          effectiveCycles === remainingTerms
                            ? 'text-brand-500 dark:text-brand-400'
                            : 'text-ledger-ink dark:text-ledger-ink-dark'
                        }`}
                      >
                        Pay Off All ({remainingTerms})
                      </ThemedText>
                    </Pressable>
                  ) : null}

                  <View className="flex-row items-center gap-1 ml-auto">
                    <Pressable
                      onPress={() => handleSelectCycles(effectiveCycles - 1)}
                      disabled={payMutation.isPending || effectiveCycles <= 1}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease cycles"
                      className={`min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center ${
                        effectiveCycles <= 1 ? 'opacity-40' : 'active:opacity-75'
                      }`}
                    >
                      <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
                        -
                      </ThemedText>
                    </Pressable>
                    <ThemedText
                      numeric
                      style={TABULAR_NUMS_STYLE}
                      className="min-w-[28px] text-center text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
                    >
                      {effectiveCycles}
                    </ThemedText>
                    <Pressable
                      onPress={() => handleSelectCycles(effectiveCycles + 1)}
                      disabled={payMutation.isPending || effectiveCycles >= maxCycles}
                      accessibilityRole="button"
                      accessibilityLabel="Increase cycles"
                      className={`min-h-[44px] min-w-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center ${
                        effectiveCycles >= maxCycles
                          ? 'opacity-40'
                          : 'active:opacity-75'
                      }`}
                    >
                      <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
                        +
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>

                <View className="px-3 py-2 rounded-xl bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border border-ledger-border dark:border-ledger-border-dark">
                  <ThemedText className="text-xs font-semibold text-ledger-pine dark:text-ledger-pine-dark">
                    {willPayOff && commitment.totalInstallments
                      ? `Pays off all ${remainingTerms} remaining ${formatCommitmentCycleUnit(commitment.frequency, remainingTerms ?? 0)} (${commitment.totalInstallments}/${commitment.totalInstallments} paid)`
                      : isSubMonthly && commitment.nextDueDate
                        ? resolvedEffective === 1
                          ? `Pays ${formatCalendarDateShort(commitment.nextDueDate)}${
                              previewNextDue
                                ? ` · Next due ${formatCalendarDateShort(previewNextDue)}`
                                : ''
                            }`
                          : `Pays ${resolvedEffective} payments (${formatCalendarDateShort(commitment.nextDueDate)} - ${formatCalendarDateShort(lastCoveredDate ?? commitment.nextDueDate)})${
                              previewNextDue
                                ? ` · Next due ${formatCalendarDateShort(previewNextDue)}`
                                : ''
                            }`
                        : `Covers through ${formatPeriodMonthShort(targetPeriod)}${
                            previewNextDue
                              ? ` · Next due ${formatCalendarDateShort(previewNextDue)}`
                              : ''
                          }`}
                  </ThemedText>
                </View>
              </View>

              {/* Deduct from Advance */}
              {availableAdvanceMinor > 0 ? (
                <View className="gap-2 p-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
                  <View className="flex-row items-center justify-between gap-2">
                    <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                      Deduct from Advance
                    </ThemedText>
                    <ThemedText
                      numeric
                      style={TABULAR_NUMS_STYLE}
                      className="text-xs font-semibold text-ledger-pine dark:text-ledger-pine-dark"
                    >
                      Available advance:{' '}
                      {formatMinorUnits(availableAdvanceMinor, commitment.currency)}
                    </ThemedText>
                  </View>

                  <View className="flex-row flex-wrap items-center gap-2">
                    {[
                      { label: 'None', amountMinor: 0 },
                      ...(maxApplicableMinor > 50_000
                        ? [{ label: '500', amountMinor: 50_000 }]
                        : []),
                      ...(maxApplicableMinor > 100_000
                        ? [{ label: '1,000', amountMinor: 100_000 }]
                        : []),
                      ...(maxApplicableMinor > 0
                        ? [
                            {
                              label: `Max (${formatMinorUnits(
                                maxApplicableMinor,
                                commitment.currency,
                              )})`,
                              amountMinor: maxApplicableMinor,
                            },
                          ]
                        : []),
                    ].map((chip) => {
                      const isSelected = appliedAdvanceMinor === chip.amountMinor;
                      return (
                        <Pressable
                          key={chip.label}
                          onPress={() => handleApplyAdvanceDeduction(chip.amountMinor)}
                          disabled={payMutation.isPending}
                          accessibilityRole="button"
                          accessibilityLabel={`Deduct ${chip.label} from advance`}
                          accessibilityState={{ selected: isSelected }}
                          className={`min-h-[44px] min-w-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                            isSelected
                              ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                              : 'bg-ledger-surface dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark active:opacity-75'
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
                            {chip.label}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>

                  <TextInput
                    value={advanceDeductionInput}
                    onChangeText={(text) => {
                      const normalized = normalizeDecimalInput(text);
                      setAdvanceDeductionInput(normalized);
                      const trimmed = normalized.trim();
                      if (
                        trimmed === '' ||
                        trimmed === '0' ||
                        trimmed === '0.00'
                      ) {
                        setAmountInput(minorUnitsToDecimalInput(grossMinor));
                      } else {
                        const parsed = parseDecimalToMinorUnits(trimmed);
                        if (parsed !== null) {
                          const clamped = Math.max(
                            0,
                            Math.min(maxApplicableMinor, parsed),
                          );
                          setAmountInput(
                            minorUnitsToDecimalInput(
                              Math.max(0, grossMinor - clamped),
                            ),
                          );
                        }
                      }
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="0.00"
                    placeholderTextColor={theme.textMuted}
                    accessibilityLabel="Advance deduction amount"
                    keyboardType="decimal-pad"
                    inputMode="decimal"
                    editable={!payMutation.isPending}
                    style={TABULAR_NUMS_STYLE}
                    className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm font-bold"
                  />
                </View>
              ) : null}

              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  {isVariableBill && effectiveCycles === 1
                    ? `Actual Bill Amount (${commitment.currency})`
                    : `Payment Amount (${commitment.currency})`}
                </ThemedText>
                <TextInput
                  value={amountInput}
                  onChangeText={(text) => {
                    setAmountInput(normalizeDecimalInput(text));
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="0.00"
                  placeholderTextColor={theme.textMuted}
                  accessibilityLabel="Actual payment amount"
                  keyboardType="decimal-pad"
                  inputMode="decimal"
                  editable={!payMutation.isPending}
                  style={TABULAR_NUMS_STYLE}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-base font-bold"
                />
                {isVariableBill ? (
                  <ThemedText className="text-xs text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    {effectiveCycles === 1
                      ? `Estimated baseline: ${formatMinorUnits(commitment.amountMinor, commitment.currency)}. Changing this amount logs today's exact bill without changing your ${estimateScopeLabel}.`
                      : `Estimated total: ${formatMinorUnits(expectedMultiMinor, commitment.currency)} (${formatMinorUnits(commitment.amountMinor, commitment.currency)} × ${effectiveCycles} ${formatCommitmentCycleUnit(commitment.frequency, effectiveCycles, true)}). Edit the total if your advance bill differs — your ${estimateScopeLabel} stays unchanged.`}
                  </ThemedText>
                ) : null}
                {showPerCycleEquivalent && parsedInputMinor !== null ? (
                  <ThemedText
                    numeric
                    className="text-xs font-semibold text-ledger-teal dark:text-ledger-teal-dark"
                  >
                    ≈{' '}
                    {formatMinorUnits(
                      Math.round(parsedInputMinor / effectiveCycles),
                      commitment.currency,
                    )}{' '}
                    / cycle
                  </ThemedText>
                ) : null}
              </View>

              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Payment Date (YYYY-MM-DD)
                </ThemedText>
                <TextInput
                  value={dateInput}
                  onChangeText={(text) => {
                    setDateInput(text);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={theme.textMuted}
                  accessibilityLabel="Payment date"
                  keyboardType="numbers-and-punctuation"
                  editable={!payMutation.isPending}
                  style={TABULAR_NUMS_STYLE}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-sm font-medium"
                />
              </View>

              {isSettledByAdvanceOnly ? (
                <View className="px-3.5 py-2.5 rounded-xl bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border border-ledger-border dark:border-ledger-border-dark">
                  <ThemedText
                    numeric
                    style={TABULAR_NUMS_STYLE}
                    className="text-xs font-semibold text-ledger-pine dark:text-ledger-pine-dark"
                  >
                    Settled from advance credit (
                    {formatMinorUnits(
                      Math.max(0, availableAdvanceMinor - appliedAdvanceMinor),
                      commitment.currency,
                    )}{' '}
                    remaining afterward)
                  </ThemedText>
                </View>
              ) : (
                <View className="gap-1.5">
                  <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    Pay From Account
                  </ThemedText>
                  <View className="flex-row flex-wrap gap-2">
                    {payAccounts.map((acc) => {
                      const isSelected = accountId === acc.id;
                      return (
                        <Pressable
                          key={acc.id}
                          onPress={() => setAccountId(acc.id)}
                          disabled={payMutation.isPending}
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
                </View>
              )}

              <View className="flex-row gap-2.5 pt-2 border-t border-ledger-border dark:border-ledger-border-dark">
                <Pressable
                  onPress={onClose}
                  disabled={payMutation.isPending}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel payment"
                  className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center active:opacity-75"
                >
                  <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                    Cancel
                  </ThemedText>
                </Pressable>

                <Pressable
                  onPress={handleConfirm}
                  disabled={payMutation.isPending}
                  accessibilityRole="button"
                  accessibilityLabel={
                    isSettledByAdvanceOnly
                      ? 'Settle from Advance'
                      : isAdvanceMode
                        ? 'Confirm Advance Payment'
                        : 'Confirm Payment'
                  }
                  className={`flex-1 min-h-[44px] py-2.5 rounded-xl bg-brand-500 active:bg-brand-600 dark:bg-brand-400 items-center justify-center ${
                    payMutation.isPending ? 'opacity-70' : ''
                  }`}
                >
                  {payMutation.isPending ? (
                    <ActivityIndicator size="small" color={theme.onPrimary} />
                  ) : (
                    <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-brand-900">
                      {isSettledByAdvanceOnly
                        ? 'Settle from Advance'
                        : isAdvanceMode
                          ? `Advance Pay (${effectiveCycles})`
                          : 'Confirm Payment'}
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
