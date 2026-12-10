#!/usr/bin/env node
/*
 * Measures the simulated RTP of Koi de Jade with the same engine the browser
 * uses, pot levels included: the pots carry their drops from spin to spin
 * exactly as they do on screen.
 *
 *   node tools/simulate.js [spins] [seed]
 *
 * Example: node tools/simulate.js 2000000 7
 * The bet does not change the RTP (every pay scales with it); a $2.50 spin
 * (250 centavos) is used.
 */
"use strict";

const Engine = require("../js/engine.js");
const { POTS, BONUS } = Engine.CONFIG;

const spins = Number(process.argv[2]) || 1000000;
const seed = Number(process.argv[3]) || 1;
const rng = Engine.createRng(seed);
const BET = 250;

const totals = { wagered: 0, lines: 0, bonus: 0 };
const counts = {
    hits: 0, bonus: 0, full: 0, rows: [0, 0, 0, 0],
    pots: { jade: 0, red: 0, blue: 0 }, potsOpened: [0, 0, 0, 0],
    jackpots: { MINI: 0, MINOR: 0, MAJOR: 0 }, multipliers: {},
};
const featureTotals = { plain: [0, 0], extra: [0, 0], red: [0, 0], double: [0, 0] };
let largestWin = 0;
let largestBonus = 0;
let pots = Engine.emptyPots();

const started = Date.now();
for (let spin = 0; spin < spins; spin += 1) {
    totals.wagered += BET;
    const grid = Engine.spinGrid(rng);
    const result = Engine.evaluate(grid, BET);
    let won = result.total;
    totals.lines += result.total;
    pots = Engine.fillPots(pots, result.coins.drops);
    if (result.coins.triggered) {
        counts.bonus += 1;
        const opened = Engine.openPots(pots, rng);
        pots = opened.levels;
        let openCount = 0;
        POTS.order.forEach((pot) => { if (opened.open[pot]) { counts.pots[pot] += 1; openCount += 1; } });
        counts.potsOpened[openCount] += 1;
        const bonus = Engine.playBonus(grid, BET, rng, opened.features);
        if (opened.features.multiplier > 1) counts.multipliers[opened.features.multiplier] = (counts.multipliers[opened.features.multiplier] || 0) + 1;
        bonus.screens.forEach((screen) => {
            if (screen.full) counts.full += 1;
            counts.rows[screen.openRows - BONUS.startRows] += 1;
            screen.coins.forEach((coin) => { if (coin.value.jackpot) counts.jackpots[coin.value.jackpot] += 1; });
        });
        const kind = opened.features.double ? "double" : opened.features.multiplier > 1 ? "red" : opened.features.extra ? "extra" : "plain";
        featureTotals[kind][0] += 1;
        featureTotals[kind][1] += bonus.total;
        totals.bonus += bonus.total;
        won += bonus.total;
        if (bonus.total > largestBonus) largestBonus = bonus.total;
    }
    if (won > 0) counts.hits += 1;
    if (won > largestWin) largestWin = won;
}

const pct = (value) => `${(value / totals.wagered * 100).toFixed(2)}%`;
const every = (count) => (count ? `1 in ${Math.round(spins / count).toLocaleString("en-US")}` : "never");
const share = (count) => `${(count / Math.max(1, counts.bonus) * 100).toFixed(1)}%`;
const screens = counts.rows.reduce((sum, value) => sum + value, 0);

console.log(`Koi de Jade: ${spins.toLocaleString("en-US")} base spins, seed ${seed}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
console.log("");
console.log(`  Simulated RTP         ${pct(totals.lines + totals.bonus)}`);
console.log(`    Base game lines     ${pct(totals.lines)}`);
console.log(`    Coin bonus          ${pct(totals.bonus)}`);
console.log("");
console.log(`  Hit frequency         ${(counts.hits / spins * 100).toFixed(2)}% of spins win something`);
console.log(`  Coin bonus            ${every(counts.bonus)}, ${(totals.bonus / Math.max(1, counts.bonus) / BET).toFixed(1)}x the bet on average, best ${(largestBonus / BET).toFixed(0)}x`);
console.log(`  Pots open             jade ${share(counts.pots.jade)}, red ${share(counts.pots.red)}, blue ${share(counts.pots.blue)} of bonuses`);
console.log(`  Pots per bonus        none ${share(counts.potsOpened[0])}, one ${share(counts.potsOpened[1])}, two ${share(counts.potsOpened[2])}, three ${share(counts.potsOpened[3])}`);
console.log(`  Multipliers           ${Object.entries(counts.multipliers).map(([value, count]) => `x${value} ${count}`).join(", ")}`);
Object.entries(featureTotals).forEach(([kind, [count, sum]]) => {
    console.log(`    ${kind.padEnd(8)} bonus     ${count} times, ${(sum / Math.max(1, count) / BET).toFixed(1)}x average`);
});
console.log(`  Rows reached          3 rows ${(counts.rows[0] / screens * 100).toFixed(1)}%, 4 rows ${(counts.rows[1] / screens * 100).toFixed(1)}%, 5 rows ${(counts.rows[2] / screens * 100).toFixed(1)}%, 6 rows ${(counts.rows[3] / screens * 100).toFixed(1)}% of screens`);
console.log(`  Full screen (GRAND)   ${every(counts.full)}`);
console.log(`  Jackpot coins         MINI ${counts.jackpots.MINI}, MINOR ${counts.jackpots.MINOR}, MAJOR ${counts.jackpots.MAJOR}`);
console.log(`  Largest single win    ${(largestWin / BET).toFixed(1)}x the bet`);
