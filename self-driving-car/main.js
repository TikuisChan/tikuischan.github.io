class TrafficManager {
    constructor(road, mode = "progressive", seed = 42) {
        this.road = road;
        this.mode = mode;
        this.rng = createRng(seed);
        this.traffic = [];
        this.waveIndex = 0;
        this.nextCarId = 1;
        this.lastOpenLane = 1;
        this.ensureAhead(-1600);
    }

    ensureAhead(targetY) {
        let frontY = 0;
        for (let i = 0; i < this.traffic.length; i++) {
            if (this.traffic[i].y < frontY) {
                frontY = this.traffic[i].y;
            }
        }
        while (frontY > targetY) {
            frontY = this.#spawnWaveAhead(frontY);
        }
    }

    pruneBehind(maxAliveY) {
        const cutoff = maxAliveY + 500;
        if (this.traffic.length > 40) {
            this.traffic = this.traffic.filter(car => car.y < cutoff);
        }
    }

    #spawnWaveAhead(frontY) {
        const w = this.waveIndex;
        let blockedLanes = [];
        let spacing = 225;
        let speedFactor = 1.0;

        // Opening 5 waves in progressive/fixed mode give a smooth, fair ramp-up
        if (this.mode !== "random" && w < 5) {
            const opening = [
                { lanes: [1], open: 0, gap: 225 },
                { lanes: [0, 2], open: 1, gap: 245 },
                { lanes: [0, 1], open: 2, gap: 260 },
                { lanes: [2], open: 1, gap: 250 },
                { lanes: [1, 2], open: 0, gap: 265 }
            ];
            blockedLanes = opening[w].lanes;
            this.lastOpenLane = opening[w].open;
            spacing = opening[w].gap;
        } else {
            // Choose 1 or 2 blocked lanes — ALWAYS leaving at least 1 passable lane
            const twoCarProb =
                this.mode === "progressive"
                    ? clamp(0.42 + w * 0.018, 0.42, 0.72)
                    : 0.58;
            const numCars = this.rng() < twoCarProb ? 2 : 1;

            if (numCars === 1) {
                const blocked = getRandomInt(this.road.laneCount, this.rng);
                blockedLanes = [blocked];
                const candidates = [0, 1, 2].filter(l => l !== blocked);
                this.lastOpenLane = candidates[getRandomInt(candidates.length, this.rng)];
                spacing = this.mode === "progressive" ? clamp(245 - w * 0.8, 210, 245) : 230;
            } else {
                const openLane = getRandomInt(this.road.laneCount, this.rng);
                blockedLanes = [0, 1, 2].filter(l => l !== openLane);
                const laneJump = Math.abs(openLane - this.lastOpenLane);
                spacing = (this.mode === "progressive" ? clamp(260 - w * 0.9, 215, 260) : 240) +
                    (laneJump === 2 ? 110 : 0);
                this.lastOpenLane = openLane;
            }

            if (this.mode === "progressive" && w >= 6) {
                speedFactor = 0.88 + this.rng() * 0.24;
            } else if (this.mode === "random") {
                speedFactor = 0.88 + this.rng() * 0.24;
                spacing = 235 + this.rng() * 45;
            }
        }

        const waveY = frontY - spacing;
        for (let i = 0; i < blockedLanes.length; i++) {
            const lane = blockedLanes[i];
            const jitterY = blockedLanes.length === 2 && this.waveIndex >= 4
                ? (this.rng() - 0.5) * 16
                : 0;
            const dummy = new Car(
                this.road.getLaneCenter(lane),
                waveY + jitterY,
                30,
                50,
                "DUMMY",
                0,
                null,
                speedFactor
            );
            dummy.id = this.nextCarId++;
            this.traffic.push(dummy);
        }

        this.waveIndex++;
        return waveY;
    }
}

