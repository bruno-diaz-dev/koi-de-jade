/*
 * Koi de Jade: sound effects and generative music (Web Audio API).
 *
 * No audio files are needed: every sound is synthesised at run time. Browsers
 * only allow sound after a user gesture, so the audio context is created on
 * the first click or key press. Music and sound effects can be muted
 * separately; both choices are remembered.
 */
(function (root) {
    "use strict";

    const SFX_VOLUME = 0.55;
    const MUSIC_VOLUME = 0.3;
    const SFX_KEY = "koi-de-jade-muted";
    const MUSIC_KEY = "koi-de-jade-music-muted";

    let ctx = null;
    let master = null;
    let sfxBus = null;
    let musicBus = null;
    let musicDuck = null;
    let reverbSend = null;
    let delaySend = null;
    let noiseBuffer = null;
    let sfxMuted = readFlag(SFX_KEY);
    let musicMuted = readFlag(MUSIC_KEY);

    function readFlag(key) {
        try { return root.localStorage.getItem(key) === "1"; } catch (error) { return false; }
    }

    function writeFlag(key, value) {
        try { root.localStorage.setItem(key, value ? "1" : "0"); } catch (error) { /* private mode */ }
    }

    // A decaying stereo noise burst is a convincing small-hall impulse response.
    function makeImpulse(seconds) {
        const length = Math.floor(ctx.sampleRate * seconds);
        const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
        for (let channel = 0; channel < 2; channel += 1) {
            const data = impulse.getChannelData(channel);
            for (let i = 0; i < length; i += 1) {
                const t = i / length;
                data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.2);
            }
        }
        return impulse;
    }

    function ensure() {
        if (ctx) {
            if (ctx.state === "suspended" && !document.hidden) ctx.resume();
            return ctx;
        }
        const AudioContextClass = root.AudioContext || root.webkitAudioContext;
        if (!AudioContextClass) return null;
        ctx = new AudioContextClass();

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -16;
        compressor.ratio.value = 4;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.2;
        compressor.connect(ctx.destination);
        master = ctx.createGain();
        master.gain.value = 1;
        master.connect(compressor);

        const reverb = ctx.createConvolver();
        reverb.buffer = makeImpulse(2.6);
        const reverbReturn = ctx.createGain();
        reverbReturn.gain.value = 0.55;
        reverb.connect(reverbReturn);
        reverbReturn.connect(master);
        reverbSend = ctx.createGain();
        reverbSend.gain.value = 1;
        reverbSend.connect(reverb);

        sfxBus = ctx.createGain();
        sfxBus.gain.value = sfxMuted ? 0 : SFX_VOLUME;
        sfxBus.connect(master);
        const sfxReverb = ctx.createGain();
        sfxReverb.gain.value = 0.22;
        sfxBus.connect(sfxReverb);
        sfxReverb.connect(reverbSend);

        musicDuck = ctx.createGain();
        musicDuck.gain.value = 1;
        musicBus = ctx.createGain();
        musicBus.gain.value = musicMuted ? 0 : MUSIC_VOLUME;
        musicDuck.connect(musicBus);
        musicBus.connect(master);
        const musicReverb = ctx.createGain();
        musicReverb.gain.value = 0.5;
        musicBus.connect(musicReverb);
        musicReverb.connect(reverbSend);

        // Dotted-eighth echo for the music arpeggio.
        const delay = ctx.createDelay(1.5);
        delay.delayTime.value = 0.42;
        const feedback = ctx.createGain();
        feedback.gain.value = 0.32;
        const delayTone = ctx.createBiquadFilter();
        delayTone.type = "lowpass";
        delayTone.frequency.value = 2600;
        delay.connect(delayTone);
        delayTone.connect(feedback);
        feedback.connect(delay);
        delayTone.connect(musicDuck);
        delaySend = ctx.createGain();
        delaySend.gain.value = 0.35;
        delaySend.connect(delay);

        noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
        return ctx;
    }

    document.addEventListener("visibilitychange", () => {
        if (!ctx) return;
        if (document.hidden) ctx.suspend();
        else ctx.resume();
    });

    // ------------------------------------------------------------ primitives

    function envelope(gain, start, attack, peak, end) {
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), start + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
    }

    function tone(freq, options) {
        const { type = "sine", at = 0, time = null, dur = 0.25, vol = 0.2, attack = 0.005,
            glide = null, lowpass = null, out = sfxBus, detune = 0 } = options || {};
        const start = time !== null ? time : ctx.currentTime + at;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.detune.value = detune;
        osc.frequency.setValueAtTime(freq, start);
        if (glide) osc.frequency.exponentialRampToValueAtTime(glide, start + dur);
        envelope(gain, start, attack, vol, start + dur);
        if (lowpass) {
            const filter = ctx.createBiquadFilter();
            filter.type = "lowpass";
            filter.frequency.value = lowpass;
            osc.connect(filter);
            filter.connect(gain);
        } else {
            osc.connect(gain);
        }
        gain.connect(out);
        osc.start(start);
        osc.stop(start + dur + 0.05);
        return gain;
    }

    function noise(options) {
        const { at = 0, time = null, dur = 0.2, vol = 0.15, type = "bandpass", freq = 1000,
            freqEnd = null, q = 1, out = sfxBus, attack = null } = options || {};
        const start = time !== null ? time : ctx.currentTime + at;
        const source = ctx.createBufferSource();
        source.buffer = noiseBuffer;
        source.loop = true;
        source.loopStart = Math.random() * 0.5;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.Q.value = q;
        filter.frequency.setValueAtTime(freq, start);
        if (freqEnd) filter.frequency.exponentialRampToValueAtTime(freqEnd, start + dur);
        const gain = ctx.createGain();
        envelope(gain, start, attack !== null ? attack : Math.min(0.03, dur / 4), vol, start + dur);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        source.start(start, source.loopStart);
        source.stop(start + dur + 0.05);
    }

    function bell(freq, at, vol, dur) {
        tone(freq, { at, vol, dur });
        tone(freq * 2.01, { at, vol: vol * 0.35, dur: dur * 0.6 });
        tone(freq * 3.02, { at, vol: vol * 0.14, dur: dur * 0.4 });
    }

    function shimmer(at, count, base, vol) {
        for (let i = 0; i < count; i += 1) {
            bell(base * Math.pow(2, (i * 3 + (i % 2) * 2) / 12), at + i * 0.045, vol, 0.6);
        }
    }

    const midi = (note) => 440 * Math.pow(2, (note - 69) / 12);
    // D major pentatonic (D E F# A B), the scale of the whole score.
    const PENTATONIC = [587, 659, 740, 880, 988, 1175, 1319, 1480, 1760, 1976];

    // Lower the music for a moment so a celebration stands out.
    function duck(seconds, depth) {
        if (!musicDuck) return;
        const now = ctx.currentTime;
        musicDuck.gain.cancelScheduledValues(now);
        musicDuck.gain.setTargetAtTime(depth, now, 0.05);
        musicDuck.gain.setTargetAtTime(1, now + seconds, 0.5);
    }

    function setTimeoutSafe(fn, seconds) {
        root.setTimeout(() => { try { fn(); } catch (error) { /* audio is decorative */ } }, seconds * 1000);
    }

    // ------------------------------------------------------------ sound effects

    const SOUNDS = {
        click() {
            tone(1250, { type: "triangle", dur: 0.05, vol: 0.09 });
            tone(2500, { dur: 0.03, vol: 0.03 });
        },
        spin() {
            noise({ dur: 0.42, vol: 0.12, freq: 260, freqEnd: 1900, q: 1.2 });
            tone(150, { type: "triangle", dur: 0.3, vol: 0.07, glide: 330 });
        },
        stop(reel) {
            const index = reel || 0;
            tone(118 - index * 4, { dur: 0.2, vol: 0.45, glide: 46 });
            tone(240 - index * 6, { type: "triangle", dur: 0.06, vol: 0.08 });
            noise({ dur: 0.06, vol: 0.09, type: "highpass", freq: 2400 });
        },
        link() {
            bell(1568, 0, 0.15, 0.6);
            bell(2093, 0.06, 0.11, 0.7);
            tone(784, { dur: 0.36, vol: 0.12 });
            noise({ dur: 0.3, vol: 0.04, type: "highpass", freq: 6000 });
        },
        scatter() {
            bell(880, 0, 0.2, 1.3);
            bell(1320, 0.08, 0.14, 1.2);
            bell(1760, 0.16, 0.08, 1.0);
        },
        win() { [523, 659, 784, 1047].forEach((freq, index) => bell(freq, index * 0.07, 0.13, 0.55)); },
        tick() { tone(2100, { type: "square", dur: 0.02, vol: 0.022, lowpass: 5000 }); },
        coin(at) {
            const delay = at || 0;
            const base = 2400 + Math.random() * 900;
            tone(base, { at: delay, dur: 0.09, vol: 0.05 });
            tone(base * 1.5, { at: delay + 0.03, dur: 0.12, vol: 0.035 });
        },
        whoosh() { noise({ dur: 0.45, vol: 0.09, freq: 400, freqEnd: 3200, q: 0.8, attack: 0.18 }); },
        bigwin() {
            duck(3.2, 0.25);
            const chords = [[523, 659, 784], [587, 740, 880], [659, 831, 988], [784, 988, 1175]];
            chords.forEach((chord, index) => chord.forEach((freq) => {
                tone(freq, { type: "sawtooth", at: index * 0.2, dur: 0.36, vol: 0.045, lowpass: 2600 });
                tone(freq, { type: "triangle", at: index * 0.2, dur: 0.38, vol: 0.06 });
            }));
            tone(65, { type: "sine", dur: 1.2, vol: 0.3, glide: 40 });
            [1568, 1976, 2349].forEach((freq, index) => bell(freq, 0.8 + index * 0.08, 0.12, 1.4));
            shimmer(0.9, 8, 1047, 0.05);
        },
        // Big win tier upgrade: GRAN (0), MEGA (1), ÉPICA (2).
        tier(level) {
            duck(2.5, 0.25);
            const lift = [0, 3, 7][Math.min(level || 0, 2)];
            [0, 4, 7, 12].forEach((step, index) => {
                const freq = midi(72 + lift + step);
                tone(freq, { type: "sawtooth", at: index * 0.06, dur: 0.5, vol: 0.04, lowpass: 3000 });
                bell(freq, index * 0.06, 0.1, 0.9);
            });
            tone(55 * Math.pow(2, lift / 12), { dur: 0.9, vol: 0.32, glide: 38 });
            noise({ dur: 0.7, vol: 0.06, type: "highpass", freq: 4000 });
        },
        trigger() {
            duck(2.5, 0.3);
            tone(180, { type: "sawtooth", dur: 0.9, vol: 0.08, glide: 1300, lowpass: 2000 });
            tone(60, { dur: 1.1, vol: 0.3, glide: 38 });
            SOUNDS.gong(0.7);
            PENTATONIC.forEach((freq, index) => bell(freq, 0.12 + index * 0.05, 0.1, 0.5));
        },
        respin() {
            tone(330, { type: "triangle", dur: 0.2, vol: 0.12, glide: 660 });
            noise({ dur: 0.18, vol: 0.06, freq: 900, freqEnd: 2600 });
        },
        lock() {
            bell(1760, 0, 0.17, 0.8);
            tone(440, { dur: 0.32, vol: 0.18, glide: 880 });
            tone(90, { dur: 0.25, vol: 0.25, glide: 50 });
            noise({ dur: 0.25, vol: 0.05, type: "highpass", freq: 5000 });
        },
        reset() { [880, 1175, 1568].forEach((freq, index) => bell(freq, index * 0.06, 0.12, 0.45)); },
        collect(step) {
            const freq = 660 * Math.pow(2, Math.min(step || 0, 20) / 12);
            bell(freq, 0, 0.12, 0.32);
            tone(freq * 0.5, { type: "triangle", dur: 0.12, vol: 0.05 });
        },
        jackpot() {
            SOUNDS.bigwin();
            PENTATONIC.slice().reverse().forEach((freq, index) => bell(freq * 1.5, 0.3 + index * 0.06, 0.08, 0.6));
        },
        error() { tone(180, { type: "square", dur: 0.2, vol: 0.06, lowpass: 900 }); },
        // The colour of a coin leaves it and flies to its pot.
        gem(kind) {
            const base = { jade: 1319, red: 1568, blue: 1760 }[kind] || 1319;
            bell(base, 0, 0.1, 0.5);
            bell(base * 1.5, 0.05, 0.06, 0.4);
            tone(base / 2, { type: "triangle", dur: 0.25, vol: 0.05, glide: base / 3 });
        },
        // A pot bursts open: gong, a rush of coins and a rising run.
        potOpen(kind) {
            duck(2.4, 0.3);
            const lift = { jade: 0, red: 2, blue: 4 }[kind] || 0;
            SOUNDS.gong(0.8);
            noise({ dur: 0.6, vol: 0.12, freq: 400, freqEnd: 5200, q: 0.7, attack: 0.02 });
            [0, 2, 4, 7, 9, 12].forEach((step, index) => bell(midi(74 + lift + step), 0.1 + index * 0.05, 0.1, 0.7));
            for (let i = 0; i < 10; i += 1) SOUNDS.coin(0.2 + i * 0.04);
        },
        // A bronze gong: inharmonic partials with a slow decay.
        gong(level) {
            const vol = 0.3 * (level ?? 1);
            [[1, 1], [1.47, 0.6], [2.09, 0.45], [2.56, 0.3], [3.18, 0.2], [4.1, 0.12]].forEach(([ratio, weight]) => {
                tone(98 * ratio, { dur: 3.2 / Math.sqrt(ratio), vol: vol * weight * 0.5, attack: 0.008, detune: (Math.random() - 0.5) * 12 });
            });
            tone(49, { dur: 1.6, vol: vol * 0.5, glide: 44 });
            noise({ dur: 0.25, vol: vol * 0.25, freq: 1800, q: 0.7 });
        },
        // A jade seal shatters and a row of the extended screen opens.
        seal() {
            duck(1.6, 0.35);
            for (let i = 0; i < 14; i += 1) {
                tone(2600 + Math.random() * 3200, { at: Math.random() * 0.25, dur: 0.12 + Math.random() * 0.2, vol: 0.035 });
            }
            noise({ dur: 0.35, vol: 0.14, type: "highpass", freq: 3200, attack: 0.002 });
            tone(80, { dur: 0.6, vol: 0.3, glide: 40 });
            [0, 4, 7, 12].forEach((step, index) => bell(midi(81 + step), 0.18 + index * 0.06, 0.08, 0.8));
        },
        // The red pot's multiplier slams onto the prize.
        multiplier() {
            duck(2.4, 0.25);
            SOUNDS.gong(1);
            tone(55, { dur: 1, vol: 0.4, glide: 32 });
            noise({ dur: 0.5, vol: 0.14, freq: 300, freqEnd: 4800, q: 0.8, attack: 0.01 });
            shimmer(0.15, 8, 1175, 0.05);
        },
        // A coloured coin drops into its pot: a falling chime and a splash of coins.
        potDrop(kind) {
            const base = { jade: 1319, red: 1568, blue: 1760 }[kind] || 1319;
            [0, 1, 2].forEach((step) => bell(base * Math.pow(0.84, step), step * 0.045, 0.08, 0.4));
            for (let i = 0; i < 4; i += 1) SOUNDS.coin(0.12 + i * 0.035);
            tone(190, { type: "triangle", dur: 0.16, vol: 0.09, glide: 120, at: 0.1 });
        },
        // A pot is full: a rising roar and a gong.
        potFull(kind) {
            duck(2.6, 0.25);
            const lift = { jade: 0, red: 2, blue: 4 }[kind] || 0;
            noise({ dur: 1.1, vol: 0.12, freq: 200, freqEnd: 4800, q: 0.9, attack: 0.6 });
            tone(65, { dur: 1.2, vol: 0.2, glide: 130, attack: 0.5 });
            [0, 4, 7, 12, 16].forEach((step, index) => bell(midi(72 + lift + step), 0.6 + index * 0.07, 0.11, 0.9));
            SOUNDS.gong(0.7);
        },
        // The stinger under a spoken announcement.
        announce() {
            duck(2.2, 0.2);
            tone(55, { dur: 0.9, vol: 0.38, glide: 36, attack: 0.004 });
            noise({ dur: 0.4, vol: 0.12, freq: 260, freqEnd: 3600, q: 0.8, attack: 0.01 });
            [0, 7, 12, 16, 19].forEach((step, index) => bell(midi(69 + step), 0.05 + index * 0.04, 0.1, 1.1));
        },
        // A pot grows to a new stage (1 to 3): a rising sparkle, higher each step.
        potLevel(stage) {
            const lift = [0, 0, 3, 7, 10][Math.min(stage || 1, 4)];
            [0, 4, 7, 12].forEach((step, index) => bell(midi(79 + lift + step), index * 0.05, 0.1, 0.6));
            tone(110 * Math.pow(2, lift / 12), { type: "triangle", dur: 0.3, vol: 0.12, glide: 220 * Math.pow(2, lift / 12) });
            noise({ dur: 0.3, vol: 0.05, type: "highpass", freq: 5200 });
        },
        // Every cell of a respin, or every reel of a free game, has stopped:
        // a solid clack that marks the end of the spin.
        spinEnd() {
            tone(72, { dur: 0.26, vol: 0.42, glide: 40, attack: 0.002 });
            tone(520, { type: "triangle", dur: 0.05, vol: 0.12 });
            noise({ dur: 0.07, vol: 0.12, type: "bandpass", freq: 1500, q: 2 });
        },
        // A crowd cheers: bands of noise that swell, flutter and die away,
        // with a couple of whistles on top.
        cheer() {
            const start = ctx.currentTime;
            [[700, 0.07], [1300, 0.06], [2300, 0.045], [3600, 0.03]].forEach(([freq, vol]) => {
                const source = ctx.createBufferSource();
                source.buffer = noiseBuffer;
                source.loop = true;
                const filter = ctx.createBiquadFilter();
                filter.type = "bandpass";
                filter.frequency.value = freq * (0.9 + Math.random() * 0.2);
                filter.Q.value = 0.9;
                const gain = ctx.createGain();
                gain.gain.setValueAtTime(0.0001, start);
                gain.gain.exponentialRampToValueAtTime(vol, start + 0.35);
                gain.gain.setValueAtTime(vol, start + 1.1);
                gain.gain.exponentialRampToValueAtTime(0.0001, start + 2.4);
                // Many voices: the level flutters a little, at random.
                const flutter = ctx.createGain();
                flutter.gain.value = 1;
                const lfo = ctx.createOscillator();
                lfo.frequency.value = 5 + Math.random() * 6;
                const depth = ctx.createGain();
                depth.gain.value = 0.35;
                lfo.connect(depth);
                depth.connect(flutter.gain);
                source.connect(filter);
                filter.connect(flutter);
                flutter.connect(gain);
                gain.connect(sfxBus);
                gain.connect(reverbSend);
                source.start(start, Math.random() * 0.5);
                lfo.start(start);
                source.stop(start + 2.5);
                lfo.stop(start + 2.5);
            });
            [0.25, 0.55].forEach((at, index) => {
                const base = 1900 + index * 500;
                tone(base, { at, dur: 0.18, vol: 0.035, glide: base * 1.5, attack: 0.03 });
                tone(base * 1.5, { at: at + 0.22, dur: 0.3, vol: 0.03, glide: base * 1.1, attack: 0.02 });
            });
        },
        // A seal counts down one more coin.
        sealTick() {
            bell(2349, 0, 0.06, 0.25);
            tone(1175, { type: "triangle", dur: 0.08, vol: 0.05 });
        },
        // Before a jackpot: a drum roll and a rising roar. `level` 0 to 3
        // (MINI to GRAND) makes it longer and bigger.
        jackpotRise(level) {
            const steps = level || 0;
            const length = 0.9 + steps * 0.35;
            duck(length + 3, 0.1);
            noise({ dur: length, vol: 0.1 + steps * 0.03, freq: 180, freqEnd: 5200, q: 0.8, attack: length * 0.85 });
            tone(55, { dur: length, vol: 0.22, glide: 110 + steps * 40, attack: length * 0.7 });
            tone(110, { type: "sawtooth", dur: length, vol: 0.04, glide: 440 + steps * 110, attack: length * 0.8, lowpass: 2400 });
            const hits = Math.round(length * 18);
            for (let i = 0; i < hits; i += 1) {
                const at = length * Math.pow(i / hits, 0.8);
                noise({ at, dur: 0.05, vol: 0.05 + 0.12 * (i / hits), type: "bandpass", freq: 900, q: 1.5, attack: 0.002 });
                tone(150, { at, dur: 0.06, vol: 0.05 + 0.1 * (i / hits), glide: 80 });
            }
        },
        // A firework: a thump, a crack and a crackling tail.
        firework(at) {
            const delay = at || 0;
            tone(70, { at: delay, dur: 0.35, vol: 0.32, glide: 38, attack: 0.002 });
            noise({ at: delay, dur: 0.2, vol: 0.16, type: "highpass", freq: 1800, attack: 0.002 });
            for (let i = 0; i < 10; i += 1) {
                noise({ at: delay + 0.08 + Math.random() * 0.5, dur: 0.025, vol: 0.05, type: "highpass", freq: 3500 + Math.random() * 3000, attack: 0.002 });
            }
        },
        // The GRAND: a fanfare of rising chords over gongs.
        grandFanfare() {
            duck(6, 0.08);
            const chords = [[0, 4, 7], [5, 9, 12], [7, 11, 14], [12, 16, 19]];
            chords.forEach((chord, index) => chord.forEach((step) => {
                const freq = midi(62 + step);
                const at = index * 0.32;
                tone(freq, { type: "sawtooth", at, dur: index === 3 ? 1.8 : 0.4, vol: 0.05, lowpass: 3200 });
                tone(freq / 2, { type: "triangle", at, dur: index === 3 ? 1.8 : 0.4, vol: 0.07 });
                bell(freq * 2, at, 0.07, 0.9);
            }));
            SOUNDS.gong(1);
            [0.96, 1.6].forEach((at) => setTimeoutSafe(() => SOUNDS.gong(0.8), at));
            shimmer(1.0, 12, 1175, 0.05);
            tone(41, { dur: 2.4, vol: 0.4, glide: 30 });
        },
        // The second screen of the blue pot unfolds.
        unfold() {
            noise({ dur: 0.7, vol: 0.1, freq: 300, freqEnd: 3800, q: 1.2, attack: 0.25 });
            [587, 740, 880, 1175, 1480].forEach((freq, index) => bell(freq, 0.25 + index * 0.06, 0.09, 0.8));
        },
    };

    function play(name, argument) {
        if (sfxMuted || !SOUNDS[name]) return;
        if (!ensure()) return;
        try { SOUNDS[name](argument); } catch (error) { /* audio is decorative */ }
    }

    // ------------------------------------------------------------ voice

    /*
     * Spoken announcements ("Extra spin!") with the browser's own speech
     * synthesis, in English, delivered like a hyped-up host: fast, high and
     * over a crowd cheer. The most natural voice available is chosen (the
     * "Natural" voices of Edge, then Google's, then the system's). Silent when
     * the sound effects are muted or the browser has no voices.
     */
    let voice = null;
    let natural = false;
    let lastUtterance = null; // kept alive: some browsers drop an utterance that is garbage collected
    function pickVoice() {
        const synth = root.speechSynthesis;
        if (!synth) return null;
        const voices = synth.getVoices().filter((item) => /^en/i.test(item.lang));
        const male = /guy|andrew|brian|christopher|eric|roger|steffan|davis|ryan|thomas|david|mark|daniel|george|male/i;
        const best = voices.find((item) => /natural|neural/i.test(item.name) && male.test(item.name))
            || voices.find((item) => /natural|neural/i.test(item.name))
            || voices.find((item) => /google/i.test(item.name) && /en[-_]US/i.test(item.lang))
            || voices.find((item) => /google/i.test(item.name))
            || voices.find((item) => male.test(item.name))
            || voices.find((item) => /en[-_]US/i.test(item.lang)) || voices[0] || null;
        natural = Boolean(best && /natural|neural|google/i.test(best.name));
        return best;
    }
    if (root.speechSynthesis && "onvoiceschanged" in root.speechSynthesis) {
        root.speechSynthesis.onvoiceschanged = () => { voice = pickVoice(); };
    }

    // Mobile browsers only speak after a first utterance inside a user
    // gesture: a silent one is spoken on the first click.
    let voicePrimed = false;
    function primeVoice() {
        const synth = root.speechSynthesis;
        if (voicePrimed || !synth || typeof root.SpeechSynthesisUtterance !== "function") return;
        voicePrimed = true;
        try {
            const silent = new root.SpeechSynthesisUtterance(" ");
            silent.volume = 0;
            synth.speak(silent);
            if (!voice) voice = pickVoice();
        } catch (error) { /* the voice is decorative */ }
    }

    // Recorded announcer clips (js/voice.js), decoded once on the first
    // click. A clip plays through its own presence boost, a short slap echo
    // and the hall reverb, louder than the effects.
    const clips = {};
    let clipsDecoding = false;
    function decodeClips() {
        if (clipsDecoding || !ctx || !root.KOI_VOICE) return;
        clipsDecoding = true;
        Object.keys(root.KOI_VOICE).forEach((text) => {
            try {
                const binary = root.atob(root.KOI_VOICE[text]);
                const bytes = new Uint8Array(binary.length);
                for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
                const done = (buffer) => {
                    // Skip the silence the clip starts with, so the voice
                    // lands with the announcement on screen.
                    const data = buffer.getChannelData(0);
                    let first = 0;
                    while (first < data.length && Math.abs(data[first]) < 0.01) first += 1;
                    clips[text] = { buffer, offset: Math.max(0, first / buffer.sampleRate - 0.02) };
                };
                const result = ctx.decodeAudioData(bytes.buffer, done, () => {});
                if (result && typeof result.then === "function") result.then(done, () => {});
            } catch (error) { /* the browser voice stays as a fallback */ }
        });
    }

    function playClip(clip) {
        const start = ctx.currentTime + 0.02;
        const source = ctx.createBufferSource();
        source.buffer = clip.buffer;
        const presence = ctx.createBiquadFilter();
        presence.type = "peaking";
        presence.frequency.value = 3200;
        presence.Q.value = 0.9;
        presence.gain.value = 4;
        const body = ctx.createBiquadFilter();
        body.type = "lowshelf";
        body.frequency.value = 180;
        body.gain.value = 3;
        const gain = ctx.createGain();
        gain.gain.value = 1.5;
        source.connect(body);
        body.connect(presence);
        presence.connect(gain);
        gain.connect(sfxBus);
        const wet = ctx.createGain();
        wet.gain.value = 0.35;
        gain.connect(wet);
        wet.connect(reverbSend);
        const slap = ctx.createDelay(0.5);
        slap.delayTime.value = 0.11;
        const slapGain = ctx.createGain();
        slapGain.gain.value = 0.22;
        gain.connect(slap);
        slap.connect(slapGain);
        slapGain.connect(sfxBus);
        source.start(start, clip.offset);
    }

    function speak(text) {
        if (sfxMuted) return;
        if (ensure()) {
            decodeClips();
            if (clips[text]) {
                try {
                    duck(2.6, 0.12);
                    SOUNDS.cheer();
                    playClip(clips[text]);
                    return;
                } catch (error) { /* fall back to the browser voice */ }
            }
        }
        const synth = root.speechSynthesis;
        if (!synth || typeof root.SpeechSynthesisUtterance !== "function") return;
        try {
            if (!voice) voice = pickVoice();
            if (ctx) {
                duck(2.6, 0.12);
                SOUNDS.cheer();
            }
            const say = () => {
                const utterance = new root.SpeechSynthesisUtterance(text);
                if (voice) utterance.voice = voice;
                utterance.lang = voice ? voice.lang : "en-US";
                // Natural voices already sound alive; the older system voices
                // need more lift to stop sounding flat.
                utterance.rate = natural ? 1.08 : 1.12;
                utterance.pitch = natural ? 1.18 : 1.35;
                utterance.volume = 1;
                lastUtterance = utterance;
                if (synth.paused) synth.resume();
                synth.speak(utterance);
            };
            // Cancelling and speaking at once loses the new utterance in some
            // browsers, so a queued announcement waits a moment.
            if (synth.speaking || synth.pending) {
                synth.cancel();
                root.setTimeout(say, 60);
            } else {
                say();
            }
        } catch (error) { /* the voice is decorative */ }
    }

    // Held sound: returns a function that fades it out.
    function held(build) {
        if (sfxMuted || !ensure()) return () => {};
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        gain.connect(sfxBus);
        const nodes = build(gain, ctx.currentTime);
        let stopped = false;
        return function stop() {
            if (stopped) return;
            stopped = true;
            const now = ctx.currentTime;
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.0001), now);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
            nodes.forEach((node) => { try { node.stop(now + 0.18); } catch (error) { /* already stopped */ } });
        };
    }

    // A rising drone while a reel may complete a feature.
    function anticipation() {
        return held((gain, start) => {
            const osc = ctx.createOscillator();
            const osc2 = ctx.createOscillator();
            const lfo = ctx.createOscillator();
            const lfoGain = ctx.createGain();
            const filter = ctx.createBiquadFilter();
            osc.type = "sawtooth";
            osc2.type = "sawtooth";
            osc.frequency.setValueAtTime(110, start);
            osc.frequency.exponentialRampToValueAtTime(330, start + 1.8);
            osc2.frequency.setValueAtTime(110 * 1.5, start);
            osc2.frequency.exponentialRampToValueAtTime(330 * 1.5, start + 1.8);
            osc2.detune.value = 8;
            filter.type = "lowpass";
            filter.frequency.value = 900;
            filter.Q.value = 4;
            lfo.frequency.value = 9;
            lfoGain.gain.value = 500;
            lfo.connect(lfoGain);
            lfoGain.connect(filter.frequency);
            gain.gain.exponentialRampToValueAtTime(0.055, start + 0.2);
            osc.connect(filter);
            osc2.connect(filter);
            filter.connect(gain);
            [osc, osc2, lfo].forEach((node) => node.start(start));
            return [osc, osc2, lfo];
        });
    }

    // The reels' rolling hum while they spin.
    function spinLoop() {
        return held((gain, start) => {
            const source = ctx.createBufferSource();
            source.buffer = noiseBuffer;
            source.loop = true;
            const filter = ctx.createBiquadFilter();
            filter.type = "bandpass";
            filter.frequency.value = 520;
            filter.Q.value = 0.9;
            const tremolo = ctx.createGain();
            tremolo.gain.value = 0.6;
            const lfo = ctx.createOscillator();
            const lfoGain = ctx.createGain();
            lfo.frequency.value = 22;
            lfoGain.gain.value = 0.4;
            lfo.connect(lfoGain);
            lfoGain.connect(tremolo.gain);
            const hum = ctx.createOscillator();
            hum.type = "triangle";
            hum.frequency.value = 74;
            const humGain = ctx.createGain();
            humGain.gain.value = 0.35;
            source.connect(filter);
            filter.connect(tremolo);
            tremolo.connect(gain);
            hum.connect(humGain);
            humGain.connect(gain);
            gain.gain.exponentialRampToValueAtTime(0.07, start + 0.25);
            [source, lfo, hum].forEach((node) => node.start(start));
            return [source, lfo, hum];
        });
    }

    // ------------------------------------------------------------ music

    // Each mode: tempo, a four-chord progression (two bars per chord) and
    // how busy the rhythm section is. Chords: bass root and pad voicing (MIDI).
    const MUSIC = {
        base: {
            bpm: 78,
            chords: [
                { bass: 38, pad: [62, 66, 69], arp: [62, 64, 66, 69, 71] },
                { bass: 35, pad: [59, 62, 66], arp: [59, 62, 64, 66, 69] },
                { bass: 43, pad: [59, 62, 67], arp: [62, 64, 67, 69, 71] },
                { bass: 45, pad: [61, 64, 69], arp: [61, 64, 66, 69, 73] },
            ],
            bassSteps: [0, 10],
            arpSteps: [0, 3, 6, 8, 11, 14],
            kick: [],
            shaker: [4, 12],
            tom: [0],
            padCutoff: 1000,
        },
        bonus: {
            bpm: 112,
            chords: [
                { bass: 38, pad: [62, 66, 69], arp: [62, 64, 66, 69, 71] },
                { bass: 43, pad: [62, 67, 71], arp: [62, 67, 69, 71, 74] },
                { bass: 47, pad: [62, 66, 71], arp: [64, 66, 71, 74, 76] },
                { bass: 45, pad: [61, 64, 69], arp: [61, 64, 66, 69, 73] },
            ],
            bassSteps: [0, 2, 4, 6, 8, 10, 12, 14],
            arpSteps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
            kick: [0, 4, 8, 12],
            shaker: [2, 6, 10, 14, 15],
            tom: [7, 14],
            padCutoff: 1400,
        },
    };
    const ARP_PATTERN = [0, 2, 1, 3, 2, 4, 3, 1];

    const music = { started: false, mode: "base", pending: "base", step: 0, next: 0, timer: null };

    function pad(notes, time, dur, cutoff) {
        notes.forEach((note) => {
            [-7, 7].forEach((detune) => {
                const osc = ctx.createOscillator();
                const filter = ctx.createBiquadFilter();
                const gain = ctx.createGain();
                osc.type = "sawtooth";
                osc.frequency.value = midi(note);
                osc.detune.value = detune;
                filter.type = "lowpass";
                filter.frequency.setValueAtTime(cutoff * 0.6, time);
                filter.frequency.linearRampToValueAtTime(cutoff, time + dur * 0.5);
                filter.frequency.linearRampToValueAtTime(cutoff * 0.6, time + dur);
                gain.gain.setValueAtTime(0.0001, time);
                gain.gain.linearRampToValueAtTime(0.022, time + 0.9);
                gain.gain.setValueAtTime(0.022, time + dur - 0.6);
                gain.gain.linearRampToValueAtTime(0.0001, time + dur + 0.4);
                osc.connect(filter);
                filter.connect(gain);
                gain.connect(musicDuck);
                osc.start(time);
                osc.stop(time + dur + 0.5);
            });
        });
    }

    function bass(note, time, dur) {
        tone(midi(note), { time, dur, vol: 0.16, attack: 0.01, lowpass: 420, type: "triangle", out: musicDuck });
        tone(midi(note) * 0.5, { time, dur, vol: 0.12, attack: 0.01, out: musicDuck });
    }

    // Zither-like pluck: the string is pressed a little sharp and released
    // onto the note, with a bright metallic attack.
    function pluck(note, time, vol) {
        const freq = midi(note);
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(freq * 1.03, time);
        osc.frequency.exponentialRampToValueAtTime(freq, time + 0.06);
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(freq * 8, time);
        filter.frequency.exponentialRampToValueAtTime(freq * 1.6, time + 0.5);
        envelope(gain, time, 0.003, vol * 0.9, time + 0.9);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(musicDuck);
        gain.connect(delaySend);
        osc.start(time);
        osc.stop(time + 0.95);
        tone(freq * 3, { time, dur: 0.08, vol: vol * 0.25, out: musicDuck });
    }

    function kick(time, vol) {
        tone(120, { time, dur: 0.28, vol, glide: 42, attack: 0.002, out: musicDuck });
    }

    // Wood block.
    function shaker(time, vol) {
        tone(1100, { time, dur: 0.05, vol: vol * 1.6, attack: 0.001, out: musicDuck });
        noise({ time, dur: 0.03, vol: vol * 0.6, freq: 2400, q: 4, out: musicDuck, attack: 0.002 });
    }

    function tom(time, vol) {
        tone(170, { time, dur: 0.3, vol, glide: 92, attack: 0.002, out: musicDuck });
        noise({ time, dur: 0.08, vol: vol * 0.25, freq: 900, out: musicDuck, attack: 0.002 });
    }

    function scheduleStep(step, time) {
        const song = MUSIC[music.mode];
        const sixteenth = 60 / song.bpm / 4;
        const inBar = step % 16;
        const bar = Math.floor(step / 16);
        const chord = song.chords[Math.floor(bar / 2) % song.chords.length];
        if (inBar === 0 && bar % 2 === 0) pad(chord.pad, time, sixteenth * 32, song.padCutoff);
        if (song.bassSteps.includes(inBar)) bass(chord.bass, time, sixteenth * (music.mode === "bonus" ? 1.6 : 3.5));
        if (song.arpSteps.includes(inBar)) {
            const index = ARP_PATTERN[(step + bar) % ARP_PATTERN.length];
            const accent = inBar % 4 === 0 ? 1 : 0.7;
            pluck(chord.arp[index] + 12, time, 0.05 * accent);
        }
        if (song.kick.includes(inBar)) kick(time, 0.32);
        if (song.shaker.includes(inBar)) shaker(time, 0.03 + (inBar % 4 === 2 ? 0.015 : 0));
        if (song.tom.includes(inBar) && (music.mode !== "base" || bar % 2 === 1)) tom(time, 0.12);
    }

    function scheduler() {
        if (!ctx || ctx.state !== "running") return;
        if (music.next < ctx.currentTime - 0.25) music.next = ctx.currentTime + 0.05;
        while (music.next < ctx.currentTime + 0.15) {
            // Change mode only on a bar line so the music never stumbles.
            if (music.step % 16 === 0 && music.pending !== music.mode) {
                music.mode = music.pending;
                music.step = 0;
            }
            scheduleStep(music.step, music.next);
            music.next += 60 / MUSIC[music.mode].bpm / 4;
            music.step += 1;
        }
    }

    function startMusic() {
        if (!ensure() || music.started) return;
        music.started = true;
        music.next = ctx.currentTime + 0.1;
        music.step = 0;
        music.timer = root.setInterval(scheduler, 40);
        scheduler();
    }

    function setMusicMode(mode) {
        if (MUSIC[mode]) music.pending = mode;
    }

    // ------------------------------------------------------------ mute

    function setMuted(value) {
        sfxMuted = Boolean(value);
        writeFlag(SFX_KEY, sfxMuted);
        if (ctx) sfxBus.gain.setTargetAtTime(sfxMuted ? 0 : SFX_VOLUME, ctx.currentTime, 0.02);
    }

    function setMusicMuted(value) {
        musicMuted = Boolean(value);
        writeFlag(MUSIC_KEY, musicMuted);
        if (ctx) musicBus.gain.setTargetAtTime(musicMuted ? 0 : MUSIC_VOLUME, ctx.currentTime, 0.15);
    }

    root.SlotAudio = {
        unlock() { const result = ensure(); primeVoice(); decodeClips(); return result; },
        play,
        speak,
        primeVoice,
        anticipation,
        spinLoop,
        startMusic,
        setMusicMode,
        setMuted,
        isMuted: () => sfxMuted,
        setMusicMuted,
        isMusicMuted: () => musicMuted,
    };
}(window));
