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

    const { REELS, ROWS, PAYTABLE, BASE_WEIGHTS, FREE_GAMES, COIN, POTS, BONUS, JACKPOTS, PAYLINES } = CONFIG;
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

    // Reel and coin colour tables of the base game and of the free games.
    const tablesOf = (list) => list.map((weights) => Object.entries(weights).filter(([, weight]) => weight > 0));
    const reelTables = { base: tablesOf(BASE_WEIGHTS), free: tablesOf(FREE_GAMES.weights) };
    const coinValueTable = COIN.values.map((value) => [value, value.weight]);
    const coinColorTables = { base: Object.entries(COIN.colors), free: Object.entries(FREE_GAMES.colors) };
    const multiplierTable = POTS.multipliers.map((entry) => [entry.value, entry.weight]);
    const POT_COLORS = new Set(POTS.order);

    function drawCoinValue(rng) {
        const value = weightedPick(coinValueTable, rng);
        return value.jackpot ? { jackpot: value.jackpot } : { mult: value.mult };
    }

    // A base game coin. Only credit coins can be jade, red or blue. `color`
    // (optional) forces the colour.
    // `mode` is "base" (default) or "free".
    function makeCoin(rng, color, mode) {
        let value = drawCoinValue(rng);
        if (color && color !== "gold") {
            while (value.jackpot) value = drawCoinValue(rng);
            return { id: "COIN", value, color };
        }
        if (color === "gold") return { id: "COIN", value, color };
        const table = coinColorTables[mode] || coinColorTables.base;
        return { id: "COIN", value, color: value.jackpot ? "gold" : weightedPick(table, rng) };
    }

    function makeCell(id, rng, mode) {
        return id === "COIN" ? makeCoin(rng, null, mode) : { id };
    }

    // A random symbol of a reel (also used for the spinning blur).
    function randomSymbol(reel, rng, mode) {
        return weightedPick((reelTables[mode] || reelTables.base)[reel], rng);
    }

    /**
     * Draw a 5 x 3 grid: grid[reel][row] = { id, value?, color? }.
     * `mode` is "base" or "free" (free games reels). `force` is a demo
     * shortcut: "bonus" lands 6 or 7 coins; "free" lands 3 SCATTERs; a pot
     * colour, or "all", lands one coloured coin of that pot (of each pot).
     * Forced spins are labelled as demo tests in the UI.
     */
    function spinGrid(rng, force, mode) {
        const grid = [];
        for (let reel = 0; reel < REELS; reel += 1) {
            const column = [];
            let scatter = false;
            for (let row = 0; row < ROWS; row += 1) {
                let id = randomSymbol(reel, rng, mode);
                while (id === "SCATTER" && scatter) id = randomSymbol(reel, rng, mode);
                if (id === "SCATTER") scatter = true;
                column.push(makeCell(id, rng, mode));
            }
            grid.push(column);
        }
        if (force === "free") {
            let have = grid.filter((column) => column.some((cell) => cell.id === "SCATTER")).length;
            const order = shuffledCells(rng).map(([reel]) => reel).filter((reel, index, list) => list.indexOf(reel) === index);
            for (const reel of order) {
                if (have >= 3) break;
                if (grid[reel].some((cell) => cell.id === "SCATTER")) continue;
                const rows = [0, 1, 2].filter((row) => grid[reel][row].id !== "COIN");
                const row = rows.length ? rows[Math.floor(rng() * rows.length)] : 0;
                grid[reel][row] = { id: "SCATTER" };
                have += 1;
            }
        } else if (force === "bonus") {
            const cells = shuffledCells(rng);
            const wanted = BONUS.trigger + (rng() < 0.35 ? 1 : 0);
            let placed = countSymbol(grid, "COIN");
            for (const [reel, row] of cells) {
                if (placed >= wanted) break;
                if (grid[reel][row].id === "COIN" || grid[reel][row].id === "SCATTER") continue;
                grid[reel][row] = makeCoin(rng);
                placed += 1;
            }
        } else if (force) {
            const colors = force === "all" ? POTS.order : [force];
            const cells = shuffledCells(rng);
            colors.forEach((color) => {
                if (grid.some((column) => column.some((cell) => cell.id === "COIN" && cell.color === color))) return;
                const index = cells.findIndex(([reel, row]) => grid[reel][row].id !== "COIN" && grid[reel][row].id !== "SCATTER");
                const [reel, row] = cells.splice(index, 1)[0];
                grid[reel][row] = makeCoin(rng, color);
            });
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
     * Evaluate a grid for a total bet. Pays are in credits. In free games
     * (`mode` "free") line pays are multiplied by FREE_GAMES.lineMultiplier.
     * `coins.drops` counts the coloured coins that drop into each pot.
     */
    function evaluate(grid, bet, mode) {
        const lineBet = bet / PAYLINES.length;
        const lineMultiplier = mode === "free" ? FREE_GAMES.lineMultiplier : 1;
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
                pay: Math.round(win.pay * lineBet) * lineMultiplier,
                multiplier: lineMultiplier,
            });
        });
        const cells = [];
        const drops = { jade: 0, red: 0, blue: 0 };
        grid.forEach((column, reel) => column.forEach((cell, row) => {
            if (cell.id !== "COIN") return;
            cells.push([reel, row]);
            if (POT_COLORS.has(cell.color)) drops[cell.color] += 1;
        }));
        // SCATTERs pay anywhere, as a multiple of the total bet, and award
        // free games.
        const scatterCells = [];
        grid.forEach((column, reel) => column.forEach((cell, row) => { if (cell.id === "SCATTER") scatterCells.push([reel, row]); }));
        const scatterCount = Math.min(5, scatterCells.length);
        const scatter = {
            count: scatterCount,
            cells: scatterCells,
            pay: FREE_GAMES.pays[scatterCount] ? Math.round(FREE_GAMES.pays[scatterCount] * bet) : 0,
            award: FREE_GAMES.awards[scatterCount] || 0,
        };
        return {
            lineWins,
            scatter,
            coins: { count: cells.length, cells, triggered: cells.length >= BONUS.trigger, drops },
            total: lineWins.reduce((sum, win) => sum + win.pay, 0) + scatter.pay,
        };
    }

    // ------------------------------------------------------------ pots

    function emptyPots() {
        return { jade: 0, red: 0, blue: 0 };
    }

    // Add the coloured coins of a spin to the pots, capped at their capacity.
    function fillPots(levels, drops) {
        const next = { ...levels };
        POTS.order.forEach((pot) => { next[pot] = Math.min(POTS.capacity, next[pot] + (drops[pot] || 0)); });
        return next;
    }

    /**
     * The pots after a spin. Every pot that reaches its capacity is full: it
     * starts the coin bonus with its feature and empties.
     */
    function resolvePots(levels, drops) {
        const filled = fillPots(levels, drops);
        const full = POTS.order.filter((pot) => filled[pot] >= POTS.capacity);
        const after = { ...filled };
        full.forEach((pot) => { after[pot] = 0; });
        return {
            filled,
            full,
            features: {
                reserve: full.includes("jade") ? POTS.reserveSpins : 0,
                multiplier: full.includes("red"),
                double: full.includes("blue"),
            },
            levels: after,
        };
    }

    /**
     * A full pot starts the bonus even with fewer than BONUS.trigger coins on
     * the board: it pours gold coins onto empty cells until there are enough.
     * Returns the bonus grid and the coins poured.
     */
    function pourCoins(grid, rng) {
        const next = grid.map((column) => column.slice());
        const poured = [];
        let count = countSymbol(next, "COIN");
        for (const [reel, row] of shuffledCells(rng)) {
            if (count >= BONUS.trigger) break;
            if (next[reel][row].id === "COIN" || next[reel][row].id === "SCATTER") continue;
            const cell = makeCoin(rng, "gold");
            next[reel][row] = cell;
            poured.push({ reel, row, cell });
            count += 1;
        }
        return { grid: next, poured };
    }

    // ------------------------------------------------------------ coin bonus

    function coinMultiple(value) {
        return value.jackpot ? JACKPOTS[value.jackpot] : value.mult;
    }

    function coinCredits(value, bet, boost) {
        return Math.round(coinMultiple(value) * bet) * (boost || 1);
    }

    function drawMultiplier(rng) {
        return weightedPick(multiplierTable, rng);
    }

    function emptyOpenCells(screen) {
        const cells = [];
        for (let reel = 0; reel < REELS; reel += 1) {
            for (let row = BONUS.rows - screen.openRows; row < BONUS.rows; row += 1) {
                if (screen.locked[reel][row]) continue;
                if (screen.markers.some((marker) => marker.reel === reel && marker.row === row)) continue;
                cells.push({ reel, row });
            }
        }
        return cells;
    }

    // A multiplier on a random empty open cell, or null if none is left.
    function placeMarker(screen, rng) {
        const cells = emptyOpenCells(screen);
        if (!cells.length) return null;
        const cell = cells[Math.floor(rng() * cells.length)];
        const marker = { reel: cell.reel, row: cell.row, value: drawMultiplier(rng) };
        screen.markers.push(marker);
        return marker;
    }

    /**
     * Play the whole coin bonus from the starting grid (6 or more coins).
     *
     * The base board becomes the bottom three rows of a 5 x 6 screen; the top
     * three rows are sealed and unlock, one by one, when the screen holds
     * BONUS.unlock[k] coins. Features of the full pots:
     *  - jade: `reserve` spins. When the respins run out, one reserve spin is
     *    used (an EXTRA SPIN) and the screen keeps playing;
     *  - red: multiplier cells. A coin that lands on one is multiplied by its
     *    value, and the multiplier moves to another empty cell with a new value;
     *  - blue: a second screen starts with a copy of the same coins and plays
     *    its own respins, reserve spins and multipliers.
     * Every round lists, for each screen still playing, the coins that
     * landed, the rows unlocked, the multipliers that moved, and the respins
     * and reserve spins left.
     */
    function playBonus(grid, bet, rng, features) {
        const screenCount = features.double ? 2 : 1;
        const screens = [];
        for (let index = 0; index < screenCount; index += 1) {
            const locked = [];
            for (let reel = 0; reel < REELS; reel += 1) locked.push(new Array(BONUS.rows).fill(null));
            const start = [];
            grid.forEach((column, reel) => column.forEach((cell, row) => {
                if (cell.id !== "COIN") return;
                locked[reel][row + ROW_OFFSET] = { value: cell.value, boost: 1 };
                start.push({ reel, row: row + ROW_OFFSET, value: cell.value });
            }));
            const screen = {
                locked, start, count: start.length, openRows: BONUS.startRows,
                left: BONUS.respins, reserve: features.reserve || 0, markers: [], done: false,
            };
            if (features.multiplier) for (let k = 0; k < POTS.markers; k += 1) placeMarker(screen, rng);
            screen.startMarkers = screen.markers.map((marker) => ({ ...marker }));
            screens.push(screen);
        }
        const rounds = [];
        while (screens.some((screen) => !screen.done)) {
            const entries = screens.map((screen) => {
                if (screen.done) return null;
                const top = BONUS.rows - screen.openRows;
                const landed = [];
                const hit = [];
                for (let reel = 0; reel < REELS; reel += 1) {
                    for (let row = top; row < BONUS.rows; row += 1) {
                        if (screen.locked[reel][row]) continue;
                        const marker = screen.markers.find((item) => item.reel === reel && item.row === row);
                        if (rng() < (marker ? POTS.markerChance : BONUS.respinChance)) {
                            const value = drawCoinValue(rng);
                            const boost = marker ? marker.value : 1;
                            if (marker) hit.push(marker);
                            screen.locked[reel][row] = { value, boost };
                            landed.push({ reel, row, value, boost });
                        }
                    }
                }
                screen.count += landed.length;
                const unlocked = [];
                while (screen.openRows < BONUS.rows && screen.count >= BONUS.unlock[screen.openRows - BONUS.startRows]) {
                    screen.openRows += 1;
                    unlocked.push(BONUS.rows - screen.openRows);
                }
                // Every multiplier that was hit moves to a new empty cell.
                screen.markers = screen.markers.filter((marker) => !hit.includes(marker));
                const moves = hit.map((marker) => {
                    const next = placeMarker(screen, rng);
                    return {
                        from: { reel: marker.reel, row: marker.row },
                        to: next ? { reel: next.reel, row: next.row } : null,
                        value: next ? next.value : 0,
                    };
                });
                screen.left = landed.length || unlocked.length ? BONUS.respins : screen.left - 1;
                let extra = false;
                if (screen.left <= 0 && screen.reserve > 0 && screen.count < BONUS_CELLS) {
                    screen.reserve -= 1;
                    screen.left = 1;
                    extra = true;
                }
                if (screen.left <= 0 || screen.count >= BONUS_CELLS) screen.done = true;
                return {
                    landed, unlocked, moves, extra, respinsLeft: screen.left, reserveLeft: screen.reserve,
                    count: screen.count, openRows: screen.openRows, done: screen.done,
                };
            });
            rounds.push(entries);
        }
        let total = 0;
        const results = screens.map((screen) => {
            const coins = [];
            let coinTotal = 0;
            for (let reel = 0; reel < REELS; reel += 1) {
                for (let row = 0; row < BONUS.rows; row += 1) {
                    const held = screen.locked[reel][row];
                    if (!held) continue;
                    const credits = coinCredits(held.value, bet, held.boost);
                    coinTotal += credits;
                    coins.push({ reel, row, value: held.value, boost: held.boost, credits });
                }
            }
            const full = screen.count >= BONUS_CELLS;
            const grandBonus = full ? JACKPOTS.GRAND * bet : 0;
            const screenTotal = coinTotal + grandBonus;
            total += screenTotal;
            return {
                start: screen.start, markers: screen.startMarkers, coins, full, grandBonus,
                openRows: screen.openRows, total: screenTotal,
            };
        });
        return {
            reserve: features.reserve || 0,
            multiplier: Boolean(features.multiplier),
            double: screenCount > 1,
            screens: results,
            rounds,
            total,
        };
    }

    return {
        CONFIG, ROW_OFFSET, BONUS_CELLS, createRng, createPlayRng, spinGrid, evaluate, randomSymbol,
        drawCoinValue, drawMultiplier, makeCoin, coinCredits, emptyPots, fillPots, resolvePots, pourCoins, playBonus,
    };
}));
