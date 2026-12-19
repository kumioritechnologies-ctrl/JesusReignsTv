import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import type { Database } from '@/integrations/supabase/types';
import { inProgress, normaliseAudiences, type DeliveryCounts, type UpdateAudience } from './updates';

/**
 * Data access for the ministry updates screen. Recipients are resolved, de-duplicated
 * and queued by the database (send_ministry_update and the email worker): the browser
 * never sees an address list and never loops over recipients.
 */

export type MinistryUpdateRow = Database['public']['Tables']['ministry_updates']['Row'];

export interface UpdateHistoryRow extends MinistryUpdateRow {
  sender: string;
  delivery?: DeliveryCounts;
}

const HISTORY_LIMIT = 25;

/** How many people the chosen audiences reach right now (preferences honoured, duplicates removed). */
export function useRecipientCount(audiences: readonly UpdateAudience[]) {
  const list = normaliseAudiences(audiences);
  return useQuery({
    queryKey: ['admin', 'updates', 'count', list],
    enabled: list.length > 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('count_ministry_update_recipients', { audiences: list });
      if (error) throw error;
      return data ?? 0;
    },
  });
}

export interface SendInput {
  /** Made once per review, so a retry or double click can never send twice. */
  updateId: string;
  subject: string;
  body: string;
  audiences: UpdateAudience[];
  /** The number the sender was shown and confirmed; the server refuses if it no longer matches. */
  expectedRecipients: number;
}

export function useSendUpdate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SendInput) => {
      const { data, error } = await supabase.rpc('send_ministry_update', {
        update_id: input.updateId,
        subject: input.subject,
        body: input.body,
        audiences: normaliseAudiences(input.audiences),
        expected_recipients: input.expectedRecipients,
      });
      if (error) throw error;
      return data as unknown as MinistryUpdateRow;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'updates'] });
    },
  });
}

/** The most recent updates with who sent them and how delivery is going. */
export function useUpdateHistory() {
  return useQuery({
    queryKey: ['admin', 'updates', 'history'],
    refetchInterval: (query) => ((query.state.data ?? []).some((u) => inProgress(u.status, u.delivery)) ? 10_000 : false),
    queryFn: async (): Promise<UpdateHistoryRow[]> => {
      const res = await supabase.from('ministry_updates').select('*').order('created_at', { ascending: false }).limit(HISTORY_LIMIT);
      if (res.error) throw res.error;
      const rows = res.data ?? [];
      if (rows.length === 0) return [];

      const senderIds = [...new Set(rows.map((r) => r.created_by).filter((id): id is string => !!id))];
      const [profiles, delivery] = await Promise.all([
        senderIds.length
          ? supabase.from('profiles').select('id, first_name, last_name').in('id', senderIds)
          : Promise.resolve({ data: [], error: null }),
        supabase.rpc('get_ministry_update_delivery', { update_ids: rows.map((r) => r.id) }),
      ]);
      // Names and progress are extras: the history still shows if either cannot be read.
      const names = new Map((profiles.data ?? []).map((p) => [p.id, [p.first_name, p.last_name].filter(Boolean).join(' ').trim()]));
      const counts = new Map((delivery.data ?? []).map((d) => [d.update_id, d]));

      return rows.map((r) => {
        const d = counts.get(r.id);
        return {
          ...r,
          sender: (r.created_by && names.get(r.created_by)) || (r.created_by ? 'A staff member' : 'A former staff member'),
          delivery: d ? { waiting: Number(d.waiting), sent: Number(d.sent), failed: Number(d.failed), not_sent: Number(d.not_sent) } : undefined,
        };
      });
    },
  });
}
