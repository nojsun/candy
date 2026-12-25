//! Gastronomio game logic.
//!
//! Everything that decides the game lives here: the 6x8 board, item
//! footprints, merge recipes, ingredient spawning, customers, patience,
//! coins, hearts and days. The web front end (three.js) only draws the
//! state and forwards player gestures.
//!
//! No dependencies and no wasm-bindgen: the module exports a tiny C ABI
//! (`gm_*`) and two flat `i32` buffers (state + events) that JavaScript
//! reads straight out of linear memory. That keeps the .wasm a few KB.

pub const COLS: i32 = 6;
pub const ROWS: i32 = 8;
pub const CELLS: usize = (COLS * ROWS) as usize;
pub const MAX_CUSTOMERS: usize = 5;
/// Slot 5 is the delivery rider, called from the store (not a seat).
pub const DELIVERY_SLOT: usize = 5;
pub const SLOTS: usize = 6;
pub const DELIVERY_LOOK: u8 = 8;
pub const DELIVERY_UNLOCK: i32 = 500;
pub const DELIVERY_CALL: i32 = 60;
/// Ints per customer in the state buffer.
pub const CUST_STRIDE: usize = 10;

// --- Upgrades bought in the shop between days ---------------------------------
/// Levels 2 and 4 add a seat (3 -> 5); levels 1, 3 and 5 bring customers sooner.
pub const UP_SEATS: usize = 0;
pub const UP_PATIENCE: usize = 1; // +8% patience per level
pub const UP_SPEED: usize = 2; // ingredients arrive 8% faster per level
pub const UP_TIPS: usize = 3; // +10% coins per level
pub const UP_HEARTS: usize = 4; // +1 max heart per level
pub const UP_FRESH: usize = 5; // +6% chance a spawn comes one tier up
pub const UP_COUNT: usize = 6;
/// Price of each level; the row length is the max level.
pub const UP_COSTS: [&[i32]; UP_COUNT] = [
    &[150, 300, 500, 800, 1200],
    &[60, 130, 240, 400, 650],
    &[60, 130, 240, 400, 650],
    &[80, 170, 300, 480, 750],
    &[120, 250, 420, 650, 950],
    &[70, 150, 270, 430, 680],
];
/// Store prices follow Fibonacci (1, 1, 2, 3, 5, 8...) per buy of the day, capped.
pub const STORE_MAX: i32 = 512;
pub const MODE_NORMAL: i32 = 0;
pub const MODE_TUTORIAL: i32 = 1;
pub const MODE_SANDBOX: i32 = 2;
/// Share of a customer's full patience lost when handed the wrong dish.
pub const WRONG_PENALTY_PCT: i32 = 20;

/// Category of an ingredient chain. `SPECIAL` holds the cross recipes.
pub const CAT_CANDY: u8 = 0;
pub const CAT_VEGGIE: u8 = 1;
pub const CAT_FISH: u8 = 2;
pub const CAT_MEAT: u8 = 3;
pub const CAT_SPECIAL: u8 = 4;
pub const CAT_FRUIT: u8 = 5;
pub const CAT_SALT: u8 = 6;
pub const CAT_COUNT: usize = 7;
/// Categories that have a 5-tier ingredient chain.
pub const CHAINS: [u8; 6] = [CAT_CANDY, CAT_VEGGIE, CAT_FISH, CAT_MEAT, CAT_FRUIT, CAT_SALT];
pub const CHAIN_LEN: u8 = 5;

#[derive(Clone, Copy, Debug)]
pub struct Kind {
    pub cat: u8,
    pub tier: u8,
    pub w: u8,
    pub h: u8,
    /// Kind made by merging two of these, or -1 at the end of a chain.
    pub next: i16,
}

const fn k(cat: u8, tier: u8, w: u8, h: u8, next: i16) -> Kind {
    Kind { cat, tier, w, h, next }
}

/// Item table. The web side keeps its names and models in the same order
/// (web/src/items.js) and checks the count at start-up.
pub const KINDS: [Kind; 70] = [
    // Candy: sugar -> candy -> lollipop -> popsicle -> cake
    k(CAT_CANDY, 1, 1, 1, 1),
    k(CAT_CANDY, 2, 1, 1, 2),
    k(CAT_CANDY, 3, 1, 2, 3),
    k(CAT_CANDY, 4, 1, 2, 4),
    k(CAT_CANDY, 5, 2, 2, -1),
    // Veggies: sprout -> carrot -> tomato -> salad -> veggie pizza
    k(CAT_VEGGIE, 1, 1, 1, 6),
    k(CAT_VEGGIE, 2, 1, 1, 7),
    k(CAT_VEGGIE, 3, 1, 1, 8),
    k(CAT_VEGGIE, 4, 2, 1, 9),
    k(CAT_VEGGIE, 5, 2, 2, -1),
    // Fish: shrimp -> fish -> grilled fish -> sushi -> sushi board
    k(CAT_FISH, 1, 1, 1, 11),
    k(CAT_FISH, 2, 2, 1, 12),
    k(CAT_FISH, 3, 2, 1, 13),
    k(CAT_FISH, 4, 2, 1, 14),
    k(CAT_FISH, 5, 2, 2, -1),
    // Meat: sausage -> drumstick -> steak -> burger -> roast chicken
    k(CAT_MEAT, 1, 1, 1, 16),
    k(CAT_MEAT, 2, 1, 2, 17),
    k(CAT_MEAT, 3, 1, 2, 18),
    k(CAT_MEAT, 4, 1, 2, 19),
    k(CAT_MEAT, 5, 2, 2, -1),
    // Specials (cross recipes, see COMBOS)
    k(CAT_SPECIAL, 4, 2, 2, -1), // seafood plate
    k(CAT_SPECIAL, 4, 2, 2, -1), // steak with salad
    k(CAT_SPECIAL, 3, 1, 1, -1), // shrimp cocktail
    k(CAT_SPECIAL, 3, 2, 1, -1), // hot dog
    k(CAT_SPECIAL, 3, 1, 1, -1), // carrot cake
    k(CAT_SPECIAL, 3, 1, 1, -1), // veggie soup
    k(CAT_SPECIAL, 3, 2, 1, -1), // surf & turf skewer
    k(CAT_SPECIAL, 4, 1, 1, -1), // ice cream sundae
    k(CAT_SPECIAL, 3, 1, 2, -1), // glazed chicken
    k(CAT_SPECIAL, 5, 2, 2, -1), // seafood pizza
    k(CAT_SPECIAL, 5, 2, 2, -1), // bento box
    k(CAT_SPECIAL, 3, 2, 1, -1), // 31 caramelized fish
    k(CAT_SPECIAL, 2, 1, 1, -1), // 32 sweet & sour shrimp
    k(CAT_SPECIAL, 2, 1, 1, -1), // 33 honey sausage
    k(CAT_SPECIAL, 2, 1, 1, -1), // 34 sweet green tea
    k(CAT_SPECIAL, 2, 1, 1, -1), // 35 ketchup
    k(CAT_SPECIAL, 3, 1, 1, -1), // 36 glazed carrots
    k(CAT_SPECIAL, 2, 1, 1, -1), // 37 garlic shrimp
    k(CAT_SPECIAL, 3, 2, 1, -1), // 38 herb fish
    k(CAT_SPECIAL, 2, 1, 1, -1), // 39 herb sausage
    k(CAT_SPECIAL, 4, 2, 1, -1), // 40 fish in tomato sauce
    k(CAT_SPECIAL, 3, 1, 2, -1), // 41 chicken stew
    k(CAT_SPECIAL, 3, 2, 1, -1), // 42 fish with veggies
    k(CAT_SPECIAL, 3, 1, 1, -1), // 43 mint candy
    k(CAT_SPECIAL, 4, 1, 2, -1), // 44 chicken in tomato sauce
    k(CAT_SPECIAL, 3, 2, 2, -1), // 45 paella
    k(CAT_SPECIAL, 3, 1, 1, -1), // 46 tempura
    k(CAT_SPECIAL, 3, 1, 2, -1), // 47 herb chicken
    k(CAT_SPECIAL, 4, 1, 2, -1), // 48 BBQ ribs
    // Fruits: cherry -> strawberry -> apple -> banana -> watermelon
    k(CAT_FRUIT, 1, 1, 1, 50),
    k(CAT_FRUIT, 2, 1, 1, 51),
    k(CAT_FRUIT, 3, 1, 1, 52),
    k(CAT_FRUIT, 4, 2, 1, 53),
    k(CAT_FRUIT, 5, 2, 2, -1),
    // Salt: salt -> salt shaker -> pretzel -> fries -> popcorn
    k(CAT_SALT, 1, 1, 1, 55),
    k(CAT_SALT, 2, 1, 1, 56),
    k(CAT_SALT, 3, 2, 1, 57),
    k(CAT_SALT, 4, 1, 2, 58),
    k(CAT_SALT, 5, 2, 2, -1),
    // Specials with fruit and salt
    k(CAT_SPECIAL, 4, 1, 1, -1), // 59 candy apple
    k(CAT_SPECIAL, 3, 1, 1, -1), // 60 strawberry milkshake
    k(CAT_SPECIAL, 5, 2, 1, -1), // 61 banana split
    k(CAT_SPECIAL, 3, 2, 1, -1), // 62 salted cod
    k(CAT_SPECIAL, 4, 2, 1, -1), // 63 pretzel dog
    k(CAT_SPECIAL, 5, 2, 1, -1), // 64 fish and chips
    k(CAT_SPECIAL, 5, 2, 2, -1), // 65 caramel popcorn
    k(CAT_SPECIAL, 2, 1, 1, -1), // 66 salt-baked shrimp
    k(CAT_SPECIAL, 4, 1, 1, -1), // 67 green juice
    k(CAT_SPECIAL, 5, 2, 1, -1), // 68 banana bread
    k(CAT_SPECIAL, 4, 1, 2, -1), // 69 grilled steak
];

