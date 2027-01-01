using System.Security.Cryptography.X509Certificates;
using JrTv.EntityFrameworkCore;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.OpenApi;
using OpenIddict.Validation.AspNetCore;
using Volo.Abp;
using Volo.Abp.Account;
using Volo.Abp.Account.Web;
using Volo.Abp.AspNetCore.Mvc;
using Volo.Abp.Autofac;
using Volo.Abp.Identity;
using Volo.Abp.Identity.AspNetCore;
using Volo.Abp.Modularity;
using Volo.Abp.OpenIddict;
using Volo.Abp.Swashbuckle;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace JrTv;

[DependsOn(
    typeof(AbpAutofacModule),
    typeof(AbpAspNetCoreMvcModule),
    typeof(AbpAccountWebOpenIddictModule),
    typeof(AbpAccountApplicationModule),
    typeof(AbpAccountHttpApiModule),
    typeof(AbpIdentityApplicationModule),
    typeof(AbpIdentityHttpApiModule),
    typeof(JrTvEntityFrameworkCoreModule),
    typeof(JrTvApplicationContractsModule)
)]
public class JrTvAuthServerModule : AbpModule
{
    public override void PreConfigureServices(ServiceConfigurationContext context)
    {
        var environment = context.Services.GetHostingEnvironment();
        var configuration = context.Services.GetConfiguration();
        var audience = configuration["AuthServer:Audience"] ?? "Jrtv";

        PreConfigure<OpenIddictBuilder>(builder =>
        {
            builder.AddValidation(options =>
            {
                options.AddAudiences(audience);
                options.UseLocalServer();
                options.UseAspNetCore();
            });
        });

        PreConfigure<OpenIddictServerBuilder>(builder =>
        {
            builder
                .AllowPasswordFlow()
                .SetAccessTokenLifetime(TimeSpan.FromMinutes(15))
                .SetAuthorizationCodeLifetime(TimeSpan.FromMinutes(5))
                .SetRefreshTokenLifetime(TimeSpan.FromDays(14))
                .SetRefreshTokenReuseLeeway(TimeSpan.Zero)
                .RegisterScopes(Scopes.Email, Scopes.Profile, Scopes.Roles, "jrtv_api");

            var signing = LoadCertificate(configuration, "OpenIddict:SigningCertificate");
            var encryption = LoadCertificate(configuration, "OpenIddict:EncryptionCertificate");
            if (signing is not null)
            {
                builder.AddSigningCertificate(signing);
                builder.AddEncryptionCertificate(encryption ?? signing);
            }
            else if (environment.IsDevelopment())
            {
                builder
                    .AddDevelopmentEncryptionCertificate()
                    .AddDevelopmentSigningCertificate();
            }
            else
            {
                throw new InvalidOperationException(
                    "Configure OpenIddict:SigningCertificate:Base64 (PFX) and OpenIddict:SigningCertificate:Password for production.");
            }

            if (environment.IsDevelopment())
            {
                builder.UseAspNetCore().DisableTransportSecurityRequirement();
            }
        });
    }

    private static X509Certificate2? LoadCertificate(IConfiguration configuration, string prefix)
    {
        var base64 = configuration[$"{prefix}:Base64"]?.Trim();
        var path = configuration[$"{prefix}:Path"]?.Trim();
        var password = configuration[$"{prefix}:Password"];
        if (string.IsNullOrEmpty(base64) && string.IsNullOrEmpty(path)) return null;
        var bytes = string.IsNullOrEmpty(base64) ? File.ReadAllBytes(path!) : Convert.FromBase64String(base64);
        return new X509Certificate2(bytes, password, X509KeyStorageFlags.MachineKeySet | X509KeyStorageFlags.Exportable);
    }

    public override void ConfigureServices(ServiceConfigurationContext context)
    {
        var configuration = context.Services.GetConfiguration();
        var origins = (configuration["App:CorsOrigins"] ?? "http://127.0.0.1:3000,http://localhost:3000")
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(o => o.TrimEnd('/'))
            .ToArray();
        context.Services.AddCors(options =>
        {
            options.AddDefaultPolicy(policy =>
                policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod().AllowCredentials());
        });

        context.Services.AddAuthentication(options =>
        {
            options.DefaultScheme = OpenIddictValidationAspNetCoreDefaults.AuthenticationScheme;
        });

        context.Services.AddAbpSwaggerGen(options =>
        {
            options.SwaggerDoc("v1", new OpenApiInfo { Title = "Jesus Reigns TV AuthServer", Version = "v1" });
            options.DocInclusionPredicate((_, _) => true);
            options.CustomSchemaIds(type => type.FullName);
        });
    }

    public override void OnApplicationInitialization(ApplicationInitializationContext context)
    {
        var app = context.GetApplicationBuilder();

        app.UseForwardedHeaders(new ForwardedHeadersOptions
        {
            ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto,
            KnownNetworks = { },
            KnownProxies = { },
        });
        app.UseRouting();
        app.UseCors();
        app.UseAuthentication();
        app.UseAuthorization();
        app.UseSwagger();
        app.UseAbpSwaggerUI(options =>
        {
            options.SwaggerEndpoint("/swagger/v1/swagger.json", "Jesus Reigns TV AuthServer v1");
        });
        app.UseConfiguredEndpoints();
    }
}
