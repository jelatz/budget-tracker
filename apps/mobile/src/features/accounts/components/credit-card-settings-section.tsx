import React from 'react';
import { Pressable, TextInput, View } from 'react-native';
import {
  DEFAULT_CURRENCY_SYMBOL,
  normalizeDecimalInput,
} from '@repo/contracts';

import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import {
  ORDINAL_OPTIONS,
  WEEKDAY_OPTIONS,
} from '../lib/accounts-screen-helpers';

export interface CreditCardSettingsSectionProps {
  isBusy: boolean;
  creditLimitInput: string;
  onChangeCreditLimitInput: (next: string) => void;
  paymentMode: 'FULL' | 'PAYDOWN';
  onChangePaymentMode: (mode: 'FULL' | 'PAYDOWN') => void;
  monthlyPaymentTargetInput: string;
  onChangeMonthlyPaymentTargetInput: (next: string) => void;
  dueStartDateInput: string;
  onChangeDueStartDateInput: (next: string) => void;
  dueScheduleMode: 'DAY' | 'WEEKDAY';
  onChangeDueScheduleMode: (mode: 'DAY' | 'WEEKDAY') => void;
  statementDayInput: string;
  onChangeStatementDayInput: (next: string) => void;
  dueDayInput: string;
  onChangeDueDayInput: (next: string) => void;
  dueWeekdayOrdinal: number;
  onChangeDueWeekdayOrdinal: (next: number) => void;
  dueWeekday: number;
  onChangeDueWeekday: (next: number) => void;
}

