//! Ages and sizes in short words.

const AGES: [(u64, &str); 4] = [
    (86_400_000, "d"),
    (3_600_000, "h"),
    (60_000, "m"),
    (1_000, "s"),
];

/// For an age in milliseconds, in the largest unit that it fills.
pub fn age(millis: u64) -> String {
    let fits = AGES.iter().find(|(unit, _)| millis >= *unit);
    let (unit, name) = fits.unwrap_or(&AGES[3]);
    format!("{}{name}", millis / unit)
}

/// For the bytes of a load. It comes in steps, so no more than two of its digits say something.
pub fn size(bytes: u64) -> String {
    let (unit, name) = if bytes < 1_000_000_000 {
        (1e6, "MB")
    } else {
        (1e9, "GB")
    };
    format!("{}{name}", bytes as f64 / unit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_age_is_in_the_largest_unit_that_it_fills() {
        let ages = [0, 59_999, 60_000, 3_600_000, 86_400_000 * 12].map(age);
        assert_eq!(ages, ["0s", "59s", "1m", "1h", "12d"]);
    }

    #[test]
    fn a_size_has_all_of_its_two_digits() {
        let sizes = [
            900_000,
            2_600_000,
            480_000_000,
            1_400_000_000,
            110_000_000_000,
        ]
        .map(size);
        assert_eq!(sizes, ["0.9MB", "2.6MB", "480MB", "1.4GB", "110GB"]);
    }
}
