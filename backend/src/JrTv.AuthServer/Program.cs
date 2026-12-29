using Volo.Abp.AspNetCore;
using Volo.Abp.Autofac;

namespace JrTv;

public class Program
{
    public static async Task<int> Main(string[] args)
    {
        var builder = WebApplication.CreateBuilder(args);
        builder.Host.UseAutofac();
        await builder.AddApplicationAsync<JrTvAuthServerModule>();

        var app = builder.Build();
        await app.InitializeApplicationAsync();
        await app.RunAsync();
        return 0;
    }
}
