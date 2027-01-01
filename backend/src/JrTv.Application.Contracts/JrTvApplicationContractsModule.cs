using Volo.Abp.Application;
using Volo.Abp.Account;
using Volo.Abp.Identity;
using Volo.Abp.Modularity;
using Volo.Abp.PermissionManagement;

namespace JrTv;

[DependsOn(
    typeof(JrTvDomainSharedModule),
    typeof(AbpDddApplicationContractsModule),
    typeof(AbpIdentityApplicationContractsModule),
    typeof(AbpPermissionManagementApplicationContractsModule),
    typeof(AbpAccountApplicationContractsModule)
)]
public class JrTvApplicationContractsModule : AbpModule
{
}