/// Cross-category recipes: (a, b, result). Order of a and b does not matter.
pub const COMBOS: [(u8, u8, u8); 40] = [
    (12, 8, 20),  // grilled fish + salad = seafood plate
    (17, 8, 21),  // steak + salad = steak & salad
    (10, 7, 22),  // shrimp + tomato = shrimp cocktail
    (15, 7, 23),  // sausage + tomato = hot dog
    (6, 1, 24),   // carrot + candy = carrot cake
    (6, 7, 25),   // carrot + tomato = veggie soup
    (10, 15, 26), // shrimp + sausage = surf & turf skewer
    (3, 1, 27),   // popsicle + candy = sundae
    (16, 1, 28),  // drumstick + candy = glazed chicken
    (9, 10, 29),  // veggie pizza + shrimp = seafood pizza
    (13, 8, 30),  // sushi + salad = bento box
    (11, 0, 31),  // fish + sugar = caramelized fish
    (10, 0, 32),  // shrimp + sugar = sweet & sour shrimp
    (15, 0, 33),  // sausage + sugar = honey sausage
    (5, 0, 34),   // sprout + sugar = sweet green tea
    (7, 0, 35),   // tomato + sugar = ketchup
    (6, 0, 36),   // carrot + sugar = glazed carrots
    (10, 5, 37),  // shrimp + sprout = garlic shrimp
    (11, 5, 38),  // fish + sprout = herb fish
    (15, 5, 39),  // sausage + sprout = herb sausage
    (11, 7, 40),  // fish + tomato = fish in tomato sauce
    (16, 6, 41),  // drumstick + carrot = chicken stew
    (11, 6, 42),  // fish + carrot = fish with veggies
    (1, 5, 43),   // candy + sprout = mint candy
    (16, 7, 44),  // drumstick + tomato = chicken in sauce
    (11, 15, 45), // fish + sausage = paella
    (10, 6, 46),  // shrimp + carrot = tempura
    (16, 5, 47),  // drumstick + sprout = herb chicken
    (17, 0, 48),  // steak + sugar = BBQ ribs
    (51, 1, 59),  // apple + candy = candy apple
    (50, 0, 60),  // strawberry + sugar = strawberry milkshake
    (52, 3, 61),  // banana + popsicle = banana split
    (11, 54, 62), // fish + salt = salted cod
    (56, 15, 63), // pretzel + sausage = pretzel dog
    (57, 11, 64), // fries + fish = fish and chips
    (58, 1, 65),  // popcorn + candy = caramel popcorn
    (10, 54, 66), // shrimp + salt = salt-baked shrimp
    (51, 6, 67),  // apple + carrot = green juice
    (52, 0, 68),  // banana + sugar = banana bread
    (17, 54, 69), // steak + salt = grilled steak
];

pub fn chain_kind(cat: u8, tier: u8) -> u8 {
    let start = match cat {
        CAT_FRUIT => 49,
        CAT_SALT => 54,
        c => c * CHAIN_LEN,
    };
    start + tier - 1
}

pub fn value(kind: u8) -> i32 {
    let kd = KINDS[kind as usize];
    let base = match kd.tier {
        1 => 2,
        2 => 6,
        3 => 14,
        4 => 30,
        _ => 64,
    };
    if kd.cat == CAT_SPECIAL {
        match COMBOS.iter().find(|c| c.2 == kind) {
            Some(&(a, b, _)) => value(a) + value(b) + 4 + base / 2,
            None => base,
        }
    } else {
        base
    }
}

pub fn recipe(a: u8, b: u8) -> Option<u8> {
    if a == b {
        let n = KINDS[a as usize].next;
        return if n >= 0 { Some(n as u8) } else { None };
    }
    COMBOS
        .iter()
        .find(|&&(x, y, _)| (x == a && y == b) || (x == b && y == a))
        .map(|c| c.2)
}

// ----------------------------------------------------------------------------
// Events (4 x i32 each)

pub const EV_SPAWN: i32 = 1; // id, kind, -
pub const EV_MERGE: i32 = 2; // new_id, src_id, dst_id
pub const EV_MOVE: i32 = 3; // id, x, y
pub const EV_TRASH: i32 = 4; // id, kind, -
pub const EV_SERVE: i32 = 5; // item_id, slot, kind
pub const EV_ARRIVE: i32 = 6; // slot, -, -
pub const EV_LEAVE: i32 = 7; // slot, happy(1/0), coins earned
pub const EV_HEART: i32 = 8; // hearts left
pub const EV_DAY: i32 = 9; // new day
pub const EV_OVER: i32 = 10; // final coins
pub const EV_FULL: i32 = 11; // board had no room for a spawn
pub const EV_FAIL: i32 = 12; // reason code (FAIL_*), id, -
pub const EV_WRONG: i32 = 13; // slot, patience lost (ms), item kind

