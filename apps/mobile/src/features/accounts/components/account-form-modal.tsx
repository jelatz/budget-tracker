import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  DEFAULT_CURRENCY,
  DEFAULT_CURRENCY_SYMBOL,
  formatAccountLinkedErrorMessage,
  minorUnitsToDecimalInput,
  parseCalendarDate,
  parseDecimalToMinorUnits,
  type Account,
  type AccountType,
  type getAccountLinkedRecords,
} from '@repo/contracts';

type AccountLinkedRecords = ReturnType<typeof getAccountLinkedRecords>;

import { AppIcon } from '@/common/components/app-icon';
import { ThemedText } from '@/common/components/themed-text';
import { TABULAR_NUMS_STYLE } from '@/common/constants/theme';
import { useTheme } from '@/common/hooks/use-theme';
import { getUserErrorMessage } from '@/common/lib/error-message';
import {
  ACCOUNT_COLOR_OPTIONS,
  ACCOUNT_ICONS,
  ACCOUNT_TYPE_OPTIONS,
  combineSignedMinorUnits,
  getTypeConfig,
  parseUnsignedBalanceInput,
  type BalanceSign,
} from '../lib/accounts-screen-helpers';
import { CreditCardSettingsSection } from './credit-card-settings-section';

export interface AccountFormSubmitPayload {
  id?: string;
  name: string;
  accountType: AccountType;
  icon: string;
  color: string;
  currency: string;
  balanceMinor: number;
  creditLimitMinor?: number;
  monthlyPaymentTargetMinor?: number;
  statementDay?: number;
  dueDay?: number;
  dueWeekday?: number;
  dueWeekdayOrdinal?: number;
  dueStartDate?: string;
  paidThroughPeriod?: string;
  previousPaidThroughPeriod?: string;
  lastPaymentTransactionId?: string;
  lastPaymentInstallmentTxPrefix?: string;
}

export interface AccountFormModalProps {
  visible: boolean;
  editingAccount: Account | null;
  presetType: AccountType;
  linkedRecords: AccountLinkedRecords | null;
  isSaving: boolean;
  isDeleting: boolean;
  onClose: () => void;
  onSave: (payload: AccountFormSubmitPayload) => Promise<void>;
  onDelete: (account: Account) => Promise<void>;
}

