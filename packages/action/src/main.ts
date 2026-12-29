import { runAction } from "./index.js";
import { escapeData } from "./workflow.js";

runAction().then(code => {
  process.exitCode = code;
}).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unexpected audit failure.";
  console.error("::error::" + escapeData(message));
  process.exitCode = 1;
});