class EvolutionEngine {
    constructor(road, aiConfig, evoConfig) {
        this.road = road;
        this.aiConfig = { ...aiConfig, hiddenLayer: [...aiConfig.hiddenLayer] };
        this.evoConfig = { ...evoConfig };

        this.generation = 0;
        this.tick = 0;
        this.maxTicks = this.#computeMaxTicks(0);

        this.cars = [];
        this.trafficManager = null;

        this.bestEver = null; // { brain: FC, score, generation, overtakes, aiConfig }
        this.stagnationCount = 0;
        this.effectiveMutationStrength = evoConfig.mutationStrength;
        this.history = []; // { gen, best, avg, std, allTimeBest, overtakes, scores }
    }

    #computeMaxTicks(gen) {
        // 60 ticks = 1 simulated second; scales from 10s up to 25s as cars improve
        return Math.min(1500, 600 + Math.floor(gen / 2) * 100);
    }

    #createCar(brain = null, isElite = false) {
        const car = new Car(
            this.road.getLaneCenter(1),
            0,
            30,
            50,
            "AI",
            this.aiConfig.numRay,
            this.aiConfig.hiddenLayer
        );
        if (brain) {
            car.ai = brain;
        }
        car.isElite = isElite;
        return car;
    }

    #getSeedForGeneration(gen) {
        if (this.evoConfig.trafficMode === "random") {
            return (Date.now() ^ ((gen + 1) * 2654435761)) >>> 0;
        }
        if (this.evoConfig.trafficMode === "fixed") {
            return 1337;
        }
        // Progressive curriculum: deterministic benchmark so progress is comparable
        return 42;
    }

    startFresh(seedBrain = null) {
        this.generation = 1;
        this.tick = 0;
        this.maxTicks = this.#computeMaxTicks(0);
        this.stagnationCount = 0;
        this.effectiveMutationStrength = this.evoConfig.mutationStrength;
        this.history = [];
        this.bestEver = null;

        const seed = this.#getSeedForGeneration(0);
        this.trafficManager = new TrafficManager(this.road, this.evoConfig.trafficMode, seed);

        this.cars = [];
        const popSize = this.evoConfig.populationSize;
        if (seedBrain && this.#isCompatibleBrain(seedBrain)) {
            this.cars.push(this.#createCar(seedBrain.clone(), true));
            for (let i = 1; i < popSize; i++) {
                const clone = seedBrain.clone();
                if (i > popSize * 0.85) {
                    this.cars.push(this.#createCar(null, false));
                } else {
                    clone.mutate(this.evoConfig.mutationRate, this.evoConfig.mutationStrength);
                    this.cars.push(this.#createCar(clone, false));
                }
            }
        } else {
            for (let i = 0; i < popSize; i++) {
                this.cars.push(this.#createCar(null, false));
            }
        }
    }

    #isCompatibleBrain(brain) {
        if (!brain || !Array.isArray(brain.model)) return false;
        const expected = [this.aiConfig.numRay + 2, ...this.aiConfig.hiddenLayer, 4];
        const actual = brain.getStructure();
        if (actual.length !== expected.length) return false;
        for (let i = 0; i < expected.length; i++) {
            if (actual[i] !== expected[i]) return false;
        }
        return true;
    }

    computeScore(car) {
        // Excess distance beyond ambient traffic speed (1.6 px/tick) eliminates tailgating exploits
        const excessDistance = Math.max(0, -car.bestY - car.aliveTicks * 1.65) / 80;
        // Small raw distance credit so Gen-1 cars that move forward still beat stationary ones
        const rawDistance = Math.max(0, -car.bestY) / 300;
        // Primary milestone signal: clean traffic overtakes
        const overtakeBonus = car.overtakes * 5.0;
        // Lane discipline scales with overtakes so sitting in a lane never pays off alone
        const avgLaneAlign = car.aliveTicks > 0 ? car.laneAlignmentSum / car.aliveTicks : 0;
        const laneBonus = Math.min(car.overtakes, 15) * 0.25 * avgLaneAlign;
        // Survival bonus requires active overtaking
        const survivalBonus = !car.crashed && !car.stalled && car.overtakes > 0 ? 5.0 : 0;
        // Gentle smoothness penalty for frantic oscillation
        const jitterRatio = car.aliveTicks > 0 ? car.steerChanges / car.aliveTicks : 0;
        const jitterPenalty = Math.max(0, jitterRatio - 0.18) * 3.0;
        return Math.max(0, excessDistance + rawDistance + overtakeBonus + laneBonus + survivalBonus - jitterPenalty);
    }

    getLeadCar() {
        let bestAlive = null;
        let bestAny = this.cars[0] || null;
        let bestAliveScore = -Infinity;
        let bestAnyScore = -Infinity;

        for (let i = 0; i < this.cars.length; i++) {
            const c = this.cars[i];
            const s = -c.bestY + c.overtakes * 160;
            if (!c.crashed && s > bestAliveScore) {
                bestAliveScore = s;
                bestAlive = c;
            }
            if (s > bestAnyScore) {
                bestAnyScore = s;
                bestAny = c;
            }
        }
        return bestAlive || bestAny;
    }

    getAliveCount() {
        let alive = 0;
        for (let i = 0; i < this.cars.length; i++) {
            if (!this.cars[i].crashed) alive++;
        }
        return alive;
    }

    // Advances simulation by 1 fixed tick. Returns generation summary if gen completed, else null.
    step() {
        const traffic = this.trafficManager.traffic;

        // Track min/max Y among living cars for dynamic traffic streaming
        let minAliveY = 0;
        let maxAliveY = -Infinity;
        let aliveCount = 0;

        for (let i = 0; i < this.cars.length; i++) {
            const c = this.cars[i];
            if (!c.crashed) {
                aliveCount++;
                if (c.y < minAliveY) minAliveY = c.y;
                if (c.y > maxAliveY) maxAliveY = c.y;
            }
        }

        if (aliveCount > 0) {
            this.trafficManager.ensureAhead(minAliveY - 1400);
            this.trafficManager.pruneBehind(maxAliveY);
        }

        for (let i = 0; i < traffic.length; i++) {
            traffic[i].update(this.road.border, []);
        }

        let remainingAlive = 0;
        for (let i = 0; i < this.cars.length; i++) {
            const c = this.cars[i];
            c.update(this.road.border, traffic, this.road);
            if (!c.crashed) {
                remainingAlive++;
            }
        }

        this.tick++;

        if (remainingAlive === 0 || this.tick >= this.maxTicks) {
            return this.finishGeneration();
        }
        return null;
    }

    finishGeneration() {
        const n = this.cars.length;
        const scores = new Array(n);
        let sum = 0;

        for (let i = 0; i < n; i++) {
            const s = this.computeScore(this.cars[i]);
            this.cars[i].score = s;
            scores[i] = s;
            sum += s;
        }

        const sorted = [...this.cars].sort((a, b) => b.score - a.score);
        const champion = sorted[0];
        const bestScore = champion.score;
        const avgScore = sum / n;
        let variance = 0;
        for (let i = 0; i < n; i++) {
            const diff = scores[i] - avgScore;
            variance += diff * diff;
        }
        const stdScore = Math.sqrt(variance / n);

        // Track all-time best & stagnation
        const prevAllTime = this.bestEver ? this.bestEver.score : -Infinity;
        if (!this.bestEver || bestScore > this.bestEver.score) {
            this.bestEver = {
                brain: champion.ai.clone(),
                score: bestScore,
                generation: this.generation,
                overtakes: champion.overtakes,
                aiConfig: {
                    numRay: this.aiConfig.numRay,
                    hiddenLayer: [...this.aiConfig.hiddenLayer]
                }
            };
        }

        if (bestScore > prevAllTime + 0.25) {
            this.stagnationCount = 0;
        } else {
            this.stagnationCount++;
        }

        // Adaptive mutation scaling when stuck in a plateau
        const baseStrength = this.evoConfig.mutationStrength;
        if (this.evoConfig.adaptiveMutation) {
            if (this.stagnationCount >= 3) {
                const boost = 1 + 0.22 * (this.stagnationCount - 2);
                this.effectiveMutationStrength = clamp(baseStrength * boost, baseStrength, 0.7);
            } else {
                this.effectiveMutationStrength = baseStrength;
            }
        } else {
            this.effectiveMutationStrength = baseStrength;
        }

        const summary = {
            generation: this.generation,
            bestScore,
            avgScore,
            stdScore,
            allTimeBest: this.bestEver.score,
            bestOvertakes: champion.overtakes,
            effectiveMutationStrength: this.effectiveMutationStrength,
            stagnationCount: this.stagnationCount,
            scores
        };
        this.history.push(summary);

        // Produce next generation
        this.#spawnNextGeneration(sorted);
        return summary;
    }

    #selectParent(sorted, exclude = null) {
        const n = sorted.length;
        const method = this.evoConfig.selectionMethod;

        if (method === "topK") {
            const k = clamp(Math.ceil(n * 0.12), 4, Math.min(20, n));
            // Rank-weighted within top K (higher rank more likely)
            for (let attempt = 0; attempt < 5; attempt++) {
                const r = Math.random();
                const idx = Math.floor(Math.pow(r, 1.6) * k);
                if (sorted[idx] !== exclude) return sorted[idx];
            }
            return sorted[0] === exclude && n > 1 ? sorted[1] : sorted[0];
        }

        if (method === "rank") {
            // Linear rank selection across entire population
            const totalWeight = (n * (n + 1)) / 2;
            for (let attempt = 0; attempt < 5; attempt++) {
                let threshold = Math.random() * totalWeight;
                for (let i = 0; i < n; i++) {
                    threshold -= n - i;
                    if (threshold <= 0) {
                        if (sorted[i] !== exclude) return sorted[i];
                        break;
                    }
                }
            }
            return sorted[0];
        }

        // Default: Tournament selection (k = 4) — strong pressure while preserving diversity
        const k = Math.min(4, n);
        let winner = null;
        for (let i = 0; i < k; i++) {
            const candidate = sorted[getRandomInt(n)];
            if (candidate === exclude) continue;
            if (!winner || candidate.score > winner.score) {
                winner = candidate;
            }
        }
        return winner || sorted[0];
    }

    #spawnNextGeneration(sorted) {
        const popSize = this.evoConfig.populationSize;
        const nextCars = [];

        // 1. True lossless elitism (ZERO mutation on top elites)
        const eliteCount = clamp(Math.round(popSize * 0.04), 2, Math.min(8, popSize));
        for (let i = 0; i < eliteCount; i++) {
            nextCars.push(this.#createCar(sorted[i].ai.clone(), true));
        }

        // Anchor the all-time champion in randomized mode so a harsh seed never loses it
        if (
            this.bestEver &&
            this.#isCompatibleBrain(this.bestEver.brain) &&
            this.bestEver.generation !== this.generation &&
            nextCars.length < popSize
        ) {
            nextCars.push(this.#createCar(this.bestEver.brain.clone(), true));
        }

        // 2. Fresh random immigrants for genetic diversity (when mutation is active)
        const immigrantFrac = this.evoConfig.mutation
            ? (this.stagnationCount >= 4 ? 0.1 : 0.05)
            : 0;
        const immigrantCount = Math.min(
            Math.round(popSize * immigrantFrac),
            popSize - nextCars.length
        );
        for (let i = 0; i < immigrantCount; i++) {
            nextCars.push(this.#createCar(null, false));
        }

        // 3. Fill remaining slots via selection + optional crossover + multi-scale mutation
        const baseRate = this.evoConfig.mutationRate;
        const baseStrength = this.effectiveMutationStrength;

        while (nextCars.length < popSize) {
            const parentA = this.#selectParent(sorted);
            let childBrain;

            // Combine 40% neuron-preserving crossover with 60% asexual mutation
            // to avoid the neuroevolution competing-conventions bottleneck
            if (this.evoConfig.crossover && Math.random() < 0.4) {
                const parentB = this.#selectParent(sorted, parentA);
                childBrain = FC.crossover(parentA.ai, parentB.ai, "neuron");
            } else {
                childBrain = parentA.ai.clone();
            }

            if (this.evoConfig.mutation) {
                // Multi-scale mutation: 30% fine-tune, 45% standard, 25% bold exploration
                const bucket = nextCars.length % 4;
                if (bucket === 0) {
                    childBrain.mutate(baseRate * 0.5, baseStrength * 0.4);
                } else if (bucket === 3) {
                    childBrain.mutate(
                        Math.min(0.85, baseRate * 1.5),
                        Math.min(0.9, baseStrength * 1.45)
                    );
                } else {
                    childBrain.mutate(baseRate, baseStrength);
                }
            }

            nextCars.push(this.#createCar(childBrain, false));
        }

        this.generation++;
        this.tick = 0;
        this.maxTicks = this.#computeMaxTicks(this.generation - 1);
        this.cars = nextCars;

        const seed = this.#getSeedForGeneration(this.generation - 1);
        this.trafficManager = new TrafficManager(this.road, this.evoConfig.trafficMode, seed);
    }
}

class Game {
    constructor(callbacks = {}) {
        this.mainCanvas = document.getElementById("carCanvas");
        this.mainCtx = this.mainCanvas.getContext("2d");

        this.nnCanvas = document.getElementById("nnCanvas");
        this.nnCtx = this.nnCanvas.getContext("2d");

        this.callbacks = callbacks;

        this.mode = "idle"; // "evolution" | "watch" | "play"
        this.paused = false;
        this.simSpeed = 1;
        this.requestID = null;

        this.aiConfig = {
            numRay: 5,
            hiddenLayer: [8, 8]
        };

        this.evoConfig = {
            populationSize: 200,
            mutation: true,
            mutationRate: 0.15,
            mutationStrength: 0.25,
            adaptiveMutation: true,
            crossover: true,
            selectionMethod: "tournament",
            trafficMode: "progressive"
        };

        this.roadWidth = 220;
        this.road = new Road(this.roadWidth / 2, this.roadWidth * 0.88);

        this.engine = null;
        this.bestBrainRecord = this.loadBrainFromStorage();

        // Solo / manual mode state
        this.soloCars = [];
        this.soloTraffic = null;
        this.soloTick = 0;

        this.#resizeCanvases();
        window.addEventListener("resize", () => this.#resizeCanvases());
    }

    #resizeCanvases() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        const carRect = this.mainCanvas.parentElement
            ? this.mainCanvas.parentElement.getBoundingClientRect()
            : { height: 600 };
        const viewHeight = Math.max(420, Math.floor(carRect.height));

        this.mainCanvas.style.width = `${this.roadWidth}px`;
        this.mainCanvas.style.height = `${viewHeight}px`;
        this.mainCanvas.width = Math.round(this.roadWidth * dpr);
        this.mainCanvas.height = Math.round(viewHeight * dpr);
        this.mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.mainViewHeight = viewHeight;

        const nnContainer = this.nnCanvas.parentElement;
        const nnWidth = nnContainer
            ? Math.max(260, Math.floor(nnContainer.getBoundingClientRect().width))
            : 340;
        this.nnCanvas.style.width = `${nnWidth}px`;
        this.nnCanvas.style.height = `${viewHeight}px`;
        this.nnCanvas.width = Math.round(nnWidth * dpr);
        this.nnCanvas.height = Math.round(viewHeight * dpr);
        this.nnCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.nnViewWidth = nnWidth;
        this.nnViewHeight = viewHeight;
    }

    configAI(numRay, numLayer, numNeuron) {
        const hiddenLayer = [];
        for (let i = 0; i < numLayer; i++) {
            hiddenLayer.push(numNeuron);
        }
        this.aiConfig = { numRay, hiddenLayer };
    }

    configEvo(partial) {
        this.evoConfig = { ...this.evoConfig, ...partial };
        if (this.engine) {
            this.engine.evoConfig = { ...this.evoConfig };
        }
    }

    setSimSpeed(speed) {
        this.simSpeed = clamp(speed, 1, 25);
    }

    togglePause() {
        this.paused = !this.paused;
        this.#emitStats();
        return this.paused;
    }

    stop() {
        if (this.requestID !== null) {
            cancelAnimationFrame(this.requestID);
            this.requestID = null;
        }
        for (let i = 0; i < this.soloCars.length; i++) {
            this.soloCars[i].dispose();
        }
        this.soloCars = [];
    }

    startEvolution(seedFromBest = false) {
        this.stop();
        this.mode = "evolution";
        this.paused = false;

        this.road = new Road(this.roadWidth / 2, this.roadWidth * 0.88);
        this.engine = new EvolutionEngine(this.road, this.aiConfig, this.evoConfig);

        let seedBrain = null;
        if (seedFromBest && this.bestBrainRecord && this.bestBrainRecord.brain) {
            seedBrain = this.bestBrainRecord.brain;
        }
        this.engine.startFresh(seedBrain);

        if (this.callbacks.onResetCharts) {
            this.callbacks.onResetCharts();
        }
        if (this.callbacks.onModeChange) {
            this.callbacks.onModeChange("evolution");
        }

        this.#startLoop();
    }

    skipGeneration() {
        if (this.mode !== "evolution" || !this.engine) return;
        const summary = this.engine.finishGeneration();
        this.#handleGenerationSummary(summary);
    }

    watchBestAI() {
        const record = this.getBestBrainRecord();
        if (!record || !record.brain) return false;

        this.stop();
        this.mode = "watch";
        this.paused = false;

        const cfg = record.aiConfig || this.aiConfig;
        this.road = new Road(this.roadWidth / 2, this.roadWidth * 0.88);
        const seed = this.evoConfig.trafficMode === "random"
            ? (Date.now() >>> 0)
            : (this.evoConfig.trafficMode === "fixed" ? 1337 : 42);
        this.soloTraffic = new TrafficManager(this.road, this.evoConfig.trafficMode, seed);
        this.soloTick = 0;

        const aiCar = new Car(
            this.road.getLaneCenter(1),
            0,
            30,
            50,
            "AI",
            cfg.numRay,
            cfg.hiddenLayer
        );
        aiCar.ai = record.brain.clone();
        aiCar.isElite = true;
        this.soloCars = [aiCar];

        if (this.callbacks.onModeChange) {
            this.callbacks.onModeChange("watch");
        }
        this.#startLoop();
        return true;
    }

    startManualPlay(includeBestGhost = true) {
        this.stop();
        this.mode = "play";
        this.paused = false;

        this.road = new Road(this.roadWidth / 2, this.roadWidth * 0.88);
        const seed = this.evoConfig.trafficMode === "random"
            ? (Date.now() >>> 0)
            : 42;
        this.soloTraffic = new TrafficManager(this.road, this.evoConfig.trafficMode, seed);
        this.soloTick = 0;

        const playerCar = new Car(
            this.road.getLaneCenter(1),
            0,
            30,
            50,
            "KEY",
            this.aiConfig.numRay,
            this.aiConfig.hiddenLayer
        );
        this.soloCars = [playerCar];

        const record = this.getBestBrainRecord();
        if (includeBestGhost && record && record.brain) {
            const cfg = record.aiConfig || this.aiConfig;
            const ghostCar = new Car(
                this.road.getLaneCenter(1),
                0,
                30,
                50,
                "AI",
                cfg.numRay,
                cfg.hiddenLayer
            );
            ghostCar.ai = record.brain.clone();
            ghostCar.isElite = true;
            this.soloCars.push(ghostCar);
        }

        if (this.callbacks.onModeChange) {
            this.callbacks.onModeChange("play");
        }
        this.#startLoop();
    }

    getBestBrainRecord() {
        if (this.engine && this.engine.bestEver) {
            if (
                !this.bestBrainRecord ||
                this.engine.bestEver.score >= this.bestBrainRecord.score
            ) {
                return this.engine.bestEver;
            }
        }
        return this.bestBrainRecord;
    }

    saveBestBrainToStorage() {
        const record = this.getBestBrainRecord();
        if (!record || !record.brain) return null;
        const payload = {
            version: 2,
            savedAt: new Date().toISOString(),
            score: record.score,
            generation: record.generation,
            overtakes: record.overtakes || 0,
            aiConfig: record.aiConfig,
            network: record.brain.serialize()
        };
        try {
            window.localStorage.setItem("sdc_best_brain_v2", JSON.stringify(payload));
        } catch (e) {
            console.warn("Could not save brain to localStorage:", e);
        }
        this.bestBrainRecord = {
            ...record,
            brain: record.brain.clone()
        };
        return payload;
    }

    loadBrainFromStorage() {
        try {
            const raw = window.localStorage.getItem("sdc_best_brain_v2");
            if (!raw) return null;
            return this.importBrainPayload(JSON.parse(raw));
        } catch (e) {
            return null;
        }
    }

    importBrainPayload(payload) {
        if (!payload || !payload.network) {
            throw new Error("Missing network payload");
        }
        const brain = FC.fromJSON(payload.network);
        const dims = brain.getStructure();
        const aiConfig = payload.aiConfig || {
            numRay: dims[0] - 2,
            hiddenLayer: dims.slice(1, -1)
        };
        this.bestBrainRecord = {
            brain,
            score: typeof payload.score === "number" ? payload.score : 0,
            generation: payload.generation || 0,
            overtakes: payload.overtakes || 0,
            aiConfig
        };
        return this.bestBrainRecord;
    }

    clearSavedBrain() {
        try {
            window.localStorage.removeItem("sdc_best_brain_v2");
        } catch (e) {}
        this.bestBrainRecord = null;
    }

    #handleGenerationSummary(summary) {
        if (this.engine && this.engine.bestEver) {
            if (
                !this.bestBrainRecord ||
                this.engine.bestEver.score > this.bestBrainRecord.score
            ) {
                this.bestBrainRecord = {
                    ...this.engine.bestEver,
                    brain: this.engine.bestEver.brain.clone()
                };
            }
        }
        if (this.callbacks.onGenerationComplete) {
            this.callbacks.onGenerationComplete(summary);
        }
    }

    #startLoop() {
        const frame = time => {
            if (!this.paused) {
                this.#updateSimulation();
            }
            this.#render(time || 0);
            this.#emitStats();
            this.requestID = requestAnimationFrame(frame);
        };
        this.requestID = requestAnimationFrame(frame);
    }

    #updateSimulation() {
        if (this.mode === "evolution" && this.engine) {
            const startMs = performance.now();
            const steps = this.simSpeed;
            for (let s = 0; s < steps; s++) {
                const summary = this.engine.step();
                if (summary) {
                    this.#handleGenerationSummary(summary);
                }
                // Keep UI responsive even at Max speed
                if (s > 0 && performance.now() - startMs > 14) {
                    break;
                }
            }
        } else if ((this.mode === "watch" || this.mode === "play") && this.soloTraffic) {
            const steps = this.mode === "watch" ? Math.min(this.simSpeed, 6) : 1;
            for (let s = 0; s < steps; s++) {
                const lead = this.soloCars[0];
                this.soloTraffic.ensureAhead(lead.y - 1400);
                this.soloTraffic.pruneBehind(lead.y);

                const traffic = this.soloTraffic.traffic;
                for (let i = 0; i < traffic.length; i++) {
                    traffic[i].update(this.road.border, []);
                }
                for (let i = 0; i < this.soloCars.length; i++) {
                    this.soloCars[i].update(this.road.border, traffic, this.road);
                }
                this.soloTick++;
            }
        }
    }

    #render(time) {
        const ctx = this.mainCtx;
        const w = this.roadWidth;
        const h = this.mainViewHeight;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = "#1b1d1a";
        ctx.fillRect(0, 0, w, h);

        let focusCar = null;
        let cars = [];
        let traffic = [];

        if (this.mode === "evolution" && this.engine) {
            cars = this.engine.cars;
            traffic = this.engine.trafficManager.traffic;
            focusCar = this.engine.getLeadCar();
        } else if (this.soloCars.length > 0 && this.soloTraffic) {
            cars = this.soloCars;
            traffic = this.soloTraffic.traffic;
            focusCar = this.soloCars[0];
        }

        if (!focusCar) return;

        const cameraOffsetY = -focusCar.y + h * 0.72;
        const viewTop = focusCar.y - h * 0.78;
        const viewBottom = focusCar.y + h * 0.35;

        ctx.save();
        ctx.translate(0, cameraOffsetY);

        this.road.draw(ctx, viewTop, viewBottom);

        // Draw traffic within viewport
        for (let i = 0; i < traffic.length; i++) {
            const t = traffic[i];
            if (t.y < viewTop - 80 || t.y > viewBottom + 80) continue;
            t.draw(ctx, "#d95b5b", false);
        }

        // Draw non-focus cars first (translucent swarm)
        for (let i = 0; i < cars.length; i++) {
            const c = cars[i];
            if (c === focusCar) continue;
            if (c.y < viewTop - 80 || c.y > viewBottom + 80) continue;
            if (this.mode === "play") {
                c.draw(ctx, "#6db9a0", false, { alpha: 0.72, outline: "#c5f2e1", badge: "AI" });
            } else {
                const color = c.isElite ? "#f5c451" : "#6ea8d9";
                c.draw(ctx, color, false, { alpha: c.isElite ? 0.55 : 0.22 });
            }
        }

        // Draw focal car on top with sensor rays
        const focusColor =
            this.mode === "play"
                ? "#4f9cf9"
                : this.mode === "watch"
                    ? "#6db9a0"
                    : "#38b28b";
        focusCar.draw(ctx, focusColor, true, {
            alpha: 1,
            outline: focusCar.isElite ? "#f5c451" : "#e8fff7"
        });

        ctx.restore();

        // Render neural network visualizer for focal car
        if (focusCar.ai) {
            const isDark = document.documentElement.getAttribute("data-theme") === "dark" ||
                (!document.documentElement.getAttribute("data-theme") &&
                    window.matchMedia &&
                    window.matchMedia("(prefers-color-scheme: dark)").matches);
            Visualizer.drawNetwork(
                this.nnCtx,
                focusCar.ai,
                this.nnViewWidth,
                this.nnViewHeight,
                time,
                { isDark }
            );
        }
    }

    #emitStats() {
        if (!this.callbacks.onStatsUpdate) return;
        if (this.mode === "evolution" && this.engine) {
            const lead = this.engine.getLeadCar();
            const alive = this.engine.getAliveCount();
            const liveScore = lead ? this.engine.computeScore(lead) : 0;
            this.callbacks.onStatsUpdate({
                mode: this.mode,
                paused: this.paused,
                generation: this.engine.generation,
                alive,
                total: this.engine.cars.length,
                tick: this.engine.tick,
                maxTicks: this.engine.maxTicks,
                liveScore,
                liveOvertakes: lead ? lead.overtakes : 0,
                allTimeBest: this.engine.bestEver ? this.engine.bestEver.score : liveScore,
                effectiveMutationStrength: this.engine.effectiveMutationStrength,
                stagnationCount: this.engine.stagnationCount,
                simSpeed: this.simSpeed,
                hasBestBrain: Boolean(this.getBestBrainRecord())
            });
        } else if (this.soloCars.length > 0) {
            const car = this.soloCars[0];
            this.callbacks.onStatsUpdate({
                mode: this.mode,
                paused: this.paused,
                generation: this.bestBrainRecord ? this.bestBrainRecord.generation : 0,
                alive: car.crashed ? 0 : 1,
                total: 1,
                tick: this.soloTick,
                maxTicks: 0,
                liveScore: Math.max(0, -car.bestY) / 100 + car.overtakes * 2.5,
                liveOvertakes: car.overtakes,
                crashed: car.crashed,
                allTimeBest: this.bestBrainRecord ? this.bestBrainRecord.score : 0,
                simSpeed: this.simSpeed,
                hasBestBrain: Boolean(this.getBestBrainRecord())
            });
        }
    }
}
