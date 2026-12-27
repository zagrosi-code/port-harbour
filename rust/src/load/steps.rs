//! Numbers that stay calm.

/// `measured` in steps of 1, 2 or 5 times a power of ten, none of them larger than a tenth of it.
/// A number that is `shown` already stays until it is three quarters of a step off, so that a
/// value between two steps does not go back and forth with every scan.
pub fn settle(measured: f64, shown: Option<u64>) -> u64 {
    let step = step(measured);
    let is_near = |shown: &u64| (measured - *shown as f64).abs() < 0.75 * step;
    let settled = (measured / step).round() * step;
    shown.filter(is_near).unwrap_or(settled as u64)
}

/// At least 1, however small the value is.
fn step(value: f64) -> f64 {
    let tenth = value / 10.0;
    let mut power = 1.0;
    while power * 10.0 <= tenth {
        power *= 10.0;
    }
    let larger = [5.0, 2.0].map(|times| times * power);
    larger
        .into_iter()
        .find(|step| *step <= tenth)
        .unwrap_or(power)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_step_is_larger_than_a_tenth_or_smaller_than_one() {
        for (measured, shown) in [
            (0.0, 0),
            (0.4, 0),
            (0.6, 1),
            (9.4, 9),
            (14.6, 15),
            (31.2, 32),
            (87.0, 85),
            (98.0, 100),
            (114.0, 110),
            (233.0, 240),
            (1_177.0, 1_200),
            (182_400_000.0, 180_000_000),
            (1_449_000_000.0, 1_400_000_000),
        ] {
            assert_eq!(settle(measured, None), shown, "{measured}");
        }
    }

    #[test]
    fn a_number_stays_until_it_is_clearly_another() {
        // Halfway between 80 and 85, and a little to each side.
        assert_eq!(settle(82.4, None), 80);
        assert_eq!(settle(82.6, None), 85);
        for measured in [82.4, 82.6, 83.7, 77.0] {
            assert_eq!(settle(measured, Some(80)), 80, "{measured}");
        }
        assert_eq!(settle(83.8, Some(80)), 85);
        assert_eq!(settle(76.0, Some(80)), 75);
        // What is idle again says so.
        assert_eq!(settle(0.2, Some(1)), 0);
        assert_eq!(settle(0.0, Some(100)), 0);
    }
}
