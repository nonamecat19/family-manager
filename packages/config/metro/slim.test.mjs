import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);
const { SHIMS, slimMapping } = require("./slim.js");
const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceRoot = path.resolve(here, "../../..");
const projectRoot = path.join(workspaceRoot, "packages", "api");
const projectURL = pathToFileURL(path.join(projectRoot, "package.json")).href;
const { roots, barrels, target } = slimMapping(projectRoot);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const direct = target(specifier);
    if (direct) return { url: pathToFileURL(direct).href, format: "module", shortCircuit: true };
    const fromHere = context.parentURL?.startsWith(pathToFileURL(here).href) && /^@(connectrpc|bufbuild|fm)\//.test(specifier);
    const resolved = nextResolve(specifier, fromHere ? { ...context, parentURL: projectURL } : context);
    if (!resolved.url.startsWith("file:") || resolved.url.endsWith("?original")) return resolved;
    const shim = barrels.get(fs.realpathSync(fileURLToPath(resolved.url)));
    return shim ? { url: pathToFileURL(shim).href, format: "module", shortCircuit: true } : resolved;
  },
});

const LEFT_OUT = {
  "connect.js": [
    "createCallbackClient",
    "createConnectRouter",
    "createHandlerContext",
    "cors",
    "createServiceImplSpec",
    "createMethodImplSpec",
    "createRouterTransport",
  ],
  "connect-protocol.js": [
    "createUniversalHandlerClient",
    "createFetchClient",
    "createFetchHandler",
    "universalClientRequestToFetch",
    "universalClientResponseFromFetch",
    "universalServerRequestFromFetch",
    "universalServerResponseToFetch",
    "contentTypeMatcher",
    "invokeUnaryImplementation",
    "transformInvokeImplementation",
    "assertByteStreamRequest",
    "uResponseOk",
    "uResponseNotFound",
    "uResponseUnsupportedMediaType",
    "uResponseMethodNotAllowed",
    "uResponseVersionNotSupported",
    "validateUniversalHandlerOptions",
    "createUniversalServiceHandlers",
    "createUniversalMethodHandler",
  ],
  "connect-protocol-connect.js": ["createHandlerFactory", "createTransport"],
  "connect-web.js": ["createGrpcWebTransport"],
  "protobuf-wkt.js": null,
};

for (const [root, barrel, shim] of SHIMS) {
  test(`${shim} keeps every client export of ${root}/${barrel}`, async () => {
    const original = Object.keys(await import(`${pathToFileURL(path.join(roots[root], barrel)).href}?original`)).sort();
    const slim = Object.keys(await import(pathToFileURL(path.join(here, "slim", shim)).href)).sort();
    const missing = original.filter((name) => !slim.includes(name));
    const extra = slim.filter((name) => !original.includes(name));
    assert.deepEqual(extra, []);
    if (LEFT_OUT[shim] === null) {
      assert.ok(missing.includes("file_google_protobuf_api"));
      for (const name of missing) assert.doesNotMatch(name, /^(timestamp|duration|any|isWrapper|hasCustomJson|file_google_protobuf_(any|descriptor|duration|empty|struct|timestamp|wrappers))/);
      return;
    }
    assert.deepEqual(missing, [...LEFT_OUT[shim]].sort());
  });
}

test("a unary call and an error round-trip through the slim transport", async () => {
  const { createClient, ConnectError, Code } = await import("@connectrpc/connect");
  const { createConnectTransport } = await import("@connectrpc/connect-web");
  const { timestampFromMs } = await import("@bufbuild/protobuf/wkt");
  const { NotesService } = await import("@fm/sdk/notes/v1/notes_pb");
  const requests = [];
  const fetch = async (url, init) => {
    requests.push({ url: String(url), body: init.body });
    if (String(url).endsWith("/GetNote")) {
      return new Response(JSON.stringify({ code: "not_found", message: "gone" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({ notebooks: [{ id: "nb1", name: "Inbox", updatedAt: "2026-12-09T10:00:00Z" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const client = createClient(NotesService, createConnectTransport({ baseUrl: "https://example.test", fetch }));
  const listed = await client.listNotebooks({});
  assert.equal(listed.notebooks[0].name, "Inbox");
  assert.equal(listed.notebooks[0].updatedAt.seconds, timestampFromMs(Date.parse("2026-12-09T10:00:00Z")).seconds);
  await assert.rejects(client.getNote({ id: "x" }), (error) => error instanceof ConnectError && error.code === Code.NotFound);
  assert.match(requests[0].url, /notes\.v1\.NotesService\/ListNotebooks$/);
});

const clientApps = fs
  .readdirSync(path.join(workspaceRoot, "apps"))
  .filter((app) => {
    const manifest = path.join(workspaceRoot, "apps", app, "package.json");
    return fs.existsSync(manifest) && "@connectrpc/connect" in (JSON.parse(fs.readFileSync(manifest, "utf8")).dependencies ?? {});
  });

test("every app with a Connect client is checked", () => {
  assert.ok(clientApps.includes("notes"));
});

for (const app of clientApps) {
  test(`${app} resolves the slim roots to the same packages`, () => {
    const appRoot = path.join(workspaceRoot, "apps", app);
    const fromApp = slimMapping(appRoot);
    for (const name of Object.keys(roots)) {
      assert.equal(fs.realpathSync(fromApp.roots[name]), fs.realpathSync(roots[name]));
    }
    assert.deepEqual([...fromApp.barrels.values()].sort(), [...barrels.values()].sort());
  });
}
