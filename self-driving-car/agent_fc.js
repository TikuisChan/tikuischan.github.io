class FC {
    constructor(structure) {
        this.model = [];
        if (Array.isArray(structure)) {
            // Define a new model from layer sizes, e.g. [7, 8, 8, 4]
            for (let i = 0; i < structure.length - 2; i++) {
                const newLayer = new Layer(structure[i], structure[i + 1], "tanh");
                newLayer.initLayer();
                this.model.push(newLayer);
            }
            const lastLayer = new Layer(
                structure[structure.length - 2],
                structure[structure.length - 1],
                "sigmoid"
            );
            lastLayer.initLayer();
            this.model.push(lastLayer);
        } else if (structure && typeof structure === "object" && Array.isArray(structure.model)) {
            // Deep copy an existing or deserialized model
            structure.model.forEach(layer => {
                const newLayer = new Layer(layer.inputSize, layer.outputSize, layer.activate_type);
                for (let i = 0; i < layer.outputSize; i++) {
                    newLayer.bias[i] = layer.bias[i];
                    for (let j = 0; j < layer.inputSize; j++) {
                        newLayer.weight[i][j] = layer.weight[i][j];
                    }
                }
                this.model.push(newLayer);
            });
        }
    }

    clone() {
        return new FC(this);
    }

    getStructure() {
        if (this.model.length === 0) return [];
        const dims = [this.model[0].inputSize];
        for (let i = 0; i < this.model.length; i++) {
            dims.push(this.model[i].outputSize);
        }
        return dims;
    }

    forward(X) {
        let xOut = X;
        for (let i = 0; i < this.model.length; i++) {
            xOut = this.model[i].forward(xOut);
        }
        return xOut;
    }

    predict(X) {
        const prob = this.forward(X);
        return [prob[0] > 0.5, prob[1] > 0.5, prob[2] > 0.5, prob[3] > 0.5];
    }

    mutate(rate = 0.15, strength = 0.25) {
        for (let l = 0; l < this.model.length; l++) {
            this.model[l].mutate(rate, strength);
        }
    }

    static crossover(parentA, parentB, mode = "neuron") {
        if (
            !parentB ||
            parentA.model.length !== parentB.model.length
        ) {
            return parentA.clone();
        }

        const child = parentA.clone();
        for (let l = 0; l < child.model.length; l++) {
            const layerA = parentA.model[l];
            const layerB = parentB.model[l];
            const outLayer = child.model[l];
            if (
                layerA.inputSize !== layerB.inputSize ||
                layerA.outputSize !== layerB.outputSize
            ) {
                return parentA.clone();
            }

            for (let i = 0; i < outLayer.outputSize; i++) {
                if (mode === "neuron") {
                    // Preserve each neuron's complete receptive field (weights + bias together)
                    const takeB = Math.random() < 0.5;
                    const src = takeB ? layerB : layerA;
                    outLayer.bias[i] = src.bias[i];
                    for (let j = 0; j < outLayer.inputSize; j++) {
                        outLayer.weight[i][j] = src.weight[i][j];
                    }
                } else {
                    outLayer.bias[i] = FC.#mixGene(layerA.bias[i], layerB.bias[i], mode);
                    for (let j = 0; j < outLayer.inputSize; j++) {
                        outLayer.weight[i][j] = FC.#mixGene(
                            layerA.weight[i][j],
                            layerB.weight[i][j],
                            mode
                        );
                    }
                }
            }
        }
        return child;
    }

    static #mixGene(a, b, mode) {
        if (mode === "uniform") {
            return Math.random() < 0.5 ? a : b;
        }
        // BLX-alpha style arithmetic blend mixed with occasional pure parent allele
        const r = Math.random();
        if (r < 0.25) return a;
        if (r < 0.5) return b;
        const alpha = Math.random() * 1.2 - 0.1;
        return clamp(lerp(a, b, alpha), -4, 4);
    }

    serialize() {
        return {
            structure: this.getStructure(),
            model: this.model.map(layer => ({
                inputSize: layer.inputSize,
                outputSize: layer.outputSize,
                activate_type: layer.activate_type,
                weight: layer.weight.map(row => row.slice()),
                bias: layer.bias.slice()
            }))
        };
    }

    static fromJSON(data) {
        if (!data || !Array.isArray(data.model) || data.model.length === 0) {
            throw new Error("Invalid neural network JSON");
        }
        return new FC(data);
    }
}

class Layer {
    /*
    X: input vector
    weight: matrix W[outputIdx][inputIdx]
    bias: vector b[outputIdx]
    Z: W * X + b
    activate: activation function ("tanh", "sigmoid", "relu")
    */
    constructor(inputSize, outputSize, activate = "sigmoid") {
        this.inputSize = inputSize;
        this.outputSize = outputSize;
        this.activate_type = activate;
        this.weight = Array.from({ length: outputSize }, () => new Array(inputSize).fill(0));
        this.bias = new Array(outputSize).fill(0);
        this.X = new Array(inputSize).fill(0);
        this.predict = new Array(outputSize).fill(0);

        switch (activate) {
            case "tanh":
                this.activate = tanh;
                break;
            case "relu":
                this.activate = relu;
                break;
            case "sigmoid":
            default:
                this.activate = sigmoid;
                break;
        }
    }

    initLayer() {
        // Xavier / Glorot uniform initialization for healthy initial signal variance
        const limit = Math.sqrt(6 / (this.inputSize + this.outputSize));
        for (let i = 0; i < this.outputSize; i++) {
            this.bias[i] = (Math.random() * 2 - 1) * 0.35;
            for (let j = 0; j < this.inputSize; j++) {
                this.weight[i][j] = (Math.random() * 2 - 1) * limit;
            }
        }
    }

    forward(X) {
        this.X = X;
        const Z = this.getZ(X);
        this.predict = this.activate(Z);
        return this.predict;
    }

    mutate(rate, strength = 0.25) {
        for (let i = 0; i < this.outputSize; i++) {
            if (Math.random() < rate) {
                if (Math.random() < 0.1) {
                    this.bias[i] = (Math.random() * 2 - 1) * 1.2;
                } else {
                    this.bias[i] = clamp(this.bias[i] + gaussianRandom() * strength, -4, 4);
                }
            }
            const row = this.weight[i];
            for (let j = 0; j < this.inputSize; j++) {
                if (Math.random() < rate) {
                    if (Math.random() < 0.1) {
                        row[j] = (Math.random() * 2 - 1) * 1.5;
                    } else {
                        row[j] = clamp(row[j] + gaussianRandom() * strength, -4, 4);
                    }
                }
            }
        }
    }

    getZ(X) {
        const output = new Array(this.outputSize);
        for (let i = 0; i < this.outputSize; i++) {
            const w = this.weight[i];
            let wx = this.bias[i];
            for (let j = 0; j < this.inputSize; j++) {
                wx += w[j] * X[j];
            }
            output[i] = wx;
        }
        return output;
    }
}
/*
Reference for neuroevolution:
1. Evolving Neural Networks
   A tutorial on evolutionary algorithms
   https://towardsdatascience.com/evolving-neural-networks-b24517bb3701
*/
