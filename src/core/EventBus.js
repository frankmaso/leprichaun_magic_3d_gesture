/** Piccolo emettitore di eventi, senza dipendenze. */
export class EventBus {
  constructor() {
    /** @type {Map<string, Set<Function>>} */
    this.map = new Map();
  }
  /** @returns {() => void} funzione per annullare l'iscrizione */
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  once(type, fn) {
    const off = this.on(type, (e) => { off(); fn(e); });
    return off;
  }
  off(type, fn) {
    this.map.get(type)?.delete(fn);
  }
  emit(type, payload) {
    const set = this.map.get(type);
    if (set) for (const fn of [...set]) fn(payload);
    const any = this.map.get('*');
    if (any) for (const fn of [...any]) fn(type, payload);
  }
  clear() {
    this.map.clear();
  }
}
