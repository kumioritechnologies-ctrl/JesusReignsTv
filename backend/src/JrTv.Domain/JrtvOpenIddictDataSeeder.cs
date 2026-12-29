using Microsoft.Extensions.Configuration;
using OpenIddict.Abstractions;
using Volo.Abp;
using Volo.Abp.Data;
using Volo.Abp.DependencyInjection;
using static OpenIddict.Abstractions.OpenIddictConstants;

namespace JrTv;

public class JrTvOpenIddictDataSeeder : IDataSeedContributor, ITransientDependency
{
    private readonly IOpenIddictApplicationManager _applicationManager;
    private readonly IOpenIddictScopeManager _scopeManager;
    private readonly IConfiguration _configuration;

    public JrTvOpenIddictDataSeeder(
        IOpenIddictApplicationManager applicationManager,
        IOpenIddictScopeManager scopeManager,
        IConfiguration configuration)
    {
        _applicationManager = applicationManager;
        _scopeManager = scopeManager;
        _configuration = configuration;
    }

    public async Task SeedAsync(DataSeedContext context)
    {
        var clientId = _configuration["OpenIddict:ClientId"] ?? "jrtv-web";
        var redirectUri = _configuration["OpenIddict:RedirectUri"] ?? "http://127.0.0.1:3000/auth/callback";
        var postLogoutRedirectUri = _configuration["OpenIddict:PostLogoutRedirectUri"] ?? "http://127.0.0.1:3000";
        var apiScope = _configuration["OpenIddict:Scope"] ?? "jrtv_api";

        if (await _scopeManager.FindByNameAsync(apiScope) is null)
        {
            await _scopeManager.CreateAsync(new OpenIddictScopeDescriptor
            {
                Name = apiScope,
                DisplayName = "Jesus Reigns TV API",
                Resources = { "Jrtv" },
            });
        }

        var descriptor = new OpenIddictApplicationDescriptor
        {
            ClientId = clientId,
            DisplayName = "Jesus Reigns TV Web",
            ClientType = ClientTypes.Public,
            ConsentType = ConsentTypes.Implicit,
            RedirectUris = { new Uri(redirectUri) },
            PostLogoutRedirectUris = { new Uri(postLogoutRedirectUri) },
            Permissions =
            {
                Permissions.Endpoints.Authorization,
                Permissions.Endpoints.Token,
                Permissions.Endpoints.EndSession,
                Permissions.GrantTypes.AuthorizationCode,
                Permissions.GrantTypes.Password,
                Permissions.GrantTypes.RefreshToken,
                Permissions.ResponseTypes.Code,
                Permissions.Scopes.Email,
                Permissions.Scopes.Profile,
                Permissions.Scopes.Roles,
                Permissions.Prefixes.Scope + apiScope,
                Permissions.Prefixes.Scope + Scopes.OfflineAccess,
            },
        };

        var existing = await _applicationManager.FindByClientIdAsync(clientId);
        if (existing is null)
        {
            await _applicationManager.CreateAsync(descriptor);
        }
        else
        {
            await _applicationManager.UpdateAsync(existing, descriptor);
        }
    }
}
