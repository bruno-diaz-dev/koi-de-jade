/*
 * Koi de Jade: game configuration.
 *
 * Every probability and payout of the simulator lives here, so the simulated
 * RTP can be tuned without touching the engine or the graphics. After any
 * change, measure it again with:  node tools/simulate.js 2000000
 *
 * Entertainment only: the money shown is fictitious. Nothing is wagered
 * and nothing can be won or cashed out.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory();
    else root.SLOT_CONFIG = factory();
}(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const REELS = 5;
    const ROWS = 3;

    // Symbol catalogue. `tier` only drives presentation (size of the glow).
    const SYMBOLS = {
        KOI:     { name: "Koi Dorado",        tier: "top"  },
        KOHAKU:  { name: "Koi Kohaku",        tier: "high" },
        TURTLE:  { name: "Tortuga de Jade",   tier: "high" },
        LOTUS:   { name: "Flor de Loto",      tier: "mid"  },
        LANTERN: { name: "Linterna de Seda",  tier: "mid"  },
        A:       { name: "Sello A",           tier: "low"  },
        K:       { name: "Sello K",           tier: "low"  },
        Q:       { name: "Sello Q",           tier: "low"  },
        J:       { name: "Sello J",           tier: "low"  },
        WILD:    { name: "Comodín (WILD)",    tier: "special" },
        COIN:    { name: "Moneda de la Fortuna", tier: "special" },
    };

    // Line pays, as multiples of the LINE bet (total bet / 20), for 3, 4 and 5
    // matching symbols from the leftmost reel. WILD substitutes every symbol
    // except COIN, and five WILDs pay their own line. Every value is even: the
    // smallest bets split into 12.5 centavos per line, so even multiples keep
    // every prize a whole number of centavos.
    const PAYTABLE = {
        WILD:    { 3: 172, 4: 688, 5: 3440 },
        KOI:     { 3: 112, 4: 448, 5: 1720 },
        KOHAKU:  { 3: 78,  4: 276, 5: 1118 },
        TURTLE:  { 3: 56,  4: 224, 5: 774 },
        LOTUS:   { 3: 40,  4: 138, 5: 448 },
        LANTERN: { 3: 30,  4: 104, 5: 344 },
        A:       { 3: 18,  4: 60,  5: 172 },
        K:       { 3: 18,  4: 48,  5: 138 },
        Q:       { 3: 16,  4: 40,  5: 112 },
        J:       { 3: 16,  4: 38,  5: 86 },
    };

    // Symbol weights per reel. Each cell is drawn independently from its
    // reel's table, so a weight / sum is the chance of that symbol in a cell.
    // WILD only appears on reels 2, 3 and 4.
    const BASE_WEIGHTS = [
        { KOI: 3, KOHAKU: 4, TURTLE: 5, LOTUS: 8, LANTERN: 8, A: 15, K: 15, Q: 16, J: 16, WILD: 0, COIN: 13 },
        { KOI: 3, KOHAKU: 4, TURTLE: 5, LOTUS: 8, LANTERN: 8, A: 15, K: 15, Q: 16, J: 16, WILD: 3, COIN: 13 },
        { KOI: 3, KOHAKU: 4, TURTLE: 5, LOTUS: 8, LANTERN: 8, A: 15, K: 15, Q: 16, J: 16, WILD: 3, COIN: 13 },
        { KOI: 3, KOHAKU: 4, TURTLE: 5, LOTUS: 8, LANTERN: 8, A: 15, K: 15, Q: 16, J: 16, WILD: 3, COIN: 13 },
        { KOI: 3, KOHAKU: 4, TURTLE: 5, LOTUS: 8, LANTERN: 8, A: 15, K: 15, Q: 16, J: 16, WILD: 0, COIN: 13 },
    ];

    // Coins. Every coin shows a credit value or a jackpot. In the base game a
    // credit coin can carry a coloured gem: jade, ruby or sapphire. Each gem
    // drops into the pot of its colour.
    const COIN = {
        values: [
            { mult: 1,  weight: 36 },
            { mult: 2,  weight: 28 },
            { mult: 3,  weight: 16 },
            { mult: 5,  weight: 9 },
            { mult: 8,  weight: 5 },
            { mult: 10, weight: 3 },
            { mult: 15, weight: 1.5 },
            { jackpot: "MINI",  weight: 1.6 },
            { jackpot: "MINOR", weight: 0.6 },
            { jackpot: "MAJOR", weight: 0.12 },
        ],
        // Gem of a base game credit coin. Bonus coins are always plain gold.
        colors: { gold: 94, jade: 2, red: 2, blue: 2 },
    };

    // The three pots above the reels. Every gem that lands adds one drop to
    // its pot. When the bonus starts, each pot opens with a chance that grows
    // with its level; a full pot always opens. An open pot empties; a closed
    // one keeps its drops for the next bonus.
    const POTS = {
        order: ["jade", "red", "blue"],
        capacity: 30,
        // Chance that a pot opens: base + (1 - base) * (level / capacity)^curve.
        base: 0.05,
        curve: 2.2,
        // Red pot: the whole bonus prize is multiplied by one of these.
        multipliers: [
            { value: 2, weight: 65 },
            { value: 3, weight: 27 },
            { value: 5, weight: 8 },
        ],
    };

    // Coin bonus (Hold & Spin on an extended screen).
    const BONUS = {
        trigger: 6,          // coins on the base board needed to start the bonus
        respins: 3,          // respins granted, reset each time a new coin lands
        extraRespins: 5,     // with the jade pot open
        rows: 6,             // rows of the extended screen
        startRows: 3,        // rows open when the bonus starts (the base board)
        // Coins on a screen needed to unlock its 4th, 5th and 6th rows. Each
        // unlock also resets the respins.
        unlock: [10, 14, 19],
        respinChance: 0.048, // chance that an empty open cell lands a coin on a respin
    };

    // Fixed jackpot meters, as multiples of the TOTAL bet. Filling all 30
    // cells of a screen adds the GRAND to that screen.
    const JACKPOTS = { MINI: 10, MINOR: 25, MAJOR: 100, GRAND: 1000 };

    // Twenty paylines. Each entry is the row (0 top, 1 middle, 2 bottom) on
    // reels 1 to 5.
    const PAYLINES = [
        [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0],
        [2, 1, 0, 1, 2], [0, 0, 1, 0, 0], [2, 2, 1, 2, 2], [1, 2, 2, 2, 1],
        [1, 0, 0, 0, 1], [1, 0, 1, 0, 1], [1, 2, 1, 2, 1], [0, 1, 0, 1, 0],
        [2, 1, 2, 1, 2], [1, 1, 0, 1, 1], [1, 1, 2, 1, 1], [0, 1, 1, 1, 0],
        [2, 1, 1, 1, 2], [0, 2, 0, 2, 0], [2, 0, 2, 0, 2], [2, 0, 0, 0, 2],
    ];

    // Machine economy. Money is counted in centavos (100 = $1.00). As on a
    // real machine, a spin costs a number of credits and each credit is worth
    // the chosen denomination: 50 credits at 5 centavos is a $2.50 spin.
    const DEMO = {
        startingBalance: 200000,               // $2,000.00
        refill: 200000,                        // free top-up, $2,000.00
        denominations: [5, 10, 25, 50, 100],   // 5¢, 10¢, 25¢, 50¢ and $1
        defaultDenomination: 5,
        betCredits: [50, 100, 150, 200, 250, 500], // credits per spin, over 20 lines
        defaultBetCredits: 50,
        autoSpinCounts: [10, 25, 50, 100],
        bigWinMultiple: 15, // a win of at least this many total bets is a "big win"
    };

    return { REELS, ROWS, SYMBOLS, PAYTABLE, BASE_WEIGHTS, COIN, POTS, BONUS, JACKPOTS, PAYLINES, DEMO };
}));
