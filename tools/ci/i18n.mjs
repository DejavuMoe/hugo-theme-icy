#!/usr/bin/env node
/**
 * Translation keys (Node.js standard library only).
 *
 *   node tools/ci/i18n.mjs
 *
 * Every file in i18n/ must define the same keys as i18n/en.toml, with the same
 * shape (a plural table [key] with one/other… counts as one table key, since
 * languages have different plural forms). Fails (exit code 1) on a missing,
 * extra, duplicated or shape-mismatched key.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../i18n");

function parse(source) {
  const entries = new Map();
  const duplicates = [];
  const add = (name, shape) => {
    if (entries.has(name)) duplicates.push(name);
    else entries.set(name, shape);
  };
  let table = null;
  let subkeys = null;
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      table = header[1].trim();
      subkeys = new Set();
      add(table, "table");
      continue;
    }
    const key = line.match(/^([A-Za-z0-9_-]+)\s*=/);
    if (!key) continue;
    if (table === null) {
      add(key[1], "string");
    } else {
      if (subkeys.has(key[1])) duplicates.push(`${table}.${key[1]}`);
      subkeys.add(key[1]);
    }
  }
  return { entries, duplicates };
}

const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".toml")).sort();
const baseParse = parse(await fs.readFile(path.join(dir, "en.toml"), "utf8"));
const base = baseParse.entries;
const errors = baseParse.duplicates.map((key) => `en.toml: duplicate key "${key}"`);
for (const file of files.filter((f) => f !== "en.toml")) {
  const other = parse(await fs.readFile(path.join(dir, file), "utf8"));
  for (const key of other.duplicates) errors.push(`${file}: duplicate key "${key}"`);
  for (const [key, shape] of base) {
    if (!other.entries.has(key)) errors.push(`${file}: missing "${key}"`);
    else if (other.entries.get(key) !== shape) {
      errors.push(`${file}: "${key}" must stay a ${shape} like en.toml (found a ${other.entries.get(key)})`);
    }
  }
  for (const key of other.entries.keys()) if (!base.has(key)) errors.push(`${file}: "${key}" is not in en.toml`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`OK: ${files.length} languages, ${base.size} keys each`);
