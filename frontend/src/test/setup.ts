import "@testing-library/jest-dom/vitest";

// Node >= 25 ships an experimental global `localStorage`/`sessionStorage`
// that is undefined unless --localstorage-file is passed, and it shadows
// jsdom's working Storage. Point the globals back at jsdom's implementation.
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom;
if (dom) {
  for (const key of ["localStorage", "sessionStorage"] as const) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      get: () => dom.window[key],
    });
  }
}
