/* Regrese: žetonová vrstva se musí držet commitovaného pohledu — korekční
   transform se počítá z pohledu, který byl skutečně vykreslen (painted),
   ne z pohledu zahozeného renderu. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import { useMapCamera, type CameraView } from "./MapCamera";
import { createElement, useRef } from "react";

function fakeNode() {
  const el: any = {
    style: {},
    listeners: {},
    addEventListener(t: string, f: any) { el.listeners[t] = f; },
    removeEventListener() {},
    setAttribute(k: string, v: string) { el[k] = v; },
    getAttribute(k: string) { return el[k]; },
    querySelector(sel: string) { return sel === '[data-tactical-surface="tokens"]' ? el.tokens : null; },
    querySelectorAll() { return []; },
    ownerDocument: { defaultView: { addEventListener() {}, removeEventListener() {} } },
  };
  el.tokens = { style: {} };
  return el;
}

function Probe({ onCam }: { onCam: (c: ReturnType<typeof useMapCamera>) => void }) {
  const cam = useMapCamera({ x: 0, y: 0, k: 1 }, 48);
  onCam(cam);
  return createElement("div", { ref: cam.root }, createElement("div", { "data-tactical-surface": "tokens" }));
}

let rafQ: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  rafQ = [];
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => { rafQ.push(f); return rafQ.length; });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const flushRaf = () => { const q = rafQ; rafQ = []; q.forEach(f => f()); };

it("tokens surface transform maps the *committed* view to the live view", async () => {
  let cam!: ReturnType<typeof useMapCamera>;
  let tree: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<Probe onCam={(c) => { cam = c; }} />, {
      createNodeMock: () => fakeNode(),
    });
  });
  const tokens = (cam.root.current as any).tokens;

  // animovaný posun: live=V1, painted=V0 → korekce mapuje V0→V1
  const v1: CameraView = { x: 10, y: 20, k: 2 };
  act(() => { cam.setView(v1); flushRaf(); });
  expect(tokens.style.transform).toBe("translate(10px,20px) scale(2)");

  // po settle commitu se painted synchronizuje → korekce se vynuluje
  await act(async () => { vi.advanceTimersByTime(300); });
  flushRaf();
  expect(tokens.style.transform).toBe("translate(0px,0px) scale(1)");
  act(() => tree!.unmount());
});
