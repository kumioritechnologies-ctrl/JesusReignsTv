import { apiRequest, toQuery } from './client';
import type {
  AdminFinanceDto, AdminOverviewDto, AnnouncementDto, CheckoutResponseDto, ContactSubmissionDto, DonationDto,
  EventCountsDto, EventDto, EventRegistrationDto, GivingOptionDto, GivingSummaryDto, ListResult, MeDto,
  MemberDto, MemberResourceDto, MinistryUpdateDto, MyGivingDto, PartnershipCategoryDto, PartnershipOfferDto,
  PaymentEventDto, PaymentStatusDto, PrayerRequestDto, ProjectDto, PublicTestimonyDto, RefundRequestDto, SiteContentDto,
  StaffInvitationDto, StaffRoleAssignmentDto, TestimonyDto, VideoCategoryDto, VideoDto,
} from './types';

export const authApi = {
  register: (body: Record<string, unknown>) => apiRequest<MeDto>('/api/people/register', { method: 'POST', body }),
  me: () => apiRequest<MeDto>('/api/people/me'),
  profile: () => apiRequest<Record<string, unknown>>('/api/people/profile'),
  updateProfile: (body: Record<string, unknown>) => apiRequest<Record<string, unknown>>('/api/people/profile', { method: 'PUT', body }),
  requestDeletion: (reason?: string) => apiRequest<string>('/api/people/profile/request-deletion', { method: 'POST', body: { reason } }),
  cancelDeletion: () => apiRequest<void>('/api/people/profile/cancel-deletion', { method: 'POST' }),
  captchaPass: (body: Record<string, unknown>) => apiRequest<{ id: string; expiresAt: string }>('/api/people/captcha/pass', { method: 'POST', body }),
  forgotPassword: (email: string) => apiRequest<void>('/api/people/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (body: Record<string, unknown>) => apiRequest<void>('/api/people/reset-password', { method: 'POST', body }),
};

export const siteApi = {
  content: () => apiRequest<SiteContentDto[]>('/api/site-content'),
  contentByKey: (key: string) => apiRequest<SiteContentDto>(`/api/site-content/${encodeURIComponent(key)}`),
  saveContent: (body: Record<string, unknown>) => apiRequest<SiteContentDto>('/api/site-content', { method: 'PUT', body }),
  announcements: () => apiRequest<AnnouncementDto[]>('/api/content/announcements'),
  saveAnnouncement: (body: Record<string, unknown>) => apiRequest<AnnouncementDto>('/api/content/announcements', { method: 'POST', body }),
  deleteAnnouncement: (id: string) => apiRequest<void>(`/api/content/announcements/${id}`, { method: 'DELETE' }),
  resources: () => apiRequest<MemberResourceDto[]>('/api/content/resources'),
  saveResource: (body: Record<string, unknown>) => apiRequest<MemberResourceDto>('/api/content/resources', { method: 'POST', body }),
  deleteResource: (id: string) => apiRequest<void>(`/api/content/resources/${id}`, { method: 'DELETE' }),
  subscribe: (body: Record<string, unknown>) => apiRequest<void>('/api/content/newsletter/subscribe', { method: 'POST', body }),
  confirmNewsletter: (token: string) => apiRequest<string>(`/api/content/newsletter/confirm${toQuery({ token })}`),
  unsubscribeNewsletter: (token: string) => apiRequest<boolean>(`/api/content/newsletter/unsubscribe${toQuery({ token })}`, { method: 'POST' }),
  unsubscribeList: (token: string, list?: string) => apiRequest<boolean>(`/api/content/newsletter/unsubscribe-list${toQuery({ token, list })}`, { method: 'POST' }),
  subscribers: () => apiRequest<Array<Record<string, unknown>>>('/api/content/newsletter/subscribers'),
  deleteSubscriber: (id: string) => apiRequest<void>(`/api/content/newsletter/subscribers/${id}`, { method: 'DELETE' }),
  contact: (body: Record<string, unknown>) => apiRequest<void>('/api/content/contact', { method: 'POST', body }),
  contacts: () => apiRequest<ContactSubmissionDto[]>('/api/content/admin/contact'),
  updateContact: (id: string, body: Record<string, unknown>) => apiRequest<ContactSubmissionDto>(`/api/content/admin/contact/${id}`, { method: 'PUT', body }),
  offers: (body: Record<string, unknown>) => apiRequest<void>('/api/content/offers', { method: 'POST', body }),
  adminOffers: () => apiRequest<PartnershipOfferDto[]>('/api/content/admin/offers'),
  updateOffer: (id: string, body: Record<string, unknown>) => apiRequest<PartnershipOfferDto>(`/api/content/admin/offers/${id}`, { method: 'PUT', body }),
  sendUpdate: (body: Record<string, unknown>) => apiRequest<MinistryUpdateDto>('/api/content/updates', { method: 'POST', body }),
  updates: () => apiRequest<MinistryUpdateDto[]>('/api/content/updates'),
};

export const mediaApi = {
  categories: (includeInactive = false) => apiRequest<VideoCategoryDto[]>(`/api/media/categories${toQuery({ includeInactive })}`),
  saveCategory: (body: Record<string, unknown>) => apiRequest<VideoCategoryDto>('/api/media/categories', { method: 'POST', body }),
  deleteCategory: (id: string) => apiRequest<void>(`/api/media/categories/${id}`, { method: 'DELETE' }),
  videos: (params: { q?: string; categorySlug?: string; resultLimit?: number; resultOffset?: number; includeUnpublished?: boolean }) =>
    apiRequest<ListResult<VideoDto>>(`/api/media/videos${toQuery(params)}`),
  video: (slug: string) => apiRequest<VideoDto>(`/api/media/videos/${encodeURIComponent(slug)}`),
  related: (id: string, limit = 6) => apiRequest<VideoDto[]>(`/api/media/videos/${id}/related${toQuery({ limit })}`),
  saveVideo: (body: Record<string, unknown>) => apiRequest<VideoDto>('/api/media/videos', { method: 'POST', body }),
  deleteVideo: (id: string) => apiRequest<void>(`/api/media/videos/${id}`, { method: 'DELETE' }),
  favourites: () => apiRequest<VideoDto[]>('/api/media/favourites'),
  toggleFavourite: (videoId: string) => apiRequest<boolean>(`/api/media/favourites/${videoId}`, { method: 'POST' }),
};

export const communityApi = {
  events: (includeDrafts = false) => apiRequest<EventDto[]>(`/api/community/events${toQuery({ includeDrafts })}`),
  event: (slug: string) => apiRequest<EventDto>(`/api/community/events/${encodeURIComponent(slug)}`),
  saveEvent: (body: Record<string, unknown>) => apiRequest<EventDto>('/api/community/events', { method: 'POST', body }),
  deleteEvent: (id: string) => apiRequest<void>(`/api/community/events/${id}`, { method: 'DELETE' }),
  eventCounts: (id: string) => apiRequest<EventCountsDto>(`/api/community/events/${id}/counts`),
  register: (body: Record<string, unknown>) => apiRequest<EventRegistrationDto | null>('/api/community/events/register', { method: 'POST', body }),
  eventRegistrations: (eventId: string) => apiRequest<EventRegistrationDto[]>(`/api/community/events/${eventId}/registrations`),
  cancelRegistration: (id: string) => apiRequest<void>(`/api/community/registrations/${id}/cancel`, { method: 'POST' }),
  myRegistrations: () => apiRequest<EventRegistrationDto[]>('/api/community/my-registrations'),
  cancelMyRegistration: (id: string) => apiRequest<void>(`/api/community/my-registrations/${id}/cancel`, { method: 'POST' }),
  submitPrayer: (body: Record<string, unknown>) => apiRequest<boolean>('/api/community/prayer', { method: 'POST', body }),
  myPrayer: () => apiRequest<PrayerRequestDto[]>('/api/community/prayer/mine'),
  withdrawPrayer: (id: string) => apiRequest<void>(`/api/community/prayer/mine/${id}`, { method: 'DELETE' }),
  adminPrayer: (status?: string) => apiRequest<PrayerRequestDto[]>(`/api/community/admin/prayer${toQuery({ status })}`),
  updatePrayer: (id: string, body: Record<string, unknown>) => apiRequest<PrayerRequestDto>(`/api/community/admin/prayer/${id}`, { method: 'PUT', body }),
  prayerNotes: (id: string) => apiRequest<Array<Record<string, unknown>>>(`/api/community/admin/prayer/${id}/notes`),
  addPrayerNote: (id: string, body: Record<string, unknown>) => apiRequest<Record<string, unknown>>(`/api/community/admin/prayer/${id}/notes`, { method: 'POST', body }),
  publicTestimonies: () => apiRequest<PublicTestimonyDto[]>('/api/community/testimonies'),
  submitTestimony: (body: Record<string, unknown>) => apiRequest<boolean>('/api/community/testimonies', { method: 'POST', body }),
  myTestimonies: () => apiRequest<TestimonyDto[]>('/api/community/testimonies/mine'),
  withdrawTestimony: (id: string) => apiRequest<void>(`/api/community/testimonies/mine/${id}`, { method: 'DELETE' }),
  adminTestimonies: (status?: string) => apiRequest<TestimonyDto[]>(`/api/community/admin/testimonies${toQuery({ status })}`),
  moderateTestimony: (id: string, body: Record<string, unknown>) => apiRequest<TestimonyDto>(`/api/community/admin/testimonies/${id}`, { method: 'PUT', body }),
  deleteTestimony: (id: string) => apiRequest<void>(`/api/community/admin/testimonies/${id}`, { method: 'DELETE' }),
};

export const givingApi = {
  categories: (includeInactive = false) => apiRequest<PartnershipCategoryDto[]>(`/api/giving/categories${toQuery({ includeInactive })}`),
  projects: (includeInactive = false) => apiRequest<ProjectDto[]>(`/api/giving/projects${toQuery({ includeInactive })}`),
  options: (includeInactive = false) => apiRequest<GivingOptionDto[]>(`/api/giving/options${toQuery({ includeInactive })}`),
  checkout: (body: Record<string, unknown>) => apiRequest<CheckoutResponseDto>('/api/giving/checkout', { method: 'POST', body }),
  status: (reference: string) => apiRequest<PaymentStatusDto>(`/api/giving/status/${reference}`),
  myGiving: () => apiRequest<MyGivingDto>('/api/giving/my'),
  cancelSubscription: (id: string, reason?: string) => apiRequest<void>(`/api/giving/subscriptions/${id}/cancel`, { method: 'POST', body: { reason } }),
  cancelGuest: (token: string, reason?: string) => apiRequest<void>('/api/giving/guest/cancel', { method: 'POST', body: { token, reason } }),
  requestRefund: (body: Record<string, unknown>) => apiRequest<RefundRequestDto>('/api/giving/refunds', { method: 'POST', body }),
  adminFinance: (search?: string) => apiRequest<AdminFinanceDto>(`/api/giving/admin/finance${toQuery({ search })}`),
  recordDonation: (body: Record<string, unknown>) => apiRequest<DonationDto>('/api/giving/admin/donations', { method: 'POST', body }),
  reviewRefund: (id: string, body: Record<string, unknown>) => apiRequest<RefundRequestDto>(`/api/giving/admin/refunds/${id}/review`, { method: 'PUT', body }),
  processRefund: (id: string) => apiRequest<RefundRequestDto>(`/api/giving/admin/refunds/${id}/process`, { method: 'POST' }),
  markEventHandled: (id: string, note?: string) => apiRequest<PaymentEventDto>(`/api/giving/admin/payment-events/${id}/handled`, { method: 'PUT', body: { note } }),
  summary: () => apiRequest<GivingSummaryDto>('/api/giving/admin/summary'),
  saveCategory: (body: Record<string, unknown>) => apiRequest<PartnershipCategoryDto>('/api/giving/admin/categories', { method: 'POST', body }),
  saveProject: (body: Record<string, unknown>) => apiRequest<ProjectDto>('/api/giving/admin/projects', { method: 'POST', body }),
  saveOption: (body: Record<string, unknown>) => apiRequest<GivingOptionDto>('/api/giving/admin/options', { method: 'POST', body }),
};

export const peopleApi = {
  members: () => apiRequest<MemberDto[]>('/api/people/members'),
  updateMember: (id: string, body: Record<string, unknown>) => apiRequest<MemberDto>(`/api/people/members/${id}`, { method: 'PUT', body }),
  deleteMember: (id: string) => apiRequest<void>(`/api/people/members/${id}`, { method: 'DELETE' }),
  overview: () => apiRequest<AdminOverviewDto>('/api/people/overview'),
  rolesForUser: (userId: string) => apiRequest<StaffRoleAssignmentDto[]>(`/api/people/roles${toQuery({ userId })}`),
  grantRole: (body: Record<string, unknown>) => apiRequest<StaffRoleAssignmentDto>('/api/people/roles', { method: 'POST', body }),
  revokeRole: (id: string) => apiRequest<void>(`/api/people/roles/${id}`, { method: 'DELETE' }),
  invitations: () => apiRequest<StaffInvitationDto[]>('/api/people/invitations'),
  invite: (body: Record<string, unknown>) => apiRequest<StaffInvitationDto>('/api/people/invitations', { method: 'POST', body }),
  acceptInvitation: (body: Record<string, unknown>) => apiRequest<void>('/api/people/invitations/accept', { method: 'POST', body }),
};

export const storageApi = {
  upload: (bucket: string, file: File, folder?: string) => {
    const form = new FormData();
    form.append('file', file);
    return apiRequest<{ path: string }>(`/api/storage/${bucket}${toQuery({ folder })}`, { method: 'POST', formData: form });
  },
};