pub const FAIL_NO_RECIPE: i32 = 1;
pub const FAIL_NO_SPACE: i32 = 2;
pub const FAIL_NOT_WANTED: i32 = 3;
pub const FAIL_BLOCKED: i32 = 4;

// ----------------------------------------------------------------------------

#[derive(Clone, Copy, Debug)]
pub struct Item {
    pub id: i32,
    pub kind: u8,
    pub x: i32,
    pub y: i32,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Customer {
    pub active: bool,
    pub look: u8,
    pub wants: [i16; 3],
    pub done: [bool; 3],
    pub patience: i32,
    pub patience_max: i32,
}

pub struct Game {
    rng: u32,
    pub cells: [i32; CELLS],
    pub items: Vec<Item>,
    next_id: i32,
    pub coins: i32,
    /// Coins earned this run (spending doesn't lower it): the score.
    pub earned: i32,
    pub hearts: i32,
    pub day: i32,
    pub served_today: i32,
    pub goal: i32,
    pub game_over: bool,
    pub paused: bool,
    pub tutorial: bool,
    pub sandbox: bool,
    /// Waiting in the end-of-day shop (timers stop until it closes).
    pub shop: bool,
    pub ups: [u8; UP_COUNT],
    /// Ingredients bought in the store today (sets the price).
    pub bought_today: u32,
    spawn_timer: i32,
    pub customers: [Customer; SLOTS],
    arrive_timer: [i32; SLOTS],
    pub delivery_unlocked: bool,
    full_cooldown: i32,
    pub events: Vec<i32>,
    state: Vec<i32>,
}

pub const ST_ITEMS: usize = 16;
pub const ST_CUSTOMERS: usize = ST_ITEMS + CELLS * 4;
pub const ST_LEN: usize = ST_CUSTOMERS + SLOTS * CUST_STRIDE;

impl Game {
    pub fn new(seed: u32, tutorial: bool) -> Game {
        Self::with_mode(seed, if tutorial { MODE_TUTORIAL } else { MODE_NORMAL })
    }

    pub fn with_mode(seed: u32, mode: i32) -> Game {
        let tutorial = mode == MODE_TUTORIAL;
        let sandbox = mode == MODE_SANDBOX;
        let mut g = Game {
            rng: seed.max(1),
            cells: [0; CELLS],
            items: Vec::with_capacity(CELLS),
            next_id: 1,
            coins: 0,
            earned: 0,
            hearts: 3,
            day: 1,
            served_today: 0,
            goal: 0,
            game_over: false,
            paused: tutorial,
            tutorial,
            sandbox,
            shop: false,
            ups: [0; UP_COUNT],
            bought_today: 0,
            spawn_timer: 0,
            customers: [Customer::default(); SLOTS],
            delivery_unlocked: false,
            arrive_timer: [1500, 9000, 16000, 4000, 12000, i32::MAX],
            full_cooldown: 0,
            events: Vec::with_capacity(64),
            state: vec![0; ST_LEN],
        };
        if sandbox {
            for (u, costs) in UP_COSTS.iter().enumerate() {
                g.ups[u] = costs.len() as u8;
            }
            g.hearts = g.max_hearts();
            g.delivery_unlocked = true;
        }
        g.goal = g.day_goal();
        if tutorial {
            g.setup_tutorial();
        } else {
            for _ in 0..7 {
                g.spawn_ingredient();
            }
            g.events.clear();
        }
        g
    }

    fn setup_tutorial(&mut self) {
        self.place(0, 1, 4); // sugar
        self.place(0, 3, 4); // sugar
        self.place(1, 0, 6); // candy
        self.place(1, 1, 6); // candy
        self.place(11, 3, 1); // fish (to throw away)
        self.place(6, 5, 6); // carrot
        self.place(15, 4, 7); // sausage
        self.place(10, 0, 1); // shrimp
        self.customers[0] = Customer {
            active: true,
            look: 2,
            wants: [1, 2, -1],
            done: [false, false, true],
            patience: 90_000,
            patience_max: 90_000,
        };
        self.arrive_timer = [i32::MAX; SLOTS];
    }

    // --- random ------------------------------------------------------------
    fn rand(&mut self) -> u32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        x
    }
    fn range(&mut self, n: u32) -> u32 {
        if n == 0 {
            0
        } else {
            self.rand() % n
        }
    }
    fn chance(&mut self, percent: u32) -> bool {
        self.range(100) < percent
    }

    // --- difficulty ----------------------------------------------------------
    fn day_goal(&self) -> i32 {
        3 + self.day * 2
    }
    fn used_cells(&self) -> i32 {
        self.cells.iter().filter(|&&c| c != 0).count() as i32
    }
    /// Time between spawns. It stretches as the board fills, so trashing or
    /// serving actually buys breathing room: normal up to 16 of 48 cells,
    /// about 2x at 28 and 3x at 40.
    fn spawn_interval(&self) -> i32 {
        let base = (2600 - (self.day - 1) * 120).max(1300);
        let base = base * (100 - 8 * self.ups[UP_SPEED] as i32) / 100;
        base * (100 + (self.used_cells() - 16).max(0) * 8) / 100
    }
    pub fn max_customers(&self) -> usize {
        let base = if self.tutorial {
            return 1;
        } else if self.day == 1 && !self.sandbox {
            2
        } else {
            3
        };
        let l = self.ups[UP_SEATS];
        (base + (l >= 2) as usize + (l >= 4) as usize).min(MAX_CUSTOMERS)
    }
    /// Wait before the next customer sits down, shortened by seat levels 1, 3, 5.
    fn arrival_gap(&mut self, base: i32) -> i32 {
        let l = self.ups[UP_SEATS];
        let quick = (l >= 1) as i32 + (l >= 3) as i32 + (l >= 5) as i32;
        (base + self.range(3000) as i32) * (100 - 15 * quick) / 100
    }
    pub fn max_hearts(&self) -> i32 {
        3 + self.ups[UP_HEARTS] as i32
    }

