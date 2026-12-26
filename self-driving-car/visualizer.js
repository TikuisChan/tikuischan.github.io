class Visualizer {
    static drawNetwork(ctx, network, viewWidth, viewHeight, time = 0) {
        const width = viewWidth || ctx.canvas.width;
        const height = viewHeight || ctx.canvas.height;

        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = "#141614";
        ctx.fillRect(0, 0, width, height);

        if (!network || !Array.isArray(network.model) || network.model.length === 0) {
            return;
        }

        const marginX = 36;
        const marginTop = 44;
        const marginBottom = 46;
        const left = marginX;
        const top = marginTop;
        const innerWidth = Math.max(80, width - marginX * 2);
        const innerHeight = Math.max(120, height - marginTop - marginBottom);

        const numLayers = network.model.length;
        const layerHeight = innerHeight / numLayers;

        const maxNodes = Math.max(
            network.model[0].inputSize,
            ...network.model.map(l => l.outputSize)
        );
        const nodeRadius = clamp(Math.floor(innerWidth / (maxNodes * 3.1)), 9, 17);

        // Layer input labels
        const inputCount = network.model[0].inputSize;
        const rayCount = Math.max(0, inputCount - 2);
        const inputLabels = [];
        for (let i = 0; i < rayCount; i++) {
            inputLabels.push(`R${i + 1}`);
        }
        inputLabels.push("SPD", "ANG");

        const outputLabels = ["▲", "◀", "▶", "▼"];

        // Draw connections first so nodes sit cleanly on top
        ctx.save();
        ctx.lineDashOffset = -(time || 0) / 55;
        for (let i = 0; i < numLayers; i++) {
            const layerTop = top + innerHeight - (i + 1) * layerHeight;
            Visualizer.#drawConnections(
                ctx,
                network.model[i],
                left,
                layerTop,
                innerWidth,
                layerHeight
            );
        }
        ctx.restore();

        // Draw nodes & labels
        for (let i = 0; i < numLayers; i++) {
            const layerTop = top + innerHeight - (i + 1) * layerHeight;
            const drawInput = i === 0;
            const outLabels = i === numLayers - 1 ? outputLabels : [];
            Visualizer.#drawNodes(
                ctx,
                network.model[i],
                left,
                layerTop,
                innerWidth,
                layerHeight,
                nodeRadius,
                drawInput,
                inputLabels,
                outLabels
            );
        }

        // Subtle footer legend
        ctx.save();
        ctx.font = "500 10px 'IBM Plex Mono', monospace";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(237, 235, 228, 0.55)";
        ctx.fillText("LIVE NEURAL NETWORK", 14, 18);

        ctx.textAlign = "right";
        ctx.fillStyle = "#6db9a0";
        ctx.fillText("+weight", width - 68, 18);
        ctx.fillStyle = "#e07a5f";
        ctx.fillText("-weight", width - 14, 18);
        ctx.restore();
    }

    static #getNodeX(index, count, left, width) {
        if (count <= 1) return left + width * 0.5;
        return left + (index / (count - 1)) * width;
    }

    static #drawConnections(ctx, layer, left, top, width, height) {
        const bottom = top + height;
        for (let i = 0; i < layer.inputSize; i++) {
            const x1 = Visualizer.#getNodeX(i, layer.inputSize, left, width);
            const inputAct = layer.X && layer.X[i] !== undefined ? layer.X[i] : 0;

            for (let j = 0; j < layer.outputSize; j++) {
                const w = layer.weight[j][i];
                const absW = Math.abs(w);
                if (absW < 0.04) continue;

                const x2 = Visualizer.#getNodeX(j, layer.outputSize, left, width);
                const strength = Math.tanh(absW * 0.9);
                const signalBoost = 0.25 + 0.75 * Math.min(1, Math.abs(inputAct));
                const alpha = clamp(strength * signalBoost * 0.78, 0.06, 0.85);

                ctx.beginPath();
                ctx.setLineDash([6, 4]);
                ctx.lineWidth = 0.8 + strength * 1.9;
                ctx.strokeStyle =
                    w >= 0
                        ? `rgba(109, 185, 160, ${alpha.toFixed(3)})`
                        : `rgba(224, 122, 95, ${alpha.toFixed(3)})`;
                ctx.moveTo(x1, bottom);
                ctx.lineTo(x2, top);
                ctx.stroke();
            }
        }
        ctx.setLineDash([]);
    }

    static #drawNodes(
        ctx,
        layer,
        left,
        top,
        width,
        height,
        nodeRadius,
        drawInput,
        inputLabels,
        outputLabels
    ) {
        const bottom = top + height;

        if (drawInput) {
            for (let i = 0; i < layer.inputSize; i++) {
                const x = Visualizer.#getNodeX(i, layer.inputSize, left, width);
                const val = layer.X && layer.X[i] !== undefined ? layer.X[i] : 0;

                ctx.beginPath();
                ctx.arc(x, bottom, nodeRadius, 0, Math.PI * 2);
                ctx.fillStyle = "#1c1f1c";
                ctx.fill();
                ctx.lineWidth = 1.25;
                ctx.strokeStyle = "rgba(237, 235, 228, 0.26)";
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(x, bottom, nodeRadius * 0.68, 0, Math.PI * 2);
                ctx.fillStyle = getSignalRGBA(val);
                ctx.fill();

                if (inputLabels[i]) {
                    ctx.font = "500 9px 'IBM Plex Mono', monospace";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "top";
                    ctx.fillStyle = "rgba(237, 235, 228, 0.62)";
                    ctx.fillText(inputLabels[i], x, bottom + nodeRadius + 6);
                }
            }
        }

        for (let i = 0; i < layer.outputSize; i++) {
            const x = Visualizer.#getNodeX(i, layer.outputSize, left, width);
            const rawVal = layer.predict && layer.predict[i] !== undefined ? layer.predict[i] : 0;
            const isOutput = Boolean(outputLabels[i]);
            const active = isOutput ? rawVal > 0.5 : rawVal;

            // Outer node background
            ctx.beginPath();
            ctx.arc(x, top, nodeRadius, 0, Math.PI * 2);
            ctx.fillStyle = "#1c1f1c";
            ctx.fill();

            // Inner activation fill
            ctx.beginPath();
            ctx.arc(x, top, nodeRadius * 0.68, 0, Math.PI * 2);
            if (isOutput) {
                ctx.fillStyle = active
                    ? "rgba(245, 196, 81, 0.95)"
                    : "rgba(237, 235, 228, 0.08)";
            } else {
                ctx.fillStyle = getSignalRGBA(rawVal);
            }
            ctx.fill();

            // Bias ring
            ctx.beginPath();
            ctx.lineWidth = 1.6;
            ctx.strokeStyle = getWeightRGBA(layer.bias[i]);
            ctx.arc(x, top, nodeRadius, 0, Math.PI * 2);
            ctx.setLineDash([3, 3]);
            ctx.stroke();
            ctx.setLineDash([]);

            if (isOutput) {
                ctx.font = `600 ${Math.round(nodeRadius * 0.85)}px 'IBM Plex Sans', sans-serif`;
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillStyle = active ? "#141614" : "rgba(237, 235, 228, 0.52)";
                ctx.fillText(outputLabels[i], x, top + 0.5);
            }
        }
    }
}

