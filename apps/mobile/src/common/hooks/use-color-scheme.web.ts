import { useOptionalResolvedColorScheme } from '@/common/context/theme-context';

export function useColorScheme() {
  return useOptionalResolvedColorScheme();
}