export function CreditCardSettingsSection({
  isBusy,
  creditLimitInput,
  onChangeCreditLimitInput,
  paymentMode,
  onChangePaymentMode,
  monthlyPaymentTargetInput,
  onChangeMonthlyPaymentTargetInput,
  dueStartDateInput,
  onChangeDueStartDateInput,
  dueScheduleMode,
  onChangeDueScheduleMode,
  statementDayInput,
  onChangeStatementDayInput,
  dueDayInput,
  onChangeDueDayInput,
  dueWeekdayOrdinal,
  onChangeDueWeekdayOrdinal,
  dueWeekday,
  onChangeDueWeekday,
}: CreditCardSettingsSectionProps) {
  const theme = useTheme();

  return (
    <View className="gap-3 p-3.5 rounded-2xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark">
      {/* Credit Limit */}
      <View className="gap-1.5">
        <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
          Credit Limit (Optional)
        </ThemedText>
        <View className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark flex-row items-center">
          <ThemedText className="text-sm font-bold text-ledger-ink-muted dark:text-ledger-ink-dark-muted mr-2">
            {DEFAULT_CURRENCY_SYMBOL}
          </ThemedText>
          <TextInput
            value={creditLimitInput}
            onChangeText={(text) =>
              onChangeCreditLimitInput(normalizeDecimalInput(text))
            }
            placeholder="e.g. 60000"
            placeholderTextColor={theme.textMuted}
            accessibilityLabel="Credit limit"
            keyboardType="decimal-pad"
            inputMode="decimal"
            editable={!isBusy}
            style={TABULAR_NUMS_STYLE}
            className="flex-1 h-full text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
          />
        </View>
      </View>

      {/* Payment Mode */}
      <View className="gap-1.5">
        <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
          Payment Mode
        </ThemedText>
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => onChangePaymentMode('FULL')}
            accessibilityRole="button"
            accessibilityLabel="Pay in Full monthly"
            accessibilityState={{ selected: paymentMode === 'FULL' }}
            className={`flex-1 min-h-[44px] px-3 rounded-xl border items-center justify-center ${
              paymentMode === 'FULL'
                ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
            }`}
          >
            <ThemedText
              className={`text-xs font-bold ${
                paymentMode === 'FULL'
                  ? 'text-brand-500 dark:text-brand-400'
                  : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
              }`}
            >
              Pay in Full
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={() => onChangePaymentMode('PAYDOWN')}
            accessibilityRole="button"
            accessibilityLabel="Monthly Paydown Plan"
            accessibilityState={{ selected: paymentMode === 'PAYDOWN' }}
            className={`flex-1 min-h-[44px] px-3 rounded-xl border items-center justify-center ${
              paymentMode === 'PAYDOWN'
                ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
            }`}
          >
            <ThemedText
              className={`text-xs font-bold ${
                paymentMode === 'PAYDOWN'
                  ? 'text-brand-500 dark:text-brand-400'
                  : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
              }`}
            >
              Monthly Paydown
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {paymentMode === 'PAYDOWN' && (
        <View className="flex-row gap-3">
          <View className="flex-1 gap-1.5">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Monthly Payment
            </ThemedText>
            <View className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark flex-row items-center">
              <ThemedText className="text-sm font-bold text-ledger-ink-muted dark:text-ledger-ink-dark-muted mr-1.5">
                {DEFAULT_CURRENCY_SYMBOL}
              </ThemedText>
              <TextInput
                value={monthlyPaymentTargetInput}
                onChangeText={(text) =>
                  onChangeMonthlyPaymentTargetInput(normalizeDecimalInput(text))
                }
                placeholder="5000"
                placeholderTextColor={theme.textMuted}
                accessibilityLabel="Monthly payment target"
                keyboardType="decimal-pad"
                inputMode="decimal"
                editable={!isBusy}
                style={TABULAR_NUMS_STYLE}
                className="flex-1 h-full text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
              />
            </View>
          </View>

          <View className="flex-1 gap-1.5">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              First Due Date
            </ThemedText>
            <TextInput
              value={dueStartDateInput}
              onChangeText={onChangeDueStartDateInput}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={theme.textMuted}
              accessibilityLabel="First due date"
              editable={!isBusy}
              style={TABULAR_NUMS_STYLE}
              className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-sm font-medium text-ledger-ink dark:text-ledger-ink-dark"
            />
          </View>
        </View>
      )}

      {/* Due Schedule */}
      <View className="gap-1.5">
        <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
          Due Schedule
        </ThemedText>
        <View className="flex-row gap-2">
          <Pressable
            onPress={() => onChangeDueScheduleMode('DAY')}
            accessibilityRole="button"
            accessibilityLabel="Due on day of month"
            accessibilityState={{ selected: dueScheduleMode === 'DAY' }}
            className={`flex-1 min-h-[44px] px-3 rounded-xl border items-center justify-center ${
              dueScheduleMode === 'DAY'
                ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
            }`}
          >
            <ThemedText
              className={`text-xs font-bold ${
                dueScheduleMode === 'DAY'
                  ? 'text-brand-500 dark:text-brand-400'
                  : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
              }`}
            >
              Day of Month
            </ThemedText>
          </Pressable>
          <Pressable
            onPress={() => onChangeDueScheduleMode('WEEKDAY')}
            accessibilityRole="button"
            accessibilityLabel="Due on Nth weekday"
            accessibilityState={{
              selected: dueScheduleMode === 'WEEKDAY',
            }}
            className={`flex-1 min-h-[44px] px-3 rounded-xl border items-center justify-center ${
              dueScheduleMode === 'WEEKDAY'
                ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
            }`}
          >
            <ThemedText
              className={`text-xs font-bold ${
                dueScheduleMode === 'WEEKDAY'
                  ? 'text-brand-500 dark:text-brand-400'
                  : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
              }`}
            >
              Nth Weekday
            </ThemedText>
          </Pressable>
        </View>
      </View>

      {dueScheduleMode === 'DAY' ? (
        <View className="flex-row gap-3">
          <View className="flex-1 gap-1.5">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Statement Day (1–31)
            </ThemedText>
            <TextInput
              value={statementDayInput}
              onChangeText={(t) =>
                onChangeStatementDayInput(t.replace(/[^0-9]/g, ''))
              }
              placeholder="e.g. 5"
              placeholderTextColor={theme.textMuted}
              keyboardType="number-pad"
              maxLength={2}
              style={TABULAR_NUMS_STYLE}
              className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            />
          </View>
          <View className="flex-1 gap-1.5">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Due Day (1–31)
            </ThemedText>
            <TextInput
              value={dueDayInput}
              onChangeText={(t) => onChangeDueDayInput(t.replace(/[^0-9]/g, ''))}
              placeholder="e.g. 25"
              placeholderTextColor={theme.textMuted}
              keyboardType="number-pad"
              maxLength={2}
              style={TABULAR_NUMS_STYLE}
              className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            />
          </View>
        </View>
      ) : (
        <View className="gap-2.5">
          <View className="flex-row flex-wrap gap-1.5">
            {ORDINAL_OPTIONS.map((ord) => {
              const isSelected = dueWeekdayOrdinal === ord.value;
              return (
                <Pressable
                  key={ord.value}
                  onPress={() => onChangeDueWeekdayOrdinal(ord.value)}
                  accessibilityRole="button"
                  accessibilityLabel={`${ord.label} week of month`}
                  accessibilityState={{ selected: isSelected }}
                  className={`min-h-[44px] px-3.5 rounded-xl border items-center justify-center ${
                    isSelected
                      ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                      : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
                  }`}
                >
                  <ThemedText
                    className={`text-xs font-bold ${
                      isSelected
                        ? 'text-brand-500 dark:text-brand-400'
                        : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                    }`}
                  >
                    {ord.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View className="flex-row flex-wrap gap-1.5">
            {WEEKDAY_OPTIONS.map((day) => {
              const isSelected = dueWeekday === day.value;
              return (
                <Pressable
                  key={day.value}
                  onPress={() => onChangeDueWeekday(day.value)}
                  accessibilityRole="button"
                  accessibilityLabel={`Weekday ${day.label}`}
                  accessibilityState={{ selected: isSelected }}
                  className={`min-h-[44px] px-3 rounded-xl border items-center justify-center ${
                    isSelected
                      ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                      : 'bg-ledger-canvas dark:bg-ledger-surface-dark border-ledger-border dark:border-ledger-border-dark'
                  }`}
                >
                  <ThemedText
                    className={`text-xs font-bold ${
                      isSelected
                        ? 'text-brand-500 dark:text-brand-400'
                        : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                    }`}
                  >
                    {day.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>

          <View className="gap-1.5">
            <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
              Statement Day (Optional, 1–31)
            </ThemedText>
            <TextInput
              value={statementDayInput}
              onChangeText={(t) =>
                onChangeStatementDayInput(t.replace(/[^0-9]/g, ''))
              }
              placeholder="e.g. 5"
              placeholderTextColor={theme.textMuted}
              keyboardType="number-pad"
              maxLength={2}
              style={TABULAR_NUMS_STYLE}
              className="h-11 px-3.5 rounded-xl bg-ledger-canvas dark:bg-ledger-surface-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-sm font-bold text-ledger-ink dark:text-ledger-ink-dark"
            />
          </View>
        </View>
      )}
    </View>
  );
}
