namespace JrTv;

public enum AppRole
{
    SuperAdmin,
    MinistryAdmin,
    MediaManager,
    EventsManager,
    PrayerTeam,
    FinanceManager,
}

public enum ContentAudience { Public, Members, Partners }

public enum EventType { Conference, Revival, Service, Outreach, PrayerMeeting, SpecialEvent }
public enum EventStatus { Draft, Published, Postponed, Cancelled, Completed }
public enum RegistrationStatus { Registered, Waitlisted, Cancelled, Attended }

public enum PrayerCategory { Salvation, Healing, Family, Finances, Employment, Guidance, Deliverance, Thanksgiving, Other }
public enum PrayerStatus { Pending, Praying, FollowedUp, Closed }

public enum TestimonyStatus { Pending, Approved, Rejected, Archived }
public enum NameDisplayPreference { FullName, FirstNameOnly, Anonymous }

public enum NewsletterStatus { Pending, Subscribed, Unsubscribed }
public enum ContactStatus { New, InProgress, Resolved, Spam }

public enum PartnerStatus { Active, Paused, Inactive }
public enum DonorDisplayPreference { PublicName, Anonymous }
public enum DonationFrequency { Once, Monthly, Annual }
public enum DonationStatus { Pending, Paid, Failed, Cancelled, Refunded }
public enum SubscriptionStatus { Pending, Active, Paused, PastDue, Cancelled }
public enum PaymentProvider { Payfast, Yoco, PeachPayments, Paypal, Eft, Manual }
public enum RefundStatus { Requested, Approved, Rejected, Processed }

public enum PartnershipOfferType { Volunteering, ProfessionalServices, Equipment, Sponsorship, Other }
public enum OfferStatus { New, Contacted, Accepted, Declined, Closed }

public enum ResourceType { Document, Video, Audio, Link }
public enum EmailStatus { Pending, Sending, Sent, Failed, Cancelled }

public enum ActivityDomain { Content, Members, Media, Events, Prayer, Testimonies, Newsletter, Contact, Finance, Roles }
