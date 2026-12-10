#!/usr/bin/env node
/*
 * Measures the simulated RTP of Koi de Jade with the same engine the browser
 * uses, pot levels included: the pots carry their coins from spin to spin
 * exactly as they do on screen.
 *
 *   node tools/simulate.js [spins] [seed]
 *
 * Example: node tools/simulate.js 3000000 7
 * The bet does not change the RTP (every pay scales with it); a $2.50 spin
 * (250 centavos) is used.
 */
"use strict";

const Engine = require("../js/engine.js");
const { BONUS } = Engine.CONFIG;

const spins = Number(process.argv[2]) || 1000000;
const seed = Number(process.argv[3]) || 1;
const rng = Engine.createRng(seed);
const BET = 250;

const totals = { wagered: 0, lines: 0, bonus: 0, free: 0 };
const counts = {
    hits: 0, bonus: 0, freeBonus: 0, byCoins: 0, byPot: 0, poured: 0, full: 0, rows: [0, 0, 0, 0],
    pots: { jade: 0, red: 0, blue: 0 }, potsFull: [0, 0, 0, 0],
    jackpots: { MINI: 0, MINOR: 0, MAJOR: 0 }, boosts: {}, extraSpins: 0,
};
const featureTotals = { plain: [0, 0], jade: [0, 0], red: [0, 0], blue: [0, 0], combo: [0, 0] };
let largestWin = 0;
let largestBonus = 0;
let pots = Engine.emptyPots();

const free = { triggers: 0, retriggers: 0, games: 0, won: 0, lines: 0 };

// One paid or free spin; returns what it won and the free games it awarded.
function playSpin(mode) {
    const grid = Engine.spinGrid(rng, undefined, mode);
    const result = Engine.evaluate(grid, BET, mode);
    let won = result.total;
    if (mode === "base") totals.lines += result.total;
    const potState = Engine.resolvePots(pots, result.coins.drops);
    pots = potState.levels;
    if (result.coins.triggered || potState.full.length) {
        counts.bonus += 1;
        if (mode === "free") counts.freeBonus += 1;
        if (result.coins.triggered) counts.byCoins += 1;
        else counts.byPot += 1;
        potState.full.forEach((pot) => { counts.pots[pot] += 1; });
        counts.potsFull[potState.full.length] += 1;
        const start = Engine.pourCoins(grid, rng);
        if (start.poured.length) counts.poured += 1;
        const bonus = Engine.playBonus(start.grid, BET, rng, potState.features);
        bonus.rounds.forEach((entries) => entries.forEach((entry) => {
            if (!entry) return;
            if (entry.extra) counts.extraSpins += 1;
            entry.landed.forEach((coin) => { if (coin.boost > 1) counts.boosts[coin.boost] = (counts.boosts[coin.boost] || 0) + 1; });
        }));
        bonus.screens.forEach((screen) => {
            if (screen.full) counts.full += 1;
            counts.rows[screen.openRows - BONUS.startRows] += 1;
            screen.coins.forEach((coin) => { if (coin.value.jackpot) counts.jackpots[coin.value.jackpot] += 1; });
        });
        const kind = potState.full.length > 1 ? "combo" : potState.full[0] || "plain";
        featureTotals[kind][0] += 1;
        featureTotals[kind][1] += bonus.total;
        if (mode === "base") totals.bonus += bonus.total;
        won += bonus.total;
        if (bonus.total > largestBonus) largestBonus = bonus.total;
    }
    return { won, award: result.scatter.award, lines: result.total };
}

const started = Date.now();
for (let spin = 0; spin < spins; spin += 1) {
    totals.wagered += BET;
    const paid = playSpin("base");
    let won = paid.won;
    if (paid.award) {
        free.triggers += 1;
        let left = paid.award;
        let feature = 0;
        while (left > 0) {
            left -= 1;
            free.games += 1;
            const game = playSpin("free");
            feature += game.won;
            free.lines += game.lines;
            if (game.award) { free.retriggers += 1; left += game.award; }
        }
        free.won += feature;
        totals.free += feature;
        won += feature;
    }
    if (won > 0) counts.hits += 1;
    if (won > largestWin) largestWin = won;
}

