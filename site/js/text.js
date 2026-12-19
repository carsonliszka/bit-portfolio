// Small text effects: a typed-in scramble and a dot caption.
const gsap = window.gsap;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

// Types the text in while a short trail of random letters runs ahead of it.
export class Scramble {
  constructor(el, text) {
    this.el = el;
    this.state = { at: 0, glitch: 0 };
    this.trail = 2;
    this.out = document.createElement('span');
    this.ghost = document.createElement('span');
    this.ghost.style.opacity = 0;
    this.out.style.cssText = 'position:absolute;left:0;top:0;white-space:pre';
    el.style.position = el.style.position || 'relative';
    el.textContent = '';
    el.append(this.out, this.ghost);
    this.render = this.render.bind(this);
    this.set(text ?? '');
  }
  set(text) {
    this.text = text;
    this.ghost.textContent = text;
    el_aria(this.el, text);
  }
  render() {
    const at = Math.floor(this.state.at);
    const glitch = Math.floor(this.state.glitch);
    let line = this.text.substring(0, at);
    const cut = Math.max(0, line.length - glitch);
    line = line.substring(0, line.length - cut);
    for (let k = 0; k < cut - 1; k++) line += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    this.out.textContent = line;
  }
  show({ delay = 0, speed = 1, text } = {}) {
    if (text != null) this.set(text);
    const n = this.text.length;
    gsap.killTweensOf(this.state);
    this.state.at = 0;
    this.state.glitch = 0;
    this.out.textContent = '';
    gsap.to(this.state, { at: n, ease: 'none', duration: 0.04 * n * speed, delay });
    gsap.to(this.state, { glitch: n, ease: 'none', duration: (0.04 * n + 0.2 * this.trail) * speed, delay, onUpdate: this.render });
  }
  // Runs the scramble over text that is already showing.
  flick() {
    const n = this.text.length;
    gsap.killTweensOf(this.state);
    this.state.at = n;
    this.state.glitch = 0;
    gsap.to(this.state, { glitch: n, ease: 'none', duration: 0.03 * n + 0.3, onUpdate: this.render });
  }
  hide({ delay = 0, speed = 1 } = {}) {
    gsap.killTweensOf(this.state);
    gsap.to(this.state, { at: 0, ease: 'none', duration: 0.02 * this.text.length * speed, delay, onUpdate: this.render });
  }
}

function el_aria(el, text) {
  el.setAttribute('aria-label', text);
}

// Splits an element's text into one span per letter and returns the spans.
export function splitLetters(el) {
  const text = el.textContent;
  el.textContent = '';
  el.setAttribute('aria-label', text);
  return [...text].map((ch) => {
    const span = document.createElement('span');
    span.className = 'ch';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = ch === ' ' ? '\u00a0' : ch;
    el.append(span);
    return span;
  });
}
