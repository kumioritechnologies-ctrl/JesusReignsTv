import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { givingApi } from '../api/endpoints';

export const givingKeys = {
  categories: (includeInactive: boolean) => ['giving-categories', includeInactive] as const,
  projects: (includeInactive: boolean) => ['giving-projects', includeInactive] as const,
  options: (includeInactive: boolean) => ['giving-options', includeInactive] as const,
  myGiving: ['my-giving'] as const,
  adminFinance: (search?: string) => ['admin-finance', search ?? ''] as const,
  summary: ['giving-summary'] as const,
};

export function useGivingCategories(includeInactive = false) {
  return useQuery({ queryKey: givingKeys.categories(includeInactive), queryFn: () => givingApi.categories(includeInactive) });
}

export function useGivingProjects(includeInactive = false) {
  return useQuery({ queryKey: givingKeys.projects(includeInactive), queryFn: () => givingApi.projects(includeInactive) });
}

export function useGivingOptions(includeInactive = false) {
  return useQuery({ queryKey: givingKeys.options(includeInactive), queryFn: () => givingApi.options(includeInactive) });
}

export function useCheckout() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => givingApi.checkout(body) });
}

export function usePaymentStatus(reference: string | null) {
  return useQuery({
    queryKey: ['payment-status', reference],
    queryFn: () => givingApi.status(reference ?? ''),
    enabled: !!reference,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'pending' ? 3000 : false;
    },
  });
}

export function useMyGiving() {
  return useQuery({ queryKey: givingKeys.myGiving, queryFn: givingApi.myGiving });
}

export function useCancelSubscription() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => givingApi.cancelSubscription(id, reason),
    onSuccess: () => qc.invalidateQueries({ queryKey: givingKeys.myGiving }),
  });
}

export function useCancelGuest() {
  return useMutation({ mutationFn: ({ token, reason }: { token: string; reason?: string }) => givingApi.cancelGuest(token, reason) });
}

export function useRequestRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => givingApi.requestRefund(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: givingKeys.myGiving }),
  });
}

export function useAdminFinance(search?: string) {
  return useQuery({ queryKey: givingKeys.adminFinance(search), queryFn: () => givingApi.adminFinance(search) });
}

export function useRecordDonation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => givingApi.recordDonation(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-finance'] }),
  });
}

export function useReviewRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => givingApi.reviewRefund(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-finance'] }),
  });
}

export function useProcessRefund() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => givingApi.processRefund(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-finance'] }),
  });
}

export function useMarkEventHandled() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note?: string }) => givingApi.markEventHandled(id, note),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-finance'] }),
  });
}

export function useFinanceSummary() {
  return useQuery({ queryKey: givingKeys.summary, queryFn: givingApi.summary });
}

export function useSaveGivingCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => givingApi.saveCategory(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['giving-categories'] }),
  });
}

export function useSaveProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => givingApi.saveProject(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['giving-projects'] }),
  });
}

export function useSaveGivingOption() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => givingApi.saveOption(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['giving-options'] }),
  });
}
