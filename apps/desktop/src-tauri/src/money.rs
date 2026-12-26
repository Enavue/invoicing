use serde::{Deserialize, Serialize};

pub type Result<T> = std::result::Result<T, &'static str>;
const LIMIT: i128 = 900_000_000_000_000;

pub fn scaled(text: &str, digits: u32) -> Result<i128> {
    let (whole, frac) = text.split_once('.').unwrap_or((text, ""));
    if whole.is_empty()
        || whole.len() > 15
        || frac.len() > digits as usize
        || !whole
            .bytes()
            .chain(frac.bytes())
            .all(|b| b.is_ascii_digit())
    {
        return Err("Enter a nonnegative decimal with the allowed precision.");
    }
    let value = whole.parse::<i128>().map_err(|_| "Invalid number")? * 10_i128.pow(digits)
        + frac.parse::<i128>().unwrap_or(0) * 10_i128.pow(digits - frac.len() as u32);
    if value > LIMIT {
        return Err("Amount exceeds supported range.");
    }
    Ok(value)
}
pub fn rate(text: &str) -> Result<i128> {
    let n = scaled(text, 2)?;
    if n > 10000 {
        Err("Percentage cannot exceed 100.")
    } else {
        Ok(n)
    }
}
fn discount(base: i128, text: &str, percent: bool) -> Result<i128> {
    let d = if percent {
        (base * rate(text)? + 5000) / 10000
    } else {
        scaled(text, 2)?
    };
    if d > base {
        Err("Discount exceeds the amount.")
    } else {
        Ok(d)
    }
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Line {
    pub item: String,
    pub name: String,
    pub unit: String,
    pub qty: String,
    pub price: String,
    pub discount: String,
    pub percent: bool,
    pub tax: String,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Pricing {
    pub lines: Vec<Line>,
    pub discount: String,
    pub percent: bool,
    pub charges: String,
}
#[derive(Serialize, Debug)]
pub struct Amount {
    pub gross: i64,
    pub discount: i64,
    pub share: i64,
    pub tax: i64,
    pub total: i64,
}
#[derive(Serialize, Debug, Default)]
pub struct Totals {
    pub subtotal: i64,
    pub discount: i64,
    pub tax: i64,
    pub charges: i64,
    pub total: i64,
    pub lines: Vec<Amount>,
}

pub fn calculate(input: &Pricing) -> Result<Totals> {
    if !(1..=200).contains(&input.lines.len()) {
        return Err("Use between 1 and 200 lines.");
    }
    let mut out = Totals::default();
    let mut base = 0;
    for l in &input.lines {
        let qty = scaled(&l.qty, 3)?;
        if qty == 0 {
            return Err("Quantity must be greater than zero.");
        }
        let gross = (qty * scaled(&l.price, 2)? + 500) / 1000;
        if gross + out.subtotal as i128 > LIMIT {
            return Err("Invoice exceeds supported range.");
        }
        let d = discount(gross, &l.discount, l.percent)?;
        base += gross - d;
        out.subtotal += gross as i64;
        out.lines.push(Amount {
            gross: gross as i64,
            discount: d as i64,
            share: 0,
            tax: 0,
            total: 0,
        });
    }
    let doc = discount(base, &input.discount, input.percent)?;
    let mut remaining = doc;
    let mut remainders = Vec::new();
    if base > 0 {
        for (i, l) in out.lines.iter_mut().enumerate() {
            let weight = i128::from(l.gross - l.discount) * doc;
            l.share = (weight / base) as i64;
            remaining -= weight / base;
            remainders.push((std::cmp::Reverse(weight % base), i));
        }
        remainders.sort();
        for (_, i) in remainders.into_iter().take(remaining as usize) {
            out.lines[i].share += 1;
        }
    }
    for (l, line) in out.lines.iter_mut().zip(&input.lines) {
        let net = l.gross - l.discount - l.share;
        l.tax = ((i128::from(net) * rate(&line.tax)? + 5000) / 10000) as i64;
        l.total = net + l.tax;
        out.tax += l.tax;
        out.discount += l.discount + l.share;
    }
    out.charges = scaled(&input.charges, 2)? as i64;
    out.total = out.subtotal - out.discount + out.tax + out.charges;
    if i128::from(out.total) > LIMIT {
        return Err("Total exceeds supported range.");
    }
    Ok(out)
}
