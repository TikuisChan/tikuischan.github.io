class Road {
    constructor(x, width, laneCount = 3, roadLength = 2000000) {
        this.x = x;
        this.width = width;
        this.laneCount = laneCount;

        this.left = x - width / 2;
        this.right = x + width / 2;

        this.top = -roadLength / 2;
        this.bottom = roadLength / 2;

        const topLeft = { x: this.left, y: this.top };
        const bottomLeft = { x: this.left, y: this.bottom };
        const topRight = { x: this.right, y: this.top };
        const bottomRight = { x: this.right, y: this.bottom };
        this.border = [
            [topLeft, bottomLeft],
            [topRight, bottomRight]
        ];
    }

    getLaneCenter(laneNum) {
        const laneWidth = this.width / this.laneCount;
        const i = clamp(laneNum, 0, this.laneCount - 1);
        return this.left + i * laneWidth + laneWidth / 2;
    }

    // Returns 1 when centered in any lane, 0 at a lane divider or border
    getLaneAlignment(x) {
        const laneWidth = this.width / this.laneCount;
        let minDist = Infinity;
        for (let i = 0; i < this.laneCount; i++) {
            const center = this.left + i * laneWidth + laneWidth / 2;
            const d = Math.abs(x - center);
            if (d < minDist) minDist = d;
        }
        return clamp(1 - minDist / (laneWidth * 0.5), 0, 1);
    }

    draw(ctx, viewTop = null, viewBottom = null) {
        const yStart = viewTop !== null ? Math.floor(viewTop / 40) * 40 - 40 : this.top;
        const yEnd = viewBottom !== null ? Math.ceil(viewBottom / 40) * 40 + 40 : this.bottom;

        // Road asphalt surface
        ctx.fillStyle = "#262825";
        ctx.fillRect(this.left, yStart, this.width, yEnd - yStart);

        // Subtle shoulder strips
        ctx.fillStyle = "rgba(255, 255, 255, 0.04)";
        ctx.fillRect(this.left, yStart, 6, yEnd - yStart);
        ctx.fillRect(this.right - 6, yStart, 6, yEnd - yStart);

        // Dashed lane dividers
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "rgba(237, 235, 228, 0.42)";
        ctx.setLineDash([20, 20]);
        for (let i = 1; i < this.laneCount; i++) {
            const x = this.left + (this.width * i) / this.laneCount;
            ctx.beginPath();
            ctx.moveTo(x, yStart);
            ctx.lineTo(x, yEnd);
            ctx.stroke();
        }

        // Solid road borders
        ctx.setLineDash([]);
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(237, 235, 228, 0.85)";
        ctx.beginPath();
        ctx.moveTo(this.left, yStart);
        ctx.lineTo(this.left, yEnd);
        ctx.moveTo(this.right, yStart);
        ctx.lineTo(this.right, yEnd);
        ctx.stroke();

        // Start line marker at y = 0
        if (yStart <= 10 && yEnd >= -10) {
            ctx.save();
            ctx.strokeStyle = "rgba(109, 185, 160, 0.45)";
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(this.left + 6, 0);
            ctx.lineTo(this.right - 6, 0);
            ctx.stroke();
            ctx.restore();
        }
    }
}
