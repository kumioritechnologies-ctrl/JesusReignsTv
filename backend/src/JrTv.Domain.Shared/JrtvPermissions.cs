namespace JrTv;

public static class JrtvRoles
{
    public const string SuperAdmin = "SuperAdmin";
    public const string MinistryAdmin = "MinistryAdmin";
    public const string MediaManager = "MediaManager";
    public const string EventsManager = "EventsManager";
    public const string PrayerTeam = "PrayerTeam";
    public const string FinanceManager = "FinanceManager";

    public static readonly string[] All =
    [
        SuperAdmin,
        MinistryAdmin,
        MediaManager,
        EventsManager,
        PrayerTeam,
        FinanceManager,
    ];

    public static string FromAppRole(AppRole role) => role switch
    {
        AppRole.SuperAdmin => SuperAdmin,
        AppRole.MinistryAdmin => MinistryAdmin,
        AppRole.MediaManager => MediaManager,
        AppRole.EventsManager => EventsManager,
        AppRole.PrayerTeam => PrayerTeam,
        AppRole.FinanceManager => FinanceManager,
        _ => throw new ArgumentOutOfRangeException(nameof(role), role, null),
    };
}

public static class JrtvPermissions
{
    public const string GroupName = "Jrtv";

    public static class Content
    {
        public const string Manage = GroupName + ".Content.Manage";
    }

    public static class Members
    {
        public const string Manage = GroupName + ".Members.Manage";
    }

    public static class Media
    {
        public const string Manage = GroupName + ".Media.Manage";
    }

    public static class Events
    {
        public const string Manage = GroupName + ".Events.Manage";
    }

    public static class Prayer
    {
        public const string Manage = GroupName + ".Prayer.Manage";
        public const string ViewConfidential = GroupName + ".Prayer.ViewConfidential";
    }

    public static class Finance
    {
        public const string Manage = GroupName + ".Finance.Manage";
    }

    public static class PartnershipOffers
    {
        public const string Manage = GroupName + ".PartnershipOffers.Manage";
    }

    public static class Roles
    {
        public const string Manage = GroupName + ".Roles.Manage";
    }

    public static readonly string[] All =
    [
        Content.Manage,
        Members.Manage,
        Media.Manage,
        Events.Manage,
        Prayer.Manage,
        Prayer.ViewConfidential,
        Finance.Manage,
        PartnershipOffers.Manage,
        Roles.Manage,
    ];

    public static readonly IReadOnlyDictionary<string, string[]> RolePermissions = new Dictionary<string, string[]>
    {
        [JrtvRoles.SuperAdmin] = All,
        [JrtvRoles.MinistryAdmin] =
        [
            Content.Manage,
            Members.Manage,
            Media.Manage,
            Events.Manage,
            Prayer.Manage,
            Prayer.ViewConfidential,
            PartnershipOffers.Manage,
        ],
        [JrtvRoles.MediaManager] = [Media.Manage],
        [JrtvRoles.EventsManager] = [Events.Manage],
        [JrtvRoles.PrayerTeam] = [Prayer.Manage],
        [JrtvRoles.FinanceManager] = [Finance.Manage, PartnershipOffers.Manage],
    };
}
