using JrTv.Entities;
using Microsoft.Extensions.Configuration;
using Volo.Abp;
using Volo.Abp.Data;
using Volo.Abp.DependencyInjection;
using Volo.Abp.Domain.Repositories;
using Volo.Abp.Identity;
using Volo.Abp.PermissionManagement;

namespace JrTv;

public class JrtvRoleAndPermissionSeeder : IDataSeedContributor, ITransientDependency
{
    private readonly IdentityRoleManager _roleManager;
    private readonly IPermissionManager _permissionManager;
    private readonly IdentityUserManager _userManager;
    private readonly IRepository<UserStaffRole, Guid> _staffRoles;
    private readonly IConfiguration _configuration;

    public JrtvRoleAndPermissionSeeder(
        IdentityRoleManager roleManager,
        IPermissionManager permissionManager,
        IdentityUserManager userManager,
        IRepository<UserStaffRole, Guid> staffRoles,
        IConfiguration configuration)
    {
        _roleManager = roleManager;
        _permissionManager = permissionManager;
        _userManager = userManager;
        _staffRoles = staffRoles;
        _configuration = configuration;
    }

    public async Task SeedAsync(DataSeedContext context)
    {
        foreach (var roleName in JrtvRoles.All)
        {
            if (await _roleManager.FindByNameAsync(roleName) is not null) continue;
            var result = await _roleManager.CreateAsync(new IdentityRole(Guid.NewGuid(), roleName));
            if (!result.Succeeded)
                throw new AbpException($"Could not seed role '{roleName}': {string.Join("; ", result.Errors.Select(e => e.Description))}");
        }

        foreach (var (roleName, permissions) in JrtvPermissions.RolePermissions)
            foreach (var permission in permissions)
                await _permissionManager.SetForRoleAsync(roleName, permission, true);

        var adminEmail = _configuration["AdminUser:Email"]?.Trim().ToLowerInvariant();
        var adminPassword = _configuration["AdminUser:Password"];
        if (string.IsNullOrWhiteSpace(adminEmail) || string.IsNullOrWhiteSpace(adminPassword)) return;

        var user = await _userManager.FindByEmailAsync(adminEmail);
        if (user is null)
        {
            user = new IdentityUser(Guid.NewGuid(), adminEmail, adminEmail);
            user.SetEmailConfirmed(true);
            var created = await _userManager.CreateAsync(user, adminPassword);
            if (!created.Succeeded)
                throw new AbpException($"Could not seed admin user: {string.Join("; ", created.Errors.Select(e => e.Description))}");
        }
        if (!await _userManager.IsInRoleAsync(user, JrtvRoles.SuperAdmin))
        {
            var added = await _userManager.AddToRoleAsync(user, JrtvRoles.SuperAdmin);
            if (!added.Succeeded) throw new AbpException("Could not assign SuperAdmin role");
        }
        if (await _staffRoles.FirstOrDefaultAsync(x => x.UserId == user.Id && x.Role == JrtvRoles.SuperAdmin) is null)
        {
            await _staffRoles.InsertAsync(new UserStaffRole(Guid.NewGuid())
            {
                UserId = user.Id,
                Role = JrtvRoles.SuperAdmin,
                CreatedAt = DateTime.UtcNow,
            }, autoSave: true);
        }
    }
}
