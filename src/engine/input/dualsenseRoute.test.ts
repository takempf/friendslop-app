// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { inputManager } from "./useInput";
import { dualSenseHidSource } from "./dualsenseSource";
import { NavigationPad } from "./navigation";
import {
  DUALSENSE_PRODUCT_ID,
  DUALSENSE_VENDOR_ID,
} from "./dualsense/dualsenseReport";
import type { HIDDevice, HIDInputReportEvent } from "@/types/webhid";

// Exercises the real composition in useInput: which path drives a DualSense
// that is open over WebHID and also listed by the Gamepad API.

function dualSensePad(axes: number[]): Gamepad {
  return {
    id: "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)",
    index: 0,
    connected: true,
    mapping: "standard",
    timestamp: 1,
    axes,
    buttons: Array.from({ length: 17 }, () => ({
      pressed: false,
      touched: false,
      value: 0,
    })),
  } as unknown as Gamepad;
}

function showPads(pads: Gamepad[]) {
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: () => pads,
  });
}

async function attachHid(): Promise<HIDDevice> {
  const device = {
    opened: true,
    vendorId: DUALSENSE_VENDOR_ID,
    productId: DUALSENSE_PRODUCT_ID,
    productName: "DualSense Wireless Controller",
    open: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    receiveFeatureReport: vi
      .fn()
      .mockResolvedValue(new DataView(new ArrayBuffer(0))),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as HIDDevice;
  await dualSenseHidSource.attachDevice(device);
  return device;
}

/** The Bluetooth full report (0x31): one header byte, then the pad state. */
function fullReport(device: HIDDevice, leftX = 128, hat = 8) {
  const data = new DataView(new ArrayBuffer(77));
  [leftX, 128, 128, 128].forEach((v, i) => data.setUint8(1 + i, v));
  data.setUint8(8, hat);
  dualSenseHidSource.handleInputReport({
    device,
    reportId: 0x31,
    data,
  } as unknown as HIDInputReportEvent);
}

/** The 9-byte Bluetooth simple report, sent until the pad is switched over. */
function simpleReport(device: HIDDevice) {
  const data = new DataView(new ArrayBuffer(9));
  [255, 128, 128, 128].forEach((v, i) => data.setUint8(i, v));
  dualSenseHidSource.handleInputReport({
    device,
    reportId: 0x01,
    data,
  } as unknown as HIDInputReportEvent);
}

function moveX() {
  inputManager.update(1 / 60);
  return inputManager.getFrame().moveX;
}

afterEach(() => {
  dualSenseHidSource.detachDevice();
  inputManager.reset();
  Reflect.deleteProperty(navigator, "getGamepads");
  vi.restoreAllMocks();
});

it("drives from WebHID when its full report freezes the Gamepad API entry", async () => {
  // macOS over Bluetooth: report 0x31 is vendor-defined in the descriptor, so
  // the browser's copy of the pad stays connected but reads rest forever.
  showPads([dualSensePad([0, 0, 0, 0])]);
  fullReport(await attachHid(), 255);

  expect(moveX()).toBeGreaterThan(0);
  expect(inputManager.getActiveDevice()).toBe("gamepad");
});

it("drives from the Gamepad API while WebHID only gets the simple report", async () => {
  showPads([dualSensePad([0.8, 0, 0, 0])]);
  simpleReport(await attachHid());

  expect(dualSenseHidSource.getState().connected).toBe(true);
  expect(moveX()).toBeGreaterThan(0);
});

it("counts a DualSense both paths can read once, from WebHID", async () => {
  const device = await attachHid();
  showPads([]);
  fullReport(device, 255);
  const hidOnly = moveX();

  showPads([dualSensePad([1, 0, 0, 0])]);
  fullReport(device, 255);

  expect(moveX()).toBeCloseTo(hidOnly);
});

it("falls back to the Gamepad API when reports stop", async () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(10_000);
  showPads([dualSensePad([0.8, 0, 0, 0])]);
  fullReport(await attachHid());
  expect(moveX()).toBe(0);

  now.mockReturnValue(10_400);
  expect(moveX()).toBeGreaterThan(0);
});

it("navigates menus with the WebHID d-pad past a frozen Gamepad API entry", async () => {
  showPads([dualSensePad([0, 0, 0, 0])]);
  const device = await attachHid();
  const nav = new NavigationPad();

  fullReport(device);
  expect(nav.poll()).toBeUndefined();
  fullReport(device, 128, 4); // d-pad down
  expect(nav.poll()).toBe(13);
});
