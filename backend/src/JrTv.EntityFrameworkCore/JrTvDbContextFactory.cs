using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace JrTv.EntityFrameworkCore;

public class JrTvDbContextFactory : IDesignTimeDbContextFactory<JrTvDbContext>
{
    public JrTvDbContext CreateDbContext(string[] args)
    {
        var connectionString = Environment.GetEnvironmentVariable("JRTV_DB_CONNECTION")
            ?? "Host=127.0.0.1;Port=5433;Database=jrtv;Username=postgres;Password=postgres";

        var options = new DbContextOptionsBuilder<JrTvDbContext>()
            .UseNpgsql(connectionString)
            .Options;

        return new JrTvDbContext(options);
    }
}

