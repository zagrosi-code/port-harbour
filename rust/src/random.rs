//! Numbers for the tests that go through random cases.

/// Gives a number below the one that it gets. Every run of a test has the same ones.
pub fn numbers() -> impl FnMut(usize) -> usize {
    let mut seed: u64 = 41;
    move |below| {
        seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (seed >> 33) as usize % below
    }
}
