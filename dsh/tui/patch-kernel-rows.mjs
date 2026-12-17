#!/usr/bin/env node
// Keep the Claude and Codex rows out of the dsh-tui header kernel corner.
//
// Why this is a patch and not a setting: dsh-tui registers its kernels in the
// backend registry at startup — `registerBackend({ manifest: DSH_MANIFEST })`
// followed by every entry of `GENERATED_BACKENDS` (claude and codex, each with
// a lazy loader) — and `listOfferedBackends()` drops only the backends still
// waiting for authorization. Claude declares no grants, so nothing can hold its
// admission back, and no configuration key removes the rows: the only supported
// switch is Minimal UI, which hides the whole header splash. This patch is the
// narrow alternative, because it filters the two ids out of the header's kernel
// corner alone and leaves `/kernel`, the backends themselves and every other
// header feature working.
//
// A `dsh-tui update` replaces the package files, so the patch has to come back
// afterwards; relink.sh calls this script for that reason.
//
//   node patch-kernel-rows.mjs            apply the patch (idempotent)
//   node patch-kernel-rows.mjs --check    report the state, change nothing
//   node patch-kernel-rows.mjs --restore  put the pre-patch file back
//   node patch-kernel-rows.mjs --file <p> operate on another copy of plugin.js
//
// Exit codes: 0 ok, 1 --check found it unpatched, 2 file missing,
// 3 nothing to restore from, 4 the anchor is gone (dsh-tui changed the code).

import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

const MARK = "dsh-tui-kernel-rows-patch";
const ANCHOR = "const kernelRows = (kernels ?? []).map((option) => {";
const REPLACEMENT =
  'const kernelRows = (kernels ?? []).filter((option) => option.id !== "claude" && option.id !== "codex").map((option) => { // ' +
  MARK;

const DEFAULT_FILE = join(
  homedir(),
  ".dsh/profiles/dsh-tui/node_modules/@deepseek-harness-tui/dsh-tui/lib/bundle/dsh-adapter/plugin.js",
);

function option(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : process.argv[at + 1];
}

const file = option("--file") ?? process.env.DSH_TUI_PLUGIN ?? DEFAULT_FILE;
const backup = `${file}.prepatch`;

const mode = process.argv.includes("--restore")
  ? "restore"
  : process.argv.includes("--check")
    ? "check"
    : "patch";

// The package root sits three levels above the bundle directory, and its
// version is worth printing because a patch written for one release may not
// match the next one.
function tuiVersion() {
  try {
    return (
      JSON.parse(
        readFileSync(resolve(dirname(file), "..", "..", "..", "package.json"), "utf8"),
      ).version ?? "unknown"
    );
  } catch {
    return "unknown";
  }
}

if (!existsSync(file)) {
  console.error(`not found: ${file}`);
  console.error("Is the dsh-tui profile installed at ~/.dsh/profiles/dsh-tui?");
  process.exit(2);
}

const text = readFileSync(file, "utf8");
const patched = text.includes(MARK);

if (mode === "check") {
  console.log(`${patched ? "patched  " : "unpatched"}  dsh-tui v${tuiVersion()}  ${file}`);
  process.exit(patched ? 0 : 1);
}

if (mode === "restore") {
  if (!existsSync(backup)) {
    console.error(`no pre-patch copy to restore from: ${backup}`);
    process.exit(3);
  }
  copyFileSync(backup, file);
  console.log(`restored  ${file}  (from ${backup})`);
  process.exit(0);
}

if (patched) {
  console.log(`already patched  dsh-tui v${tuiVersion()}  ${file}`);
  process.exit(0);
}

const at = text.indexOf(ANCHOR);
if (at === -1 || text.indexOf(ANCHOR, at + 1) !== -1) {
  console.error(`anchor missing or ambiguous in ${file}`);
  console.error("dsh-tui changed its header code: re-derive the anchor from the new bundle.");
  process.exit(4);
}

if (!existsSync(backup)) {
  copyFileSync(file, backup);
  console.log(`saved pre-patch copy  ${backup}`);
}

writeFileSync(file, text.replace(ANCHOR, REPLACEMENT));
console.log(`patched  dsh-tui v${tuiVersion()}  ${file}`);
console.log("The header kernel corner now lists DSH only; /kernel still lists every backend.");
console.log("A `dsh-tui update` reinstalls the package, so re-run this (or relink.sh) after one.");
