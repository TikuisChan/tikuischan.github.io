class Car {
    constructor(
        x,
        y,
        width,
        height,
        controlType,
        sensorRayCount = 5,
        hiddenLayer = [8, 8],
        speedFactor = 1
    ) {
        this.x = x;
        this.y = y;
        this.angle = 0;
        this.speed = 0;

        this.width = width;
        this.height = height;

        this.type = controlType;
        this.crashed = false;
        this.stalled = false;
        this.isElite = false;

        /*
        Instead of a constant friction + max speed cap, frictional deceleration is:
            speed * frictionCoeff
        so terminal speed is acceleration / frictionCoeff.
        */
        this.frictionCoeff = 0.05;
        switch (controlType) {
            case "KEY":
            case "AI":
                this.acceleration = 0.2 * speedFactor;
                break;
            case "DUMMY":
                this.acceleration = 0.08 * speedFactor;
                break;
            default:
                this.acceleration = 0.2;
        }
        this.maxSpeed = this.acceleration / this.frictionCoeff;

        this.controls = new Controls(controlType);

        if (controlType !== "DUMMY") {
            const nnStructure = [sensorRayCount + 2];
            if (Array.isArray(hiddenLayer) && hiddenLayer.length > 0) {
                for (let i = 0; i < hiddenLayer.length; i++) {
                    nnStructure.push(hiddenLayer[i]);
                }
            } else {
                nnStructure.push(8, 8);
            }
            nnStructure.push(4);
            this.ai = new FC(nnStructure);
            this.sensors = new Sensor(this, sensorRayCount);
        } else {
            this.ai = null;
            this.sensors = null;
        }

        // Fitness & telemetry state
        this.score = 0;
        this.bestY = y;
        this.aliveTicks = 0;
        this.stallTicks = 0;
        this.overtakes = 0;
        this.laneAlignmentSum = 0;
        this.steerChanges = 0;
        this.lastSteerDir = 0;
        this.passedTrafficIds = new Set();

        this.shape = this.#createShape();
    }

    resetPos(x, resetScore = false) {
        this.x = x;
        this.y = 0;
        this.angle = 0;
        this.speed = 0;
        this.crashed = false;
        this.stalled = false;
        this.bestY = 0;
        this.aliveTicks = 0;
        this.stallTicks = 0;
        this.overtakes = 0;
        this.laneAlignmentSum = 0;
        this.steerChanges = 0;
        this.lastSteerDir = 0;
        this.passedTrafficIds.clear();
        if (resetScore) {
            this.score = 0;
        }
        this.shape = this.#createShape();
    }

    dispose() {
        if (this.controls && typeof this.controls.dispose === "function") {
            this.controls.dispose();
        }
    }

    draw(ctx, carColor, drawSensor = false, options = {}) {
        const { alpha = 1, outline = null, badge = null } = options;

        if (this.type !== "DUMMY" && drawSensor && this.sensors) {
            this.sensors.draw(ctx);
        }

        ctx.save();
        ctx.globalAlpha = this.crashed ? Math.min(alpha, 0.28) : alpha;
        ctx.translate(this.x, this.y);
        ctx.rotate(-this.angle);

        const w = this.width;
        const h = this.height;
        const r = 5;

        // Car body (rounded rectangle)
        ctx.fillStyle = this.crashed ? "#6e706c" : carColor;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, r);
        ctx.fill();

        if (outline && !this.crashed) {
            ctx.lineWidth = 2;
            ctx.strokeStyle = outline;
            ctx.stroke();
        }

        // Windshield & rear glass cue (shows heading clearly)
        ctx.fillStyle = this.crashed
            ? "rgba(255,255,255,0.12)"
            : "rgba(18, 19, 17, 0.36)";
        ctx.beginPath();
        ctx.roundRect(-w * 0.36, -h * 0.28, w * 0.72, h * 0.24, 2);
        ctx.fill();

        // Headlight accents
        if (!this.crashed) {
            ctx.fillStyle = this.type === "DUMMY"
                ? "rgba(255, 224, 178, 0.65)"
                : "rgba(255, 250, 210, 0.85)";
            ctx.fillRect(-w * 0.38, -h * 0.48, w * 0.2, 2.5);
            ctx.fillRect(w * 0.18, -h * 0.48, w * 0.2, 2.5);
        }

        if (badge && !this.crashed) {
            ctx.fillStyle = "#ffffff";
            ctx.font = "600 8px 'IBM Plex Mono', monospace";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(badge, 0, h * 0.16);
        }

        ctx.restore();
    }

    update(roadBorders, traffic, road = null) {
        if (this.type === "DUMMY") {
            this.speed -= this.frictionCoeff * this.speed;
            if (this.controls.forward) {
                this.speed -= this.acceleration;
            }
            this.y += this.speed;
            this.shape = this.#createShape();
            return;
        }

        if (this.crashed) {
            return;
        }

        // Update sensors FIRST so the AI always decides on fresh, valid readings
        this.sensors.update(roadBorders, traffic);

        this.#move();
        this.shape = this.#createShape();
        this.crashed = this.#checkCollision(roadBorders, traffic);

        if (!this.crashed) {
            this.aliveTicks++;

            // Track forward progress; require moving meaningfully faster than traffic to avoid tailgating
            if (this.y < this.bestY) {
                this.bestY = this.y;
            }
            if (this.speed < -2.1 && Math.abs(this.angle) < Math.PI * 0.45) {
                this.stallTicks = 0;
            } else {
                this.stallTicks++;
            }

            // Lane discipline tracking while advancing
            if (road && this.speed < -1.2) {
                this.laneAlignmentSum += road.getLaneAlignment(this.x);
            }

            // Count clean overtakes of traffic cars
            for (let i = 0; i < traffic.length; i++) {
                const other = traffic[i];
                const dy = other.y - this.y;
                if (
                    dy > this.height &&
                    dy < 260 &&
                    other.id !== undefined &&
                    !this.passedTrafficIds.has(other.id)
                ) {
                    this.passedTrafficIds.add(other.id);
                    this.overtakes++;
                    this.stallTicks = 0;
                }
            }

            // Auto-terminate stalled, tailgating, spinning, or reversing AI cars
            if (this.type === "AI") {
                if (
                    this.stallTicks > 150 ||
                    Math.abs(this.angle) > Math.PI * 0.6 ||
                    this.y > 120
                ) {
                    this.stalled = true;
                    this.crashed = true;
                }
            }
        }
    }

    #checkCollision(roadBorders, traffic) {
        for (let i = 0; i < roadBorders.length; i++) {
            if (polyIntersect(this.shape, roadBorders[i])) {
                return true;
            }
        }
        const collisionBoundY = this.height + 65;
        for (let i = 0; i < traffic.length; i++) {
            const other = traffic[i];
            if (Math.abs(other.y - this.y) > collisionBoundY) {
                continue;
            }
            if (polyIntersect(this.shape, other.shape)) {
                return true;
            }
        }
        return false;
    }

    #createShape() {
        const corners = [];
        const alpha = Math.atan2(this.width, this.height);
        const halfDiag = Math.hypot(this.width, this.height) / 2;

        // Top right
        corners.push({
            x: this.x - Math.sin(this.angle - alpha) * halfDiag,
            y: this.y - Math.cos(this.angle - alpha) * halfDiag
        });
        // Top left
        corners.push({
            x: this.x - Math.sin(this.angle + alpha) * halfDiag,
            y: this.y - Math.cos(this.angle + alpha) * halfDiag
        });
        // Bottom left
        corners.push({
            x: this.x - Math.sin(Math.PI + this.angle - alpha) * halfDiag,
            y: this.y - Math.cos(Math.PI + this.angle - alpha) * halfDiag
        });
        // Bottom right
        corners.push({
            x: this.x - Math.sin(Math.PI + this.angle + alpha) * halfDiag,
            y: this.y - Math.cos(Math.PI + this.angle + alpha) * halfDiag
        });
        return corners;
    }

    #move() {
        this.speed -= this.frictionCoeff * this.speed;

        if (this.type === "AI" && this.ai && this.sensors) {
            const rayCount = this.sensors.rayCount;
            const X = new Array(rayCount + 2);
            for (let i = 0; i < rayCount; i++) {
                const reading = this.sensors.readings[i];
                X[i] = reading === null ? 0 : 1 - reading.offset;
            }
            // Forward speed in [-0.5, 1] (positive when driving forward)
            X[rayCount] = -this.speed / this.maxSpeed;
            // Smooth heading cue in [-1, 1] without 2*pi discontinuity
            X[rayCount + 1] = Math.sin(this.angle);

            const control = this.ai.predict(X);
            this.controls.forward = control[0];
            this.controls.left = control[1];
            this.controls.right = control[2];
            this.controls.backward = control[3];
        } else if (this.type === "KEY" && this.ai && this.sensors) {
            // Keep NN input values synced for optional live visualization in manual mode
            const rayCount = this.sensors.rayCount;
            const X = new Array(rayCount + 2);
            for (let i = 0; i < rayCount; i++) {
                const reading = this.sensors.readings[i];
                X[i] = reading === null ? 0 : 1 - reading.offset;
            }
            X[rayCount] = -this.speed / this.maxSpeed;
            X[rayCount + 1] = Math.sin(this.angle);
            this.ai.forward(X);
        }

        // Brake overrides throttle so cars cannot exploit gas+brake to match traffic speed
        if (this.controls.backward) {
            this.speed += this.acceleration * 0.75;
        } else if (this.controls.forward) {
            this.speed -= this.acceleration;
        }

        let steerDir = 0;
        if (Math.abs(this.speed) >= 0.05) {
            const flip = this.speed <= 0 ? 1 : -1;
            if (this.controls.right) {
                this.angle -= 0.035 * flip;
                steerDir -= 1;
            }
            if (this.controls.left) {
                this.angle += 0.035 * flip;
                steerDir += 1;
            }
        }

        if (steerDir !== 0 && this.lastSteerDir !== 0 && steerDir !== this.lastSteerDir) {
            this.steerChanges++;
        }
        if (steerDir !== 0) {
            this.lastSteerDir = steerDir;
        }

        this.x += this.speed * Math.sin(this.angle);
        this.y += this.speed * Math.cos(this.angle);
    }
}
