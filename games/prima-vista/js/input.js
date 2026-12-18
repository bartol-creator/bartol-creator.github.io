// One note bus for every input: MIDI keyboard, microphone and (with ?dev) the computer keyboard.
// Listeners get { type: "on"|"off"|"onset", midi, velocity, t (performance.now ms), source }.
const listeners = new Set();
export const held = new Map();      // midi -> velocity
export const state = { source: null, device: "" };

export function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function emit(e) {
  if (e.type === "on") held.set(e.midi, e.velocity);
  if (e.type === "off") held.delete(e.midi);
  listeners.forEach(fn => { try { fn(e); } catch (err) { console.error(err); } });
}
export function releaseAll(source) {
  for (const m of [...held.keys()]) emit({ type: "off", midi: m, velocity: 0, t: performance.now(), source });
}

// Computer keyboard for development: A W S E D F T G Y H U J K = C4..C5, Z/X octave down/up.
export function enableDevKeys() {
  const map = "awsedftgyhujkolp;'";
  let oct = 0;
  const down = new Set();
  addEventListener("keydown", e => {
    if (e.repeat || e.target.closest("input,textarea")) return;
    if (e.key === "z") { oct--; return; }
    if (e.key === "x") { oct++; return; }
    const i = map.indexOf(e.key.toLowerCase());
    if (i < 0) return;
    const m = 60 + i + oct * 12;
    down.add(e.code);
    emit({ type: "on", midi: m, velocity: 90, t: performance.now(), source: "keys" });
    e.code && (down[e.code] = m);
  });
  addEventListener("keyup", e => {
    if (down[e.code] == null) return;
    emit({ type: "off", midi: down[e.code], velocity: 0, t: performance.now(), source: "keys" });
    delete down[e.code];
  });
}
