import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { communityApi } from '../api/endpoints';

export const communityKeys = {
  events: (includeDrafts: boolean) => ['events', includeDrafts] as const,
  event: (slug: string) => ['event', slug] as const,
  counts: (id: string) => ['event-counts', id] as const,
  publicTestimonies: ['public-testimonies'] as const,
  myPrayer: ['my-prayer'] as const,
  myTestimonies: ['my-testimonies'] as const,
  myRegistrations: ['my-registrations'] as const,
  adminPrayer: (status?: string) => ['admin-prayer', status ?? ''] as const,
  adminTestimonies: (status?: string) => ['admin-testimonies', status ?? ''] as const,
};

export function useEvents(includeDrafts = false) {
  return useQuery({ queryKey: communityKeys.events(includeDrafts), queryFn: () => communityApi.events(includeDrafts) });
}

export function useEvent(slug: string) {
  return useQuery({ queryKey: communityKeys.event(slug), queryFn: () => communityApi.event(slug) });
}

export function useEventCounts(id: string | undefined) {
  return useQuery({ queryKey: communityKeys.counts(id ?? ''), queryFn: () => communityApi.eventCounts(id ?? ''), enabled: !!id });
}

export function useRegisterForEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => communityApi.register(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['event-counts'] });
      qc.invalidateQueries({ queryKey: ['my-registrations'] });
    },
  });
}

export function useMyRegistrations() {
  return useQuery({ queryKey: communityKeys.myRegistrations, queryFn: communityApi.myRegistrations });
}

export function useCancelMyRegistration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.cancelMyRegistration(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.myRegistrations }),
  });
}

export function useEventRegistrations(eventId: string | null) {
  return useQuery({ queryKey: ['event-registrations', eventId ?? ''], queryFn: () => communityApi.eventRegistrations(eventId ?? ''), enabled: !!eventId });
}

export function useCancelRegistration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.cancelRegistration(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['event-registrations'] }),
  });
}

export function useSaveEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => communityApi.saveEvent(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['events'] }),
  });
}

export function useDeleteEvent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.deleteEvent(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['events'] }),
  });
}

export function useSubmitPrayer() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => communityApi.submitPrayer(body) });
}

export function useMyPrayer() {
  return useQuery({ queryKey: communityKeys.myPrayer, queryFn: communityApi.myPrayer });
}

export function useWithdrawPrayer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.withdrawPrayer(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.myPrayer }),
  });
}

export function useAdminPrayer(status?: string) {
  return useQuery({ queryKey: communityKeys.adminPrayer(status), queryFn: () => communityApi.adminPrayer(status) });
}

export function useUpdatePrayer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => communityApi.updatePrayer(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-prayer'] }),
  });
}

export function usePublicTestimonies() {
  return useQuery({ queryKey: communityKeys.publicTestimonies, queryFn: communityApi.publicTestimonies });
}

export function useSubmitTestimony() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => communityApi.submitTestimony(body) });
}

export function useMyTestimonies() {
  return useQuery({ queryKey: communityKeys.myTestimonies, queryFn: communityApi.myTestimonies });
}

export function useWithdrawTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.withdrawTestimony(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: communityKeys.myTestimonies }),
  });
}

export function useAdminTestimonies(status?: string) {
  return useQuery({ queryKey: communityKeys.adminTestimonies(status), queryFn: () => communityApi.adminTestimonies(status) });
}

export function useModerateTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => communityApi.moderateTestimony(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-testimonies'] });
      qc.invalidateQueries({ queryKey: ['public-testimonies'] });
    },
  });
}

export function useDeleteTestimony() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => communityApi.deleteTestimony(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-testimonies'] }),
  });
}
