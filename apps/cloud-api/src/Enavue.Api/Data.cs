using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

sealed class Cloud(DbContextOptions<Cloud> options) : IdentityDbContext<IdentityUser>(options)
{
    public DbSet<Session> Sessions => Set<Session>();
    public DbSet<Space> Spaces => Set<Space>();
    public DbSet<Member> Members => Set<Member>();
    public DbSet<Device> Devices => Set<Device>();
    public DbSet<Change> Changes => Set<Change>();
    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);
        b.Entity<Subscription>().ToTable("Subscriptions").HasIndex(x => x.CodeHash).IsUnique();
        b.Entity<Seat>().ToTable("Seats").HasKey(x => new { x.SubscriptionId, x.Installation });
        b.Entity<Seat>().HasOne<Subscription>().WithMany().HasForeignKey(x => x.SubscriptionId);
        b.Entity<Member>().HasKey(x => new { x.SpaceId, x.UserId });
        b.Entity<Member>().HasOne<IdentityUser>().WithMany().HasForeignKey(x => x.UserId);
        b.Entity<Member>().HasOne<Space>().WithMany().HasForeignKey(x => x.SpaceId);
        b.Entity<Device>().HasKey(x => new { x.SpaceId, x.Id });
        b.Entity<Device>().HasOne<Member>().WithMany().HasForeignKey(x => new { x.SpaceId, x.UserId });
        b.Entity<Space>().Property(x => x.Version).IsConcurrencyToken();
        b.Entity<Change>().HasKey(x => new { x.SpaceId, x.Version });
        b.Entity<Change>().HasIndex(x => new { x.SpaceId, x.Operation }).IsUnique();
        b.Entity<Change>().HasOne<Device>().WithMany().HasForeignKey(x => new { x.SpaceId, x.DeviceId }).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Change>().Property(x => x.Payload).HasColumnType("jsonb");
    }
    // Initial schema migration is serialized across API replicas.
    public async Task MigrateSchema()
    {
        await using var tx = await Database.BeginTransactionAsync();
        await Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(762531); CREATE TABLE IF NOT EXISTS enavue_migrations(version integer primary key)");
        if (!await Database.SqlQueryRaw<int>("SELECT version AS \"Value\" FROM enavue_migrations WHERE version=1").AnyAsync())
        {
            await Database.ExecuteSqlRawAsync(Database.GenerateCreateScript());
            await Database.ExecuteSqlRawAsync("INSERT INTO enavue_migrations VALUES(1)");
        }
        await Database.ExecuteSqlRawAsync("""
          CREATE TABLE IF NOT EXISTS "Subscriptions" ("Id" uuid PRIMARY KEY, "CodeHash" text UNIQUE NOT NULL,"Plan" text NOT NULL,"Seats" int NOT NULL,"Expires" bigint NOT NULL,"Cancelled" boolean NOT NULL);
          CREATE TABLE IF NOT EXISTS "Seats" ("SubscriptionId" uuid REFERENCES "Subscriptions"("Id"),"Installation" uuid,"GrantId" uuid NOT NULL,"Label" text NOT NULL,"Activated" bigint NOT NULL, PRIMARY KEY("SubscriptionId","Installation"));
          INSERT INTO enavue_migrations VALUES(2) ON CONFLICT DO NOTHING;
          """);
        await tx.CommitAsync();
    }
}
sealed class Session
{
    public required string Id { get; set; }
    public required string UserId { get; set; }
    public required string Stamp { get; set; }
    public DateTime Expires { get; set; }
    public static string Hash(string value) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
}
sealed class Space
{
    public Guid Id { get; set; }
    public required string Name { get; set; }
    public long Version { get; set; }
}
sealed class Member
{
    public Guid SpaceId { get; set; }
    public required string UserId { get; set; }
    public required string Role { get; set; }
}
sealed class Device
{
    public Guid SpaceId { get; set; }
    public Guid Id { get; set; }
    public required string UserId { get; set; }
}
sealed class Change
{
    public Guid SpaceId { get; set; }
    public long Version { get; set; }
    public Guid Operation { get; set; }
    public Guid DeviceId { get; set; }
    public required string Fingerprint { get; set; }
    public required string Payload { get; set; }
    public DateTime Created { get; set; } = DateTime.UtcNow;
}
record Account(string Email, string Password = "", string Code = "");
record Access(string Email, string Role);
record Push(Guid Device, Guid Operation, long Expected, JsonElement Data);
