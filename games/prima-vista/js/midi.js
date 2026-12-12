// Web MIDI keyboards. Chrome, Edge, Opera and Firefox on computers and Android support it; Safari does not.
import { emit, state } from "./input.js?v=15";

let access = null;
const changeListeners = new Set();
// The iPad app (Capacitor) has no Web MIDI; its native PrimaMidi plugin hands over the same bytes from CoreMIDI.
const native = () => window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.PrimaMidi;
export const supported = typeof navigator.requestMIDIAccess === "function" || !!native();
export const nativeApp = !!native();
let nativeList = [];

export function onDevicesChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
export function devices() {
  if (native()) return nativeList;
  if (!access) return [];
  return [...access.inputs.values()].map(i => ({ id: i.id, name: i.name || "MIDI keyboard", state: i.state }));
}

function handle(e) {
  const [st, d1, d2] = e.data;
  const cmd = st & 0xf0;
  const t = e.timeStamp || performance.now();
  if (cmd === 0x90 && d2 > 0) emit({ type: "on", midi: d1, velocity: d2, t, source: "midi" });
  else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) emit({ type: "off", midi: d1, velocity: 0, t, source: "midi" });
}

function attach() {
  for (const input of access.inputs.values()) input.onmidimessage = handle;
  const list = devices();
  state.device = list.map(d => d.name).join(", ");
  changeListeners.forEach(fn => fn(list));
}

let nativeOn = false;
async function startNative(P) {
  if (!nativeOn) {
    nativeOn = true;
    await P.addListener("midi", m => handle({ data: m.data, timeStamp: performance.now() }));
    await P.addListener("devices", m => { nativeList = (m.devices || []).map(d => ({ id: String(d.id), name: d.name || "MIDI keyboard", state: "connected" })); state.device = nativeList.map(d => d.name).join(", "); changeListeners.forEach(fn => fn(nativeList)); });
  }
  const r = await P.start();
  nativeList = (r.devices || []).map(d => ({ id: String(d.id), name: d.name || "MIDI keyboard", state: "connected" }));
  state.device = nativeList.map(d => d.name).join(", ");
  changeListeners.forEach(fn => fn(nativeList));
  return nativeList;
}
// Bluetooth MIDI on iPad: iOS's own pairing sheet (CABTMIDICentralViewController). Only in the app.
export async function pairBluetooth() { const P = native(); if (P) await P.showBluetooth(); }

export async function start() {
  if (!supported) throw new Error("unsupported");
  const P = native();
  if (P) return startNative(P);
  if (!access) {
    access = await navigator.requestMIDIAccess({ sysex: false });
    access.onstatechange = attach;
  }
  attach();
  return devices();
}