const pct = (value) => `${(value / totals.wagered * 100).toFixed(2)}%`;
const every = (count) => (count ? `1 in ${Math.round(spins / count).toLocaleString("en-US")}` : "never");
const share = (count) => `${(count / Math.max(1, counts.bonus) * 100).toFixed(1)}%`;
const screens = counts.rows.reduce((sum, value) => sum + value, 0);
const multHits = Object.values(counts.boosts).reduce((sum, value) => sum + value, 0);

console.log(`Koi de Jade: ${spins.toLocaleString("en-US")} base spins, seed ${seed}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
console.log("");
console.log(`  Simulated RTP         ${pct(totals.lines + totals.bonus + totals.free)}`);
console.log(`    Base game lines     ${pct(totals.lines)}`);
console.log(`    Coin bonus          ${pct(totals.bonus)}`);
console.log(`    Free games          ${pct(totals.free)} (every win inside free games, coin bonuses included)`);
console.log("");
console.log(`  Hit frequency         ${(counts.hits / spins * 100).toFixed(2)}% of spins win something`);
console.log(`  Free games            ${every(free.triggers)}, ${(free.games / Math.max(1, free.triggers)).toFixed(1)} games and ${(free.won / Math.max(1, free.triggers) / BET).toFixed(1)}x the bet on average, retriggered in ${(free.retriggers / Math.max(1, free.triggers) * 100).toFixed(1)}%`);
console.log(`  Coin bonus            ${every(counts.bonus)}, ${(totals.bonus / Math.max(1, counts.bonus) / BET).toFixed(1)}x the bet on average, best ${(largestBonus / BET).toFixed(0)}x`);
console.log(`    during free games   ${counts.freeBonus} times (${(counts.freeBonus / Math.max(1, free.triggers) * 100).toFixed(1)}% of free game rounds)`);
console.log(`    started by coins    ${every(counts.byCoins)}`);
console.log(`    started by a pot    ${every(counts.byPot)} (the pot poured coins in ${share(counts.poured)} of bonuses)`);
console.log(`  Pot fills             jade ${every(counts.pots.jade)}, red ${every(counts.pots.red)}, blue ${every(counts.pots.blue)}`);
console.log(`  Full pots per bonus   none ${share(counts.potsFull[0])}, one ${share(counts.potsFull[1])}, two ${share(counts.potsFull[2])}, three ${share(counts.potsFull[3])}`);
Object.entries(featureTotals).forEach(([kind, [count, sum]]) => {
    console.log(`    ${kind.padEnd(8)} bonus     ${count} times, ${(sum / Math.max(1, count) / BET).toFixed(1)}x average`);
});
console.log(`  Extra spins used      ${(counts.extraSpins / Math.max(1, counts.pots.jade)).toFixed(2)} per jade bonus`);
console.log(`  Multiplier hits       ${(multHits / Math.max(1, counts.pots.red)).toFixed(2)} per red bonus: ${Object.entries(counts.boosts).map(([value, count]) => `x${value} ${count}`).join(", ")}`);
console.log(`  Rows reached          3 rows ${(counts.rows[0] / screens * 100).toFixed(1)}%, 4 rows ${(counts.rows[1] / screens * 100).toFixed(1)}%, 5 rows ${(counts.rows[2] / screens * 100).toFixed(1)}%, 6 rows ${(counts.rows[3] / screens * 100).toFixed(1)}% of screens`);
console.log(`  Full screen (GRAND)   ${every(counts.full)}`);
console.log(`  Jackpot coins         MINI ${counts.jackpots.MINI}, MINOR ${counts.jackpots.MINOR}, MAJOR ${counts.jackpots.MAJOR}`);
console.log(`  Largest single win    ${(largestWin / BET).toFixed(1)}x the bet`);
