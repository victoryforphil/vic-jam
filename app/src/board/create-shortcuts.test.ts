import assert from "node:assert/strict";
import test from "node:test";
import { menuMnemonics, runMenuMnemonic, SpaceTap } from "./create-shortcuts.ts";

const canvas = new EventTarget();
const key = (fields: Partial<KeyboardEvent> = {}) => ({
  key: " ", timeStamp: 0, target: canvas, repeat: false, shiftKey: false, altKey: false,
  ctrlKey: false, metaKey: false, defaultPrevented: false, isComposing: false, keyCode: 0, ...fields,
});

test("an unmodified canvas tap opens once, only on release", () => {
  const tap = new SpaceTap();
  const up = key({ timeStamp: 150 });
  assert.equal(tap.release(up, true), false);
  assert.equal(tap.press(key(), true, true), true);
  assert.equal(tap.release(up, true), true);
  assert.equal(tap.release(up, true), false);
});

test("holds, repeats, canceled presses and active drags never become Create taps", () => {
  const tap = new SpaceTap();
  assert.equal(tap.press(key(), true, true), true);
  assert.equal(tap.release(key({ timeStamp: 450 }), true), false);
  assert.equal(tap.press(key(), true, true), true);
  tap.press(key({ repeat: true, timeStamp: 50 }), true, true);
  assert.equal(tap.release(key({ timeStamp: 90 }), true), false);
  assert.equal(tap.press(key(), true, true), true);
  tap.cancel(); // Pointer-down, losing focus, or another key during the gesture.
  assert.equal(tap.release(key({ timeStamp: 90 }), true), false);
  assert.equal(tap.press(key(), true, false), true); // Pan is still allowed, not Create.
  assert.equal(tap.release(key({ timeStamp: 90 }), true), false);
});

test("Space is not captured in controls or with modifiers, and can't finish on a new target", () => {
  const tap = new SpaceTap();
  assert.equal(tap.press(key(), false, true), false);
  for (const modifier of ["shiftKey", "altKey", "ctrlKey", "metaKey", "isComposing", "defaultPrevented"]) {
    assert.equal(tap.press(key({ [modifier]: true }), true, true), false, modifier);
  }
  tap.press(key(), true, true);
  assert.equal(tap.release(key({ target: new EventTarget(), timeStamp: 100 }), true), false);
  tap.press(key(), true, true);
  assert.equal(tap.release(key({ timeStamp: 100 }), false), false);
});

test("only a second distinct, quick tap in Create requests the palette", () => {
  const tap = new SpaceTap();
  const row = new EventTarget();
  const first = () => {
    tap.press(key(), true, true);
    assert.equal(tap.release(key({ timeStamp: 60 }), true), true);
  };
  const second = (timeStamp: number, repeat = false) => key({ target: row, timeStamp, repeat });

  first();
  assert.equal(tap.press(second(130), true, true, true), true);
  assert.equal(tap.release(second(175), true, true), true);
  assert.equal(tap.press(second(220), true, true, true), false);

  first();
  assert.equal(tap.press(second(361), true, true, true), false);
  assert.equal(tap.release(second(420), true, true), false);

  first();
  tap.press(second(130), true, true, true);
  tap.press(second(150, true), true, true, true);
  assert.equal(tap.release(second(175), true, true), false);

  first();
  tap.press(second(130), true, true, true);
  assert.equal(tap.release(second(450), true, true), false);

  first();
  tap.pointerMoved();
  assert.equal(tap.press(second(130), true, true, true), false);

  first();
  tap.cancel();
  assert.equal(tap.press(second(130), true, true, true), false);
});

test("mnemonics reserve explicit letters and choose unique alternatives within a level", () => {
  const letters = (items: Parameters<typeof menuMnemonics>[0]) => menuMnemonics(items).map(item => item.mnemonic);
  assert.deepEqual(letters([{ label: "Section" }, { label: "Shapes", mnemonic: "s" }, { label: "Basic", mnemonic: "b" }]), ["e", "s", "b"]);
  assert.deepEqual(letters([{ label: "Rectangle" }, { label: "Rounded Rectangle" }]), ["r", "o"]);
  assert.deepEqual(letters([{ label: "Diamond" }, { label: "Ellipse" }, { label: "Triangle" }]), ["d", "e", "t"]);
  assert.deepEqual(letters([{ label: "Matrix" }, { label: "More shapes…", mnemonic: "m" }]), ["a", "m"]);
});

test("the popup invokes the clicked action only in the active level, case-insensitively", () => {
  const ran: string[] = [];
  const item = (mnemonic: string, action: string) => ({ dataset: { mnemonic }, click: () => ran.push(action) });
  const root = [item("b", "repeat Basic"), item("s", "repeat Shapes"), item("e", "section")];
  const child = [item("d", "diamond"), item("e", "ellipse")];
  assert.equal(runMenuMnemonic(key({ key: "S", shiftKey: true }), root), true);
  assert.equal(runMenuMnemonic(key({ key: "d" }), root), false);
  assert.equal(runMenuMnemonic(key({ key: "e" }), child), true);
  assert.equal(runMenuMnemonic(key({ key: "s" }), child), false);
  assert.equal(runMenuMnemonic(key({ key: "e", repeat: true }), root), true);
  assert.equal(runMenuMnemonic(key({ key: "e" }), root), true);
  assert.equal(runMenuMnemonic(key({ key: "b", ctrlKey: true }), root), false);
  assert.equal(runMenuMnemonic(key({ key: "b", isComposing: true }), root), false);
  assert.equal(runMenuMnemonic(key({ key: "b" }), []), false);
  assert.deepEqual(ran, ["repeat Shapes", "ellipse", "section"]);
});
