import React from 'react';
import { Pressable, View } from 'react-native';
import {
  DEFAULT_CURRENCY,
  formatCalendarDateShort,
  formatMinorUnits,
  getCommitmentDueStatus,
  getRemainingCommitmentNetDueBreakdown,
  resolveCommitmentDueDate,
  type CreditCardBillSummary,
  type RecurringCommitment,
  type UpcomingPayday,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export interface RemainingPayablesCardProps {
  nextPayday: UpcomingPayday | null;
  nextPaydayDate: string | null;
  dueCards: readonly CreditCardBillSummary[];
  dueObligations: readonly RecurringCommitment[];
  currency?: string;
  onReceivePayday: (payday: UpcomingPayday) => void;
  onSetupPaydays: () => void;
  onPayCard: () => void;
  onPayObligation: (commitment: RecurringCommitment) => void;
  onViewAllDebts: () => void;
}

export function RemainingPayablesCard({
  nextPayday,
  nextPaydayDate,
  dueCards,
  dueObligations,
  currency: _currency = DEFAULT_CURRENCY,
  onReceivePayday,
  onSetupPaydays,
  onPayCard,
  onPayObligation,
  onViewAllDebts,
}: RemainingPayablesCardProps) {
  const theme = useTheme();

  const urgentObligations = dueObligations.filter((c) => {
    const status = getCommitmentDueStatus(c);
    if (status.isPaid || status.isPaidOff || !status.isDueThisMonth) {
      return false;
    }
    const netBeforePayday = getRemainingCommitmentNetDueBreakdown(c)
      .filter((e) => !nextPaydayDate || e.dueDate <= nextPaydayDate)
      .reduce((sum, e) => sum + e.netDueMinor, 0);
    return netBeforePayday > 0;
  });

  const urgentCards = dueCards.filter(
    (cc) => cc.upcomingBillMinor > 0 && cc.isDueBeforeNextPayday,
  );

  const hasUrgentItems = urgentCards.length > 0 || urgentObligations.length > 0;

  return (
    <View className="gap-2">
      {/* Quiet Section Label Outside Sheet */}
      <ThemedText className="text-[13px] font-semibold text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary px-1">
        Coming Up
      </ThemedText>

      {/* Single Flat Grouped Sheet */}
      <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
        {/* Row 1: Next Payday or Setup */}
        {nextPayday ? (() => {
          const isPaydayOverdue = Boolean(
            nextPayday.isOverdue || nextPayday.daysUntil < 0,
          );
          const paydayDateLabel = isPaydayOverdue
            ? `Overdue · ${formatCalendarDateShort(nextPayday.date)}`
            : nextPayday.isToday
              ? 'Today'
              : formatCalendarDateShort(nextPayday.date);

          return (
            <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
              <View className="flex-1 min-w-0 gap-0.5">
                <View className="flex-row items-center gap-2">
                  <View
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: nextPayday.source.color }}
                  />
                  <ThemedText
                    className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                    numberOfLines={1}
                  >
                    {nextPayday.source.name} Payday
                  </ThemedText>
                </View>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className={`text-xs pl-4 ${
                    isPaydayOverdue
                      ? 'font-medium text-ledger-ochre dark:text-ledger-ochre-dark'
                      : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                  }`}
                  numberOfLines={1}
                >
                  {paydayDateLabel}
                  {nextPayday.expectedAmountMinor > 0
                    ? ` · Est. ${formatMinorUnits(
                        nextPayday.expectedAmountMinor,
                        nextPayday.source.currency,
                      )}`
                    : ''}
                </ThemedText>
              </View>

              <Pressable
                onPress={() => onReceivePayday(nextPayday)}
                accessibilityRole="button"
                accessibilityLabel={`Log payday for ${nextPayday.source.name}`}
                className={`min-h-[44px] px-4 rounded-full items-center justify-center shrink-0 active:opacity-80 ${
                  isPaydayOverdue
                    ? 'bg-ledger-action dark:bg-ledger-action-dark'
                    : 'bg-ledger-subtle dark:bg-ledger-subtle-dark'
                }`}
              >
                <ThemedText
                  className={`text-xs font-semibold ${
                    isPaydayOverdue
                      ? 'text-ledger-on-action dark:text-ledger-on-action-dark'
                      : 'text-ledger-ink dark:text-ledger-ink-dark'
                  }`}
                >
                  Log
                </ThemedText>
              </Pressable>
            </View>
          );
        })() : (
          <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
            <View className="flex-1 min-w-0 gap-0.5">
              <ThemedText
                className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                numberOfLines={1}
              >
                Set up paydays
              </ThemedText>
              <ThemedText
                className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                numberOfLines={1}
              >
                Track your safe-to-spend horizon
              </ThemedText>
            </View>

            <Pressable
              onPress={onSetupPaydays}
              accessibilityRole="button"
              accessibilityLabel="Set up paydays"
              className="min-h-[44px] px-4 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark items-center justify-center shrink-0 active:opacity-75"
            >
              <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                Set up
              </ThemedText>
            </Pressable>
          </View>
        )}

        {/* Due Before Payday Rows */}
        {!hasUrgentItems ? (
          <>
            <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
            <View className="min-h-[56px] px-4 py-3 flex-row items-center gap-2.5">
              <AppIcon name="checkCircle" size={18} color={theme.positive} />
              <ThemedText className="flex-1 text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                All bills and cards before payday are settled.
              </ThemedText>
            </View>
          </>
        ) : (
          <>
            {urgentCards.map((cc) => (
              <React.Fragment key={cc.account.id}>
                <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
                  <View className="flex-1 min-w-0 gap-0.5">
                    <ThemedText
                      className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                      numberOfLines={1}
                    >
                      {cc.account.name}
                    </ThemedText>
                    <ThemedText
                      className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
                      numberOfLines={1}
                    >
                      {cc.dueDate
                        ? `Due ${formatCalendarDateShort(cc.dueDate)}`
                        : 'Card bill due'}
                    </ThemedText>
                  </View>

                  <View className="flex-row items-center gap-3 shrink-0">
                    <ThemedText
                      numeric
                      style={TABULAR_NUMS_STYLE}
                      className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                    >
                      {formatMinorUnits(cc.upcomingBillMinor, cc.account.currency)}
                    </ThemedText>

                    <Pressable
                      onPress={onPayCard}
                      accessibilityRole="button"
                      accessibilityLabel={`Pay ${cc.account.name} card bill`}
                      className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-85"
                    >
                      <ThemedText className="text-xs font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                        Pay
                      </ThemedText>
                    </Pressable>
                  </View>
                </View>
              </React.Fragment>
            ))}

            {urgentObligations.slice(0, 4).map((item) => {
              const dueDate = resolveCommitmentDueDate(item);
              const dueStatus = getCommitmentDueStatus(item);
              const dueBeforeEntries = getRemainingCommitmentNetDueBreakdown(
                item,
              ).filter((e) => !nextPaydayDate || e.dueDate <= nextPaydayDate);
              const netBeforeMinor = dueBeforeEntries.reduce(
                (s, e) => s + e.netDueMinor,
                0,
              );
              const creditBeforeMinor = dueBeforeEntries.reduce(
                (s, e) => s + e.creditAppliedMinor,
                0,
              );
              const dueDateLabel = dueStatus.isOverdue
                ? `Overdue · ${formatCalendarDateShort(dueDate)}`
                : `Due ${formatCalendarDateShort(dueDate)}`;
              const metaSuffix = `${dueBeforeEntries.length > 1 ? ` · ${dueBeforeEntries.length} due` : ''}${
                creditBeforeMinor > 0
                  ? ` · ${formatMinorUnits(creditBeforeMinor, item.currency)} adv.`
                  : ''
              }`;

              return (
                <React.Fragment key={item.id}>
                  <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
                  <View className="min-h-[60px] px-4 py-3 flex-row items-center justify-between gap-3">
                    <View className="flex-1 min-w-0 gap-0.5">
                      <ThemedText
                        className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                        numberOfLines={1}
                      >
                        {item.name}
                      </ThemedText>
                      <ThemedText
                        numeric
                        style={TABULAR_NUMS_STYLE}
                        numberOfLines={1}
                        className={`text-xs font-medium ${
                          dueStatus.isOverdue
                            ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        {dueDateLabel}
                        {metaSuffix}
                      </ThemedText>
                    </View>

                    <View className="flex-row items-center gap-3 shrink-0">
                      <ThemedText
                        numeric
                        style={TABULAR_NUMS_STYLE}
                        className="text-sm font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                      >
                        {formatMinorUnits(netBeforeMinor, item.currency)}
                      </ThemedText>

                      <Pressable
                        onPress={() => onPayObligation(item)}
                        accessibilityRole="button"
                        accessibilityLabel={`Pay ${item.name}`}
                        className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-85"
                      >
                        <ThemedText className="text-xs font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
                          Pay
                        </ThemedText>
                      </Pressable>
                    </View>
                  </View>
                </React.Fragment>
              );
            })}
          </>
        )}

        {/* Footer Row */}
        <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
        <Pressable
          onPress={onViewAllDebts}
          accessibilityRole="button"
          accessibilityLabel="See all debts"
          className="min-h-[48px] px-4 flex-row items-center justify-between active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
        >
          <ThemedText className="text-sm font-semibold text-brand-500 dark:text-brand-400">
            See all debts
          </ThemedText>
          <AppIcon name="chevronRight" size={16} color={theme.primary} />
        </Pressable>
      </View>
    </View>
  );
}
