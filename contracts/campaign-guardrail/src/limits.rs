// Amounts are in 10^-7 USDC. Subtract before comparing to avoid overflow.
pub fn check(
    paused: bool,
    allowed: bool,
    amount: i128,
    per_tx: i128,
    today: (i128, i128),
    lifetime: (i128, i128),
) -> u32 {
    if paused {
        return 1;
    }
    if !allowed {
        return 2;
    }
    if amount <= 0 || amount > per_tx {
        return 3;
    }
    if today.0 < 0 || today.1 < today.0 || amount > today.1 - today.0 {
        return 4;
    }
    if lifetime.0 < 0 || lifetime.1 < lifetime.0 || amount > lifetime.1 - lifetime.0 {
        return 5;
    }
    0
}

#[test]
fn exact_boundaries_and_bad_inputs() {
    let run = |paused, allowed, amount| check(paused, allowed, amount, 10, (5, 12), (10, 20));
    assert_eq!(run(false, true, 7), 0);
    assert_eq!(run(true, true, 1), 1);
    assert_eq!(run(false, false, 1), 2);
    assert_eq!(run(false, true, 0), 3);
    assert_eq!(run(false, true, 11), 3);
    assert_eq!(run(false, true, 8), 4);
    assert_eq!(check(false, true, 1, 1, (0, 1), (i128::MAX, i128::MAX)), 5);
}
