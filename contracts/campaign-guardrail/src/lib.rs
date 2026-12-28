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

    pub fn pause(env: Env, paused: bool) -> bool {
        let mut p = Self::read(env.clone());
        p.admin.require_auth();
        p.paused = paused;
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
