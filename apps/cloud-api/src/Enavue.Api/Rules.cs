using System.Text.Json;
using System.Globalization;
// v1 wire rows follow the ordered columns of the v2 ledger. All amounts use minor units.
static class Rules
{
    static void Require(bool valid) { if (!valid) throw new InvalidDataException(); }
    static string Text(JsonElement row, int index) => row[index].GetString() ?? throw new InvalidDataException();
    static long Int(JsonElement row, int index) => row[index].GetInt64();
    static JsonElement[] Rows(JsonElement root, string table, int width)
    {
        var rows = root.GetProperty(table).EnumerateArray().ToArray();
        Require(rows.All(r => r.GetArrayLength() == width)); return rows;
    }
    static DateOnly Day(string s) => DateOnly.ParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture);
    static decimal DecimalField(JsonElement row, string key, int digits = 2)
    {
        var s = row.GetProperty(key).GetString()!;
        Require(System.Text.RegularExpressions.Regex.IsMatch(s, @"^[0-9]{1,15}(\.[0-9]{0," + digits + "})?$"));
        return decimal.Parse(s, CultureInfo.InvariantCulture);
    }
    static decimal Round(decimal n) => Math.Round(n, 0, MidpointRounding.AwayFromZero);
    static decimal Discount(JsonElement row, decimal basis)
    {
        var n = DecimalField(row, "discount");
        if (row.GetProperty("percent").GetBoolean()) { Require(n <= 100); return Round(n * basis / 100); }
        Require(n * 100 <= basis); return n * 100;
    }
    static void CheckMoney(JsonElement doc, JsonElement[] rows)
    {
        Require(rows.Length is >= 1 and <= 200);
        var header = JsonSerializer.Deserialize<JsonElement>(Text(doc, 9));
        var totals = JsonSerializer.Deserialize<JsonElement>(Text(doc, 10));
        var lines = rows.OrderBy(x => Int(x, 1)).Select(x => JsonSerializer.Deserialize<JsonElement>(Text(x, 3))).ToArray();
        var gross = lines.Select(l => Round(DecimalField(l, "qty", 3) * DecimalField(l, "price") * 100)).ToArray();
        var net = lines.Select((l, i) => gross[i] - Discount(l, gross[i])).ToArray();
        var basis = net.Sum();
        var discount = Discount(header, basis);
        var shares = net.Select(n => basis == 0 ? 0 : (decimal)((Int128)n * (Int128)discount / (Int128)basis)).ToArray();
        if (basis > 0) foreach (var i in Enumerable.Range(0, lines.Length).OrderByDescending(i => (Int128)net[i] * (Int128)discount % (Int128)basis).Take((int)(discount - shares.Sum()))) shares[i]++;
        decimal tax = 0;
        Require(totals.GetProperty("lines").GetArrayLength() == lines.Length);
        for (int i = 0; i < lines.Length; i++)
        {
            var t = totals.GetProperty("lines")[i];
            var rate = DecimalField(lines[i], "tax");
            Require(rate <= 100 && DecimalField(lines[i], "qty", 3) > 0);
            var lineTax = Round((net[i] - shares[i]) * rate / 100);
            tax += lineTax;
            Require(t.GetProperty("gross").GetInt64() == gross[i] && t.GetProperty("discount").GetInt64() == gross[i] - net[i] && t.GetProperty("share").GetInt64() == shares[i] && t.GetProperty("tax").GetInt64() == lineTax && t.GetProperty("total").GetInt64() == net[i] - shares[i] + lineTax);
        }
        var charges = DecimalField(header, "charges") * 100;
        Require(gross.Sum() <= 900000000000000 && totals.GetProperty("subtotal").GetInt64() == gross.Sum() && totals.GetProperty("discount").GetInt64() == gross.Sum() - basis + discount && totals.GetProperty("tax").GetInt64() == tax && totals.GetProperty("charges").GetInt64() == charges);
        Require(Int(doc, 11) == basis - discount + tax + charges && Int(doc, 11) <= 900000000000000 && totals.GetProperty("total").GetInt64() == Int(doc, 11));
    }
    public static string Validate(Guid id, Push push, string? previous, string? role)
    {
        var data = push.Data;
        var business = Rows(data, "business", 8).Single();
        var name = Text(business, 2);
        Require(Text(business, 1) == id.ToString() && name.Trim().Length is > 0 and <= 100 && Text(business, 3) is "USD" or "PKR" or "AED" or "GBP" or "EUR" or "SAR");
        foreach (var pair in new[] { ("customer", 7), ("item", 8), ("document", 15), ("audit", 7) })
            foreach (var row in Rows(data, pair.Item1, pair.Item2)) Require(Text(row, 1) == id.ToString());
        foreach (var row in Rows(data, "series", 3)) Require(Text(row, 0) == id.ToString() && Int(row, 2) > 0);
        var customers = data.GetProperty("customer").EnumerateArray().ToDictionary(x => Text(x, 0));
        var items = data.GetProperty("item").EnumerateArray().ToDictionary(x => Text(x, 0));
        var docs = data.GetProperty("document").EnumerateArray().ToDictionary(x => Text(x, 0));
        var lines = Rows(data, "line", 4).ToLookup(x => Text(x, 0));
        foreach (var g in lines) Require(docs.ContainsKey(g.Key) && g.All(r => r[2].ValueKind == JsonValueKind.Null || items.ContainsKey(Text(r, 2))));
        var numbers = new HashSet<string>();
        foreach (var (key, d) in docs)
        {
            Require(customers.ContainsKey(Text(d, 2)) && Day(Text(d, 7)) >= Day(Text(d, 6)));
            var status = Text(d, 5);
            Require(status == "Draft" ? d[4].ValueKind == JsonValueKind.Null : numbers.Add(Text(d, 4)));
            Require(Text(d, 3) == "Invoice" ? status is "Issued" or "Draft" or "Voided" : Text(d, 3) == "Quotation" && status is "Draft" or "Accepted" or "Sent" or "Rejected" or "Converted");
            CheckMoney(d, lines[key].ToArray());
        }
        var payments = Rows(data, "payment", 8).ToDictionary(x => Text(x, 0));
        var reversed = Rows(data, "reversal", 4).ToDictionary(x => Text(x, 0));
        foreach (var (key, r) in reversed) Require(Day(Text(r, 2)) >= Day(Text(payments[key], 3)) && Text(r, 1).Trim().Length > 0);
        foreach (var group in payments.Values.GroupBy(x => Text(x, 1)))
        {
            var d = docs[group.Key];
            Require(Text(d, 3) == "Invoice" && Text(d, 5) != "Draft" && group.All(p => Int(p, 2) > 0 && Day(Text(p, 3)) >= Day(Text(d, 6))));
            Require(group.Where(p => !reversed.ContainsKey(Text(p, 0))).Sum(p => Int(p, 2)) <= (Text(d, 5) == "Voided" ? 0 : Int(d, 11)));
        }
        if (previous != null)
        {
            var old = JsonSerializer.Deserialize<JsonElement>(previous);
            if (role == "Accountant") Require(JsonElement.DeepEquals(old.GetProperty("business"), data.GetProperty("business")));
            foreach (var table in new[] { "payment", "reversal" })
            {
                var current = table == "payment" ? payments : reversed;
                foreach (var r in old.GetProperty(table).EnumerateArray()) Require(JsonElement.DeepEquals(current[Text(r, 0)], r));
            }
            var prior = old.GetProperty("document").EnumerateArray().ToDictionary(x => Text(x, 0));
            var priorLines = old.GetProperty("line").EnumerateArray().ToLookup(x => Text(x, 0));
            foreach (var (key, d) in prior.Where(p => Text(p.Value, 5) != "Draft"))
            {
                var next = docs[key];
                foreach (var i in new[] { 2, 3, 4, 6, 7, 8, 9, 10, 11 }) Require(JsonElement.DeepEquals(d[i], next[i]));
                Require(priorLines[key].SequenceEqual(lines[key], JsonElementEquality.Instance));
                Require(Text(d, 5) == Text(next, 5) || (Text(d, 5), Text(next, 5)) is ("Issued", "Voided") or ("Sent", "Accepted" or "Rejected" or "Converted") or ("Accepted", "Converted"));
            }
            foreach (var (key, d) in docs.Where(p => Text(p.Value, 5) != "Draft" && (!prior.ContainsKey(p.Key) || Text(prior[p.Key], 5) == "Draft")))
                Require(Text(d, 4).Contains("-" + push.Device.ToString("N")[..12].ToUpperInvariant() + "-"));
        }
        return name;
    }
    sealed class JsonElementEquality : IEqualityComparer<JsonElement>
    {
        public static readonly JsonElementEquality Instance = new();
        public bool Equals(JsonElement a, JsonElement b) => JsonElement.DeepEquals(a, b);
        public int GetHashCode(JsonElement e) => 0;
    }
}