function getSignalRGBA(value) {
    const v = clamp(Number.isFinite(value) ? value : 0, -1, 1);
    const alpha = clamp(Math.abs(v), 0.08, 0.95);
    if (v >= 0) {
        return `rgba(245, 196, 81, ${alpha.toFixed(3)})`;
    }
    return `rgba(110, 168, 217, ${alpha.toFixed(3)})`;
}

function getWeightRGBA(value) {
    const v = Math.tanh((Number.isFinite(value) ? value : 0) * 0.8);
    const alpha = clamp(Math.abs(v), 0.15, 0.9);
    if (v >= 0) {
        return `rgba(109, 185, 160, ${alpha.toFixed(3)})`;
    }
    return `rgba(224, 122, 95, ${alpha.toFixed(3)})`;
}

/* ==========================================================================
   Evolution Analytics Charts (Chart.js primary + Canvas 2D offline fallback)
   ========================================================================== */
class EvolutionCharts {
    constructor(evoCanvasId, distCanvasId) {
        this.evoCanvas = document.getElementById(evoCanvasId);
        this.distCanvas = document.getElementById(distCanvasId);
        this.useChartJs = typeof Chart !== "undefined";

        this.labels = [];
        this.bestData = [];
        this.avgData = [];
        this.upperStdData = [];
        this.lowerStdData = [];
        this.allTimeData = [];
        this.latestScores = [];
        this.latestGen = 0;

        this.evoChart = null;
        this.distChart = null;

        this.#initCharts();
    }

