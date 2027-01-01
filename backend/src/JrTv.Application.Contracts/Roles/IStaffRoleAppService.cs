using Volo.Abp.Application.Services;

namespace JrTv.Roles;

public class StaffRoleAssignmentDto
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Role { get; set; } = string.Empty;
    public Guid? GrantedBy { get; set; }
    public DateTime CreatedAt { get; set; }
}

public class GrantStaffRoleDto
{
    public Guid UserId { get; set; }
    public string Role { get; set; } = string.Empty;
    public Guid? GrantedBy { get; set; }
}

public interface IStaffRoleAppService : IApplicationService
{
    Task<List<StaffRoleAssignmentDto>> GetForUserAsync(Guid userId);
    Task<StaffRoleAssignmentDto> GrantAsync(GrantStaffRoleDto input);
    Task RevokeAsync(Guid id);
}
