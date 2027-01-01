import React from 'react';
import { Pressable, View } from 'react-native';
import {
  DEFAULT_CURRENCY,
  formatMinorUnits,
  type FinancialFreedomMetrics,
  type FreedomNextMove,
} from '@repo/contracts';

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';

export interface FinancialFreedomCardProps {
  metrics: FinancialFreedomMetrics | undefined;
  currency?: string;
  isLoading: boolean;
  isError: boolean;
  embedded?: boolean;
  onRetry?: () => void;
  onPressMove?: (move: FreedomNextMove) => void;
  onPressSetup?: () => void;
}

export function FinancialFreedomCard({
  metrics,
  currency = DEFAULT_CURRENCY,
  isLoading,
  isError,
  embedded = false,
  onRetry,
  onPressMove,
  onPressSetup,
}: FinancialFreedomCardProps) {
  const theme = useTheme();
  const containerClass = embedded
    ? 'p-5 gap-4'
    : 'rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-5 gap-4';

  if (isLoading) {
    return (
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Loading financial freedom roadmap"
        className={containerClass}
      >
        <View className="flex-row items-center justify-between gap-3">
          <View className="h-3.5 w-36 rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
          <View className="h-6 w-24 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        </View>
        <View className="gap-2">
          <View className="h-6 w-48 rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
          <View className="h-4 w-full rounded bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        </View>
        <View className="flex-row gap-1.5">
          {[1, 2, 3, 4].map((segment) => (
            <View
              key={segment}
              className="flex-1 h-2 rounded-full bg-ledger-subtle dark:bg-ledger-subtle-dark"
            />
          ))}
        </View>
        <View className="h-16 w-full rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark" />
        <View className="h-14 w-full rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark" />
      </View>
    );
  }

  if (isError || !metrics) {
    return (
      <View
        className={
          embedded
            ? 'p-5 items-center gap-3'
            : 'p-5 rounded-2xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center gap-3'
        }
      >
        <AppIcon name="warning" size={20} color={theme.negative} />
        <ThemedText className="text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark text-center">
          Unable to calculate your financial freedom roadmap right now.
        </ThemedText>
        {onRetry ? (
          <Pressable
            onPress={onRetry}
            accessibilityRole="button"
            accessibilityLabel="Retry financial freedom calculation"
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

  if (metrics.isEmpty) {
    return (
      <View className={embedded ? 'p-5 gap-3' : 'rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark p-5 gap-3'}>
        <View className="flex-row items-center gap-1.5">
          <AppIcon name="target" size={14} color={theme.primary} />
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Financial Freedom
          </ThemedText>
        </View>
        <ThemedText className="text-base font-bold text-ledger-ink dark:text-ledger-ink-dark">
          Map your path to zero debt
        </ThemedText>
        <ThemedText className="text-xs leading-5 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          Add your bank balances, credit cards, and monthly loans to see your stage,
          next cashflow relief month, and estimated debt-free date.
        </ThemedText>
        {onPressSetup ? (
          <Pressable
            onPress={onPressSetup}
            accessibilityRole="button"
            accessibilityLabel="Add Account"
            className="min-h-[44px] self-start bg-ledger-action dark:bg-ledger-action-dark px-5 rounded-full items-center justify-center active:opacity-90"
          >
            <ThemedText className="text-xs font-semibold text-ledger-on-action dark:text-ledger-on-action-dark">
              Add Account
            </ThemedText>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const displayCurrency = metrics.currency || currency;
  const activeRunwayText =
    metrics.essentialRunwayMonths === null
      ? 'No bills'
      : `${metrics.essentialRunwayMonths.toFixed(1)} mos`;
  const dtiText =
    metrics.debtToIncomePercent === null
      ? 'No income'
      : `${metrics.debtToIncomePercent}% DTI`;

  const netLiquidPositive = metrics.netLiquidCashMinor >= 0;
  const dtiToneClass =
    metrics.debtToIncomePercent !== null && metrics.debtToIncomePercent >= 50
      ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
      : metrics.debtToIncomePercent !== null && metrics.debtToIncomePercent >= 30
        ? 'text-ledger-ochre dark:text-ledger-ochre-dark'
        : 'text-ledger-pine dark:text-ledger-pine-dark';

  const reliefCaptionParts: string[] = [];
  if (metrics.sixMonthReliefMinor > 0) {
    reliefCaptionParts.push(
      `${formatMinorUnits(metrics.sixMonthReliefMinor, displayCurrency)}/mo freed within 6 mos`,
    );
  }
  if (metrics.debtFreeLabel) {
    reliefCaptionParts.push(`Est. Debt-Free ${metrics.debtFreeLabel}`);
  }

  return (
    <View className={containerClass}>
      {/* Header Row */}
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <View className="flex-row items-center gap-1.5">
          <AppIcon name="target" size={14} color={theme.primary} />
          <ThemedText className="text-[11px] font-bold uppercase tracking-wider text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Financial Freedom
          </ThemedText>
        </View>
        <View className="px-2.5 py-1 rounded-full bg-brand-50 dark:bg-brand-950 border border-brand-200 dark:border-ledger-border-dark">
          <ThemedText className="text-[11px] font-bold text-brand-500 dark:text-brand-400">
            {metrics.stageLabel}
          </ThemedText>
        </View>
      </View>

      {/* Current Stage Title & Summary */}
      <View className="gap-1">
        <ThemedText className="text-lg font-extrabold tracking-tight text-ledger-ink dark:text-ledger-ink-dark">
          {metrics.stageTitle}
        </ThemedText>
        <ThemedText className="text-xs leading-5 text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
          {metrics.stageSummary}
        </ThemedText>
      </View>

      {/* 4-Segment Ladder Progress Bar */}
      <View className="gap-2">
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={`Stage ${metrics.currentStage} of 4: ${metrics.stageTitle}`}
          className="flex-row gap-1.5"
        >
          {metrics.stages.map((stage) => {
            const barClass =
              stage.status === 'COMPLETED'
                ? 'bg-ledger-pine dark:bg-ledger-pine-dark'
                : stage.status === 'CURRENT'
                  ? 'bg-brand-500 dark:bg-brand-400'
                  : 'bg-ledger-border dark:bg-ledger-border-dark';
            return (
              <View key={stage.key} className="flex-1 gap-1.5">
                <View className={`h-2 rounded-full ${barClass}`} />
                <ThemedText
                  numberOfLines={1}
                  className={`text-[10px] font-semibold ${
                    stage.status === 'CURRENT'
                      ? 'text-ledger-ink dark:text-ledger-ink-dark'
                      : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                  }`}
                >
                  {stage.label}
                </ThemedText>
              </View>
            );
          })}
        </View>
      </View>

      {/* Next Cashflow Relief Callout */}
      {metrics.nextReliefMilestone ? (
        <View className="p-3.5 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark gap-1">
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row items-center gap-1.5 flex-1 min-w-[160px]">
              <AppIcon name="calendar" size={14} color={theme.positive} />
              <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                Next Relief: {metrics.nextReliefMilestone.label}
              </ThemedText>
            </View>
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="text-xs font-extrabold text-ledger-pine dark:text-ledger-pine-dark"
            >
              +{formatMinorUnits(metrics.nextReliefMilestone.freedMonthlyMinor, displayCurrency)}/mo freed
            </ThemedText>
          </View>
          {reliefCaptionParts.length > 0 ? (
            <ThemedText
              numeric
              style={TABULAR_NUMS_STYLE}
              className="text-[11px] text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            >
              {reliefCaptionParts.join(' · ')}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      {/* Next Best Move Action Row */}
      <Pressable
        onPress={onPressMove ? () => onPressMove(metrics.nextBestMove) : undefined}
        disabled={!onPressMove}
        accessibilityRole="button"
        accessibilityLabel={`${metrics.nextBestMove.title}. ${metrics.nextBestMove.detail}`}
        className="min-h-[52px] flex-row items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark active:opacity-85"
      >
        <View className="flex-row items-center gap-3 flex-1 min-w-0">
          <View className="w-8 h-8 rounded-full bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center shrink-0">
            <AppIcon
              name={metrics.currentStage === 4 ? 'checkCircle' : 'target'}
              size={16}
              color={theme.primary}
            />
          </View>
          <View className="flex-1 min-w-0 gap-0.5">
            <ThemedText
              numberOfLines={1}
              className="text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            >
              {metrics.nextBestMove.title}
            </ThemedText>
            <ThemedText
              numberOfLines={2}
              className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary"
            >
              {metrics.nextBestMove.detail}
            </ThemedText>
          </View>
        </View>
        <AppIcon name="chevronRight" size={18} color={theme.primary} />
      </Pressable>

      {/* 3-Metric Strip */}
      <View className="flex-row flex-wrap pt-3 border-t border-ledger-border dark:border-ledger-border-dark gap-y-3">
        <View className="flex-1 min-w-[96px] pr-3 border-r border-ledger-border dark:border-ledger-border-dark gap-0.5">
          <ThemedText className="text-[11px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Net Liquid
          </ThemedText>
          <ThemedText
            numeric
            numberOfLines={1}
            style={TABULAR_NUMS_STYLE}
            className={`text-sm font-bold ${
              netLiquidPositive
                ? 'text-ledger-ink dark:text-ledger-ink-dark'
                : 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
            }`}
          >
            {formatMinorUnits(metrics.netLiquidCashMinor, displayCurrency)}
          </ThemedText>
        </View>

        <View className="flex-1 min-w-[96px] px-3 border-r border-ledger-border dark:border-ledger-border-dark gap-0.5">
          <ThemedText className="text-[11px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Runway
          </ThemedText>
          <ThemedText
            numeric
            numberOfLines={1}
            style={TABULAR_NUMS_STYLE}
            className="text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
          >
            {activeRunwayText}
          </ThemedText>
        </View>

        <View className="flex-1 min-w-[96px] pl-3 gap-0.5">
          <ThemedText className="text-[11px] font-medium text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
            Debt Load
          </ThemedText>
          <ThemedText
            numeric
            numberOfLines={1}
            style={TABULAR_NUMS_STYLE}
            className={`text-sm font-bold ${dtiToneClass}`}
          >
            {dtiText}
          </ThemedText>
        </View>
      </View>
    </View>
  );
}
