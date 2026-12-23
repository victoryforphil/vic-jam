import assert from "node:assert/strict";
import test from "node:test";
import { thumbnailCache, thumbnailKey } from "./thumbnail-cache.ts";

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
function setup(options: { concurrency?: number; capacity?: number } = {}) {
  let next = 0;
  const live = new Set<string>();
  const cache = thumbnailCache({ ...options, createUrl: () => { const url = "blob:" + ++next; live.add(url); return url; },
    revokeUrl: url => { assert.ok(live.delete(url), "revoked once"); } });
  return { cache, live };
}
const deferred = () => {
  let resolve!: (blob?: Blob) => void, reject!: (reason: Error) => void;
  const promise = new Promise<Blob | undefined>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};

test("loading, ready, empty and failed previews are distinct, and only failures are tried again", async () => {
  const { cache } = setup();
  let attempts = 0;
  cache.request("a", async () => new Blob(["x"]));
  assert.equal(cache.get("a")?.state, "loading");
  cache.request("b", async () => undefined);
  cache.request("c", async () => { attempts++; throw new Error("offline"); });
  await settle();
  assert.deepEqual(["a", "b", "c"].map(key => cache.get(key)?.state), ["ready", "empty", "failed"]);
  cache.request("c", async () => { attempts++; return undefined; });
  await settle();
  assert.equal(attempts, 1);
  cache.retryFailed();
  assert.equal(cache.get("a")?.state, "ready");
  cache.request("c", async () => { attempts++; return undefined; });
  await settle();
  assert.equal(attempts, 2);
  assert.equal(cache.get("c")?.state, "empty");
});

test("work is bounded and stops when a card leaves the screen, and coming back starts afresh", async () => {
  const { cache, live } = setup({ concurrency: 1 });
  const first = deferred();
  const signals: AbortSignal[] = [];
  const started: string[] = [];
  const release = cache.request("a", signal => { started.push("a"); signals.push(signal); return first.promise; });
  const skip = cache.request("b", async () => { started.push("b"); return undefined; });
  await settle();
  assert.deepEqual(started, ["a"]);
  skip(); // Never started, so it costs nothing.
  release();
  assert.equal(signals[0].aborted, true);
  assert.equal(cache.get("a"), undefined);
  cache.request("a", async () => { started.push("a again"); return new Blob(); });
  first.resolve(new Blob(["late"]));
  await settle();
  assert.deepEqual(started, ["a", "a again"]);
  assert.equal(cache.get("a")?.state, "ready");
  assert.equal(live.size, 1, "the late picture never became a URL");
});

test("URLs are revoked on eviction, deletion, a library change and close", async () => {
  const { cache, live } = setup({ capacity: 3, concurrency: 8 });
  const picture = async () => new Blob();
  const keys = [thumbnailKey("mine", "one", 1), thumbnailKey("mine", "one", 2), thumbnailKey("mine", "two", 1), thumbnailKey("device", "one", 1)];
  for (const key of keys) cache.request(key, picture);
  await settle();
  assert.equal(live.size, 3);
  assert.equal(cache.get(keys[0]), undefined);
  cache.forget("mine", "one");
  assert.deepEqual(keys.map(key => cache.get(key)?.state), [undefined, undefined, "ready", "ready"]);
  cache.forget("mine");
  assert.deepEqual(keys.map(key => cache.get(key)?.state), [undefined, undefined, undefined, "ready"]);
  const slow = deferred();
  cache.request("slow", () => slow.promise);
  await settle();
  cache.clear();
  slow.resolve(new Blob());
  await settle();
  assert.equal(live.size, 0);
  assert.equal(cache.size(), 0);
});
