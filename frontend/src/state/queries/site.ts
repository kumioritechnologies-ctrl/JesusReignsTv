import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { siteApi } from '../api/endpoints';

export const siteKeys = {
  content: ['site-content'] as const,
  announcements: ['announcements'] as const,
  resources: ['resources'] as const,
  contacts: ['contacts'] as const,
  offers: ['offers'] as const,
  subscribers: ['subscribers'] as const,
  updates: ['updates'] as const,
};

export function useSiteContent() {
  return useQuery({ queryKey: siteKeys.content, queryFn: siteApi.content, staleTime: 60_000 });
}

export function useSiteContentMap() {
  return useQuery({
    queryKey: siteKeys.content,
    queryFn: siteApi.content,
    select: (items) => Object.fromEntries(items.map((i) => [i.key, i.value])) as Record<string, unknown>,
    staleTime: 60_000,
  });
}

export function useAnnouncements() {
  return useQuery({ queryKey: siteKeys.announcements, queryFn: siteApi.announcements });
}

export function useResources() {
  return useQuery({ queryKey: siteKeys.resources, queryFn: siteApi.resources });
}

export function useSaveContent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => siteApi.saveContent(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.content }),
  });
}

export function useSaveAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => siteApi.saveAnnouncement(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.announcements }),
  });
}

export function useDeleteAnnouncement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => siteApi.deleteAnnouncement(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.announcements }),
  });
}

export function useSaveResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => siteApi.saveResource(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.resources }),
  });
}

export function useDeleteResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => siteApi.deleteResource(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.resources }),
  });
}

export function useSubscribeNewsletter() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => siteApi.subscribe(body) });
}

export function useNewsletterConfirm(token: string | null) {
  return useQuery({
    queryKey: ['newsletter-confirm', token],
    queryFn: () => siteApi.confirmNewsletter(token ?? ''),
    enabled: !!token,
    retry: false,
  });
}

export function useUnsubscribeNewsletter() {
  return useMutation({ mutationFn: (token: string) => siteApi.unsubscribeNewsletter(token) });
}

export function useUnsubscribeList() {
  return useMutation({ mutationFn: ({ token, list }: { token: string; list?: string }) => siteApi.unsubscribeList(token, list) });
}

export function useSubmitContact() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => siteApi.contact(body) });
}

export function useSubmitOffer() {
  return useMutation({ mutationFn: (body: Record<string, unknown>) => siteApi.offers(body) });
}

export function useContacts() {
  return useQuery({ queryKey: siteKeys.contacts, queryFn: siteApi.contacts });
}

export function useUpdateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => siteApi.updateContact(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.contacts }),
  });
}

export function useAdminOffers() {
  return useQuery({ queryKey: siteKeys.offers, queryFn: siteApi.adminOffers });
}

export function useUpdateOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => siteApi.updateOffer(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.offers }),
  });
}

export function useSubscribers() {
  return useQuery({ queryKey: siteKeys.subscribers, queryFn: siteApi.subscribers });
}

export function useDeleteSubscriber() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => siteApi.deleteSubscriber(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.subscribers }),
  });
}

export function useUpdates() {
  return useQuery({ queryKey: siteKeys.updates, queryFn: siteApi.updates });
}

export function useSendUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => siteApi.sendUpdate(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: siteKeys.updates }),
  });
}
