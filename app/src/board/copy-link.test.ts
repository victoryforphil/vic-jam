import assert from "node:assert/strict";
import test from "node:test";
import { linkCopier } from "./copy-link.ts";

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: () => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function stalled() {
  const writes: string[] = [];
  const { promise, resolve, reject } = deferred<void>();
  const copier = linkCopier(url => { writes.push(url); return promise; });
  return { copier, writes, resolve, reject };
}

test("a stalled lookup never reaches the clipboard after a switch, dismissal or revocation", async () => {
  const { copier, writes, resolve } = stalled();
  const lookup = deferred<string>();
  const pending = copier.copy(lookup.promise);
  copier.cancel();
  lookup.resolve("old");
  resolve();
  assert.equal(await pending, undefined);
  assert.deepEqual(writes, []);
});

test("a stalled write stays silent once cancelled, whether it succeeds or fails", async () => {
  for (const end of ["resolve", "reject"] as const) {
    const { copier, writes, ...settle } = stalled();
    const pending = copier.copy("old");
    assert.deepEqual(writes, ["old"], "known links are written inside the click");
    copier.cancel();
    settle[end]();
    assert.equal(await pending, undefined);
  }
});

test("only the newest copy reports, and a missing target copies nothing", async () => {
  const { copier, writes, resolve, reject } = stalled();
  const old = copier.copy(Promise.resolve("old"));
  const next = copier.copy("new");
  resolve();
  assert.equal(await old, undefined);
  assert.deepEqual(await next, { url: "new", ok: true });
  assert.equal(await copier.copy(Promise.resolve(undefined)), undefined);
  assert.deepEqual(writes, ["new"]);
  reject();
  const denied = linkCopier(() => Promise.reject(new Error("denied")));
  assert.deepEqual(await denied.copy("url"), { url: "url", ok: false });
});
