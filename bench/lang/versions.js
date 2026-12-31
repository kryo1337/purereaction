import { createReaction } from "./reaction.js";
import { createStore } from "./store.js";

const fromHere = (path) => new URL(path, import.meta.url);

export const machines = [
  { name: "blood", wasm: fromHere("blood.wasm") },
  { name: "rust", wasm: fromHere("../../reaction.wasm") },
  { name: "c", wasm: fromHere("c.wasm") },
  { name: "wat", wasm: fromHere("wat.wasm") },
  { name: "js", create: createReaction },
];

export const stores = [
  { name: "store-wasm", wasm: fromHere("store.wasm") },
  { name: "store-js", create: createStore },
];

export async function load({ wasm, create }, readBytes) {
  if (create) return create();
  const { instance } = await WebAssembly.instantiate(await readBytes(wasm));
  return instance.exports;
}