export function AccountFormModal({
  visible,
  editingAccount,
  presetType,
  linkedRecords,
  isSaving,
  isDeleting,
  onClose,
  onSave,
  onDelete,
}: AccountFormModalProps) {
  const theme = useTheme();
  const isBusy = isSaving || isDeleting;
  const wasVisibleRef = useRef(false);
  const modalScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const [accountType, setAccountType] = useState<AccountType>('BANK');
  const [nameInput, setNameInput] = useState('');
  const [balanceInput, setBalanceInput] = useState('0');
  const [balanceSign, setBalanceSign] = useState<BalanceSign>('+');
  const [creditLimitInput, setCreditLimitInput] = useState('');
  const [paymentMode, setPaymentMode] = useState<'FULL' | 'PAYDOWN'>('FULL');
  const [monthlyPaymentTargetInput, setMonthlyPaymentTargetInput] = useState('');
  const [dueScheduleMode, setDueScheduleMode] = useState<'DAY' | 'WEEKDAY'>('DAY');
  const [statementDayInput, setStatementDayInput] = useState('');
  const [dueDayInput, setDueDayInput] = useState('');
  const [dueWeekday, setDueWeekday] = useState<number>(5);
  const [dueWeekdayOrdinal, setDueWeekdayOrdinal] = useState<number>(4);
  const [dueStartDateInput, setDueStartDateInput] = useState('');
  const [selectedIcon, setSelectedIcon] = useState('🏦');
  const [selectedColor, setSelectedColor] = useState('#1B4332');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const justOpened = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!justOpened) return;

    if (editingAccount) {
      setAccountType(editingAccount.accountType);
      setNameInput(editingAccount.name);
      setBalanceInput(minorUnitsToDecimalInput(Math.abs(editingAccount.balanceMinor)));
      setBalanceSign(
        editingAccount.accountType === 'CREDIT_CARD'
          ? editingAccount.balanceMinor > 0
            ? '+'
            : '-'
          : editingAccount.balanceMinor < 0
            ? '-'
            : '+',
      );
      setCreditLimitInput(
        typeof editingAccount.creditLimitMinor === 'number'
          ? minorUnitsToDecimalInput(editingAccount.creditLimitMinor)
          : '',
      );
      const hasPaydown =
        typeof editingAccount.monthlyPaymentTargetMinor === 'number' &&
        editingAccount.monthlyPaymentTargetMinor > 0;
      setPaymentMode(hasPaydown ? 'PAYDOWN' : 'FULL');
      setMonthlyPaymentTargetInput(
        hasPaydown && typeof editingAccount.monthlyPaymentTargetMinor === 'number'
          ? minorUnitsToDecimalInput(editingAccount.monthlyPaymentTargetMinor)
          : '',
      );
      const hasWeekday =
        typeof editingAccount.dueWeekday === 'number' &&
        typeof editingAccount.dueWeekdayOrdinal === 'number';
      setDueScheduleMode(hasWeekday ? 'WEEKDAY' : 'DAY');
      setStatementDayInput(
        typeof editingAccount.statementDay === 'number'
          ? String(editingAccount.statementDay)
          : '',
      );
      setDueDayInput(
        typeof editingAccount.dueDay === 'number'
          ? String(editingAccount.dueDay)
          : '',
      );
      setDueWeekday(
        typeof editingAccount.dueWeekday === 'number'
          ? editingAccount.dueWeekday
          : 5,
      );
      setDueWeekdayOrdinal(
        typeof editingAccount.dueWeekdayOrdinal === 'number'
          ? editingAccount.dueWeekdayOrdinal
          : 4,
      );
      setDueStartDateInput(editingAccount.dueStartDate ?? '');
      setSelectedIcon(editingAccount.icon);
      setSelectedColor(editingAccount.color);
    } else {
      const config = getTypeConfig(presetType);
      setAccountType(presetType);
      setNameInput('');
      setBalanceInput('0');
      setBalanceSign(presetType === 'CREDIT_CARD' ? '-' : '+');
      setCreditLimitInput('');
      setPaymentMode('FULL');
      setMonthlyPaymentTargetInput('');
      setDueScheduleMode('DAY');
      setStatementDayInput('');
      setDueDayInput('');
      setDueWeekday(5);
      setDueWeekdayOrdinal(4);
      setDueStartDateInput('');
      setSelectedIcon(config.defaultIcon);
      setSelectedColor(config.defaultColor);
    }
    setFormError(null);
    setConfirmingDelete(false);
  }, [visible, editingAccount, presetType]);

  const handleSave = async () => {
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setFormError('Please enter an account name.');
      return;
    }

    const parsedBalanceMinor = combineSignedMinorUnits(balanceInput, balanceSign);
    if (parsedBalanceMinor === null) {
      setFormError('Please enter a valid numeric balance.');
      return;
    }

    let creditLimitMinor: number | undefined;
    let monthlyPaymentTargetMinor: number | undefined;
    let statementDay: number | undefined;
    let dueDay: number | undefined;
    let resolvedDueWeekday: number | undefined;
    let resolvedDueWeekdayOrdinal: number | undefined;
    let dueStartDate: string | undefined;

    if (accountType === 'CREDIT_CARD') {
      if (creditLimitInput.trim().length > 0) {
        const parsedLimit = parseDecimalToMinorUnits(creditLimitInput);
        if (parsedLimit === null || parsedLimit <= 0) {
          setFormError('Credit limit must be greater than 0.');
          return;
        }
        creditLimitMinor = parsedLimit;
      }

      if (paymentMode === 'PAYDOWN') {
        const parsedTarget = parseDecimalToMinorUnits(monthlyPaymentTargetInput);
        if (parsedTarget === null || parsedTarget <= 0) {
          setFormError('Monthly paydown amount must be greater than 0.');
          return;
        }
        monthlyPaymentTargetMinor = parsedTarget;
      }

      if (statementDayInput.trim().length > 0) {
        const s = Number.parseInt(statementDayInput.trim(), 10);
        if (!Number.isInteger(s) || s < 1 || s > 31) {
          setFormError('Statement day must be between 1 and 31.');
          return;
        }
        statementDay = s;
      }

      if (dueScheduleMode === 'WEEKDAY') {
        resolvedDueWeekday = dueWeekday;
        resolvedDueWeekdayOrdinal = dueWeekdayOrdinal;
      } else if (dueDayInput.trim().length > 0) {
        const d = Number.parseInt(dueDayInput.trim(), 10);
        if (!Number.isInteger(d) || d < 1 || d > 31) {
          setFormError('Due day must be between 1 and 31.');
          return;
        }
        dueDay = d;
      }

      if (dueStartDateInput.trim().length > 0) {
        const trimmedStart = dueStartDateInput.trim();
        if (!parseCalendarDate(trimmedStart)) {
          setFormError('First due date must be a valid YYYY-MM-DD date.');
          return;
        }
        dueStartDate = trimmedStart;
      }
    }

    setFormError(null);
    try {
      await onSave({
        ...(editingAccount ? { id: editingAccount.id } : {}),
        name: trimmedName,
        accountType,
        icon: selectedIcon,
        color: selectedColor,
        currency: editingAccount?.currency ?? DEFAULT_CURRENCY,
        balanceMinor: parsedBalanceMinor,
        ...(creditLimitMinor !== undefined ? { creditLimitMinor } : {}),
        ...(monthlyPaymentTargetMinor !== undefined
          ? { monthlyPaymentTargetMinor }
          : {}),
        ...(statementDay !== undefined ? { statementDay } : {}),
        ...(dueDay !== undefined ? { dueDay } : {}),
        ...(resolvedDueWeekday !== undefined
          ? { dueWeekday: resolvedDueWeekday }
          : {}),
        ...(resolvedDueWeekdayOrdinal !== undefined
          ? { dueWeekdayOrdinal: resolvedDueWeekdayOrdinal }
          : {}),
        ...(dueStartDate !== undefined ? { dueStartDate } : {}),
        ...(editingAccount?.paidThroughPeriod !== undefined
          ? { paidThroughPeriod: editingAccount.paidThroughPeriod }
          : {}),
        ...(editingAccount?.previousPaidThroughPeriod !== undefined
          ? { previousPaidThroughPeriod: editingAccount.previousPaidThroughPeriod }
          : {}),
        ...(editingAccount?.lastPaymentTransactionId !== undefined
          ? { lastPaymentTransactionId: editingAccount.lastPaymentTransactionId }
          : {}),
        ...(editingAccount?.lastPaymentInstallmentTxPrefix !== undefined
          ? {
              lastPaymentInstallmentTxPrefix:
                editingAccount.lastPaymentInstallmentTxPrefix,
            }
          : {}),
      });
    } catch (error: unknown) {
      setFormError(
        getUserErrorMessage(error, 'Failed to save account. Please try again.'),
      );
    }
  };

  const handleDelete = async () => {
    if (!editingAccount) return;
    setFormError(null);
    try {
      await onDelete(editingAccount);
      setConfirmingDelete(false);
    } catch (error: unknown) {
      setFormError(getUserErrorMessage(error, 'Could not delete this account.'));
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isBusy) onClose();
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
              if (!isBusy) onClose();
            }}
            disabled={isBusy}
            accessibilityRole="button"
            accessibilityLabel="Close dialog backdrop"
            className="absolute inset-0"
          />
          <View className="relative z-10 w-full max-w-[480px] max-h-[90%] rounded-2xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark overflow-hidden">
            <ScrollView
              ref={modalScrollRef}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 24, gap: 16 }}
            >
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1">
                  <ThemedText className="text-lg font-bold text-ledger-ink dark:text-ledger-ink-dark">
                    {editingAccount ? 'Edit Account' : 'Add Account'}
                  </ThemedText>
                  <ThemedText className="text-xs text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary">
                    Bank, E-Wallet, Cash, or Credit Card
                  </ThemedText>
                </View>
                <Pressable
                  onPress={onClose}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Close dialog"
                  className="min-w-[44px] min-h-[44px] rounded-xl items-center justify-center bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark"
                >
                  <AppIcon name="close" size={18} color={theme.textSecondary} />
                </Pressable>
              </View>

              {formError ? (
                <View
                  accessibilityRole="alert"
                  className="p-3.5 rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark flex-row items-center gap-2"
                >
                  <AppIcon name="warning" size={16} color={theme.negative} />
                  <ThemedText className="flex-1 text-xs font-semibold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                    {formError}
                  </ThemedText>
                </View>
              ) : null}

              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Account Type
                </ThemedText>
                <View className="flex-row flex-wrap gap-2">
                  {ACCOUNT_TYPE_OPTIONS.map((option) => {
                    const isSelected = accountType === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() => {
                          setAccountType(option.value);
                          if (!editingAccount) {
                            setSelectedIcon(option.defaultIcon);
                            setSelectedColor(option.defaultColor);
                            setBalanceSign(
                              option.value === 'CREDIT_CARD' ? '-' : '+',
                            );
                          }
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={option.tagLabel}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex-row items-center gap-1.5 ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                            : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                        }`}
                      >
                        <AppIcon
                          name={option.iconName}
                          size={14}
                          color={isSelected ? theme.primary : theme.textSecondary}
                        />
                        <ThemedText
                          className={`text-xs font-bold ${
                            isSelected
                              ? 'text-brand-500 dark:text-brand-400'
                              : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                          }`}
                        >
                          {option.label}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Account Name
                </ThemedText>
                <TextInput
                  value={nameInput}
                  onChangeText={setNameInput}
                  placeholder={
                    accountType === 'CREDIT_CARD'
                      ? 'e.g. BPI Credit Card'
                      : 'e.g. BPI Payroll, GCash, Cash'
                  }
                  placeholderTextColor={theme.textMuted}
                  editable={!isBusy}
                  className="h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark text-ledger-ink dark:text-ledger-ink-dark text-base"
                />
              </View>

              <View className="gap-2">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  {accountType === 'CREDIT_CARD'
                    ? editingAccount
                      ? 'Outstanding Card Balance'
                      : 'Starting Card Balance'
                    : editingAccount
                      ? 'Current Balance'
                      : 'Starting Balance'}
                </ThemedText>

                {accountType === 'CREDIT_CARD' ? (
                  <View className="flex-row gap-2">
                    <Pressable
                      onPress={() => setBalanceSign('-')}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Balance owed (negative)"
                      accessibilityState={{ selected: balanceSign === '-' }}
                      className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                        balanceSign === '-'
                          ? 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border-ledger-terracotta dark:border-ledger-terracotta-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <ThemedText
                        className={`text-xs font-bold ${
                          balanceSign === '-'
                            ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        Owed (−)
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      onPress={() => setBalanceSign('+')}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Overpaid credit surplus (positive)"
                      accessibilityState={{ selected: balanceSign === '+' }}
                      className={`flex-1 min-h-[44px] px-3 py-2 rounded-xl border items-center justify-center ${
                        balanceSign === '+'
                          ? 'bg-ledger-pine-soft dark:bg-ledger-pine-dark-soft border-ledger-pine dark:border-ledger-pine-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <ThemedText
                        className={`text-xs font-bold ${
                          balanceSign === '+'
                            ? 'text-ledger-pine dark:text-ledger-pine-dark'
                            : 'text-ledger-ink-secondary dark:text-ledger-ink-dark-secondary'
                        }`}
                      >
                        Overpaid (+)
                      </ThemedText>
                    </Pressable>
                  </View>
                ) : null}

                <View className="flex-row items-center gap-2">
                  <View className="flex-1 h-12 px-4 rounded-xl bg-ledger-canvas dark:bg-ledger-subtle-dark border border-ledger-border-strong dark:border-ledger-border-strong-dark flex-row items-center">
                    <ThemedText
                      style={TABULAR_NUMS_STYLE}
                      className={`text-lg font-bold mr-2 ${
                        balanceSign === '-'
                          ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                          : 'text-ledger-ink-muted dark:text-ledger-ink-dark-muted'
                      }`}
                    >
                      {balanceSign === '-' ? '-' : ''}
                      {DEFAULT_CURRENCY_SYMBOL}
                    </ThemedText>
                    <TextInput
                      value={balanceInput}
                      onChangeText={(text) => {
                        const { text: nextText, signOverride } =
                          parseUnsignedBalanceInput(text);
                        setBalanceInput(nextText);
                        if (signOverride) setBalanceSign(signOverride);
                      }}
                      keyboardType="decimal-pad"
                      inputMode="decimal"
                      editable={!isBusy}
                      accessibilityLabel="Account balance amount"
                      style={TABULAR_NUMS_STYLE}
                      className="flex-1 h-full text-ledger-ink dark:text-ledger-ink-dark text-base font-bold"
                    />
                  </View>

                  {accountType !== 'CREDIT_CARD' ? (
                    <Pressable
                      onPress={() =>
                        setBalanceSign((prev) => (prev === '-' ? '+' : '-'))
                      }
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel={
                        balanceSign === '-'
                          ? 'Switch to positive balance'
                          : 'Toggle negative balance'
                      }
                      className={`min-h-[44px] min-w-[44px] px-3 rounded-xl border items-center justify-center ${
                        balanceSign === '-'
                          ? 'bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border-ledger-terracotta dark:border-ledger-terracotta-dark'
                          : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                      }`}
                    >
                      <ThemedText
                        className={`text-sm font-extrabold ${
                          balanceSign === '-'
                            ? 'text-ledger-terracotta dark:text-ledger-terracotta-dark'
                            : 'text-ledger-ink dark:text-ledger-ink-dark'
                        }`}
                      >
                        +/−
                      </ThemedText>
                    </Pressable>
                  ) : null}
                </View>

                {accountType === 'CREDIT_CARD' ? (
                  <ThemedText className="text-[11px] text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                    Type the positive amount you owe — Owed (−) stores it as negative
                    debt automatically. Tracked Card Installments are added on top.
                  </ThemedText>
                ) : null}
              </View>

              {accountType === 'CREDIT_CARD' ? (
                <CreditCardSettingsSection
                  isBusy={isBusy}
                  creditLimitInput={creditLimitInput}
                  onChangeCreditLimitInput={setCreditLimitInput}
                  paymentMode={paymentMode}
                  onChangePaymentMode={setPaymentMode}
                  monthlyPaymentTargetInput={monthlyPaymentTargetInput}
                  onChangeMonthlyPaymentTargetInput={setMonthlyPaymentTargetInput}
                  dueStartDateInput={dueStartDateInput}
                  onChangeDueStartDateInput={setDueStartDateInput}
                  dueScheduleMode={dueScheduleMode}
                  onChangeDueScheduleMode={setDueScheduleMode}
                  statementDayInput={statementDayInput}
                  onChangeStatementDayInput={setStatementDayInput}
                  dueDayInput={dueDayInput}
                  onChangeDueDayInput={setDueDayInput}
                  dueWeekdayOrdinal={dueWeekdayOrdinal}
                  onChangeDueWeekdayOrdinal={setDueWeekdayOrdinal}
                  dueWeekday={dueWeekday}
                  onChangeDueWeekday={setDueWeekday}
                />
              ) : null}

              {/* Icon Picker */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Icon
                </ThemedText>
                <View className="flex-row flex-wrap gap-2">
                  {ACCOUNT_ICONS.map((icon) => {
                    const isSelected = selectedIcon === icon;
                    return (
                      <Pressable
                        key={icon}
                        onPress={() => setSelectedIcon(icon)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select icon ${icon}`}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-w-[44px] min-h-[44px] rounded-xl border items-center justify-center ${
                          isSelected
                            ? 'bg-brand-50 dark:bg-brand-950 border-brand-500 dark:border-brand-400'
                            : 'bg-ledger-subtle dark:bg-ledger-subtle-dark border-ledger-border dark:border-ledger-border-dark'
                        }`}
                      >
                        <ThemedText className="text-lg">{icon}</ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Color Swatches */}
              <View className="gap-1.5">
                <ThemedText className="text-[11px] font-semibold uppercase tracking-wider text-ledger-ink-muted dark:text-ledger-ink-dark-muted">
                  Color
                </ThemedText>
                <View className="flex-row flex-wrap gap-2">
                  {ACCOUNT_COLOR_OPTIONS.map((swatch) => {
                    const isSelected = selectedColor === swatch.value;
                    return (
                      <Pressable
                        key={swatch.value}
                        onPress={() => setSelectedColor(swatch.value)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select ${swatch.label}`}
                        accessibilityState={{ selected: isSelected }}
                        className={`min-w-[44px] min-h-[44px] rounded-full items-center justify-center border-2 ${
                          isSelected
                            ? 'border-ledger-ink dark:border-ledger-ink-dark'
                            : 'border-transparent'
                        }`}
                      >
                        <View
                          className="w-8 h-8 rounded-full"
                          style={{ backgroundColor: swatch.value }}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-2.5 pt-3 border-t border-ledger-border dark:border-ledger-border-dark">
                <Pressable
                  onPress={() => void handleSave()}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Save account"
                  className="min-h-[44px] py-3 rounded-xl bg-brand-500 dark:bg-brand-400 items-center justify-center"
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color={theme.onPrimary} />
                  ) : (
                    <ThemedText className="text-sm font-bold text-ledger-canvas dark:text-brand-900">
                      {editingAccount ? 'Save Changes' : 'Save Account'}
                    </ThemedText>
                  )}
                </Pressable>

                {confirmingDelete && editingAccount ? (
                  linkedRecords?.isLinked ? (
                    <View className="p-3.5 rounded-2xl bg-ledger-ochre-soft dark:bg-ledger-ochre-dark-soft border border-ledger-border dark:border-ledger-border-dark gap-2.5">
                      <ThemedText className="text-xs font-semibold text-ledger-ochre dark:text-ledger-ochre-dark">
                        {formatAccountLinkedErrorMessage(linkedRecords)}
                      </ThemedText>
                      <View className="gap-2">
                        {linkedRecords.transactions.length > 0 ? (
                          <Pressable
                            onPress={() => {
                              setConfirmingDelete(false);
                              onClose();
                              router.push({
                                pathname: '/transactions',
                                params: { accountId: editingAccount.id },
                              });
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="View linked transactions"
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                          >
                            <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                              View Linked Entries ({linkedRecords.transactions.length})
                            </ThemedText>
                          </Pressable>
                        ) : null}

                        {linkedRecords.recurringCommitments.length > 0 ? (
                          <Pressable
                            onPress={() => {
                              setConfirmingDelete(false);
                              onClose();
                              router.push('/debts');
                            }}
                            accessibilityRole="button"
                            accessibilityLabel="View linked debts or bills"
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-ledger-surface dark:bg-ledger-surface-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                          >
                            <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                              View Linked Debts &amp; Bills ({linkedRecords.recurringCommitments.length})
                            </ThemedText>
                          </Pressable>
                        ) : null}

                        <Pressable
                          onPress={() => setConfirmingDelete(false)}
                          accessibilityRole="button"
                          accessibilityLabel="Keep account"
                          className="min-h-[44px] py-2 rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                        >
                          <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                            Keep Account
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>
                  ) : (
                    <View className="flex-row gap-2.5">
                      <Pressable
                        onPress={() => setConfirmingDelete(false)}
                        accessibilityRole="button"
                        accessibilityLabel="Keep account"
                        className="flex-1 min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                      >
                        <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                          Keep Account
                        </ThemedText>
                      </Pressable>
                      <Pressable
                        onPress={() => void handleDelete()}
                        disabled={isBusy}
                        accessibilityRole="button"
                        accessibilityLabel={`Confirm delete ${editingAccount.name}`}
                        className="flex-1 min-h-[44px] rounded-xl bg-ledger-terracotta dark:bg-ledger-terracotta-dark items-center justify-center"
                      >
                        <ThemedText className="text-xs font-bold text-ledger-canvas dark:text-ledger-canvas-dark">
                          Confirm Delete
                        </ThemedText>
                      </Pressable>
                    </View>
                  )
                ) : (
                  <View className="flex-row gap-2.5">
                    <Pressable
                      onPress={onClose}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Cancel"
                      className="flex-1 min-h-[44px] rounded-xl bg-ledger-subtle dark:bg-ledger-subtle-dark border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                    >
                      <ThemedText className="text-xs font-bold text-ledger-ink dark:text-ledger-ink-dark">
                        Cancel
                      </ThemedText>
                    </Pressable>
                    {editingAccount ? (
                      <Pressable
                        onPress={() => setConfirmingDelete(true)}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${editingAccount.name}`}
                        className="flex-1 min-h-[44px] rounded-xl bg-ledger-terracotta-soft dark:bg-ledger-terracotta-dark-soft border border-ledger-border dark:border-ledger-border-dark items-center justify-center"
                      >
                        <ThemedText className="text-xs font-bold text-ledger-terracotta dark:text-ledger-terracotta-dark">
                          Delete
                        </ThemedText>
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
