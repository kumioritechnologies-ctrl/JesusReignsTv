using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Volo.Abp;
using Volo.Abp.Autofac;
using Volo.Abp.Data;
using Volo.Abp.Modularity;
using JrTv.EntityFrameworkCore;

namespace JrTv;

[DependsOn(
    typeof(AbpAutofacModule),
    typeof(JrTvDomainModule),
    typeof(JrTvEntityFrameworkCoreModule)
)]
public class JrTvDbMigratorModule : AbpModule
{
    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        var configuration = context.Services.GetConfiguration();
        Configure<AbpDbConnectionOptions>(options =>
        {
            options.ConnectionStrings.Default = configuration.GetConnectionString("Default")
                ?? "Host=127.0.0.1;Port=5433;Database=jrtv;Username=postgres;Password=postgres";
        });
    }
}


