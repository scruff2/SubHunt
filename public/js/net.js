// Connection to the game server, with automatic return to a match after a dropout.
const SEAT = 'subhunt-seat';

export class Net {
  constructor(on) { this.on = on; this.queue = []; this.wanted = false; this.rtt = 0; }
  get seat() { try { return JSON.parse(sessionStorage.getItem(SEAT)); } catch { return null; } }
  set seat(v) { if (v) sessionStorage.setItem(SEAT, JSON.stringify(v)); else sessionStorage.removeItem(SEAT); }

  open(first) {
    this.wanted = true; clearTimeout(this.retry);
    const url = new URL('ws', location.href.split(/[?#]/)[0]); url.protocol = url.protocol.replace('http', 'ws');
    const ws = (this.ws = new WebSocket(url));
    ws.onopen = () => { this.tries = 0; ws.send(JSON.stringify(first)); this.on.link?.(true); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'hb') { this.rtt = performance.now() - m.c; return; }
      if (m.t === 'joined') this.seat = { code: m.code, token: m.token };
      if (m.t === 'err') { this.close(); this.seat = null; }
      this.on[m.t]?.(m);
    };
    ws.onclose = () => {
      if (ws !== this.ws || !this.wanted) return;
      this.tries = (this.tries ?? 0) + 1; this.on.link?.(false);
      if (!this.seat) { this.wanted = false; return this.on.err?.({ msg: "Can't reach the game server. Check your connection and try again." }); }
      if (this.tries > 25) { this.close(); this.seat = null; return this.on.err?.({ msg: 'Connection lost.' }); }
      this.retry = setTimeout(() => this.open({ t: 'resume', ...this.seat }), Math.min(3000, 400 * this.tries));
    };
    clearInterval(this.beat); this.beat = setInterval(() => this.send({ t: 'hb', c: performance.now() }), 2000);
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  leave() { this.send({ t: 'leave' }); this.seat = null; this.close(); }
  close() { this.wanted = false; clearTimeout(this.retry); clearInterval(this.beat); const ws = this.ws; this.ws = null; ws?.close(); }
}
