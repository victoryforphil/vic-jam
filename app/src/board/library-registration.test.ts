import assert from "node:assert/strict";
import test from "node:test";
import { LibraryError } from "./library-client.ts";
import { libraryRegistration } from "./library-registration.ts";

const memory = () => {
  const data = new Map<string, string>();
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key) };
};
const board = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setup(storage = memory()) {
  const calls: string[] = [];
  const fixture = { calls, storage, fail: undefined as LibraryError | Error | undefined };
  const registration = libraryRegistration({
    storage,
    service: { async open(id: string) {
      calls.push(id);
      if (fixture.fail) throw fixture.fail;
      return { outcome: "added" as const, entry: { id, title: "t", revision: 0, editedAt: null } };
    } },
  });
  return { ...fixture, registration, fixture };
}

test("a successful registration leaves nothing pending", async () => {
  const { registration, calls } = setup();
  assert.equal(await registration.register(board(1), "One"), true);
  assert.deepEqual(registration.state().pending, []);
  assert.deepEqual(calls, [board(1)]);
});

test("a failed registration is kept visible, never dropped, and retry adds it", async () => {
  const { registration, fixture, calls } = setup();
  fixture.fail = new LibraryError("server", 503, "down");
  assert.equal(await registration.register(board(1), "One"), false);
  assert.deepEqual(registration.state().pending, [{ id: board(1), title: "One", reason: "other" }]);
  await registration.retry(); // still failing: nothing is lost
  assert.equal(registration.state().pending.length, 1);
  assert.equal(registration.state().retrying, false);
  fixture.fail = undefined;
  await registration.retry();
  assert.deepEqual(registration.state().pending, []);
  assert.equal(calls.length, 3);
});

test("an unconfirmed sign-in is reported as such and an unexpected error is still kept", async () => {
  const { registration, fixture } = setup();
  fixture.fail = new LibraryError("signin", 403, "Sign in again");
  await registration.register(board(1), "One");
  fixture.fail = new TypeError("boom");
  await registration.register(board(2), "Two");
  assert.deepEqual(registration.state().pending.map(row => [row.title, row.reason]), [["Two", "other"], ["One", "signin"]]);
});

test("pending registrations survive a reload of the tab and notify subscribers", async () => {
  const storage = memory();
  const first = setup(storage);
  first.fixture.fail = new LibraryError("offline", 0, "x");
  let notified = 0;
  first.registration.subscribe(() => notified++);
  await first.registration.register(board(1), "One");
  assert.ok(notified > 0);
  const reloaded = setup(storage);
  assert.deepEqual(reloaded.registration.state().pending.map(row => row.id), [board(1)]);
  await reloaded.registration.retry();
  assert.deepEqual(reloaded.registration.state().pending, []);
  assert.equal(storage.data.has("vic-jam:library-pending"), false);
});

test("retrying the same board twice keeps one pending row and dismiss only forgets the reminder", async () => {
  const { registration, fixture } = setup();
  fixture.fail = new LibraryError("offline", 0, "x");
  await registration.register(board(1), "One");
  await registration.register(board(1), "One");
  assert.equal(registration.state().pending.length, 1);
  registration.dismiss(board(1));
  assert.deepEqual(registration.state().pending, []);
});

test("corrupt saved state is ignored", () => {
  const storage = memory();
  storage.setItem("vic-jam:library-pending", "{not json");
  assert.deepEqual(setup(storage).registration.state().pending, []);
});

test("a drawing deleted before it could be listed is dropped instead of being retried", async () => {
  const { registration, fixture } = setup();
  fixture.fail = new LibraryError("server", 503, "down");
  await registration.register(board(1), "One");
  fixture.fail = new LibraryError("deleted", 410, "This drawing was deleted by its creator.");
  await registration.retry();
  assert.deepEqual(registration.state().pending, []);
});
