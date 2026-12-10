/*
 * Koi de Jade: game engine (pure logic, no graphics).
 *
 * The browser game and tools/simulate.js share this file, so the simulated
 * RTP is the RTP of the game on screen. Every outcome is decided here before
 * any animation starts; the graphics only present it.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) module.exports = factory(require("./config.js"));
    else root.SlotEngine = factory(root.SLOT_CONFIG);
}(typeof self !== "undefined" ? self : this, function (CONFIG) {
    "use strict";

    const { REELS, ROWS, PAYTABLE, BASE_WEIGHTS, COIN, POTS, BONUS, JACKPOTS, PAYLINES } = CONFIG;
    const BONUS_CELLS = REELS * BONUS.rows;
    // Base row r is row r + ROW_OFFSET of the extended screen.
    const ROW_OFFSET = BONUS.rows - ROWS;

    // Seeded generator for reproducible simulations (mulberry32).
    function createRng(seed) {
        let state = seed >>> 0;
        return function () {
            state = (state + 0x6D2B79F5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    // Non-reproducible generator for play, from the platform's crypto source.
    function createPlayRng() {
        const cryptoSource = (typeof globalThis !== "undefined" && globalThis.crypto) || null;
        if (cryptoSource && cryptoSource.getRandomValues) {
            const buffer = new Uint32Array(1);
            return function () {
                cryptoSource.getRandomValues(buffer);
                return buffer[0] / 4294967296;
            };
        }
        return Math.random;
    }

    function weightedPick(entries, rng) {
        let total = 0;
        for (const entry of entries) total += entry[1];
        let roll = rng() * total;
        for (const entry of entries) {
            roll -= entry[1];
            if (roll < 0) return entry[0];
        }
        return entries[entries.length - 1][0];
    }

    const reelTables = BASE_WEIGHTS.map((weights) => Object.entries(weights).filter(([, weight]) => weight > 0));
    const coinValueTable = COIN.values.map((value) => [value, value.weight]);
    const coinColorTable = Object.entries(COIN.colors);
    const multiplierTable = POTS.multipliers.map((entry) => [entry.value, entry.weight]);

    function drawCoinValue(rng) {
        const value = weightedPick(coinValueTable, rng);
        return value.jackpot ? { jackpot: value.jackpot } : { mult: value.mult };
    }

    // A base game coin. Only credit coins carry a gem.
    function makeCoin(rng) {
        const value = drawCoinValue(rng);
        const color = value.jackpot ? "gold" : weightedPick(coinColorTable, rng);
        return { id: "COIN", value, color };
    }

    function makeCell(id, rng) {
        return id === "COIN" ? makeCoin(rng) : { id };
    }

    // A random symbol for the spinning blur, never shown as a result.
    function randomSymbol(reel, rng) {
        return weightedPick(reelTables[reel], rng);
    }

    /**
     * Draw a 5 x 3 grid: grid[reel][row] = { id, value?, color? }.
     * `force` is a demo shortcut: "bonus" lands 6 or 7 coins. Forced spins
     * are labelled as demo tests in the UI.
     */
    function spinGrid(rng, force) {
        const grid = [];
        for (let reel = 0; reel < REELS; reel += 1) {
            const column = [];
            for (let row = 0; row < ROWS; row += 1) column.push(makeCell(randomSymbol(reel, rng), rng));
            grid.push(column);
        }
        if (force === "bonus") {
            const cells = shuffledCells(rng);
            const wanted = BONUS.trigger + (rng() < 0.35 ? 1 : 0);
            let placed = countSymbol(grid, "COIN");
            for (const [reel, row] of cells) {
                if (placed >= wanted) break;
                if (grid[reel][row].id === "COIN") continue;
                grid[reel][row] = makeCoin(rng);
                placed += 1;
            }
        }
        return grid;
    }

    function shuffledCells(rng) {
        const cells = [];
        for (let reel = 0; reel < REELS; reel += 1) {
            for (let row = 0; row < ROWS; row += 1) cells.push([reel, row]);
        }
        for (let index = cells.length - 1; index > 0; index -= 1) {
            const swap = Math.floor(rng() * (index + 1));
            [cells[index], cells[swap]] = [cells[swap], cells[index]];
        }
        return cells;
    }

    function countSymbol(grid, id) {
        let count = 0;
        for (const column of grid) for (const cell of column) if (cell.id === id) count += 1;
        return count;
    }

    // Best win on one payline, left to right.
    function evaluateLine(symbols) {
        let wildRun = 0;
        while (wildRun < REELS && symbols[wildRun] === "WILD") wildRun += 1;
        const target = symbols.find((id) => id !== "WILD");
        let matched = 0;
        if (target && PAYTABLE[target]) {
            while (matched < REELS && (symbols[matched] === target || symbols[matched] === "WILD")) matched += 1;
        }
        const targetPay = target && PAYTABLE[target] ? (PAYTABLE[target][matched] || 0) : 0;
        const wildPay = PAYTABLE.WILD[wildRun] || 0;
        if (wildPay > targetPay) return { symbol: "WILD", count: wildRun, pay: wildPay };
        if (targetPay > 0) return { symbol: target, count: matched, pay: targetPay };
        return null;
    }

    /**
     * Evaluate a base grid for a total bet. Pays are in credits.
     * `coins.drops` counts the gems that fall into each pot.
     */
    function evaluate(grid, bet) {
        const lineBet = bet / PAYLINES.length;
        const lineWins = [];
        PAYLINES.forEach((rows, lineIndex) => {
            const symbols = rows.map((row, reel) => grid[reel][row].id);
            const win = evaluateLine(symbols);
            if (!win) return;
            lineWins.push({
                line: lineIndex,
                symbol: win.symbol,
                count: win.count,
                cells: rows.slice(0, win.count).map((row, reel) => [reel, row]),
                pay: Math.round(win.pay * lineBet),
            });
        });
        const cells = [];
        const drops = { jade: 0, red: 0, blue: 0 };
        grid.forEach((column, reel) => column.forEach((cell, row) => {
            if (cell.id !== "COIN") return;
            cells.push([reel, row]);
            if (drops[cell.color] !== undefined) drops[cell.color] += 1;
        }));
        return {
            lineWins,
            coins: { count: cells.length, cells, triggered: cells.length >= BONUS.trigger, drops },
            total: lineWins.reduce((sum, win) => sum + win.pay, 0),
        };
    }

    // ------------------------------------------------------------ pots

    function emptyPots() {
        return { jade: 0, red: 0, blue: 0 };
    }

    // Add the gems of a spin to the pots, capped at their capacity.
    function fillPots(levels, drops) {
        const next = { ...levels };
        POTS.order.forEach((pot) => { next[pot] = Math.min(POTS.capacity, next[pot] + (drops[pot] || 0)); });
        return next;
    }

    function potChance(level) {
        if (level >= POTS.capacity) return 1;
        return POTS.base + (1 - POTS.base) * Math.pow(level / POTS.capacity, POTS.curve);
    }

    /**
     * Decide which pots open when the bonus starts. `forced` (demo) is a list
     * of pots that open; every other pot stays closed. Returns the features
     * and the pot levels after the bonus (open pots empty).
     */
    function openPots(levels, rng, forced) {
        const open = {};
        POTS.order.forEach((pot) => {
            open[pot] = forced ? forced.includes(pot) : rng() < potChance(levels[pot]);
        });
        const multiplier = open.red ? weightedPick(multiplierTable, rng) : 1;
        const after = { ...levels };
        POTS.order.forEach((pot) => { if (open[pot]) after[pot] = 0; });
        return {
            open,
            features: { extra: open.jade, multiplier, double: open.blue },
            levels: after,
        };
    }

    // ------------------------------------------------------------ coin bonus

    function coinMultiple(value) {
        return value.jackpot ? JACKPOTS[value.jackpot] : value.mult;
    }

    function coinCredits(value, bet) {
        return Math.round(coinMultiple(value) * bet);
    }

    /**
     * Play the whole coin bonus from the triggering grid.
     *
     * The base board becomes the bottom three rows of a 5 x 6 screen; the top
     * three rows are sealed and unlock, one by one, when the screen holds
     * BONUS.unlock[k] coins. With the blue pot a second screen starts with a
     * copy of the same coins and plays its own respins. Every round lists, for
     * each screen still playing, the coins that landed, the rows unlocked and
     * the respins left. The red pot multiplies the whole prize.
     */
    function playBonus(grid, bet, rng, features) {
        const respins = features.extra ? BONUS.extraRespins : BONUS.respins;
        const screenCount = features.double ? 2 : 1;
        const screens = [];
        for (let index = 0; index < screenCount; index += 1) {
            const locked = [];
            for (let reel = 0; reel < REELS; reel += 1) locked.push(new Array(BONUS.rows).fill(null));
            const start = [];
            grid.forEach((column, reel) => column.forEach((cell, row) => {
                if (cell.id !== "COIN") return;
                locked[reel][row + ROW_OFFSET] = cell.value;
                start.push({ reel, row: row + ROW_OFFSET, value: cell.value });
            }));
            screens.push({ locked, start, count: start.length, openRows: BONUS.startRows, left: respins, done: false });
        }
        const rounds = [];
        while (screens.some((screen) => !screen.done)) {
            const entries = screens.map((screen) => {
                if (screen.done) return null;
                const top = BONUS.rows - screen.openRows;
                const landed = [];
                for (let reel = 0; reel < REELS; reel += 1) {
                    for (let row = top; row < BONUS.rows; row += 1) {
                        if (screen.locked[reel][row]) continue;
                        if (rng() < BONUS.respinChance) {
                            const value = drawCoinValue(rng);
                            screen.locked[reel][row] = value;
                            landed.push({ reel, row, value });
                        }
                    }
                }
                screen.count += landed.length;
                const unlocked = [];
                while (screen.openRows < BONUS.rows && screen.count >= BONUS.unlock[screen.openRows - BONUS.startRows]) {
                    screen.openRows += 1;
                    unlocked.push(BONUS.rows - screen.openRows);
                }
                screen.left = landed.length || unlocked.length ? respins : screen.left - 1;
                if (screen.left <= 0 || screen.count >= BONUS_CELLS) screen.done = true;
                return { landed, unlocked, respinsLeft: screen.left, count: screen.count, openRows: screen.openRows, done: screen.done };
            });
            rounds.push(entries);
        }
        let subtotal = 0;
        const results = screens.map((screen) => {
            const coins = [];
            let coinTotal = 0;
            for (let reel = 0; reel < REELS; reel += 1) {
                for (let row = 0; row < BONUS.rows; row += 1) {
                    const value = screen.locked[reel][row];
                    if (!value) continue;
                    const credits = coinCredits(value, bet);
                    coinTotal += credits;
                    coins.push({ reel, row, value, credits });
                }
            }
            const full = screen.count >= BONUS_CELLS;
            const grandBonus = full ? JACKPOTS.GRAND * bet : 0;
            const total = coinTotal + grandBonus;
            subtotal += total;
            return { start: screen.start, coins, full, grandBonus, openRows: screen.openRows, total };
        });
        return {
            respins,
            multiplier: features.multiplier,
            double: screenCount > 1,
            screens: results,
            rounds,
            subtotal,
            total: subtotal * features.multiplier,
        };
    }

    return {
        CONFIG, ROW_OFFSET, BONUS_CELLS, createRng, createPlayRng, spinGrid, evaluate, randomSymbol,
        drawCoinValue, makeCoin, coinCredits, emptyPots, fillPots, potChance, openPots, playBonus,
    };
}));