    // --- shop ------------------------------------------------------------------
    /// Price of the next level, or -1 when maxed.
    pub fn up_cost(&self, u: usize) -> i32 {
        match UP_COSTS.get(u) {
            Some(c) => c.get(self.ups[u] as usize).copied().unwrap_or(-1),
            None => -1,
        }
    }
    /// 0 bought, -1 not enough coins, -2 maxed or unknown.
    pub fn buy(&mut self, u: usize) -> i32 {
        let cost = self.up_cost(u);
        if cost < 0 {
            return -2;
        }
        if self.coins < cost {
            return -1;
        }
        self.coins -= cost;
        self.ups[u] += 1;
        if u == UP_HEARTS {
            self.hearts += 1;
        }
        0
    }
    /// Price of the next store ingredient (free in sandbox).
    pub fn store_price(&self) -> i32 {
        if self.sandbox {
            0
        } else {
            let (mut a, mut b) = (1i32, 1i32);
            for _ in 0..self.bought_today.min(20) {
                (a, b) = (b, a + b);
            }
            a.min(STORE_MAX)
        }
    }
    /// Buy a tier-1 ingredient of chain `cat`: its item id, or
    /// -1 not enough coins, -2 no room, -3 chain not open yet.
    pub fn store_buy(&mut self, cat: u8) -> i32 {
        if self.game_over || self.tutorial || !CHAINS[..self.open_chains()].contains(&cat) {
            return -3;
        }
        let price = self.store_price();
        if self.coins < price {
            return -1;
        }
        let kind = chain_kind(cat, 1);
        let spots = self.free_spots(kind);
        if spots.is_empty() {
            return -2;
        }
        let (x, y) = spots[self.range(spots.len() as u32) as usize];
        self.coins -= price;
        self.bought_today += 1;
        let id = self.place(kind, x, y);
        self.ev(EV_SPAWN, id, kind as i32, 0);
        id
    }
    // --- delivery ---------------------------------------------------------------
    /// Unlock delivery in the store: 0 ok, -1 not enough coins, -2 already.
    pub fn unlock_delivery(&mut self) -> i32 {
        if self.delivery_unlocked {
            return -2;
        }
        let cost = if self.sandbox { 0 } else { DELIVERY_UNLOCK };
        if self.coins < cost {
            return -1;
        }
        self.coins -= cost;
        self.delivery_unlocked = true;
        0
    }
    /// Call a delivery rider who orders three top-tier dishes and waits about
    /// as long as three customers would: 0 ok, -1 coins, -2 locked, -3 busy.
    pub fn call_delivery(&mut self) -> i32 {
        if !self.delivery_unlocked || self.tutorial || self.game_over {
            return -2;
        }
        if self.customers[DELIVERY_SLOT].active {
            return -3;
        }
        let cost = if self.sandbox { 0 } else { DELIVERY_CALL };
        if self.coins < cost {
            return -1;
        }
        // The most complex dishes that can be made right now.
        let mut pool = [0u8; KINDS.len()];
        let mut n = 0;
        for k in 0..KINDS.len() as u8 {
            if KINDS[k as usize].tier == 5 && self.kind_open(k, 0) {
                pool[n] = k;
                n += 1;
            }
        }
        if n == 0 {
            return -2;
        }
        self.coins -= cost;
        let mut wants = [-1i16; 3];
        for w in wants.iter_mut() {
            *w = pool[self.range(n as u32) as usize] as i16;
        }
        let mut patience = 3 * (60_000 + 9_000 * 5) * 95 / 100;
        let scale = (100 - (self.day - 1) * 5).max(60);
        patience = patience * scale / 100 * (100 + 8 * self.ups[UP_PATIENCE] as i32) / 100;
        self.customers[DELIVERY_SLOT] = Customer {
            active: true,
            look: DELIVERY_LOOK,
            wants,
            done: [false; 3],
            patience,
            patience_max: patience,
        };
        self.ev(EV_ARRIVE, DELIVERY_SLOT as i32, 0, 0);
        0
    }

    pub fn close_shop(&mut self) {
        self.shop = false;
    }

    // --- board ----------------------------------------------------------------
    fn idx(x: i32, y: i32) -> usize {
        (y * COLS + x) as usize
    }

    pub fn item(&self, id: i32) -> Option<Item> {
        self.items.iter().copied().find(|it| it.id == id)
    }

    /// Whether `kind` fits with its top-left corner at (x, y), treating the
    /// cells of the items in `ignore` as free.
    pub fn fits(&self, kind: u8, x: i32, y: i32, ignore: &[i32]) -> bool {
        let kd = KINDS[kind as usize];
        if x < 0 || y < 0 || x + kd.w as i32 > COLS || y + kd.h as i32 > ROWS {
            return false;
        }
        for dy in 0..kd.h as i32 {
            for dx in 0..kd.w as i32 {
                let c = self.cells[Self::idx(x + dx, y + dy)];
                if c != 0 && !ignore.contains(&c) {
                    return false;
                }
            }
        }
        true
    }

    fn stamp(&mut self, it: Item, value: i32) {
        let kd = KINDS[it.kind as usize];
        for dy in 0..kd.h as i32 {
            for dx in 0..kd.w as i32 {
                self.cells[Self::idx(it.x + dx, it.y + dy)] = value;
            }
        }
    }

    pub fn place(&mut self, kind: u8, x: i32, y: i32) -> i32 {
        let id = self.next_id;
        self.next_id += 1;
        let it = Item { id, kind, x, y };
        self.stamp(it, id);
        self.items.push(it);
        id
    }

    fn remove(&mut self, id: i32) -> Option<Item> {
        let pos = self.items.iter().position(|it| it.id == id)?;
        let it = self.items.swap_remove(pos);
        self.stamp(it, 0);
        Some(it)
    }

    fn ev(&mut self, t: i32, a: i32, b: i32, c: i32) {
        self.events.extend_from_slice(&[t, a, b, c]);
    }

    fn fail(&mut self, code: i32, id: i32) -> i32 {
        self.ev(EV_FAIL, code, id, 0);
        -code
    }

    // --- player actions --------------------------------------------------------
    pub fn move_item(&mut self, id: i32, x: i32, y: i32) -> i32 {
        if self.game_over {
            return -FAIL_BLOCKED;
        }
        let Some(it) = self.item(id) else { return -FAIL_BLOCKED };
        if !self.fits(it.kind, x, y, &[id]) {
            return self.fail(FAIL_BLOCKED, id);
        }
        self.stamp(it, 0);
        let moved = Item { x, y, ..it };
        self.stamp(moved, id);
        if let Some(slot) = self.items.iter_mut().find(|i| i.id == id) {
            *slot = moved;
        }
        self.ev(EV_MOVE, id, x, y);
        0
    }

    /// Anchors whose footprint covers the given item's top-left cell.
    fn anchors_over(&self, kind: u8, it: Item, out: &mut Vec<(i32, i32)>) {
        let kd = KINDS[kind as usize];
        for dy in 0..kd.h as i32 {
            for dx in 0..kd.w as i32 {
                out.push((it.x - dx, it.y - dy));
            }
        }
    }

    pub fn merge(&mut self, src: i32, dst: i32) -> i32 {
        if self.game_over || src == dst {
            return -FAIL_BLOCKED;
        }
        let (Some(a), Some(b)) = (self.item(src), self.item(dst)) else {
            return -FAIL_BLOCKED;
        };
        let Some(result) = recipe(a.kind, b.kind) else {
            return self.fail(FAIL_NO_RECIPE, src);
        };
        let ignore = [src, dst];
        let mut cand = Vec::with_capacity(16);
        self.anchors_over(result, b, &mut cand);
        self.anchors_over(result, a, &mut cand);
        let spot = cand
            .into_iter()
            .find(|&(x, y)| self.fits(result, x, y, &ignore))
            .or_else(|| {
                // Nearest free spot to the target.
                let mut best = None;
                let mut best_d = i32::MAX;
                for y in 0..ROWS {
                    for x in 0..COLS {
                        if self.fits(result, x, y, &ignore) {
                            let d = (x - b.x).abs() + (y - b.y).abs();
                            if d < best_d {
                                best_d = d;
                                best = Some((x, y));
                            }
                        }
                    }
                }
                best
            });
        let Some((x, y)) = spot else {
            return self.fail(FAIL_NO_SPACE, src);
        };
        self.remove(src);
        self.remove(dst);
        let id = self.place(result, x, y);
        self.ev(EV_MERGE, id, src, dst);
        id
    }

