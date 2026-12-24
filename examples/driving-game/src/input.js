// Keyboard + pointer input with edge detection.
export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set(); // edge: pressed this frame
    this.released = new Set();
    this._queueDown = [];
    this._queueUp = [];

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.code;
      this.keys.add(k);
      this._queueDown.push(k);
      // prevent page scroll on gameplay keys
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      this._queueUp.push(e.code);
    });
    window.addEventListener('blur', () => { this.keys.clear(); });
  }

  /** call once per frame BEFORE reading edges */
  begin() {
    this.pressed = new Set(this._queueDown);
    this.released = new Set(this._queueUp);
    this._queueDown = [];
    this._queueUp = [];
  }

  down(code) { return this.keys.has(code); }
  hit(code) { return this.pressed.has(code); }

  /** inject a virtual key (touch UI buttons reuse the keyboard pipeline) */
  virtual(code, down) {
    if (down) {
      if (!this.keys.has(code)) {
        this.keys.add(code);
        this._queueDown.push(code);
      }
    } else if (this.keys.delete(code)) {
      this._queueUp.push(code);
    }
  }

  /** analog controls in [-1, 1] */
  throttle() {
    let v = 0;
    if (this.down('KeyW') || this.down('ArrowUp')) v += 1;
    return v;
  }
  brake() {
    let v = 0;
    if (this.down('KeyS') || this.down('ArrowDown')) v += 1;
    return v;
  }
  steer() {
    let v = 0;
    if (this.down('KeyA') || this.down('ArrowLeft')) v += 1;
    if (this.down('KeyD') || this.down('ArrowRight')) v -= 1;
    return v;
  }
  handbrake() { return this.down('Space'); }
}
