import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { peopleApi } from '../api/endpoints';

export function useAdminOverview() {
  return useQuery({ queryKey: ['admin-overview'], queryFn: peopleApi.overview });
}

export function useMembers() {
  return useQuery({ queryKey: ['members'], queryFn: peopleApi.members });
}

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => peopleApi.updateMember(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useDeleteMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => peopleApi.deleteMember(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useRolesForUser(userId: string | null) {
  return useQuery({ queryKey: ['staff-roles', userId ?? ''], queryFn: () => peopleApi.rolesForUser(userId ?? ''), enabled: !!userId });
}

export function useGrantRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => peopleApi.grantRole(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['staff-roles'] }),
  });
}

export function useRevokeRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => peopleApi.revokeRole(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['staff-roles'] }),
  });
}

export function useInvitations() {
  return useQuery({ queryKey: ['invitations'], queryFn: peopleApi.invitations });
}

export function useInviteStaff() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => peopleApi.invite(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['invitations'] }),
  });
}