    pub fn trash(&mut self, id: i32) -> i32 {
        if self.game_over {
            return -FAIL_BLOCKED;
        }
        match self.remove(id) {
            Some(it) => {
                self.ev(EV_TRASH, id, it.kind as i32, 0);
                0
            }
            None => -FAIL_BLOCKED,
        }
    }

    pub fn serve(&mut self, id: i32, slot: usize) -> i32 {
        if self.game_over || self.shop || slot >= SLOTS {
            return -FAIL_BLOCKED;
        }
        let Some(it) = self.item(id) else { return -FAIL_BLOCKED };
        let c = self.customers[slot];
        if !c.active {
            return self.fail(FAIL_NOT_WANTED, id);
        }
        let Some(i) = (0..3).find(|&i| c.wants[i] == it.kind as i16 && !c.done[i]) else {
            // Wrong dish: the customer gets annoyed and loses patience.
            let lost = if self.tutorial { 0 } else { (c.patience_max * WRONG_PENALTY_PCT / 100).max(4000) };
            self.customers[slot].patience = (c.patience - lost).max(1);
            self.ev(EV_WRONG, slot as i32, lost, it.kind as i32);
            return self.fail(FAIL_NOT_WANTED, id);
        };
        self.remove(id);
        self.customers[slot].done[i] = true;
        self.ev(EV_SERVE, id, slot as i32, it.kind as i32);
        let c = self.customers[slot];
        let complete = (0..3).all(|i| c.wants[i] < 0 || c.done[i]);
        if complete {
            let mut pay = 0;
            for w in c.wants {
                if w >= 0 {
                    pay += value(w as u8);
                }
            }
            // Tip up to +50% for a quick service.
            let tip = pay * c.patience.max(0) / c.patience_max.max(1) / 2;
            pay += tip;
            pay = pay * (100 + 10 * self.ups[UP_TIPS] as i32) / 100;
            if slot == DELIVERY_SLOT {
                pay = pay * 3 / 2; // delivery bonus
            }
            self.coins += pay;
            self.earned += pay;
            self.customers[slot].active = false;
            self.arrive_timer[slot] = if slot == DELIVERY_SLOT { i32::MAX } else { self.arrival_gap(2500) };
            self.ev(EV_LEAVE, slot as i32, 1, pay);
            if !self.tutorial {
                self.served_today += 1;
                if self.served_today >= self.goal {
                    self.day += 1;
                    self.served_today = 0;
                    self.goal = self.day_goal();
                    self.hearts = (self.hearts + 1).min(self.max_hearts());
                    self.bought_today = 0;
                    // Normal games stop at the shop until the player closes it.
                    self.shop = !self.sandbox;
                    self.ev(EV_DAY, self.day, self.hearts, 0);
                }
            }
        }
        0
    }

    // --- simulation ------------------------------------------------------------
    pub fn tick(&mut self, dt: i32) {
        if self.paused || self.game_over || self.shop {
            return;
        }
        let dt = dt.clamp(0, 250);
        self.spawn_timer += dt;
        if self.spawn_timer >= self.spawn_interval() {
            self.spawn_timer = 0;
            self.spawn_ingredient();
        }
        if self.full_cooldown > 0 {
            self.full_cooldown -= dt;
        }
        let max = self.max_customers();
        for slot in 0..SLOTS {
            if self.customers[slot].active {
                self.customers[slot].patience -= dt;
                if self.customers[slot].patience <= 0 {
                    self.customers[slot].active = false;
                    self.arrive_timer[slot] = if slot == DELIVERY_SLOT { i32::MAX } else { self.arrival_gap(3000) };
                    self.ev(EV_LEAVE, slot as i32, 0, 0);
                    // A missed delivery costs only its fee; sandbox has no hearts to lose.
                    if self.sandbox || slot == DELIVERY_SLOT {
                        continue;
                    }
                    self.hearts -= 1;
                    self.ev(EV_HEART, self.hearts, 0, 0);
                    if self.hearts <= 0 {
                        self.game_over = true;
                        self.ev(EV_OVER, self.earned, self.day, 0);
                        return;
                    }
                }
            } else if slot < max {
                self.arrive_timer[slot] -= dt;
                if self.arrive_timer[slot] <= 0 {
                    self.new_customer(slot);
                }
            }
        }
    }

    /// Chains in play: fruit joins on day 2, salt on day 3.
    fn open_chains(&self) -> usize {
        if self.sandbox {
            return CHAINS.len();
        }
        4 + (self.day >= 2) as usize + (self.day >= 3) as usize
    }

    /// Whether every base ingredient of `kind` is in play yet.
    fn kind_open(&self, kind: u8, depth: u8) -> bool {
        let kd = KINDS[kind as usize];
        if kd.cat != CAT_SPECIAL {
            return CHAINS[..self.open_chains()].contains(&kd.cat);
        }
        depth < 3
            && COMBOS
                .iter()
                .find(|c| c.2 == kind)
                .map_or(false, |&(a, b, _)| self.kind_open(a, depth + 1) && self.kind_open(b, depth + 1))
    }

    fn random_order(&mut self, max_tier: u8) -> i16 {
        let d = if self.sandbox { 5 } else { self.day };
        if d >= 2 && self.chance(14 + 4 * d.min(5) as u32) {
            let mut pool = [0u8; COMBOS.len()];
            let mut n = 0;
            for &(_, _, r) in COMBOS.iter() {
                if KINDS[r as usize].tier <= max_tier && self.kind_open(r, 0) {
                    pool[n] = r;
                    n += 1;
                }
            }
            if n > 0 {
                return pool[self.range(n as u32) as usize] as i16;
            }
        }
        let cat = CHAINS[self.range(self.open_chains() as u32) as usize];
        // Lower tiers are more common.
        let span = (max_tier - 1) as u32; // tiers 2..=max_tier
        let r = self.range(span * (span + 1) / 2);
        let mut acc = 0;
        let mut tier = 2;
        for t in 0..span {
            acc += span - t;
            if r < acc {
                tier = 2 + t as u8;
                break;
            }
        }
        chain_kind(cat, tier) as i16
    }

    fn new_customer(&mut self, slot: usize) {
        let d = if self.sandbox { self.day.max(3) } else { self.day };
        let max_tier = (2 + d).min(5) as u8;
        let a = self.random_order(max_tier);
        let two = d >= 2 && self.chance(30 + 5 * d.min(6) as u32);
        let b = if two {
            let mut b = self.random_order(max_tier.min(4));
            if b == a && KINDS[a as usize].tier >= 4 {
                b = chain_kind(self.range(4) as u8, 2) as i16;
            }
            b
        } else {
            -1
        };
        let mut patience = 60_000;
        for w in [a, b] {
            if w >= 0 {
                patience += 9_000 * KINDS[w as usize].tier as i32;
            }
        }
        let scale = (100 - (self.day - 1) * 5).max(60);
        patience = patience * scale / 100;
        patience = patience * (100 + 8 * self.ups[UP_PATIENCE] as i32) / 100;
        let look = self.range(8) as u8;
        self.customers[slot] = Customer {
            active: true,
            look,
            wants: [a, b, -1],
            done: [false, b < 0, true],
            patience,
            patience_max: patience,
        };
        self.ev(EV_ARRIVE, slot as i32, 0, 0);
    }