    #getThemeColors() {
        const isDark =
            document.documentElement.getAttribute("data-theme") === "dark" ||
            (!document.documentElement.getAttribute("data-theme") &&
                window.matchMedia &&
                window.matchMedia("(prefers-color-scheme: dark)").matches);
        return {
            isDark,
            text: isDark ? "#b4b2a8" : "#4e4e48",
            grid: isDark ? "rgba(237, 235, 228, 0.08)" : "rgba(22, 22, 20, 0.08)",
            bg: isDark ? "#191a17" : "#ffffff",
            best: isDark ? "#f5c451" : "#c48414",
            avg: isDark ? "#6db9a0" : "#1d5547",
            stdBand: isDark ? "rgba(109, 185, 160, 0.18)" : "rgba(29, 85, 71, 0.14)",
            allTime: isDark ? "rgba(237, 235, 228, 0.45)" : "rgba(22, 22, 20, 0.38)",
            bar: isDark ? "rgba(109, 185, 160, 0.72)" : "rgba(29, 85, 71, 0.72)",
            barBorder: isDark ? "#6db9a0" : "#1d5547"
        };
    }

    #initCharts() {
        this.destroy();
        const c = this.#getThemeColors();

        if (this.useChartJs) {
            this.evoChart = new Chart(this.evoCanvas, {
                type: "line",
                data: {
                    labels: this.labels,
                    datasets: [
                        {
                            label: "Avg + 1σ",
                            data: this.upperStdData,
                            borderColor: "transparent",
                            backgroundColor: c.stdBand,
                            pointRadius: 0,
                            fill: "+1",
                            tension: 0.25
                        },
                        {
                            label: "Avg - 1σ",
                            data: this.lowerStdData,
                            borderColor: "transparent",
                            backgroundColor: "transparent",
                            pointRadius: 0,
                            fill: false,
                            tension: 0.25
                        },
                        {
                            label: "Avg Score",
                            data: this.avgData,
                            borderColor: c.avg,
                            backgroundColor: c.avg,
                            borderWidth: 2,
                            pointRadius: 2,
                            tension: 0.25
                        },
                        {
                            label: "Gen Best",
                            data: this.bestData,
                            borderColor: c.best,
                            backgroundColor: c.best,
                            borderWidth: 2.2,
                            pointRadius: 2.5,
                            tension: 0.2
                        },
                        {
                            label: "All-Time Best",
                            data: this.allTimeData,
                            borderColor: c.allTime,
                            borderDash: [4, 4],
                            borderWidth: 1.4,
                            pointRadius: 0,
                            tension: 0
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: { duration: 150 },
                    interaction: { mode: "index", intersect: false },
                    plugins: {
                        legend: {
                            labels: {
                                color: c.text,
                                boxWidth: 10,
                                font: { family: "'IBM Plex Mono', monospace", size: 10 },
                                filter: item => !item.text.includes("1σ")
                            }
                        }
                    },
                    scales: {
                        x: {
                            ticks: { color: c.text, maxTicksLimit: 8, font: { size: 10 } },
                            grid: { color: c.grid },
                            title: { display: true, text: "Generation", color: c.text, font: { size: 10 } }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: { color: c.text, font: { size: 10 } },
                            grid: { color: c.grid },
                            title: { display: true, text: "Fitness", color: c.text, font: { size: 10 } }
                        }
                    }
                }
            });

            this.distChart = new Chart(this.distCanvas, {
                type: "bar",
                data: {
                    labels: [],
                    datasets: [
                        {
                            label: "Cars in Bin",
                            data: [],
                            backgroundColor: c.bar,
                            borderColor: c.barBorder,
                            borderWidth: 1,
                            borderRadius: 3
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    animation: { duration: 150 },
                    plugins: {
                        legend: { display: false }
                    },
                    scales: {
                        x: {
                            ticks: { color: c.text, font: { size: 9 } },
                            grid: { display: false },
                            title: { display: true, text: "Score Bin", color: c.text, font: { size: 10 } }
                        },
                        y: {
                            beginAtZero: true,
                            ticks: { color: c.text, precision: 0, font: { size: 10 } },
                            grid: { color: c.grid },
                            title: { display: true, text: "Cars", color: c.text, font: { size: 10 } }
                        }
                    }
                }
            });
        } else {
            this.#drawFallbackCharts();
        }
    }

    reset() {
        this.labels.length = 0;
        this.bestData.length = 0;
        this.avgData.length = 0;
        this.upperStdData.length = 0;
        this.lowerStdData.length = 0;
        this.allTimeData.length = 0;
        this.latestScores = [];
        this.latestGen = 0;

        if (this.useChartJs && this.evoChart && this.distChart) {
            this.evoChart.update();
            this.distChart.data.labels = [];
            this.distChart.data.datasets[0].data = [];
            this.distChart.update();
        } else {
            this.#drawFallbackCharts();
        }
    }

    updateTheme() {
        if (this.useChartJs) {
            const c = this.#getThemeColors();
            if (this.evoChart) {
                const ds = this.evoChart.data.datasets;
                ds[0].backgroundColor = c.stdBand;
                ds[2].borderColor = c.avg;
                ds[2].backgroundColor = c.avg;
                ds[3].borderColor = c.best;
                ds[3].backgroundColor = c.best;
                ds[4].borderColor = c.allTime;
                this.evoChart.options.plugins.legend.labels.color = c.text;
                this.evoChart.options.scales.x.ticks.color = c.text;
                this.evoChart.options.scales.x.title.color = c.text;
                this.evoChart.options.scales.x.grid.color = c.grid;
                this.evoChart.options.scales.y.ticks.color = c.text;
                this.evoChart.options.scales.y.title.color = c.text;
                this.evoChart.options.scales.y.grid.color = c.grid;
                this.evoChart.update("none");
            }
            if (this.distChart) {
                this.distChart.data.datasets[0].backgroundColor = c.bar;
                this.distChart.data.datasets[0].borderColor = c.barBorder;
                this.distChart.options.scales.x.ticks.color = c.text;
                this.distChart.options.scales.x.title.color = c.text;
                this.distChart.options.scales.y.ticks.color = c.text;
                this.distChart.options.scales.y.title.color = c.text;
                this.distChart.options.scales.y.grid.color = c.grid;
                this.distChart.update("none");
            }
        } else {
            this.#drawFallbackCharts();
        }
    }

    pushGeneration(summary) {
        this.labels.push(summary.generation);
        this.bestData.push(Number(summary.bestScore.toFixed(2)));
        this.avgData.push(Number(summary.avgScore.toFixed(2)));
        this.upperStdData.push(Number((summary.avgScore + summary.stdScore).toFixed(2)));
        this.lowerStdData.push(Number(Math.max(0, summary.avgScore - summary.stdScore).toFixed(2)));
        this.allTimeData.push(Number(summary.allTimeBest.toFixed(2)));
        this.latestScores = summary.scores || [];
        this.latestGen = summary.generation;

        const hist = this.#buildHistogram(this.latestScores, 10);

        if (this.useChartJs && this.evoChart && this.distChart) {
            this.evoChart.update();
            this.distChart.data.labels = hist.labels;
            this.distChart.data.datasets[0].data = hist.counts;
            this.distChart.update();
        } else {
            this.#drawFallbackCharts(hist);
        }
    }

    #buildHistogram(scores, binCount = 10) {
        if (!scores || scores.length === 0) {
            return { labels: [], counts: [] };
        }
        const maxVal = Math.max(1, ...scores);
        const step = maxVal / binCount;
        const counts = new Array(binCount).fill(0);
        const labels = new Array(binCount);
        for (let i = 0; i < binCount; i++) {
            const lo = i * step;
            labels[i] = lo < 10 ? lo.toFixed(1) : Math.round(lo).toString();
        }
        for (let i = 0; i < scores.length; i++) {
            const idx = Math.min(binCount - 1, Math.floor(scores[i] / step));
            counts[idx]++;
        }
        return { labels, counts };
    }

    #drawFallbackCharts(hist = null) {
        this.#drawFallbackLine();
        this.#drawFallbackHistogram(hist || this.#buildHistogram(this.latestScores, 10));
    }

    #setupFallbackCanvas(canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = canvas.parentElement.getBoundingClientRect();
        const w = Math.max(200, Math.floor(rect.width));
        const h = Math.max(150, Math.floor(rect.height));
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        const ctx = canvas.getContext("2d");
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { ctx, w, h };
    }

    #drawFallbackLine() {
        const { ctx, w, h } = this.#setupFallbackCanvas(this.evoCanvas);
        const c = this.#getThemeColors();
        ctx.clearRect(0, 0, w, h);

        const pad = { top: 24, right: 14, bottom: 26, left: 36 };
        const plotW = w - pad.left - pad.right;
        const plotH = h - pad.top - pad.bottom;

        // Legend
        ctx.font = "500 10px 'IBM Plex Mono', monospace";
        ctx.fillStyle = c.best;
        ctx.fillText("— Best", pad.left, 13);
        ctx.fillStyle = c.avg;
        ctx.fillText("— Avg (±1σ)", pad.left + 58, 13);

        if (this.labels.length === 0) {
            ctx.fillStyle = c.text;
            ctx.textAlign = "center";
            ctx.fillText("Waiting for Generation 1…", w / 2, h / 2);
            return;
        }

        const maxY = Math.max(5, ...this.bestData, ...this.upperStdData) * 1.1;
        const n = this.labels.length;
        const xFor = i => pad.left + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
        const yFor = v => pad.top + plotH - (clamp(v, 0, maxY) / maxY) * plotH;

        // Gridlines
        ctx.strokeStyle = c.grid;
        ctx.lineWidth = 1;
        ctx.fillStyle = c.text;
        ctx.textAlign = "right";
        for (let g = 0; g <= 3; g++) {
            const val = (maxY * g) / 3;
            const y = yFor(val);
            ctx.beginPath();
            ctx.moveTo(pad.left, y);
            ctx.lineTo(pad.left + plotW, y);
            ctx.stroke();
            ctx.fillText(val.toFixed(0), pad.left - 5, y + 3);
        }

        // ±1σ shaded band
        if (n >= 2) {
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
                const x = xFor(i);
                const y = yFor(this.upperStdData[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            for (let i = n - 1; i >= 0; i--) {
                ctx.lineTo(xFor(i), yFor(this.lowerStdData[i]));
            }
            ctx.closePath();
            ctx.fillStyle = c.stdBand;
            ctx.fill();
        }

        const drawSeries = (arr, color, dashed = false) => {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = dashed ? 1.2 : 2;
            if (dashed) ctx.setLineDash([4, 4]);
            ctx.beginPath();
            for (let i = 0; i < n; i++) {
                const x = xFor(i);
                const y = yFor(arr[i]);
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.stroke();
            if (n === 1) {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(xFor(0), yFor(arr[0]), 3, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        };

        drawSeries(this.allTimeData, c.allTime, true);
        drawSeries(this.avgData, c.avg);
        drawSeries(this.bestData, c.best);
    }

    #drawFallbackHistogram(hist) {
        const { ctx, w, h } = this.#setupFallbackCanvas(this.distCanvas);
        const c = this.#getThemeColors();
        ctx.clearRect(0, 0, w, h);

        const pad = { top: 14, right: 12, bottom: 26, left: 32 };
        const plotW = w - pad.left - pad.right;
        const plotH = h - pad.top - pad.bottom;

        if (!hist.counts.length) {
            ctx.font = "500 10px 'IBM Plex Mono', monospace";
            ctx.fillStyle = c.text;
            ctx.textAlign = "center";
            ctx.fillText("Score distribution appears after Gen 1", w / 2, h / 2);
            return;
        }

        const maxCount = Math.max(1, ...hist.counts);
        const barW = plotW / hist.counts.length;
        ctx.font = "500 9px 'IBM Plex Mono', monospace";

        for (let i = 0; i < hist.counts.length; i++) {
            const bh = (hist.counts[i] / maxCount) * plotH;
            const x = pad.left + i * barW + 2;
            const y = pad.top + plotH - bh;
            ctx.fillStyle = c.bar;
            ctx.fillRect(x, y, Math.max(2, barW - 4), bh);

            if (i % 2 === 0) {
                ctx.fillStyle = c.text;
                ctx.textAlign = "center";
                ctx.fillText(hist.labels[i], x + (barW - 4) / 2, h - 8);
            }
        }
    }

    destroy() {
        if (this.evoChart) {
            this.evoChart.destroy();
            this.evoChart = null;
        }
        if (this.distChart) {
            this.distChart.destroy();
            this.distChart = null;
        }
    }
}