export type AppRole =
  | 'super_admin'
  | 'ministry_admin'
  | 'media_manager'
  | 'events_manager'
  | 'prayer_team'
  | 'finance_manager';

export interface MeDto {
  id: string;
  email: string;
  displayName: string;
  roles: AppRole[];
}

export interface SiteContentDto {
  key: string;
  value: unknown;
  description?: string;
  isPlaceholder: boolean;
  updatedAt?: string;
}

export interface VideoCategoryDto {
  id: string;
  slug: string;
  name: string;
  description?: string;
  sortOrder: number;
  showOnHome: boolean;
  isActive: boolean;
}

export interface VideoDto {
  id: string;
  slug: string;
  title: string;
  summary?: string;
  description?: string;
  youtubeVideoId?: string;
  youtubeUrl?: string;
  thumbnailUrl?: string;
  categoryId?: string;
  categorySlug?: string;
  categoryName?: string;
  speaker?: string;
  durationSeconds?: number;
  recordedOn?: string;
  isPublished: boolean;
  publishedAt?: string;
  isFeatured: boolean;
  isPlaceholder: boolean;
  isFavourite: boolean;
  createdAt: string;
}

export interface ListResult<T> {
  items: T[];
  totalCount: number;
}

export interface EventDto {
  id: string;
  slug: string;
  title: string;
  summary?: string;
  description?: string;
  eventType: string;
  status: string;
  startsAt: string;
  endsAt?: string;
  timezone: string;
  isOnline: boolean;
  onlineUrl?: string;
  venueName?: string;
  address?: string;
  city?: string;
  country?: string;
  posterUrl?: string;
  registrationUrl?: string;
  registrationEnabled: boolean;
  capacity?: number;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  isFeatured: boolean;
  isPlaceholder: boolean;
}

export interface EventRegistrationDto {
  id: string;
  eventId: string;
  fullName: string;
  email: string;
  phone?: string;
  attendeesCount: number;
  status: string;
  createdAt: string;
  eventTitle?: string;
  eventSlug?: string;
  eventStartsAt?: string;
}

export interface EventCountsDto {
  registeredAttendees: number;
  waitlistedAttendees: number;
  capacity?: number;
}

export interface PrayerRequestDto {
  id: string;
  userId?: string;
  name?: string;
  email?: string;
  category: string;
  request: string;
  followUpPermitted: boolean;
  isConfidential: boolean;
  status: string;
  assignedTo?: string;
  createdAt: string;
}

export interface TestimonyDto {
  id: string;
  userId?: string;
  submitterName: string;
  email?: string;
  title?: string;
  body: string;
  imagePath?: string;
  videoUrl?: string;
  consentToPublish: boolean;
  nameDisplay: string;
  status: string;
  reviewNote?: string;
  isFeatured: boolean;
  createdAt: string;
}

export interface PublicTestimonyDto {
  id: string;
  displayName: string;
  title?: string;
  body: string;
  imagePath?: string;
  videoUrl?: string;
  isFeatured: boolean;
  publishedAt?: string;
}

export interface AnnouncementDto {
  id: string;
  title: string;
  body: string;
  audience: string;
  isPublished: boolean;
  isPinned: boolean;
  publishedAt?: string;
  createdAt: string;
}

export interface MemberResourceDto {
  id: string;
  title: string;
  description?: string;
  resourceType: string;
  url?: string;
  storagePath?: string;
  audience: string;
  isPublished: boolean;
  sortOrder: number;
}

export interface ContactSubmissionDto {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  subject?: string;
  message: string;
  status: string;
  staffNotes?: string;
  createdAt: string;
}

export interface PartnershipOfferDto {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  organisation?: string;
  offerType: string;
  message?: string;
  receiveUpdates: boolean;
  status: string;
  createdAt: string;
}

export interface MinistryUpdateDto {
  id: string;
  subject: string;
  body: string;
  audiences: string[];
  status: string;
  recipientCount: number;
  queuedCount: number;
  createdAt: string;
}

export interface PartnershipCategoryDto {
  id: string;
  slug: string;
  name: string;
  description?: string;
  sortOrder: number;
  isActive: boolean;
}

export interface ProjectDto {
  id: string;
  slug: string;
  name: string;
  summary?: string;
  description?: string;
  imageUrl?: string;
  goalAmountCents?: number;
  currency: string;
  isActive: boolean;
  isPlaceholder: boolean;
}

export interface GivingOptionDto {
  id: string;
  label: string;
  amountCents: number;
  currency: string;
  frequency?: string;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface CheckoutResponseDto {
  reference: string;
  redirect: { url: string; method: string; fields: Record<string, string> };
}

export interface PaymentStatusDto {
  status: string;
  amountCents: number;
  currency: string;
  frequency: string;
  receiptNumber?: string;
}

export interface DonationDto {
  id: string;
  receiptNumber?: string;
  userId?: string;
  donorName?: string;
  donorEmail?: string;
  partnershipCategoryId?: string;
  projectId?: string;
  amountCents: number;
  currency: string;
  frequency: string;
  status: string;
  provider: string;
  providerStatus?: string;
  paidAt?: string;
  refundedAmountCents?: number;
  createdAt: string;
}

export interface SubscriptionDto {
  id: string;
  userId?: string;
  donorName?: string;
  donorEmail?: string;
  amountCents: number;
  currency: string;
  frequency: string;
  status: string;
  nextBillingDate?: string;
  startedAt?: string;
  lastPaymentAt?: string;
  failureCount: number;
  cancelRequestedAt?: string;
  cancelledAt?: string;
  createdAt: string;
}

export interface RefundRequestDto {
  id: string;
  donationId: string;
  requestedBy?: string;
  reason: string;
  amountCents?: number;
  status: string;
  reviewNote?: string;
  processedAt?: string;
  createdAt: string;
}

export interface PaymentEventDto {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  donationId?: string;
  subscriptionId?: string;
  payload: string;
  signatureVerified: boolean;
  receivedAt: string;
  processedAt?: string;
  processingError?: string;
  handledAt?: string;
  handledNote?: string;
}

export interface MyGivingDto {
  donations: DonationDto[];
  subscriptions: SubscriptionDto[];
}

export interface AdminFinanceDto {
  donations: DonationDto[];
  subscriptions: SubscriptionDto[];
  paymentEvents: PaymentEventDto[];
  refundRequests: RefundRequestDto[];
}

export interface GivingSummaryDto {
  currency: string;
  monthlyRecurringCents: number;
  annualRecurringCents: number;
  activeSubscriptions: number;
  onceOffReceivedCents: number;
  recurringReceivedCents: number;
  totalReceivedCents: number;
  refundedCents: number;
  paidDonationCount: number;
}

export interface MemberDto {
  id: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  country?: string;
  phone?: string;
  deletionRequestedAt?: string;
  createdAt: string;
}

export interface StaffRoleAssignmentDto {
  id: string;
  userId: string;
  role: string;
  grantedBy?: string;
  createdAt: string;
}

export interface StaffInvitationDto {
  id: string;
  email: string;
  role?: string;
  lastSentAt?: string;
  sendCount: number;
  acceptedAt?: string;
}

export interface AdminOverviewDto {
  totalMembers?: number;
  newMembers?: number;
  membersPendingDeletion?: number;
  upcomingEvents?: number;
  newEventRegistrations?: number;
  newPrayerRequests?: number;
  pendingTestimonies?: number;
  newContactSubmissions?: number;
  newsletterSubscribers?: number;
  publishedVideos?: number;
}

