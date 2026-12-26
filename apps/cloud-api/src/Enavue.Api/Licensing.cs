using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.WebUtilities;

sealed class Subscription
{
    public Guid Id { get; set; }
    public required string CodeHash { get; set; }
    public required string Plan { get; set; }
    public int Seats { get; set; }
    public long Expires { get; set; }
    public bool Cancelled { get; set; }
}
sealed class Seat
{
    public Guid SubscriptionId { get; set; }
    public Guid Installation { get; set; }
    public Guid GrantId { get; set; }
    public required string Label { get; set; }
    public long Activated { get; set; }
}
record Activation(string Code, Guid Installation, string Label = "Windows PC");
record Ticket(Guid subscription, Guid installation, Guid grant, string plan, long issued, long expires, long refresh, long grace);
interface ISubscriptionProvider
{
    Task<Subscription?> Lookup(Cloud db, string code);
}
sealed class ManualProvider : ISubscriptionProvider
{
    public Task<Subscription?> Lookup(Cloud db, string code)
    {
        var hash = Session.Hash(code.Trim());
        return db.Set<Subscription>().SingleOrDefaultAsync(s => s.CodeHash == hash);
    }
}
static class Licensing
{
    static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    static ECDsa SigningKey(string file)
    {
        var key = ECDsa.Create();
        key.ImportFromPem(File.ReadAllText(file));
        return key;
    }
    public static async Task<bool> Command(string[] args, Cloud db, string file)
    {
        if (args.Length == 0 || args[0] != "issuer") return false;
        if (args[1] == "init")
        {
            using var key = ECDsa.Create(ECCurve.NamedCurves.nistP256);
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file))!);
            using var output = new StreamWriter(new FileStream(file, FileMode.CreateNew));
            output.Write(key.ExportPkcs8PrivateKeyPem());
            var point = key.ExportParameters(false).Q;
            File.WriteAllText(args[2], Convert.ToBase64String([4, .. point.X!, .. point.Y!]));
            return true;
        }
        if (args[1] == "issue")
        {
            var plan = args[2];
            if (plan is not ("Professional" or "Business")) throw new ArgumentException("Invalid plan");
            var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
            var days = int.Parse(args[3]); if (days is < 1 or > 3660) throw new ArgumentException("Invalid duration");
            var subscription = new Subscription { Id = Guid.NewGuid(), CodeHash = Session.Hash(code), Plan = plan, Seats = plan == "Business" ? 5 : 2, Expires = Now + days * 86400L };
            using var output = new StreamWriter(new FileStream(args[4], FileMode.CreateNew));
            db.Add(subscription); await db.SaveChangesAsync();
            output.Write(code);
            Console.WriteLine($"Issued {plan} subscription {subscription.Id}. Store the activation code privately.");
            return true;
        }
        var item = await db.Set<Subscription>().FindAsync(Guid.Parse(args[2])) ?? throw new ArgumentException("Unknown subscription");
        if (args[1] == "cancel") item.Cancelled = true;
        else if (args[1] == "renew") { var days = int.Parse(args[3]); if (days is < 1 or > 3660) throw new ArgumentException(); item.Cancelled = false; item.Expires = Math.Max(Now, item.Expires) + days * 86400L; }
        else throw new ArgumentException("Invalid issuer action");
        await db.SaveChangesAsync(); return true;
    }
    public static async Task<bool> Business(HttpContext ctx, Cloud db, string file)
    {
        if (!File.Exists(file)) return false;
        try
        {
            var parts = ctx.Request.Headers["X-Enavue-License"].ToString().Split('.');
            if (parts.Length != 2) return false;
            using var key = SigningKey(file);
            var bytes = WebEncoders.Base64UrlDecode(parts[0]);
            if (!key.VerifyData(bytes, WebEncoders.Base64UrlDecode(parts[1]), HashAlgorithmName.SHA256)) return false;
            var t = JsonSerializer.Deserialize<Ticket>(bytes)!;
            var sub = await db.Set<Subscription>().FindAsync(t.subscription);
            var seat = await db.Set<Seat>().FindAsync(t.subscription, t.installation);
            return sub is { Plan: "Business", Cancelled: false } && sub.Expires > Now && seat?.GrantId == t.grant && t.refresh > Now;
        }
        catch (Exception e) when (e is FormatException or CryptographicException or JsonException or ArgumentException) { return false; }
    }
    public static void Map(RouteGroupBuilder api, string file)
    {
        api.MapPost("/license/{action}", async (string action, Activation input, Cloud db, ISubscriptionProvider provider) =>
        {
            if (!File.Exists(file)) return Results.Problem(statusCode: 503, title: "Activation service not configured.");
            if (string.IsNullOrWhiteSpace(input.Code) || input.Code.Length > 128 || input.Installation == Guid.Empty || string.IsNullOrWhiteSpace(input.Label) || input.Label.Length > 60) return Results.BadRequest();
            await using var tx = await db.Database.BeginTransactionAsync();
            await db.Database.ExecuteSqlInterpolatedAsync($"SELECT pg_advisory_xact_lock(hashtextextended({Session.Hash(input.Code.Trim())},0))");
            var sub = await provider.Lookup(db, input.Code);
            if (sub == null) return Results.Problem(statusCode: 403, title: "Invalid activation code.");
            var seats = db.Set<Seat>().Where(d => d.SubscriptionId == sub.Id);
            if (action == "devices") return Results.Ok(await seats.Select(d => new { d.Installation, d.Label, d.Activated }).ToListAsync());
            var seat = await db.Set<Seat>().FindAsync(sub.Id, input.Installation);
            if (action == "release")
            {
                if (seat != null) { db.Remove(seat); await db.SaveChangesAsync(); }
                await tx.CommitAsync(); return Results.Ok(new { released = true });
            }
            if (action != "activate") return Results.NotFound();
            if (sub.Cancelled || sub.Expires <= Now) return Results.Problem(statusCode: 403, title: "Subscription expired or cancelled.");
            if (seat == null)
            {
                if (await seats.CountAsync() >= sub.Seats) return Results.Problem(statusCode: 409, title: "Device limit reached. Release a device first.");
                seat = new Seat { SubscriptionId = sub.Id, Installation = input.Installation, GrantId = Guid.NewGuid(), Label = input.Label.Trim(), Activated = Now };
                db.Add(seat);
            }
            else seat.Label = input.Label.Trim();
            var refresh = Math.Min(sub.Expires, Now + 30 * 86400);
            var ticket = new Ticket(sub.Id, seat.Installation, seat.GrantId, sub.Plan, Now, sub.Expires, refresh, refresh + 7 * 86400);
            var data = JsonSerializer.SerializeToUtf8Bytes(ticket);
            using var key = SigningKey(file);
            var token = WebEncoders.Base64UrlEncode(data) + "." + WebEncoders.Base64UrlEncode(key.SignData(data, HashAlgorithmName.SHA256));
            await db.SaveChangesAsync(); await tx.CommitAsync();
            return Results.Ok(new { token });
        }).RequireRateLimiting("auth");
    }
}
