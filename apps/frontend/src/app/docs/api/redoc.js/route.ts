// biome-ignore lint/correctness/noNodejsModules: a route handler that reads a file. It runs in Node and never in a browser.
import { existsSync } from "node:fs";
// biome-ignore lint/correctness/noNodejsModules: a route handler that reads a file. It runs in Node and never in a browser.
import { readFile } from "node:fs/promises";
// biome-ignore lint/correctness/noNodejsModules: a route handler that reads a file. It runs in Node and never in a browser.
import path from "node:path";

// The viewer of the public contract, per ADR-0303: the standalone bundle of the pinned `redoc` package, served from
// this origin, so the page loads no script from a third party. The bundler rewrites `require.resolve` into a module
// id. So the file is found from the working directory, in the dev shell and in the image alike.
const BUNDLE = "node_modules/redoc/bundles/redoc.standalone.js";

function bundlePath(): string {
  for (let dir = process.cwd(); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, BUNDLE);
    if (existsSync(candidate)) {
      return candidate;
    }
    if (path.dirname(dir) === dir) {
      throw new Error(`no ${BUNDLE} above ${process.cwd()}`);
    }
  }
}

export async function GET(): Promise<Response> {
  return new Response(await readFile(bundlePath()), {
    headers: {
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}
