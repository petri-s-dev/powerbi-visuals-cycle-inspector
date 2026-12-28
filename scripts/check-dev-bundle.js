/** Check the syntax of each generated development module without running it.
 * Run after `pbiviz start --drop` has produced .tmp/drop/visual.js.
 */
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const bundlePath = path.join(process.cwd(), ".tmp/drop/visual.js");
async function readStableBundle() {
  // The dev server can emit more than once during startup. Check the latest stable output.
  let previous = fs.statSync(bundlePath);
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const current = fs.statSync(bundlePath);
    if (current.mtimeMs === previous.mtimeMs && current.size === previous.size)
      return fs.readFileSync(bundlePath, "utf8");
    previous = current;
  }
  throw new Error("Development bundle is still changing. Wait for compilation to finish.");
}

async function checkBundle() {
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tsconfig.json"), "utf8"));
  if (!config.compilerOptions?.outDir) throw new Error("Keep compilerOptions.outDir for Power BI tools compatibility.");
  const bundle = await readStableBundle();
  const outer = spawnSync(process.execPath, ["--input-type=commonjs", "--check"], { input: bundle, encoding: "utf8" });
  if (outer.status !== 0) {
    console.error(outer.stderr ?? outer.error);
    process.exitCode = 1;
    return;
  }
  // Development builds can wrap modules in strings that a top-level syntax check cannot inspect.
  const modules = [...bundle.matchAll(/eval\(("(?:\\.|[^"\\])*")\)/g)];
  if (!modules.length) {
    console.error("No development module strings found. Build with pbiviz start --drop first.");
    process.exitCode = 1;
    return;
  }
  let failures = 0;
  for (const match of modules) {
    const source = JSON.parse(match[1]);
    const result = spawnSync(process.execPath, ["--input-type=commonjs", "--check"], { input: source, encoding: "utf8" });
    if (result.status !== 0) {
      failures++;
      console.error(source.match(/sourceURL=([^\r\n]+)/)?.[1] ?? source.slice(0, 100));
      console.error(result.stderr.split("\n").find((line) => line.startsWith("SyntaxError:")) ?? result.error);
    }
  }
  console.log(`Checked ${modules.length} development modules, ${failures} invalid.`);
  if (failures) process.exitCode = 1;
}

checkBundle().catch((error) => { console.error(error.message); process.exitCode = 1; });
