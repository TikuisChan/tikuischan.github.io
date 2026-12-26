function getInterceptPt(A, B, C, D) {
    /*
    For line segment AB and line segment CD, the intersection point satisfies:
    intercept.x = A.x + t * (B.x - A.x) = C.x + u * (D.x - C.x)
    intercept.y = A.y + t * (B.y - A.y) = C.y + u * (D.y - C.y)
    */
    const tNumerator = (D.x - C.x) * (A.y - C.y) - (D.y - C.y) * (A.x - C.x);
    const uNumerator = (C.y - A.y) * (A.x - B.x) - (A.y - B.y) * (C.x - A.x);
    const denominator = (D.y - C.y) * (B.x - A.x) - (B.y - A.y) * (D.x - C.x);

    if (denominator !== 0) {
        const t = tNumerator / denominator;
        const u = uNumerator / denominator;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
            return {
                x: A.x + (B.x - A.x) * t,
                y: A.y + (B.y - A.y) * t,
                offset: t
            };
        }
    }
    return null;
}

function polyIntersect(poly1, poly2) {
    for (let i = 0; i < poly1.length; i++) {
        const a = poly1[i];
        const b = poly1[(i + 1) % poly1.length];
        for (let j = 0; j < poly2.length; j++) {
            const intercept = getInterceptPt(
                a,
                b,
                poly2[j],
                poly2[(j + 1) % poly2.length]
            );
            if (intercept !== null) {
                return true;
            }
        }
    }
    return false;
}

function clamp(value, min, max) {
    return value < min ? min : (value > max ? max : value);
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function step(input) {
    return input > 0;
}

function softMax(X) {
    const maxVal = Math.max(...X);
    const s = X.map(x => Math.exp(x - maxVal));
    const sum = s.reduce((acc, x) => acc + x, 0);
    return s.map(x => x / sum);
}

function tanh(X) {
    return X.map(x => Math.tanh(x));
}

function sigmoid(X) {
    return X.map(x => 1 / (1 + Math.exp(-clamp(x, -40, 40))));
}

function relu(X) {
    return X.map(x => (x > 0 ? x : 0));
}

// Standard normal N(0, 1) via Box-Muller transform
function gaussianRandom() {
    let u = 0;
    let v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// Deterministic Mulberry32 PRNG for reproducible traffic courses
function createRng(seed) {
    let a = seed >>> 0;
    return function () {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function getRandomInt(max, rng = Math.random) {
    return Math.floor(rng() * max);
}