    /// Tier-1 "units" of each chain an ordered dish takes to make.
    fn add_need(kind: u8, need: &mut [i32; CAT_COUNT], depth: u8) {
        let kd = KINDS[kind as usize];
        if kd.cat != CAT_SPECIAL {
            need[kd.cat as usize] += 1 << (kd.tier - 1);
        } else if depth < 3 {
            if let Some(&(a, b, _)) = COMBOS.iter().find(|c| c.2 == kind) {
                Self::add_need(a, need, depth + 1);
                Self::add_need(b, need, depth + 1);
            }
        }
    }

    pub fn spawn_ingredient(&mut self) -> i32 {
        // What do open orders still need, minus what is already on the board?
        let mut need = [0i32; CAT_COUNT];
        for c in self.customers {
            if c.active {
                for i in 0..3 {
                    if c.wants[i] >= 0 && !c.done[i] {
                        Self::add_need(c.wants[i] as u8, &mut need, 0);
                    }
                }
            }
        }
        let mut deficit = need;
        for it in &self.items {
            let kd = KINDS[it.kind as usize];
            if kd.cat != CAT_SPECIAL {
                deficit[kd.cat as usize] -= 1 << (kd.tier - 1);
            }
        }
        let short: i32 = deficit.iter().map(|d| (*d).max(0)).sum();
        let wanted: i32 = need.iter().sum();
        // Over half full: only bring what the open orders still lack.
        let crowded = self.used_cells() * 2 >= CELLS as i32 && !self.tutorial;
        if crowded && short == 0 {
            return 0;
        }
        let cat = if short > 0 && (crowded || self.chance(92)) {
            // Weighted by how much is missing.
            let mut r = self.range(short as u32) as i32;
            let mut pick = 0;
            for (c, d) in deficit.iter().enumerate() {
                let d = (*d).max(0);
                if r < d {
                    pick = c;
                    break;
                }
                r -= d;
            }
            pick as u8
        } else if wanted > 0 && self.chance(75) {
            let mut r = self.range(wanted as u32) as i32;
            let mut pick = 0;
            for (c, d) in need.iter().enumerate() {
                if r < *d {
                    pick = c;
                    break;
                }
                r -= d;
            }
            pick as u8
        } else {
            CHAINS[self.range(self.open_chains() as u32) as usize]
        };
        let tier = if self.chance(22 + 6 * self.ups[UP_FRESH] as u32) { 2 } else { 1 };
        let mut kind = chain_kind(cat, tier);
        let mut spots = self.free_spots(kind);
        if spots.is_empty() && tier == 2 {
            kind = chain_kind(cat, 1);
            spots = self.free_spots(kind);
        }
        if spots.is_empty() {
            if self.full_cooldown <= 0 {
                self.full_cooldown = 6000;
                self.ev(EV_FULL, 0, 0, 0);
            }
            return 0;
        }
        let (x, y) = spots[self.range(spots.len() as u32) as usize];
        let id = self.place(kind, x, y);
        self.ev(EV_SPAWN, id, kind as i32, 0);
        id
    }

    fn free_spots(&self, kind: u8) -> Vec<(i32, i32)> {
        let mut v = Vec::new();
        for y in 0..ROWS {
            for x in 0..COLS {
                if self.fits(kind, x, y, &[]) {
                    v.push((x, y));
                }
            }
        }
        v
    }

    // --- state export -------------------------------------------------------------
    pub fn write_state(&mut self) -> &[i32] {
        let spawn = self.spawn_timer * 1000 / self.spawn_interval().max(1);
        let maxc = self.max_customers() as i32;
        let max_hearts = self.max_hearts();
        // 0 locked, 1 unlocked and free to call, 2 a rider is waiting.
        let delivery = if self.customers[DELIVERY_SLOT].active { 2 } else { self.delivery_unlocked as i32 };
        let s = &mut self.state;
        s.iter_mut().for_each(|v| *v = 0);
        s[0] = self.coins;
        s[1] = self.hearts;
        s[2] = self.day;
        s[3] = self.served_today;
        s[4] = self.goal;
        s[5] = self.game_over as i32;
        s[6] = spawn;
        s[7] = self.items.len() as i32;
        s[8] = maxc;
        s[9] = self.paused as i32;
        s[10] = self.tutorial as i32;
        s[11] = self.sandbox as i32;
        s[12] = self.shop as i32;
        s[13] = max_hearts;
        s[14] = self.earned;
        s[15] = delivery;
        for (i, it) in self.items.iter().enumerate() {
            let o = ST_ITEMS + i * 4;
            s[o] = it.id;
            s[o + 1] = it.kind as i32;
            s[o + 2] = it.x;
            s[o + 3] = it.y;
        }
        for (i, c) in self.customers.iter().enumerate() {
            let o = ST_CUSTOMERS + i * CUST_STRIDE;
            s[o] = c.active as i32;
            s[o + 1] = c.look as i32;
            for j in 0..3 {
                s[o + 2 + j] = c.wants[j] as i32;
                s[o + 5 + j] = c.done[j] as i32;
            }
            s[o + 8] = c.patience.max(0);
            s[o + 9] = c.patience_max;
        }
        &self.state
    }
}

// ============================================================================
// C ABI for the web build. Single-threaded wasm, so one global game.

static mut GAME: Option<Game> = None;

fn game() -> &'static mut Game {
    // SAFETY: wasm32 build is single-threaded and the JS side never re-enters.
    unsafe {
        let g = &mut *core::ptr::addr_of_mut!(GAME);
        g.get_or_insert_with(|| Game::new(1, false))
    }
}

