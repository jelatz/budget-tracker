import React, {
  createContext,
  useCallback,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useFocusEffect } from 'expo-router';

import type { AppIconName } from '@/common/components/app-icon';

export interface HeaderActionConfig {
  icon: AppIconName;
  label: string;
  onPress: () => void;
}

interface StoredHeaderAction extends HeaderActionConfig {
  ownerId: string;
}

interface HeaderActionContextValue {
  action: StoredHeaderAction | null;
  setAction: (next: StoredHeaderAction) => void;
  clearAction: (ownerId: string) => void;
}

const HeaderActionContext = createContext<HeaderActionContextValue | null>(null);

export function HeaderActionProvider({ children }: { children: React.ReactNode }) {
  const [action, setActionState] = useState<StoredHeaderAction | null>(null);

  const setAction = useCallback((next: StoredHeaderAction) => {
    setActionState(next);
  }, []);

  const clearAction = useCallback((ownerId: string) => {
    setActionState((prev) => (prev?.ownerId === ownerId ? null : prev));
  }, []);

  const value = useMemo(
    () => ({ action, setAction, clearAction }),
    [action, setAction, clearAction],
  );

  return (
    <HeaderActionContext.Provider value={value}>
      {children}
    </HeaderActionContext.Provider>
  );
}

export function useHeaderAction(): HeaderActionConfig | null {
  return useContext(HeaderActionContext)?.action ?? null;
}

export function useRegisterHeaderAction(
  icon: AppIconName,
  label: string,
  onPress: (() => void) | null,
): void {
  const ctx = useContext(HeaderActionContext);
  const setAction = ctx?.setAction;
  const clearAction = ctx?.clearAction;
  const ownerId = useId();
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const enabled = Boolean(onPress);

  useFocusEffect(
    useCallback(() => {
      if (!setAction || !clearAction) {
        return;
      }
      if (!enabled) {
        clearAction(ownerId);
        return;
      }
      setAction({
        ownerId,
        icon,
        label,
        onPress: () => onPressRef.current?.(),
      });
      return () => {
        clearAction(ownerId);
      };
    }, [setAction, clearAction, ownerId, enabled, icon, label]),
  );
}
