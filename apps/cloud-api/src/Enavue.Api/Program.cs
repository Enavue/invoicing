using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.RateLimiting;
using System.Threading.RateLimiting;
using System.Security.Cryptography;
using System.Net.Mail;
using System.Text.Json;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;
builder.WebHost.ConfigureKestrel(options =>
{
    options.AddServerHeader = false;
    options.Limits.MaxRequestBodySize = 20_000_000;
});
builder.Logging.ClearProviders();
builder.Logging.AddSimpleConsole().SetMinimumLevel(LogLevel.Warning);
builder.Logging.AddFilter("Microsoft.EntityFrameworkCore", LogLevel.None);
builder.Logging.AddFilter("Microsoft.AspNetCore.Identity", LogLevel.None);
builder.Services.AddDbContext<Cloud>(o => o.UseNpgsql(cfg.GetConnectionString("Cloud") ?? throw new InvalidOperationException("Configure ConnectionStrings__Cloud")));
builder.Services.AddIdentityCore<IdentityUser>(o =>
{
    o.User.RequireUniqueEmail = true;
    o.Password.RequiredLength = 12;
    o.Lockout.MaxFailedAccessAttempts = 5;
}).AddEntityFrameworkStores<Cloud>().AddDefaultTokenProviders();
builder.Services.Configure<DataProtectionTokenProviderOptions>(o => o.TokenLifespan = TimeSpan.FromMinutes(30));
builder.Services.AddDataProtection();
builder.Services.AddOpenApi();
builder.Services.AddSingleton<ISubscriptionProvider, ManualProvider>();
var issuer = cfg["LicenseKeyPath"] ?? Path.Combine(".cloud-local", "keys", "issuer.pem");
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.SetIsOriginAllowed(origin =>
 origin == "http://tauri.localhost" || origin == "https://tauri.localhost" ||
 (Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.Host == "127.0.0.1" && u.Scheme == "http"))
 .WithHeaders("Authorization", "Content-Type", "X-Enavue-License").WithMethods("POST", "GET")));
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(ctx =>
        RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "local",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 240, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("auth", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "local", _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
});
var app = builder.Build();
await using (var scope = app.Services.CreateAsyncScope())
{
    var db = scope.ServiceProvider.GetRequiredService<Cloud>();
    await db.MigrateSchema();
    if (await Licensing.Command(args, db, issuer)) return;
}
app.Use(async (ctx, next) =>
{
    ctx.Response.OnStarting(() =>
    {
        ctx.Response.Headers.CacheControl = "no-store";
        ctx.Response.Headers.XContentTypeOptions = "nosniff";
        ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
        ctx.Response.Headers.ContentSecurityPolicy = "default-src 'none'; frame-ancestors 'none'";
        return Task.CompletedTask;
    });
    if (!ctx.Request.IsHttps) { ctx.Response.StatusCode = 400; return; }
    try { await next(); }
    catch (Exception e) when (!ctx.Response.HasStarted)
    {
        ctx.Response.Clear();
        var status = e switch { DbUpdateException or Npgsql.PostgresException { SqlState: "40001" } => 409, BadHttpRequestException { StatusCode: 413 } => 413, JsonException or InvalidDataException or FormatException or KeyNotFoundException or BadHttpRequestException or OverflowException or IndexOutOfRangeException => 400, _ => 500 };
        app.Logger.LogWarning("Request {Trace} failed ({Category})", ctx.TraceIdentifier, e.GetType().Name);
        await Results.Problem(statusCode: status, title: status == 409 ? "Concurrent update. Refresh before retrying." : "Request could not be completed.").ExecuteAsync(ctx);
    }
});
app.UseCors();
app.UseRateLimiter();
if (app.Environment.IsDevelopment()) app.MapOpenApi();
app.MapGet("/health", async (Cloud db) => await db.Database.CanConnectAsync() ? Results.Ok() : Results.StatusCode(503));
var api = app.MapGroup("/api/v1");
Licensing.Map(api, issuer);
var auth = api.MapGroup("/account").RequireRateLimiting("auth");
async Task Send(string email, string kind, string code)
{
    if (app.Environment.IsDevelopment() && cfg["MailFolder"] is string folder)
    {
        Directory.CreateDirectory(folder);
        await File.WriteAllTextAsync(Path.Combine(folder, Guid.NewGuid() + ".json"), JsonSerializer.Serialize(new { email, kind, code }));
        return;
    }
    using var client = new SmtpClient(cfg["SMTP:Host"] ?? throw new InvalidOperationException(), 587) { EnableSsl = true, Credentials = new System.Net.NetworkCredential(cfg["SMTP:User"], cfg["SMTP:Password"]) };
    using var msg = new MailMessage(cfg["SMTP:From"]!, email, "Enavue " + kind, "Use this code within 30 minutes.\n" + code);
    await client.SendMailAsync(msg);
}
auth.MapPost("/{action}", async (string action, Account body, UserManager<IdentityUser> users, Cloud db) =>
{
    if (!MailAddress.TryCreate(body.Email, out var address) || address.Address != body.Email || body.Email.Length > 254 || body.Password == null || body.Password.Length > 256) return Results.BadRequest();
    var user = await users.FindByEmailAsync(body.Email);
    var denied = Results.Problem(statusCode: 400, title: "Check your email, code or password.");
    switch (action)
    {
        case "register":
            if (user == null)
            {
                user = new IdentityUser { UserName = body.Email, Email = body.Email };
                var result = await users.CreateAsync(user, body.Password);
                if (!result.Succeeded) return Results.Problem(statusCode: 400, title: "Use 12+ characters with upper and lower case, a digit and a symbol.");
            }
            if (!user.EmailConfirmed) await Send(body.Email, "verify", await users.GenerateEmailConfirmationTokenAsync(user));
            return Results.Ok();
        case "verify":
            return user != null && !user.EmailConfirmed && (await users.ConfirmEmailAsync(user, body.Code)).Succeeded ? Results.Ok() : denied;
        case "forgot":
            if (user?.EmailConfirmed == true) await Send(body.Email, "reset", await users.GeneratePasswordResetTokenAsync(user));
            return Results.Ok();
        case "reset":
            return user?.EmailConfirmed == true && (await users.ResetPasswordAsync(user, body.Code, body.Password)).Succeeded ? Results.Ok() : denied;
        case "login":
            if (user?.EmailConfirmed != true || await users.IsLockedOutAsync(user)) return denied;
            if (!await users.CheckPasswordAsync(user, body.Password)) { await users.AccessFailedAsync(user); return denied; }
            await users.ResetAccessFailedCountAsync(user);
            var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            db.Sessions.Add(new Session { Id = Session.Hash(token), UserId = user.Id, Stamp = user.SecurityStamp!, Expires = DateTime.UtcNow.AddMinutes(45) });
            await db.SaveChangesAsync();
            return Results.Ok(new { token });
        default: return Results.NotFound();
    }
});
var secured = api.MapGroup("");
secured.AddEndpointFilter(async (context, next) =>
{
    var ctx = context.HttpContext;
    var header = ctx.Request.Headers.Authorization.ToString();
    if (!header.StartsWith("Bearer ")) return Results.Unauthorized();
    var db = ctx.RequestServices.GetRequiredService<Cloud>();
    var session = await db.Sessions.FindAsync(Session.Hash(header[7..]));
    if (session == null || session.Expires <= DateTime.UtcNow || !await db.Users.AnyAsync(u => u.Id == session.UserId && u.SecurityStamp == session.Stamp && u.EmailConfirmed)) return Results.Unauthorized();
    ctx.Items["session"] = session;
    return await next(context);
});
Session Current(HttpContext ctx) => (Session)ctx.Items["session"]!;
secured.MapPost("/logout", async (HttpContext ctx, Cloud db) =>
{
    db.Sessions.Remove(Current(ctx)); await db.SaveChangesAsync(); return Results.Ok();
});
secured.MapGet("/spaces", async (HttpContext ctx, Cloud db) =>
{
    var uid = Current(ctx).UserId;
    return await (from m in db.Members join s in db.Spaces on m.SpaceId equals s.Id where m.UserId == uid && m.Role != "Removed" select new { s.Id, s.Name, s.Version, m.Role }).ToListAsync();
});
secured.MapPost("/spaces/{id:guid}/members", async (Guid id, Access input, HttpContext ctx, Cloud db, UserManager<IdentityUser> users) =>
{
    var owner = await db.Members.FindAsync(id, Current(ctx).UserId);
    if (owner?.Role != "Owner") return Results.StatusCode(403);
    if (input.Role != "Remove" && !await Licensing.Business(ctx, db, issuer)) return Results.Problem(statusCode: 402, title: "Business activation required.");
    var user = await users.FindByEmailAsync(input.Email);
    if (user?.EmailConfirmed != true || user.Id == owner.UserId) return Results.BadRequest();
    var entry = await db.Members.FindAsync(id, user.Id);
    if (input.Role == "Remove")
    {
        if (entry != null) entry.Role = "Removed";
    }
    else
    {
        if (input.Role is not ("Administrator" or "Accountant" or "Staff" or "Viewer")) return Results.BadRequest();
        if (entry == null) db.Members.Add(new Member { UserId = user.Id, SpaceId = id, Role = input.Role });
        else entry.Role = input.Role;
    }
    await db.SaveChangesAsync(); return Results.Ok();
});
secured.MapGet("/spaces/{id:guid}", async (Guid id, long after, HttpContext ctx, Cloud db) =>
{
    if ((await db.Members.FindAsync(id, Current(ctx).UserId))?.Role is null or "Removed") return Results.StatusCode(403);
    var change = await db.Changes.Where(x => x.SpaceId == id && x.Version > after).OrderByDescending(x => x.Version).FirstOrDefaultAsync();
    return change == null ? Results.NoContent() : Results.Ok(new { change.Version, data = JsonSerializer.Deserialize<JsonElement>(change.Payload) });
});
secured.MapPost("/spaces/{id:guid}", async (Guid id, Push input, HttpContext ctx, Cloud db) =>
{
    if (id == Guid.Empty || input.Operation == Guid.Empty || input.Device == Guid.Empty || input.Expected < 0) return Results.BadRequest();
    var uid = Current(ctx).UserId;
    await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);
    var space = await db.Spaces.FindAsync(id);
    var member = await db.Members.FindAsync(id, uid);
    if (space != null && member?.Role is not ("Owner" or "Administrator" or "Accountant")) return Results.StatusCode(403);
    if (!await Licensing.Business(ctx, db, issuer)) return Results.Problem(statusCode: 402, title: "Business activation required.");
    var device = await db.Devices.FindAsync(id, input.Device);
    if (device != null && device.UserId != uid) return Results.StatusCode(403);
    var payload = input.Data.GetRawText();
    if (System.Text.Encoding.UTF8.GetByteCount(payload) > 18_000_000) return Results.StatusCode(413);
    var digest = Session.Hash(input.Expected + "|" + input.Device + "|" + payload);
    var prior = await db.Changes.SingleOrDefaultAsync(x => x.SpaceId == id && x.Operation == input.Operation);
    if (prior != null) return digest == prior.Fingerprint ? Results.Ok(new { prior.Version }) : Results.Conflict();
    if ((space?.Version ?? 0) != input.Expected) return Results.Conflict(new { version = space?.Version ?? 0 });
    var previous = space == null ? null : await db.Changes.FindAsync(id, space.Version);
    string name;
    try { name = Rules.Validate(id, input, previous?.Payload, member?.Role); }
    catch (Exception ex) when (ex is not OutOfMemoryException) { return Results.Problem(statusCode: 422, title: "Invalid workspace or conflicting issued records."); }
    if (space == null)
    {
        space = new Space { Id = id, Name = name };
        db.Spaces.Add(space);
        db.Members.Add(new Member { UserId = uid, SpaceId = id, Role = "Owner" });
    }
    space.Name = name;
    if (device == null) db.Devices.Add(new Device { SpaceId = id, Id = input.Device, UserId = uid });
    space.Version++;
    db.Changes.Add(new Change { SpaceId = id, DeviceId = input.Device, Version = space.Version, Operation = input.Operation, Fingerprint = digest, Payload = payload });
    await db.SaveChangesAsync(); await tx.CommitAsync();
    return Results.Ok(new { space.Version });
});
secured.MapGet("/spaces/{id:guid}/history", async (Guid id, HttpContext ctx, Cloud db) =>
{
    if ((await db.Members.FindAsync(id, Current(ctx).UserId))?.Role is null or "Removed") return Results.StatusCode(403);
    if (!await Licensing.Business(ctx, db, issuer)) return Results.StatusCode(402);
    return Results.Ok(await db.Changes.Where(x => x.SpaceId == id).OrderByDescending(x => x.Version).Select(x => new { x.Version, x.Created, x.DeviceId }).ToListAsync());
});
secured.MapGet("/spaces/{id:guid}/backup/{version:long}", async (Guid id, long version, HttpContext ctx, Cloud db) =>
{
    if ((await db.Members.FindAsync(id, Current(ctx).UserId))?.Role is null or "Removed") return Results.StatusCode(403);
    var change = await db.Changes.FindAsync(id, version);
    return change == null ? Results.NotFound() : Results.Text(change.Payload, "application/json");
});
app.Run();