#[no_mangle]
pub extern "C" fn gm_init(seed: u32, tutorial: i32) {
    // SAFETY: see `game`.
    unsafe {
        *core::ptr::addr_of_mut!(GAME) = Some(Game::with_mode(seed, tutorial));
    }
}
#[no_mangle]
pub extern "C" fn gm_up_count() -> i32 {
    UP_COUNT as i32
}
#[no_mangle]
pub extern "C" fn gm_up_level(u: i32) -> i32 {
    game().ups.get(u as usize).map_or(0, |&l| l as i32)
}
#[no_mangle]
pub extern "C" fn gm_up_max(u: i32) -> i32 {
    UP_COSTS.get(u as usize).map_or(0, |c| c.len() as i32)
}
#[no_mangle]
pub extern "C" fn gm_up_cost(u: i32) -> i32 {
    game().up_cost(u as usize)
}
#[no_mangle]
pub extern "C" fn gm_buy(u: i32) -> i32 {
    game().buy(u as usize)
}
#[no_mangle]
pub extern "C" fn gm_store_price() -> i32 {
    game().store_price()
}
#[no_mangle]
pub extern "C" fn gm_store_buy(cat: i32) -> i32 {
    game().store_buy(cat.clamp(0, 255) as u8)
}
/// Chains open now, in CHAINS order (fruit from day 2, salt from day 3).
#[no_mangle]
pub extern "C" fn gm_open_chains() -> i32 {
    game().open_chains() as i32
}
#[no_mangle]
pub extern "C" fn gm_unlock_delivery() -> i32 {
    game().unlock_delivery()
}
#[no_mangle]
pub extern "C" fn gm_call_delivery() -> i32 {
    game().call_delivery()
}
#[no_mangle]
pub extern "C" fn gm_delivery_prices() -> i32 {
    let g = game();
    if g.sandbox { 0 } else { DELIVERY_UNLOCK | (DELIVERY_CALL << 16) }
}
#[no_mangle]
pub extern "C" fn gm_close_shop() {
    game().close_shop()
}
/// Test hook: add coins.
#[no_mangle]
pub extern "C" fn gm_add_coins(n: i32) {
    game().coins += n;
}
#[no_mangle]
pub extern "C" fn gm_tick(dt_ms: i32) {
    game().tick(dt_ms)
}
#[no_mangle]
pub extern "C" fn gm_move(id: i32, x: i32, y: i32) -> i32 {
    game().move_item(id, x, y)
}
#[no_mangle]
pub extern "C" fn gm_merge(src: i32, dst: i32) -> i32 {
    game().merge(src, dst)
}
#[no_mangle]
pub extern "C" fn gm_trash(id: i32) -> i32 {
    game().trash(id)
}
#[no_mangle]
pub extern "C" fn gm_serve(id: i32, slot: i32) -> i32 {
    game().serve(id, slot.max(0) as usize)
}
#[no_mangle]
pub extern "C" fn gm_set_paused(p: i32) {
    game().paused = p != 0
}
#[no_mangle]
pub extern "C" fn gm_can_fit(kind: i32, x: i32, y: i32, ignore: i32) -> i32 {
    game().fits(kind as u8, x, y, &[ignore]) as i32
}
#[no_mangle]
pub extern "C" fn gm_recipe(a: i32, b: i32) -> i32 {
    recipe(a as u8, b as u8).map(|r| r as i32).unwrap_or(-1)
}
#[no_mangle]
pub extern "C" fn gm_state_ptr() -> *const i32 {
    game().write_state().as_ptr()
}
#[no_mangle]
pub extern "C" fn gm_state_len() -> i32 {
    ST_LEN as i32
}
#[no_mangle]
pub extern "C" fn gm_events_ptr() -> *const i32 {
    game().events.as_ptr()
}
#[no_mangle]
pub extern "C" fn gm_events_len() -> i32 {
    game().events.len() as i32
}
#[no_mangle]
pub extern "C" fn gm_events_clear() {
    game().events.clear()
}
#[no_mangle]
pub extern "C" fn gm_kind_count() -> i32 {
    KINDS.len() as i32
}
/// cat | tier<<4 | w<<8 | h<<12 | (next+1)<<16
#[no_mangle]
pub extern "C" fn gm_kind_info(kind: i32) -> i32 {
    let kd = KINDS[kind as usize];
    kd.cat as i32
        | (kd.tier as i32) << 4
        | (kd.w as i32) << 8
        | (kd.h as i32) << 12
        | (kd.next as i32 + 1) << 16
}
#[no_mangle]
pub extern "C" fn gm_kind_value(kind: i32) -> i32 {
    value(kind as u8)
}
#[no_mangle]
pub extern "C" fn gm_combo_count() -> i32 {
    COMBOS.len() as i32
}
/// a | b<<8 | result<<16
#[no_mangle]
pub extern "C" fn gm_combo(i: i32) -> i32 {
    let (a, b, r) = COMBOS[i as usize];
    a as i32 | (b as i32) << 8 | (r as i32) << 16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chains_are_consistent() {
        for (i, kd) in KINDS.iter().enumerate() {
            if kd.next >= 0 {
                let n = KINDS[kd.next as usize];
                assert_eq!(n.cat, kd.cat, "kind {i}");
                assert_eq!(n.tier, kd.tier + 1, "kind {i}");
            }
        }
        assert_eq!(chain_kind(CAT_MEAT, 5), 19);
        assert_eq!(chain_kind(CAT_FRUIT, 1), 49);
        assert_eq!(chain_kind(CAT_SALT, 5), 58);
        for &c in CHAINS.iter() {
            for t in 1..5 {
                assert_eq!(KINDS[chain_kind(c, t) as usize].next, chain_kind(c, t + 1) as i16);
                assert_eq!(KINDS[chain_kind(c, t) as usize].cat, c);
            }
        }
    }

    #[test]
    fn merge_two_sugars_makes_candy() {
        let mut g = Game::new(7, true);
        let sugars: Vec<i32> = g.items.iter().filter(|i| i.kind == 0).map(|i| i.id).collect();
        let id = g.merge(sugars[0], sugars[1]);
        assert!(id > 0);
        assert_eq!(g.item(id).unwrap().kind, 1);
        assert_eq!(g.items.iter().filter(|i| i.kind == 0).count(), 0);
    }

    #[test]
    fn tall_result_needs_room() {
        let mut g = Game::new(3, true);
        g.items.clear();
        g.cells = [0; CELLS];
        let a = g.place(1, 0, 7);
        let b = g.place(1, 1, 7);
        // Lollipop is 1x2: bottom row only has height 1, so it must go up.
        let id = g.merge(a, b);
        let it = g.item(id).unwrap();
        assert_eq!(it.kind, 2);
        assert_eq!(it.y, 6);
        assert!(g.fits(0, 0, 7, &[]) || g.fits(0, 1, 7, &[]));
    }

    #[test]
    fn full_board_blocks_big_merge() {
        let mut g = Game::new(3, true);
        g.items.clear();
        g.cells = [0; CELLS];
        // Fill board with shrimp except two popsicles (1x2) side by side.
        let a = g.place(3, 0, 0);
        let b = g.place(3, 1, 0);
        for y in 0..ROWS {
            for x in 0..COLS {
                if g.fits(10, x, y, &[]) {
                    g.place(10, x, y);
                }
            }
        }
        // Cake is 2x2 and fits exactly where the popsicles were.
        assert!(g.merge(a, b) > 0);
        // Two cakes cannot merge (end of chain).
        let cakes: Vec<i32> = g.items.iter().filter(|i| i.kind == 4).map(|i| i.id).collect();
        assert_eq!(cakes.len(), 1);
    }

    #[test]
    fn combo_and_serve_flow() {
        assert_eq!(recipe(8, 12), Some(20));
        assert_eq!(recipe(1, 6), Some(24));
        assert_eq!(recipe(1, 10), None);
        for (i, x) in COMBOS.iter().enumerate() {
            for y in &COMBOS[i + 1..] {
                let same = (x.0 == y.0 && x.1 == y.1) || (x.0 == y.1 && x.1 == y.0);
                assert!(!same && x.2 != y.2, "duplicate combo {x:?} {y:?}");
            }
            assert!(KINDS[x.0 as usize].next != x.1 as i16 || x.0 != x.1);
        }
        for &(a, b, r) in COMBOS.iter() {
            assert_eq!(KINDS[r as usize].cat, CAT_SPECIAL);
            assert_ne!(a, b);
            assert_eq!(recipe(b, a), Some(r));
        }
        let mut g = Game::new(9, true);
        let candy = g.items.iter().find(|i| i.kind == 1).unwrap().id;
        assert_eq!(g.serve(candy, 0), 0);
        assert!(g.customers[0].active);
        let candies: Vec<i32> = g.items.iter().filter(|i| i.kind == 1).map(|i| i.id).collect();
        assert_eq!(candies.len(), 1);
        let s: Vec<i32> = g.items.iter().filter(|i| i.kind == 0).map(|i| i.id).collect();
        let c2 = g.merge(s[0], s[1]);
        let lolly = g.merge(c2, candies[0]);
        assert_eq!(g.item(lolly).unwrap().kind, 2);
        assert_eq!(g.serve(lolly, 0), 0);
        assert!(!g.customers[0].active);
        assert!(g.coins > 0);
    }

    #[test]
    fn wrong_dish_costs_patience() {
        let mut g = Game::new(5, false);
        g.customers[0] = Customer { active: true, look: 0, wants: [4, -1, -1], done: [false, true, true], patience: 60_000, patience_max: 60_000 };
        let id = g.items[0].id;
        assert!(g.serve(id, 0) < 0);
        assert_eq!(g.customers[0].patience, 48_000);
        assert!(g.item(id).is_some(), "the dish stays on the board");
        assert!(g.events.chunks(4).any(|e| e[0] == EV_WRONG && e[1] == 0 && e[2] == 12_000));
    }

    #[test]
    fn long_simulation_is_stable() {
        let mut g = Game::new(12345, false);
        for _ in 0..20_000 {
            g.tick(100);
            g.events.clear();
            if g.game_over {
                break;
            }
        }
        assert!(g.game_over, "nobody serves, so hearts run out");
        assert!(g.items.len() <= CELLS);
    }
}

