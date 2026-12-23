// Run after npm run build. The site, its API, the desktop and every drawing are synthetic. The address is the real
// one, because agents connect only there, but each request is answered here and nothing leaves this computer.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { installDesktop, site, syntheticDesktop } from "./desktop-fixture.mjs";
import { boardId, serveLibrary, syntheticLibrary } from "./documents-fixture.mjs";

const day = 24 * 60 * 60_000, id = boardId(1), shots = process.env.SHOTS;
let server, browser;
before(async () => {
  server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
  browser = await chromium.launch(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
});
after(async () => {
  await browser?.close();
  await server?.close();
});

/** The consent the Worker would keep. `failing` is an HTTP status, or "lost" for an answer that never arrives. */
function syntheticConsent() {
  const consent = { scope: "off", expiresAt: 0, failing: undefined, calls: [],
    answer(method, body) {
      consent.calls.push(method === "POST" ? `POST ${JSON.stringify(body)}` : method);
      if (method === "POST" && (!consent.failing || consent.failing === "lost")) {
        Object.assign(consent, { scope: body.scope, expiresAt: body.scope === "off" ? 0 : Date.now() + day });
      }
      return { scope: consent.scope, expiresAt: consent.expiresAt };
    } };
  return consent;
}

async function openSite(t, { path = `/b/${id}`, consent = syntheticConsent(), viewport = { width: 1280, height: 860 }, colorScheme = "light" } = {}) {
  const context = await browser.newContext({ viewport, colorScheme });
  t.after(() => context.close());
  const failures = [];
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== site) return route.abort();
    route.fulfill({ response: await route.fetch({ url: new URL(url.pathname + url.search, server.resolvedUrls.local[0]).href }) });
  });
  await serveLibrary(context, syntheticLibrary());
  await context.route("**/api/library/entries", route => route.fulfill({ json: { outcome: "present", entry: {
    id, title: "Telemetry ingest path", revision: 4, openedAt: Date.now(), editedAt: Date.now() } } }));
  await context.route("**/api/desktop-session", route => route.fulfill({ status: 204 }));
  await context.route("**/mcp-access", async route => {
    const request = route.request();
    assert.equal(request.headers().authorization, undefined);
    assert.equal(new URL(request.url()).pathname, `/api/boards/${id}/mcp-access`);
    const value = consent.answer(request.method(), request.postData() ? request.postDataJSON() : undefined);
    if (consent.failing === "lost") return route.abort();
    return route.fulfill(consent.failing ? { status: consent.failing, json: { error: "Refused" } } : { json: value });
  });
  const page = await context.newPage();
  page.on("pageerror", error => failures.push(String(error)));
  t.after(() => assert.deepEqual(failures, []));
  page.setDefaultTimeout(8000);
  await page.goto(site + path);
  await page.locator(".canvas").waitFor();
  return { context, page, consent };
}

const settings = page => page.getByRole("dialog", { name: "Settings", exact: true });
const state = (page, text) => settings(page).getByRole("region", { name: "Agent access" }).getByRole("status").getByText(text, { exact: true }).waitFor();
const button = (page, name) => settings(page).getByRole("button", { name, exact: true });
async function choose(page, name) {
  // A forced check doesn't wait, and the choice is locked while a request is out.
  await settings(page).locator("input[type=radio]:enabled").first().waitFor({ state: "attached" });
  await settings(page).getByRole("radio", { name, exact: true }).check({ force: true });
}
async function openAgents(page) {
  await page.getByRole("button", { name: "File menu" }).click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  await settings(page).getByRole("tab", { name: "Agents", exact: true }).click();
}
const spill = page => settings(page).evaluate(root => {
  const edge = root.getBoundingClientRect(), pane = root.querySelector(".settings-pane");
  return [pane].filter(el => el.scrollWidth > el.clientWidth).map(() => "pane")
    .concat([...root.querySelectorAll("[role=tab], header button, .settings-pane *")]
      .filter(el => { const box = el.getBoundingClientRect(); return box.width && (box.left < edge.left - .5 || box.right > edge.right + .5); })
      .map(el => el.textContent || el.className));
});
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, animations: "disabled" }); };

