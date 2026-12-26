FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/Enavue.Api/*.csproj src/Enavue.Api/packages.lock.json ./
RUN dotnet restore --locked-mode
COPY src/Enavue.Api/*.cs ./
RUN dotnet publish --no-restore -c Release -o /out
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /out .
ENTRYPOINT ["dotnet","Enavue.Api.dll"]
