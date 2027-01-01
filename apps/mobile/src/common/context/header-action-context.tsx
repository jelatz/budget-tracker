import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { AppIconName } from '@/common/components/app-icon';

export interface HeaderActionConfig {
  icon: AppIconName;
  label: string;
  onPress: () => void;
}

interface HeaderActionContextValue {
  action: HeaderActionConfig | null;
  setAction: (next: HeaderActionConfig | null) => void;
}

const HeaderActionContext = createContext<HeaderActionContextValue | null>(null);

export function HeaderActionProvider({ children }: { children: React.ReactNode }) {
  const [action, setAction] = useState<HeaderActionConfig | null>(null);
  const value = useMemo(() => ({ action, setAction }), [action]);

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
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const enabled = Boolean(onPress);

  useEffect(() => {
    if (!setAction) {
      return;
    }
    if (!enabled) {
      setAction(null);
      return;
    }
    setAction({
      icon,
      label,
      onPress: () => onPressRef.current?.(),
    });
    return () => {
      setAction(null);
    };
  }, [setAction, enabled, icon, label]);
}
