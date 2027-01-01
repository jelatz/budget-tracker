import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  DEFAULT_CURRENCY,
  formatCalendarDateShort,
  formatMinorUnits,
  type SafeToSpendMetrics,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export interface SafeToSpendCardProps {
  metrics: SafeToSpendMetrics | undefined;
  currency?: string;
  isLoading: boolean;
  isError: boolean;
  onRetry?: () => void;
  onPressPaydays?: () => void;
  onPressDebts?: () => void;
  netLiquidMinor?: number;
  freedomStageLabel?: string;
  freedomIsEmpty?: boolean;
  onPressNetLiquid?: () => void;
  onPressFreedom?: () => void;
}

export function SafeToSpendCard({
  metrics,
  currency = DEFAULT_CURRENCY,
  isLoading,
  isError,
  onRetry,
  onPressPaydays,
  onPressDebts,
  netLiquidMinor,
  freedomStageLabel,
  freedomIsEmpty,
  onPressNetLiquid,
  onPressFreedom,
}: SafeToSpendCardProps) {
  const theme = useTheme();
  const [formulaExpanded, setFormulaExpanded] = useState(false);

  if (isLoading) {
    return (
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Calculating safe-to-spend"
        className="py-2 gap-3"
      >
        <View className="h-3.5 w-44 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="h-10 w-52 rounded-lg bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="h-4 w-60 rounded-md bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="flex-row flex-wrap gap-2 pt-1">
          <View className="h-11 w-40 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
          <View className="h-11 w-36 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        </View>
      </View>
    );
  }

  if (isError || !metrics) {
    return (
      <View className="py-4 px-4 rounded-2xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft items-start gap-3">
        <View className="flex-row items-center gap-2">
          <AppIcon name="warning" size={18} color={theme.negative} />
          <ThemedText className="flex-1 text-sm font-medium text-ledger-terracotta dark:text-ledger-terracotta-dark">
            Unable to compute safe-to-spend liquidity right now.
          </ThemedText>
        </View>
        {onRetry ? (
          <Pressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Retry safe-to-spend calculation"
            className="min-h-[44px] px-4 rounded-full bg-ledger-action dark:bg-ledger-action-dark items-center justify-center active:opacity-85"
          >
            <ThemedText className="text-xs font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
              Retry
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const isNegative = metrics.safeToSpendMinor < 0;
  const isTight =
    !isNegative &&
    metrics.totalLiquidBalanceMinor > 0 &&
    metrics.safeToSpendMinor < metrics.totalLiquidBalanceMinor * 0.15;

  const headlineLabel = metrics.nextPaydayDate
    ? `Safe to spend until ${formatCalendarDateShort(metrics.nextPaydayDate)}`
    : 'Safe to spend this month';

  const heroColorClass = isNegative
    ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
    : isTight
      ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
      : 'text-ledger-ink dark:text-ledger-ink-dark';

  const showFreedomChip =
    freedomStageLabel !== undefined ||
    freedomIsEmpty !== undefined ||
    onPressFreedom !== undefined;
  const freedomChipText = freedomIsEmpty
    ? 'Freedom · Set up'
    : freedomStageLabel
      ? `Freedom · ${freedomStageLabel}`
      : 'Freedom';

  return (
    <View className="pt-1 pb-1 gap-2">
      {/* Line 1: Horizon label */}
      <ThemedText className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
        {headlineLabel}
      </ThemedText>

      {/* Line 2: Hero figure directly on canvas */}
      <ThemedText
        numeric
        style={TABULAR_NUMS_STYLE}
        className={`text-[36px] leading-[42px] font-bold tracking-tight ${heroColorClass}`}
      >
        {formatMinorUnits(metrics.safeToSpendMinor, currency)}
      </ThemedText>

      {/* Line 3: Tappable formula summary line */}
      <Pressable
        onPress={() => setFormulaExpanded((prev) => !prev)}
        accessibilityRole="button"
        accessibilityLabel={`${formatMinorUnits(metrics.totalLiquidBalanceMinor, currency)} cash minus ${formatMinorUnits(metrics.dueBeforeNextPaydayMinor, currency)} due. Toggle breakdown`}
        accessibilityState={{ expanded: formulaExpanded }}
        className="min-h-[44px] self-start flex-row items-center gap-1.5 -my-1 active:opacity-75"
      >
        <ThemedText
          numeric
          style={TABULAR_NUMS_STYLE}
          className="text-[13px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
        >
          {`${formatMinorUnits(metrics.totalLiquidBalanceMinor, currency)} cash − ${formatMinorUnits(metrics.dueBeforeNextPaydayMinor, currency)} due`}
        </ThemedText>
        <AppIcon
          name={formulaExpanded ? 'chevronUp' : 'chevronDown'}
          size={16}
          color={theme.textSecondary}
        />
      </Pressable>

      {/* Expandable formula reveal */}
      {formulaExpanded ? (
        <View className="rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden mb-1">
          <Pressable
            onPress={onPressPaydays}
            disabled={!onPressPaydays}
            accessibilityRole={onPressPaydays ? 'button' : 'text'}
            accessibilityLabel="Liquid cash"
            className="min-h-[44px] px-4 py-2.5 flex-row items-center justify-between gap-3 active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
          >
            <ThemedText className="flex-1 text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              Liquid cash
            </ThemedText>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="shrink-0 text-xs font-semibold text-ledger-pine dark:text-ledger-pine-dark"
            >
              {`+${formatMinorUnits(metrics.totalLiquidBalanceMinor, currency)}`}
            </ThemedText>
          </Pressable>

          <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />

          <Pressable
            onPress={onPressDebts}
            disabled={!onPressDebts}
            accessibilityRole={onPressDebts ? 'button' : 'text'}
            accessibilityLabel="Due before payday"
            className="min-h-[44px] px-4 py-2.5 flex-row items-center justify-between gap-3 active:bg-ledger-subtle dark:active:bg-ledger-subtle-dark"
          >
            <ThemedText className="flex-1 text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
              Due before payday
            </ThemedText>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="shrink-0 text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark"
            >
              {`−${formatMinorUnits(metrics.dueBeforeNextPaydayMinor, currency)}`}
            </ThemedText>
          </Pressable>

          {metrics.dueLaterThisMonthMinor > 0 ? (
            <>
              <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />
              <View className="min-h-[44px] px-4 py-2.5 flex-row items-center justify-between gap-3">
                <ThemedText className="flex-1 text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                  Due later after next payday
                </ThemedText>
                <ThemedText
                  numeric
                  style={TABULAR_NUMS_STYLE}
                  className="shrink-0 text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark"
                >
                  {formatMinorUnits(metrics.dueLaterThisMonthMinor, currency)}
                </ThemedText>
              </View>
            </>
          ) : null}

          <View className="h-[1px] bg-ledger-border dark:bg-ledger-border-dark ml-4" />

          <View className="min-h-[44px] px-4 py-2.5 flex-row items-center justify-between gap-3">
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            >
              {`${metrics.daysUntilNextPayday} ${metrics.daysUntilNextPayday === 1 ? 'day' : 'days'} left · ${formatMinorUnits(metrics.dailyDiscretionaryBudgetMinor, currency)}/day`}
            </ThemedText>
          </View>
        </View>
      ) : null}

      {/* Line 4: Quiet neutral pill chips */}
      {netLiquidMinor !== undefined || showFreedomChip ? (
        <View className="flex-row flex-wrap gap-2 pt-1">
          {netLiquidMinor !== undefined ? (
            <Pressable
              onPress={onPressNetLiquid}
              disabled={!onPressNetLiquid}
              accessibilityRole="button"
              accessibilityLabel={`Net Liquid ${formatMinorUnits(netLiquidMinor, currency)}. Open Accounts`}
              className="min-h-[44px] px-3.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-1.5 active:opacity-80"
            >
              <ThemedText className="text-xs font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                Net Liquid
              </ThemedText>
              <ThemedText
                numeric
                style={TABULAR_NUMS_STYLE}
                className={`text-xs font-semibold ${
                  netLiquidMinor < 0
                    ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                    : 'text-ledger-ink dark:text-ledger-ink-dark'
                }`}
              >
                {formatMinorUnits(netLiquidMinor, currency)}
              </ThemedText>
            </Pressable>
          ) : null}

          {showFreedomChip ? (
            <Pressable
              onPress={onPressFreedom}
              disabled={!onPressFreedom}
              accessibilityRole="button"
              accessibilityLabel={`${freedomChipText}. Open financial freedom roadmap`}
              className="min-h-[44px] px-3.5 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-1 active:opacity-80"
            >
              <ThemedText className="text-xs font-semibold text-ledger-ink dark:text-ledger-ink-dark">
                {freedomChipText}
              </ThemedText>
              <AppIcon name="chevronRight" size={14} color={theme.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
