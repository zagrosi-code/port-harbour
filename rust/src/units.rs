//! Ages and sizes in short words.

const AGES: [(u64, &str); 4] = [
    (86_400_000, "d"),
    (3_600_000, "h"),
    (60_000, "m"),
    (1_000, "s"),
];
const SIZES: [(u64, &str); 2] = [(1_000_000, "MB"), (1_000, "KB")];

/// For an age in milliseconds.
pub fn age(millis: u64) -> String {
    short(millis, &AGES)
}

/// For a number of bytes.
pub fn size(bytes: u64) -> String {
    short(bytes, &SIZES)
}

/// `value` in the largest unit that it fills.
fn short(value: u64, units: &[(u64, &str)]) -> String {
    let fits = units.iter().find(|(size, _)| value >= *size);
    fits.or(units.last())
        .map(|(size, name)| format!("{}{name}", value / size))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ages_and_sizes_use_the_largest_unit_they_fill() {
        let ages = [0, 59_999, 60_000, 3_600_000, 86_400_000 * 12].map(age);
        assert_eq!(ages, ["0s", "59s", "1m", "1h", "12d"]);
        let sizes = [800, 999_999, 1_000_000, 1_450_000_000].map(size);
        assert_eq!(sizes, ["0KB", "999KB", "1MB", "1450MB"]);
    }
}
