FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Directory.Build.props JrTv.slnx ./
COPY src ./src
RUN dotnet restore src/JrTv.HttpApi.Host/JrTv.HttpApi.Host.csproj
RUN dotnet publish src/JrTv.HttpApi.Host/JrTv.HttpApi.Host.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=build /app/publish .
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
CMD ["sh", "-c", "dotnet JrTv.HttpApi.Host.dll --urls http://0.0.0.0:${PORT:-8080}"]
