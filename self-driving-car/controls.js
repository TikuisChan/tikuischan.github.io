class Controls {
    constructor(controlType) {
        this.forward = false;
        this.right = false;
        this.left = false;
        this.backward = false;
        this.#abortController = null;

        switch (controlType) {
            case "KEY":
                this.#addKeyboardListeners();
                break;
            case "DUMMY":
                this.forward = true;
                break;
        }
    }

    #abortController;

    #addKeyboardListeners() {
        this.#abortController = new AbortController();
        const { signal } = this.#abortController;

        const handleKey = (event, isDown) => {
            const tag = event.target && event.target.tagName;
            if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") {
                return;
            }
            switch (event.key) {
                case "ArrowLeft":
                case "a":
                case "A":
                    this.left = isDown;
                    if (event.key === "ArrowLeft") event.preventDefault();
                    break;
                case "ArrowRight":
                case "d":
                case "D":
                    this.right = isDown;
                    if (event.key === "ArrowRight") event.preventDefault();
                    break;
                case "ArrowUp":
                case "w":
                case "W":
                    this.forward = isDown;
                    if (event.key === "ArrowUp") event.preventDefault();
                    break;
                case "ArrowDown":
                case "s":
                case "S":
                    this.backward = isDown;
                    if (event.key === "ArrowDown") event.preventDefault();
                    break;
            }
        };

        document.addEventListener("keydown", e => handleKey(e, true), { signal });
        document.addEventListener("keyup", e => handleKey(e, false), { signal });
    }

    dispose() {
        if (this.#abortController) {
            this.#abortController.abort();
            this.#abortController = null;
        }
    }
}