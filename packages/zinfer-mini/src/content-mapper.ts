import { serveContentMapper } from "@zinfer-monorepo/core";
import { bindings } from "./cli-runner.js";

// TypeScript starts this file as named by `typescript.contentMapper` in package.json.
await serveContentMapper({ bindings, extension: ".zinfer-mini" });
