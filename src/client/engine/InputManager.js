export class InputManager {
    constructor(canvas) {
        this.canvas = canvas;
        this.isThrusting = false;
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.escapeRequested = false;
        this.clickTarget = null;
        this.tapTarget = null;
        this.pointerDown = false;
        this.pointerX = 0;
        this.pointerY = 0;
        this.pointerStartX = 0;
        this.pointerStartY = 0;
        this.pointerDragDist = 0;
        this.pointerMoved = false;
        this.uiLocked = false;
        this.wheelDeltaY = 0;

        this.keys = new Set();
        this.setupListeners();
    }

    setUiLocked(locked) {
        this.uiLocked = Boolean(locked);
        if (this.uiLocked) {
            this.consumeAllPresses();
            this.keys.clear();
        }
    }

    _isInputFocused() {
        if (typeof document === 'undefined') return false;
        const el = document.activeElement;
        if (!el || !el.tagName) return false;
        const tag = el.tagName.toUpperCase();
        return tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(el.isContentEditable);
    }

    setupListeners() {
        if (typeof window === 'undefined') return;

        // Keyboard listeners
        window.addEventListener('keydown', (e) => {
            if (this.uiLocked || this._isInputFocused()) return;
            if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
                if (!this.keys.has(e.code)) {
                    this.justPressed = true;
                    if (e.code === 'Space') {
                        this.keyboardJustPressed = true;
                    }
                }
                this.keys.add(e.code);
                this.isThrusting = true;
                e.preventDefault();
            } else if (e.code === 'KeyP' || e.code === 'Escape') {
                this.pauseRequested = true;
                if (e.code === 'Escape') {
                    this.escapeRequested = true;
                }
                e.preventDefault();
            }
        });

        window.addEventListener('keyup', (e) => {
            this.keys.delete(e.code);
            if (!this.keys.has('Space') && !this.keys.has('ArrowUp') && !this.keys.has('KeyW') && !this.pointerDown) {
                this.isThrusting = false;
            }
        });

        // Pointer / Touch listeners (supports click + continuous slider dragging + tap-vs-drag)
        const onPointerDown = (e) => {
            if (this.uiLocked || this._isInputFocused()) return;
            this.pointerDown = true;
            this.pointerX = e.clientX;
            this.pointerY = e.clientY;
            this.pointerStartX = e.clientX;
            this.pointerStartY = e.clientY;
            this.pointerDragDist = 0;
            this.pointerMoved = false;
            this.justPressed = true;
            this.isThrusting = true;
            this.clickTarget = { x: e.clientX, y: e.clientY };
            if (e.cancelable) e.preventDefault();
        };

        const onPointerMove = (e) => {
            this.pointerX = e.clientX;
            this.pointerY = e.clientY;
            if (this.pointerDown) {
                const dx = e.clientX - this.pointerStartX;
                const dy = e.clientY - this.pointerStartY;
                this.pointerDragDist = Math.hypot(dx, dy);
                this.pointerMoved = this.pointerDragDist > 6;
            }
        };

        const onPointerUp = (e) => {
            const wasDown = this.pointerDown;
            const dragDist = this.pointerDragDist;
            this.pointerDown = false;
            this.pointerMoved = false;
            if (this.keys.size === 0) {
                this.isThrusting = false;
            }
            if (wasDown && dragDist < 10 && !this.uiLocked && !this._isInputFocused()) {
                this.tapTarget = { x: e.clientX, y: e.clientY };
            }
            if (e.cancelable) e.preventDefault();
        };

        this.canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
        window.addEventListener('pointermove', onPointerMove, { passive: true });
        window.addEventListener('pointerup', onPointerUp, { passive: false });
        window.addEventListener('pointercancel', onPointerUp, { passive: false });

        // Prevent default touch behaviors
        this.canvas.addEventListener('touchstart', (e) => {
            if (e.cancelable) e.preventDefault();
        }, { passive: false });

        this.canvas.addEventListener('wheel', (e) => {
            if (this.uiLocked) return;
            this.wheelDeltaY += e.deltaY;
        }, { passive: true });
    }

    consumeWheelDelta() {
        const d = this.wheelDeltaY;
        this.wheelDeltaY = 0;
        return d;
    }

    getActiveDragPointer() {
        if (!this.pointerDown) return null;
        return { x: this.pointerX, y: this.pointerY, moved: this.pointerMoved };
    }

    consumeJustPressed() {
        const val = this.justPressed;
        this.justPressed = false;
        return val;
    }

    consumeKeyboardStart() {
        const val = this.keyboardJustPressed;
        this.keyboardJustPressed = false;
        return val;
    }

    consumePause() {
        const val = this.pauseRequested;
        this.pauseRequested = false;
        return val;
    }

    consumeEscape() {
        const val = this.escapeRequested;
        this.escapeRequested = false;
        return val;
    }

    requestPause() {
        this.pauseRequested = true;
    }

    consumeClick() {
        const val = this.clickTarget;
        this.clickTarget = null;
        return val;
    }

    consumeTapUp() {
        const val = this.tapTarget;
        this.tapTarget = null;
        return val;
    }

    consumeAllPresses() {
        this.justPressed = false;
        this.keyboardJustPressed = false;
        this.pauseRequested = false;
        this.escapeRequested = false;
        this.isThrusting = false;
        this.pointerDown = false;
        this.pointerMoved = false;
        this.clickTarget = null;
        this.tapTarget = null;
    }
}