#[cfg(test)]
mod fuzz {
    use super::*;

    #[test]
    fn shop_and_sandbox() {
        let mut g = Game::new(4, false);
        assert_eq!(g.max_customers(), 2);
        g.day = 2;
        assert_eq!(g.max_customers(), 3);
        assert_eq!(g.buy(UP_SEATS), -1, "no coins yet");
        g.coins = 10_000;
        let mut seats = vec![];
        for _ in 0..5 {
            assert_eq!(g.buy(UP_SEATS), 0);
            seats.push(g.max_customers());
        }
        assert_eq!(seats, [3, 4, 4, 5, 5]);
        assert_eq!(g.buy(UP_SEATS), -2, "maxed");
        assert_eq!(g.coins, 10_000 - 2950);
        for u in 0..UP_COUNT { assert_eq!(UP_COSTS[u].len(), 5, "every upgrade has 5 levels"); }
        g.buy(UP_HEARTS);
        assert_eq!((g.hearts, g.max_hearts()), (4, 4));
        // The shop stops time.
        g.shop = true;
        let p = g.items.len();
        g.tick(5000);
        assert_eq!(g.items.len(), p);
        g.close_shop();

        // Store: price doubles up to the cap, resets with the day.
        let mut st = Game::new(21, false);
        st.coins = 5000;
        let mut prices = vec![];
        for _ in 0..16 {
            prices.push(st.store_price());
            let before = st.items.len();
            if st.store_buy(CAT_CANDY) > 0 { assert_eq!(st.items.len(), before + 1); }
        }
        assert_eq!(&prices, &[1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 512, 512]);
        assert_eq!(st.store_buy(CAT_SALT), -3, "salt opens on day 3");

        let mut s = Game::with_mode(9, MODE_SANDBOX);
        assert_eq!(s.max_customers(), 5);
        assert_eq!(s.open_chains(), CHAINS.len());
        for _ in 0..3000 { s.tick(200); }
        assert!(!s.game_over, "sandbox never ends");
        // Delivery: unlock, call, three top-tier dishes, long wait, no heart lost.
        let mut d = Game::new(55, false);
        d.coins = 1000;
        assert_eq!(d.call_delivery(), -2, "locked");
        assert_eq!(d.unlock_delivery(), 0);
        assert_eq!(d.call_delivery(), 0);
        assert_eq!(d.call_delivery(), -3, "one at a time");
        assert_eq!(d.coins, 1000 - DELIVERY_UNLOCK - DELIVERY_CALL);
        let r = d.customers[DELIVERY_SLOT];
        assert!(r.wants.iter().all(|&w| w >= 0 && KINDS[w as usize].tier == 5));
        assert!(r.patience > 250_000, "{}", r.patience);
        let hearts = d.hearts;
        for c in d.customers.iter_mut().take(MAX_CUSTOMERS) { c.active = false; }
        d.arrive_timer = [i32::MAX; SLOTS];
        for _ in 0..4000 { d.tick(100); }
        assert!(!d.customers[DELIVERY_SLOT].active);
        assert_eq!(d.hearts, hearts, "missed delivery costs no heart");
        // A crowded board slows spawns down.
        let mut c = Game::new(31, false);
        let calm = c.spawn_interval();
        for x in 0..COLS { for y in 0..5 { if c.cells[Game::idx(x, y)] == 0 { c.place(0, x, y); } } }
        assert!(c.spawn_interval() > calm * 2, "{} vs {}", c.spawn_interval(), calm);
        assert_eq!(s.hearts, 8);
    }

    /// Random player: merges, moves, serves, trashes. Must never panic and
    /// the board must stay consistent with the item list.
    #[test]
    fn random_play_never_panics() {
        for seed in 1..300u32 {
            let mode = (seed % 3) as i32 * 2 % 3; // normal and sandbox, some tutorial
            let mut g = Game::with_mode(seed * 7919, mode);
            g.paused = false;
            let mut r = seed;
            let mut next = || { r ^= r << 13; r ^= r >> 17; r ^= r << 5; r };
            for _ in 0..3000 {
                g.tick(200);
                if g.shop {
                    g.coins += (next() % 400) as i32;
                    g.buy((next() % 7) as usize);
                    if next() % 3 == 0 { g.close_shop(); }
                }
                if g.items.len() >= 2 {
                    let a = g.items[(next() as usize) % g.items.len()].id;
                    let b = g.items[(next() as usize) % g.items.len()].id;
                    match next() % 5 {
                        0 | 1 => { g.merge(a, b); }
                        2 => { g.move_item(a, (next() % 6) as i32, (next() % 8) as i32); }
                        3 => { g.serve(a, (next() % 7) as usize); }
                        4 if next() % 50 == 0 => { g.coins += 600; g.unlock_delivery(); g.call_delivery(); }
                        _ => { if next() % 4 == 0 { g.trash(a); } }
                    }
                }
                g.events.clear();
                g.write_state();
                let mut count = 0;
                for c in g.cells { if c != 0 { count += 1; } }
                let area: i32 = g.items.iter().map(|i| (KINDS[i.kind as usize].w * KINDS[i.kind as usize].h) as i32).sum();
                assert_eq!(count, area, "seed {seed}");
                if g.game_over { break; }
            }
        }
    }
}

/// Test hook: jump to a later day (used by the layout checks).
#[no_mangle]
pub extern "C" fn gm_set_day(day: i32) {
    let g = game();
    g.day = day.max(1);
    g.goal = g.day_goal();
}

/// Test hook: finish the current day as if its goal was met.
#[no_mangle]
pub extern "C" fn gm_end_day() {
    let g = game();
    g.day += 1;
    g.served_today = 0;
    g.goal = g.day_goal();
    g.shop = !g.sandbox;
    g.bought_today = 0;
    g.ev(EV_DAY, g.day, g.hearts, 0);
}

/// Spend coins on something the web side sells (decor): 1 if paid.
#[no_mangle]
pub extern "C" fn gm_spend(n: i32) -> i32 {
    let g = game();
    if n < 0 || g.coins < n {
        return 0;
    }
    g.coins -= n;
    1
}
