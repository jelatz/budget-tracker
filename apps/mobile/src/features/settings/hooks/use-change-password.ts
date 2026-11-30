import { useMutation } from '@tanstack/react-query';

import { changePasswordApi } from '@/features/auth/api';

export function useChangePassword() {
  return useMutation({
    mutationFn: changePasswordApi,
  });
}
