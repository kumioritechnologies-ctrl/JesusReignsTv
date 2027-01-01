using JrTv.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Volo.Abp;
using Volo.Abp.Autofac;
using Volo.Abp.Data;

namespace JrTv;

public class Program
{
    public static async Task<int> Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.Host.UseAutofac();
        await builder.AddApplicationAsync<JrTvHttpApiHostModule>();

        var app = builder.Build();
        await app.InitializeApplicationAsync();

        if (string.Equals(Environment.GetEnvironmentVariable("RUN_MIGRATIONS"), "true", StringComparison.OrdinalIgnoreCase))
        {
            using var scope = app.Services.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<JrTvDbContext>();
            await db.Database.MigrateAsync();
            await scope.ServiceProvider.GetRequiredService<IDataSeeder>().SeedAsync();
        }

        await app.RunAsync();
        return 0;
    }
}
