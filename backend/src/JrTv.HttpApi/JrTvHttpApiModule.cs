using Volo.Abp.Account;
using Volo.Abp.AspNetCore.Mvc;
using Volo.Abp.Identity;
using Volo.Abp.Modularity;
using Volo.Abp.PermissionManagement;
using Volo.Abp.PermissionManagement.HttpApi;

namespace JrTv;

[DependsOn(
    typeof(JrTvApplicationContractsModule),
    typeof(JrTvApplicationModule),
    typeof(AbpIdentityHttpApiModule),
    typeof(AbpPermissionManagementHttpApiModule),
    typeof(AbpAccountHttpApiModule)
)]
public class JrTvHttpApiModule : AbpModule
{
}
