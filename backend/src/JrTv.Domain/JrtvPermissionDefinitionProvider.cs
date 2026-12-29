using Volo.Abp.Authorization.Permissions;
using Volo.Abp.Localization;

namespace JrTv;

public class JrtvPermissionDefinitionProvider : PermissionDefinitionProvider
{
    public override void Define(IPermissionDefinitionContext context)
    {
        var group = context.AddGroup(JrtvPermissions.GroupName, new FixedLocalizableString("Jesus Reigns TV"));

        group.AddPermission(JrtvPermissions.Content.Manage, new FixedLocalizableString("Manage website content"));
        group.AddPermission(JrtvPermissions.Members.Manage, new FixedLocalizableString("Manage members and member data"));
        group.AddPermission(JrtvPermissions.Media.Manage, new FixedLocalizableString("Manage videos and video categories"));
        group.AddPermission(JrtvPermissions.Events.Manage, new FixedLocalizableString("Manage events and registrations"));
        group.AddPermission(JrtvPermissions.Prayer.Manage, new FixedLocalizableString("Manage prayer requests and testimonies"));
        group.AddPermission(JrtvPermissions.Prayer.ViewConfidential, new FixedLocalizableString("View confidential prayer requests"));
        group.AddPermission(JrtvPermissions.Finance.Manage, new FixedLocalizableString("Manage giving, partners and finance"));
        group.AddPermission(JrtvPermissions.PartnershipOffers.Manage, new FixedLocalizableString("Manage non-financial partnership offers"));
        group.AddPermission(JrtvPermissions.Roles.Manage, new FixedLocalizableString("Manage staff roles"));
    }
}
