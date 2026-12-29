using JrTv.Entities;
using Microsoft.AspNetCore.Authorization;
using Volo.Abp;
using Volo.Abp.Application.Services;
using Volo.Abp.Domain.Repositories;
using Volo.Abp.Identity;

namespace JrTv.Roles;

[Authorize(JrtvPermissions.Roles.Manage)]
public class StaffRoleAppService : ApplicationService, IStaffRoleAppService
{
    private readonly IRepository<UserStaffRole, Guid> _staffRoles;
    private readonly IdentityRoleManager _roleManager;
    private readonly IdentityUserManager _userManager;

    public StaffRoleAppService(
        IRepository<UserStaffRole, Guid> staffRoles,
        IdentityRoleManager roleManager,
        IdentityUserManager userManager)
    {
        _staffRoles = staffRoles;
        _roleManager = roleManager;
        _userManager = userManager;
    }

    public async Task<List<StaffRoleAssignmentDto>> GetForUserAsync(Guid userId)
    {
        var roles = await _staffRoles.GetListAsync(x => x.UserId == userId);
        return roles.Select(Map).ToList();
    }

    public async Task<StaffRoleAssignmentDto> GrantAsync(GrantStaffRoleDto input)
    {
        if (!JrtvRoles.All.Contains(input.Role))
        {
            throw new BusinessException("Jrtv:InvalidStaffRole")
                .WithData("Role", input.Role);
        }

        if (CurrentUser.Id == input.UserId)
        {
            throw new BusinessException("Jrtv:CannotGrantOwnRole");
        }

        if (await _roleManager.FindByNameAsync(input.Role) is null)
        {
            throw new BusinessException("Jrtv:RoleNotSeeded").WithData("Role", input.Role);
        }

        var user = await _userManager.FindByIdAsync(input.UserId.ToString());
        if (user is null)
        {
            throw new BusinessException("Jrtv:UserNotFound").WithData("UserId", input.UserId);
        }

        var existing = await _staffRoles.FirstOrDefaultAsync(x => x.UserId == input.UserId && x.Role == input.Role);
        if (existing is not null)
        {
            return Map(existing);
        }

        var assignment = new UserStaffRole(Guid.NewGuid())
        {
            UserId = input.UserId,
            Role = input.Role,
            GrantedBy = CurrentUser.Id ?? input.GrantedBy,
            CreatedAt = DateTime.UtcNow,
        };

        await _staffRoles.InsertAsync(assignment, autoSave: true);
        await _userManager.AddToRoleAsync(user, input.Role);
        return Map(assignment);
    }

    public async Task RevokeAsync(Guid id)
    {
        var assignment = await _staffRoles.GetAsync(id);
        if (assignment.Role == JrtvRoles.SuperAdmin)
        {
            var superAdmins = await _staffRoles.GetListAsync(x => x.Role == JrtvRoles.SuperAdmin);
            if (superAdmins.Count <= 1)
            {
                throw new BusinessException("Jrtv:LastSuperAdmin");
            }
        }

        await _staffRoles.DeleteAsync(id, autoSave: true);

        var user = await _userManager.FindByIdAsync(assignment.UserId.ToString());
        if (user is not null)
        {
            await _userManager.RemoveFromRoleAsync(user, assignment.Role);
        }
    }

    private static StaffRoleAssignmentDto Map(UserStaffRole role) => new()
    {
        Id = role.Id,
        UserId = role.UserId,
        Role = role.Role,
        GrantedBy = role.GrantedBy,
        CreatedAt = role.CreatedAt,
    };
}