describe("Agents in Settings", { concurrency: 4 }, () => {
  test("access starts off, needs a click for each grant, and can be renewed, changed and ended", async t => {
    const { page, consent } = await openSite(t);
    assert.deepEqual(consent.calls, [], "opening a drawing asks nothing");
    await openAgents(page);
    await state(page, "Off");
    await shot(page, "agents-off");
    await choose(page, "Edit");
    await settings(page).getByText(/Undo here can’t reverse them/).waitFor();
    await choose(page, "Read");
    assert.deepEqual(consent.calls, ["GET"], "choosing grants nothing");

    await button(page, "Allow reading for 24 hours").click();
    await state(page, "Agents can read");
    await settings(page).getByText(/· 23 h 59 min left$/).waitFor();
    await button(page, "Renew for 24 hours").click();
    await choose(page, "Edit");
    await button(page, "Change to editing for 24 hours").click();
    await state(page, "Agents can edit");
    await shot(page, "agents-on");
    if (shots) {
      await settings(page).getByRole("heading", { name: "Add it to Codex" }).evaluate(el => el.scrollIntoView());
      await shot(page, "agents-setup");
    }
    await button(page, "Disconnect agents").click();
    await state(page, "Off");
    await button(page, "Check agent access again").and(page.locator(":focus")).waitFor();
    assert.deepEqual(consent.calls, ["GET", ...["read", "read", "edit", "off"].map(scope => `POST {"scope":"${scope}"}`)]);
  });

  test("an unknown state is never shown as off, and turning access off stays possible", async t => {
    const { page, consent } = await openSite(t);
    consent.failing = "lost";
    await openAgents(page);
    await state(page, "Unknown");
    assert.equal(await button(page, "Allow reading for 24 hours").isDisabled(), true);
    consent.failing = undefined;
    await button(page, "Check agent access again").click();
    await state(page, "Off");
    consent.failing = "lost";
    await button(page, "Allow reading for 24 hours").click();
    await settings(page).getByText(/may or may not have been applied/).waitFor();
    await state(page, "Unknown");
    consent.failing = undefined;
    await button(page, "Check agent access again").click();
    await state(page, "Agents can read");
    for (const [status, text] of [[404, /isn’t in the cloud yet/], [403, /sign-in ended/], [410, /was deleted/]]) {
      consent.failing = status;
      await button(page, "Check agent access again").click();
      await settings(page).getByRole("alert").getByText(text).waitFor();
    }
    consent.failing = undefined;
    await button(page, "Disconnect agents").click();
    await state(page, "Off");
  });

  test("access that runs out while the pane is open says so", async t => {
    const consent = syntheticConsent();
    const { page } = await openSite(t, { consent });
    Object.assign(consent, { scope: "read", expiresAt: Date.now() + 3000 });
    await openAgents(page);
    await state(page, "Agents can read");
    await state(page, "Expired");
    await button(page, "Allow reading for 24 hours").waitFor();
  });

  test("the command, prompt, configuration and skill copy exactly, and a refused copy shows the text", async t => {
    const { context, page } = await openSite(t);
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: site });
    await openAgents(page);
    await state(page, "Off");
    const copied = async name => { await button(page, name).click(); await settings(page).getByText("Copied.").last().waitFor(); return page.evaluate(() => navigator.clipboard.readText()); };
    assert.equal(await copied("Copy command"), `codex mcp add vicjam-00000000 -- node "$HOME/Downloads/vicjam-mcp.mjs" ${site}/b/${id}`);
    const prompt = await copied("Copy prompt");
    assert.ok(prompt.includes(`${site}/b/${id}`) && !prompt.includes("Telemetry"), "the address, never the title");
    await settings(page).getByText("revision 4,").waitFor();
    await settings(page).getByText("Other agents and Windows").click();
    assert.equal(JSON.parse(await copied("Copy configuration")).mcpServers["vicjam-00000000"].command, "node");
    await settings(page).getByText("Tools and board skill").click();
    assert.ok((await copied("Copy skill")).length > 20);
    assert.equal(await settings(page).getByRole("group", { name: "Board skill" }).count(), 0);
    const link = settings(page).getByRole("link", { name: "Download connector" });
    assert.deepEqual([await link.getAttribute("href"), await link.getAttribute("download")], ["/assets/vicjam-mcp.mjs", "vicjam-mcp.mjs"]);

    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("refused")); });
    await button(page, "Copy skill").click();
    await settings(page).getByRole("group", { name: "Board skill" }).waitFor();
    await settings(page).getByText(/Couldn’t copy/).waitFor();
  });

  test("a local draft and another site offer no access and ask nothing", async t => {
    const { page, consent } = await openSite(t, { path: "/?local" });
    await openAgents(page);
    await state(page, "Not available for local drafts");
    await shot(page, "agents-local");
    assert.equal(await settings(page).getByRole("button", { name: /Allow|Copy/ }).count(), 0);
    assert.deepEqual(consent.calls, []);

    const context = await browser.newContext();
    t.after(() => context.close());
    await serveLibrary(context, syntheticLibrary());
    const other = await context.newPage(), asked = [];
    other.on("request", request => { if (request.url().includes("mcp-access")) asked.push(request.url()); });
    await other.goto(new URL(`/b/${id}`, server.resolvedUrls.local[0]).href);
    await openAgents(other);
    await state(other, "Not available here");
    assert.deepEqual(asked, []);
  });

  test("a review link explains why agents can’t use it", async t => {
    const { page, consent } = await openSite(t, { path: `/#view=${id}.${"0".repeat(64)}` });
    await page.locator(".canvas").focus();
    await page.keyboard.press("k");
    await page.keyboard.type("agent access");
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Agent access" });
    await dialog.getByText(/Not available in a review link/).waitFor();
    await shot(page, "agents-review");
    await dialog.getByRole("button", { name: "Close agent access" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(consent.calls, []);
  });

  for (const viewport of [{ width: 390, height: 780 }, { width: 320, height: 560 }, { width: 700, height: 600 }]) {
    test(`the pane fits ${viewport.width} pixels`, async t => {
      const { page } = await openSite(t, { viewport, colorScheme: "dark" });
      await openAgents(page);
      await button(page, "Allow reading for 24 hours").click();
      await state(page, "Agents can read");
      await shot(page, `agents-${viewport.width}`);
      await settings(page).getByText("Other agents and Windows").click();
      await settings(page).getByText("Tools and board skill").click();
      assert.deepEqual(await spill(page), []);
      await settings(page).getByRole("heading", { name: "Connect Codex" }).evaluate(el => el.scrollIntoView());
      await shot(page, `agents-${viewport.width}-setup`);
    });
  }

  test("the desktop goes through the paired browser and says when that ends", async t => {
    const desktop = syntheticDesktop(), consent = syntheticConsent(), call = desktop.call;
    desktop.call = (command, args) => {
      const request = command === "sharing_request" && desktop.status === site ? JSON.parse(args.body) : undefined;
      if (request?.path !== `/api/boards/${id}/mcp-access`) return call(command, args);
      return JSON.stringify({ status: 200, body: JSON.stringify(consent.answer(request.method, request.body && JSON.parse(request.body))), type: "application/json" });
    };
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    t.after(() => context.close());
    await installDesktop(context, desktop);
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole("button", { name: "File menu" }).click();
    await page.getByRole("menuitem", { name: "My documents", exact: true }).click();
    await page.getByRole("dialog", { name: "My documents" }).getByRole("button", { name: "Sign in" }).click();
    await page.getByLabel("Pairing code").waitFor();
    desktop.connect();
    await page.locator(`[data-doc="${id}"] .doc-open`).click();
    await page.locator(".compact-status").getByText("Saved to cloud", { exact: true }).waitFor();
    await openAgents(page);
    await state(page, "Off");
    assert.deepEqual(await spill(page), []);
    await button(page, "Allow reading for 24 hours").click();
    await state(page, "Agents can read");
    await button(page, "Download in your browser").click();
    await page.waitForTimeout(100);
    assert.ok(desktop.commands.includes("open_source"));
    desktop.drop();
    await state(page, "Disconnected");
    assert.equal(await button(page, "Copy command").count(), 0);
    await shot(page, "agents-desktop-disconnected");
    await button(page, "Sign in again").click();
    await settings(page).getByLabel("Pairing code").waitFor();
    desktop.connect();
    await state(page, "Agents can read");
    assert.deepEqual(desktop.direct, []);
    assert.deepEqual(consent.calls, ["GET", 'POST {"scope":"read"}', "GET"]);
  });
});
