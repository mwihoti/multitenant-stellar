#![no_std]
mod limits;
use soroban_sdk::{contract, contractimpl, contracttype, Address, BytesN, Env, Symbol, Vec};

#[contracttype]
#[derive(Clone)]
pub struct Policy {
    pub admin: Address,
    pub agent: Address,
    pub total_budget: i128,
    pub spent_total: i128,
    pub per_tx_cap: i128,
    pub daily_cap: i128,
    pub spent_today: i128,
    pub last_reset_day: u64,
    pub paused: bool,
    pub allowlist: Vec<(Address, Symbol)>,
}

#[contract]
pub struct Guardrail;

fn save(env: &Env, p: &Policy) {
    env.storage().instance().set(&0u32, p);
}

#[contractimpl]
impl Guardrail {
    pub fn __constructor(
        env: Env,
        admin: Address,
        agent: Address,
        budget: i128,
        single: i128,
        daily: i128,
        allowlist: Vec<(Address, Symbol)>,
    ) {
        assert!(single > 0 && single <= daily && daily <= budget);
        assert!(!allowlist.is_empty());
        save(
            &env,
            &Policy {
                admin,
                agent,
                total_budget: budget,
                spent_total: 0,
                per_tx_cap: single,
                daily_cap: daily,
                spent_today: 0,
                last_reset_day: env.ledger().timestamp() / 86400,
                paused: false,
                allowlist,
            },
        );
    }

    pub fn read(env: Env) -> Policy {
        let mut p: Policy = env.storage().instance().get(&0u32).unwrap();
        let day = env.ledger().timestamp() / 86400;
        assert!(day >= p.last_reset_day);
        if day > p.last_reset_day {
            p.last_reset_day = day;
            p.spent_today = 0;
        }
        p
    }

    pub fn pause(env: Env, value: u32) -> bool {
        let mut p = Self::read(env.clone());
        p.admin.require_auth();
        assert!(value <= 1);
        p.paused = value == 1;
        save(&env, &p);
        true
    }

    pub fn fund(env: Env, amount: i128) -> bool {
        let mut p = Self::read(env.clone());
        p.admin.require_auth();
        assert!(amount > 0);
        p.total_budget = p.total_budget.checked_add(amount).unwrap();
        save(&env, &p);
        true
    }
    pub fn policy(env: Env, recipient: Address, rail: Symbol, amount: i128) -> u32 {
        let p = Self::read(env);
        limits::check(
            p.paused,
            p.allowlist.contains((recipient, rail)),
            amount,
            p.per_tx_cap,
            (p.spent_today, p.daily_cap),
            (p.spent_total, p.total_budget),
        )
    }

    // Authorize and reserve once. x402 handles the actual SEP-41 transfer.
    pub fn settle_reward(
        env: Env,
        approval: BytesN<32>,
        recipient: Address,
        rail: Symbol,
        amount: i128,
    ) -> bool {
        let mut p = Self::read(env.clone());
        assert!(!env.storage().persistent().has(&approval));
        assert_eq!(Self::policy(env.clone(), recipient, rail, amount), 0);
        p.agent.require_auth();
        p.spent_today += amount;
        p.spent_total += amount;
        env.storage().persistent().set(&approval, &true);
        save(&env, &p);
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, Ledger},
        vec,
    };

    #[test]
    fn authorization_replay_and_utc_reset() {
        let e = Env::default();
        let admin = Address::generate(&e);
        let agent = Address::generate(&e);
        let wallet = Address::generate(&e);
        let rail = Symbol::new(&e, "stellar");
        let pairs = vec![&e, (wallet.clone(), rail.clone())];
        let id = e.register(Guardrail, (admin, agent, 100_i128, 10_i128, 15_i128, pairs));
        let c = GuardrailClient::new(&e, &id);
        let first = BytesN::from_array(&e, &[1; 32]);
        let second = BytesN::from_array(&e, &[2; 32]);
        assert!(c.try_pause(&1).is_err());
        assert!(c.try_settle_reward(&first, &wallet, &rail, &10).is_err());
        e.mock_all_auths();
        assert!(c.settle_reward(&first, &wallet, &rail, &10));
        assert!(c.try_settle_reward(&first, &wallet, &rail, &1).is_err());
        assert_eq!(c.policy(&wallet, &rail, &6), 4);
        assert!(c.try_settle_reward(&second, &wallet, &rail, &6).is_err());
        assert_eq!(c.policy(&Address::generate(&e), &rail, &1), 2);
        assert_eq!(c.policy(&wallet, &Symbol::new(&e, "voucher"), &1), 2);
        assert!(c.pause(&1));
        assert_eq!(c.policy(&wallet, &rail, &1), 1);
        assert!(c.pause(&0));
        e.ledger().set_timestamp(e.ledger().timestamp() + 86400);
        assert!(c.settle_reward(&second, &wallet, &rail, &10));
        assert_eq!(c.read().spent_total, 20);
        assert_eq!(c.read().spent_today, 10);
        assert!(c.fund(&20));
        assert_eq!(c.read().total_budget, 120);
    }
}
