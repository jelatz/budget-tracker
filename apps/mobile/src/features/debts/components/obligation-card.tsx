import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  computeInstallmentProgress,
  formatCalendarDateShort,
  formatMinorUnits,
  formatPeriodMonthShort,
  getCommitmentDueStatus,
  isSubMonthlyFrequency,
  resolveCommitmentDueDate,
  type Account,
  type RecurringCommitment,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

import { ObligationDetailSheet } from './obligation-detail-sheet';

export interface ObligationCardProps {
  commitment: RecurringCommitment;
  account?: Account;
  nextPaydayDate: string | null;
  isDeleting?: boolean;
  isUnpaying?: boolean;
  onPay: () => void;
  onAdvancePay: () => void;
  onCashAdvance?: () => void;
  onUnpay: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function getShortCadenceLabel(frequency: RecurringCommitment['frequency']): string {
  switch (frequency) {
    case 'WEEKLY':
      return 'Weekly';
    case 'BIWEEKLY':
      return 'Every 2 wks';
    case 'QUARTERLY':
      return 'Quarterly';
    case 'YEARLY':
      return 'Yearly';
    default:
      return 'Monthly';
  }
}

export function ObligationCard({
  commitment,
  account,
  nextPaydayDate,
  isDeleting = false,
  isUnpaying = false,
  onPay,
  onAdvancePay,
  onCashAdvance,
  onUnpay,
  onEdit,
  onDelete,
}: ObligationCardProps) {
  const theme = useTheme();
  const [detailOpen, setDetailOpen] = useState(false);

  const dueStatus = getCommitmentDueStatus(commitment);
  const dueDate = resolveCommitmentDueDate(commitment);
  const progress =
    commitment.totalInstallments && commitment.totalInstallments > 0
      ? computeInstallmentProgress(commitment)
      : null;

  const progressPrefix = progress ? `${progress.paidCount}/${progress.totalCount} paid` : null;
  const subMonthlyCadence = isSubMonthlyFrequency(commitment.frequency)
    ? getShortCadenceLabel(commitment.frequency)
    : null;
  const formattedDue = formatCalendarDateShort(dueDate);

  let metaText = `Due ${formattedDue}`;
  let metaTone = 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary';

  if (dueStatus.isPaidOff) {
    metaText = progressPrefix ? `${progressPrefix} · Paid off` : 'Paid off';
    metaTone = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isPaidAhead && dueStatus.paidThroughPeriod) {
    const paidThru = `Paid thru ${formatPeriodMonthShort(dueStatus.paidThroughPeriod)}`;
    metaText = progressPrefix ? `${progressPrefix} · ${paidThru}` : paidThru;
    metaTone = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isPaid) {
    metaText = subMonthlyCadence
      ? `Paid · Next ${formattedDue}`
      : 'Paid This Month';
    metaTone = 'text-ledger-pine dark:text-ledger-pine-dark';
  } else if (dueStatus.isOverdue) {
    metaText = progressPrefix
      ? `${progressPrefix} · Overdue · ${formattedDue}`
      : `Overdue · ${formattedDue}`;
    metaTone = 'text-ledger-terracotta dark:text-ledger-terracotta-dark';
  } else if (dueStatus.isDueToday) {
    metaText = progressPrefix ? `${progressPrefix} · Due today` : 'Due today';
    metaTone = 'text-ledger-ochre dark:text-ledger-ochre-dark';
  } else if (progressPrefix) {
    metaText = `${progressPrefix} · Due ${formattedDue}`;
  } else if (subMonthlyCadence) {
    metaText = `${subMonthlyCadence} · Due ${formattedDue}`;
  } else if (commitment.frequency === 'QUARTERLY' || commitment.frequency === 'YEARLY') {
    metaText = `${getShortCadenceLabel(commitment.frequency)} · Due ${formattedDue}`;
  }

  const amountFormatted = formatMinorUnits(
    commitment.amountMinor,
    commitment.currency,
  );

  return (
    <>
      <Pressable
        onPress={() => setDetailOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${commitment.name}, ${metaText}, ${amountFormatted}`}
        className="min-h-[60px] px-4 py-3.5 flex-row items-center justify-between gap-3 active:bg-ledger-selected dark:active:bg-ledger-selected-dark"
      >
        <View className="flex-1 min-w-0 gap-0.5">
          <ThemedText
            className="text-[15px] leading-[20px] font-semibold text-ledger-ink dark:text-ledger-ink-dark"
            numberOfLines={1}
          >
            {commitment.name}
          </ThemedText>
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className={`text-[13px] leading-[18px] ${metaTone}`}
            numberOfLines={1}
          >
            {metaText}
          </ThemedText>
        </View>

        <View className="shrink-0 flex-row items-center gap-2">
          <ThemedText
            numeric
            style={TABULAR_NUMS_STYLE}
            className={`text-[15px] font-semibold ${
              dueStatus.isPaidOff
                ? 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                : 'text-ledger-ink dark:text-ledger-ink-dark'
            }`}
          >
            {amountFormatted}
          </ThemedText>
          <AppIcon name="chevronRight" size={16} color={theme.textMuted} />
        </View>
      </Pressable>

      <ObligationDetailSheet
        visible={detailOpen}
        commitment={commitment}
        account={account}
        nextPaydayDate={nextPaydayDate}
        isDeleting={isDeleting}
        isUnpaying={isUnpaying}
        onClose={() => setDetailOpen(false)}
        onPay={onPay}
        onAdvancePay={onAdvancePay}
        onCashAdvance={onCashAdvance}
        onUnpay={onUnpay}
        onEdit={onEdit}
        onDelete={onDelete}
      />
    </>
  );
}
