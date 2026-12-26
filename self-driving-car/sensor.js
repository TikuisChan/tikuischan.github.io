class Sensor {
    constructor(car, rayCount = 5, rayLength = 260) {
        this.car = car;
        this.rayCount = rayCount;
        this.rayLength = rayLength;
        this.viewAngle = Math.PI * 0.78; // ~140 deg FOV for peripheral lane awareness

        this.rays = [];
        this.readings = new Array(rayCount).fill(null);
    }

    update(roadBorders, traffic) {
        this.#castRays();
        for (let i = 0; i < this.rayCount; i++) {
            this.readings[i] = this.#getReading(this.rays[i], roadBorders, traffic);
        }
    }

    #getReading(ray, roadBorders, traffic) {
        let output = null;
        let tMin = Infinity;

        for (let i = 0; i < roadBorders.length; i++) {
            const intercept = getInterceptPt(
                ray[0],
                ray[1],
                roadBorders[i][0],
                roadBorders[i][1]
            );
            if (intercept && intercept.offset < tMin) {
                tMin = intercept.offset;
                output = intercept;
            }
        }

        const carY = this.car.y;
        const maxDist = this.rayLength + 60;
        for (let t = 0; t < traffic.length; t++) {
            const other = traffic[t];
            // Fast vertical culling skips distant traffic cars
            if (Math.abs(other.y - carY) > maxDist) {
                continue;
            }
            const shape = other.shape;
            if (!shape) continue;
            for (let i = 0; i < shape.length; i++) {
                const intercept = getInterceptPt(
                    ray[0],
                    ray[1],
                    shape[i],
                    shape[(i + 1) % shape.length]
                );
                if (intercept && intercept.offset < tMin) {
                    tMin = intercept.offset;
                    output = intercept;
                }
            }
        }
        return output;
    }

    #castRays() {
        this.rays.length = this.rayCount;
        const startX = this.car.x;
        const startY = this.car.y;

        for (let i = 0; i < this.rayCount; i++) {
            let rayAngle =
                this.rayCount === 1
                    ? 0
                    : -this.viewAngle / 2 + (i * this.viewAngle) / (this.rayCount - 1);
            rayAngle += this.car.angle;

            const start = { x: startX, y: startY };
            const end = {
                x: startX - Math.sin(rayAngle) * this.rayLength,
                y: startY - Math.cos(rayAngle) * this.rayLength
            };
            this.rays[i] = [start, end];
        }
    }

    draw(ctx) {
        ctx.save();
        for (let i = 0; i < this.rays.length; i++) {
            const ray = this.rays[i];
            if (!ray) continue;
            const hit = this.readings[i];
            const end = hit || ray[1];

            // Occluded segment past hit point
            if (hit) {
                ctx.beginPath();
                ctx.lineWidth = 1.5;
                ctx.strokeStyle = "rgba(18, 19, 17, 0.55)";
                ctx.moveTo(end.x, end.y);
                ctx.lineTo(ray[1].x, ray[1].y);
                ctx.stroke();
            }

            // Active ray segment
            ctx.beginPath();
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = hit
                ? "rgba(245, 196, 81, 0.85)"
                : "rgba(109, 185, 160, 0.55)";
            ctx.moveTo(ray[0].x, ray[0].y);
            ctx.lineTo(end.x, end.y);
            ctx.stroke();

            // Hit marker dot
            if (hit) {
                ctx.beginPath();
                ctx.arc(end.x, end.y, 3, 0, Math.PI * 2);
                ctx.fillStyle = "#f5c451";
                ctx.fill();
            }
        }
        ctx.restore();
    }
}