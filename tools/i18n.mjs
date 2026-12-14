#!/usr/bin/env node
// 字串表工具（見 i18n/README.md）。
//
//   node tools/i18n.mjs check            檢查每個語言：缺漏、佔位符不一致、太長的對話
//   node tools/i18n.mjs sync             依照專案目前的文字重新整理字串表（保留已有的譯文）
//   node tools/i18n.mjs sync --database  同上，並列出資料庫（技能、道具等）的文字
//   node tools/i18n.mjs list <語言>      列出還沒翻譯的必要字串
//
// 原文是專案裡的繁體中文；字串表是「原文 → 譯文」，值為 null 代表還沒翻譯（顯示原文）。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES = ["en", "ja"];
const CJK = /[㐀-鿿]/;
const MESSAGE_WINDOW_LINES = 4;
const MESSAGE_LINE_UNITS = 40; // 訊息視窗一行大約放得下 40 個全形字

const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
const catalogPath = (locale) => path.join(ROOT, "i18n", `${locale}.json`);

// --- 收集原文 ---
// 每一筆：{ source, group, where }。group 為 story / system / plugin 時必須翻譯，database 為選擇性。

function collectEventList(list, where, add) {
  for (let i = 0; i < list.length; i++) {
    const command = list[i];
    const params = command.parameters || [];
    if (command.code === 101 || command.code === 105) {
      if (command.code === 101 && params[4]) add(params[4], "story", `${where} 說話者`);
      const lineCode = command.code === 101 ? 401 : 405;
      const lines = [];
      while (list[i + 1] && list[i + 1].code === lineCode) lines.push(list[++i].parameters[0]);
      if (lines.length) add(lines.join("\n"), "story", `${where} ${command.code === 101 ? "對話" : "捲動文字"}`, command.code === 101);
    } else if (command.code === 102) {
      for (const choice of params[0]) add(choice, "story", `${where} 選項`);
    } else if (command.code === 357) {
      for (const value of Object.values(params[3] || {})) {
        if (typeof value === "string" && CJK.test(value)) add(value, "story", `${where} plugin 指令 ${params[0]}`);
      }
    } else if (command.code === 355 || command.code === 655) {
      for (const match of String(params[0]).matchAll(/(["'])((?:\\.|(?!\1).)*)\1/g)) {
        if (CJK.test(match[2])) add(match[2], "story", `${where} 腳本`);
      }
    }
  }
}

function collectStory(add) {
  const mapFiles = fs.readdirSync(path.join(ROOT, "data")).filter((name) => /^Map\d+\.json$/.test(name)).sort();
  for (const file of mapFiles) {
    const map = readJson(`data/${file}`);
    const name = file.replace(".json", "");
    if (map.displayName) add(map.displayName, "story", `${name} 地圖名稱`);
    for (const event of map.events || []) {
      if (!event) continue;
      event.pages.forEach((page, index) => collectEventList(page.list, `${name} EV${event.id} 第${index + 1}頁`, add));
    }
  }
  for (const commonEvent of readJson("data/CommonEvents.json")) {
    if (commonEvent) collectEventList(commonEvent.list, `公用事件 ${commonEvent.id}`, add);
  }
  for (const troop of readJson("data/Troops.json")) {
    if (!troop) continue;
    troop.pages.forEach((page, index) => collectEventList(page.list, `敵群 ${troop.id} 第${index + 1}頁`, add));
  }
}

function collectSystem(add) {
  const system = readJson("data/System.json");
  add(system.gameTitle, "system", "遊戲標題");
  add(system.currencyUnit, "system", "貨幣單位");
  for (const key of ["basic", "commands", "params"]) {
    for (const term of system.terms[key]) add(term, "system", `用語 ${key}`);
  }
  for (const [key, term] of Object.entries(system.terms.messages)) add(term, "system", `訊息 ${key}`);
  for (const key of ["elements", "skillTypes", "weaponTypes", "armorTypes", "equipTypes"]) {
    for (const term of system[key]) add(term, "system", key);
  }
  // 家具目錄不是 RPG Maker 的資料，但名稱一樣在遊戲裡顯示
  const furniture = readJson("data/ExploreFurniture.json");
  for (const category of furniture.categories || []) add(category.name, "system", `家具分類 ${category.id}`);
  for (const item of furniture.items || []) {
    add(item.name, "system", `家具 ${item.id}`);
    if (item.how) add(item.how, "system", `家具 ${item.id} 取得方式`);
  }
  // 季節活動：名稱與進大廳時的提示（後端照原文送來，遊戲用這裡的翻譯）
  const seasons = readJson("data/ExploreSeasons.json");
  for (const season of seasons.seasons || []) {
    if (season.name) add(season.name, "system", `季節活動 ${season.id}`);
    if (season.hint) add(season.hint, "system", `季節活動 ${season.id} 提示`);
  }
}

function collectDatabase(add) {
  const tables = {
    Actors: ["name", "nickname", "profile"],
    Classes: ["name"],
    Skills: ["name", "description", "message1", "message2"],
    Items: ["name", "description"],
    Weapons: ["name", "description"],
    Armors: ["name", "description"],
    Enemies: ["name"],
    States: ["name", "message1", "message2", "message3", "message4"],
  };
  for (const [table, fields] of Object.entries(tables)) {
    for (const row of readJson(`data/${table}.json`)) {
      if (!row) continue;
      for (const field of fields) add(row[field], "database", `${table} ${row.id} ${field}`);
    }
  }
}

const pluginFiles = () => fs.readdirSync(path.join(ROOT, "js", "plugins")).filter((name) => name.endsWith(".js")).sort();
const MARKED_CALL = /\b(?:tr|N_|ExploreI18n\.t)\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g;
const unescapeLiteral = (text) => text.replace(/\\(.)/g, (_, ch) => ({ n: "\n", t: "\t" }[ch] ?? ch));

function collectPlugins(add, problems) {
  for (const file of pluginFiles()) {
    const code = fs.readFileSync(path.join(ROOT, "js", "plugins", file), "utf8");
    for (const match of code.matchAll(MARKED_CALL)) {
      if (match[1] === "`" && match[2].includes("${")) {
        problems.push(`${file}: tr() 的第一個參數不能用 \${...}，請改用 {name} 佔位符：${match[2].slice(0, 40)}`);
        continue;
      }
      add(unescapeLiteral(match[2]), "plugin", file);
    }
  }
}

/** plugin 裡沒有用 tr() 包起來的中文字串數量（註解與 console 輸出不算）。 */
function unwrappedPluginStrings() {
  const result = {};
  for (const file of pluginFiles()) {
    let count = 0;
    let inBlockComment = false;
    for (const rawLine of fs.readFileSync(path.join(ROOT, "js", "plugins", file), "utf8").split(/\r?\n/)) {
      let line = rawLine;
      if (inBlockComment) {
        if (!line.includes("*/")) continue;
        line = line.slice(line.indexOf("*/") + 2);
        inBlockComment = false;
      }
      if (/^\s*\/\*/.test(line) && !line.includes("*/")) {
        inBlockComment = true;
        continue;
      }
      if (/^\s*(\/\/|\*)/.test(line) || /console\.(log|warn|error|info|debug)\(/.test(line)) continue;
      line = line.replace(/\s\/\/.*$/, "").replace(/\/\*.*?\*\//g, "").replace(MARKED_CALL, "");
      for (const match of line.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
        if (CJK.test(match[2])) count++;
      }
      // HTML 範本裡沒有被引號包住的文字
      if (!/["'`]/.test(line) && CJK.test(line)) count++;
    }
    if (count) result[file] = count;
  }
  return result;
}

function collect() {
  const entries = new Map();
  const problems = [];
  const add = (source, group, where, isMessage = false) => {
    if (typeof source !== "string" || !source.trim()) return;
    const existing = entries.get(source);
    if (!existing) entries.set(source, { source, group, where, isMessage });
    else if (existing.group === "database" && group !== "database") Object.assign(existing, { group, where, isMessage });
    else if (isMessage) existing.isMessage = true;
  };
  collectStory(add);
  collectSystem(add);
  collectPlugins(add, problems);
  collectDatabase(add);
  return { entries: [...entries.values()], problems };
}

// --- 檢查 ---

const tokens = (text, pattern) => (text.match(pattern) || []).sort().join(" ");
// RPG Maker 的控制字元：\V[1]、\C[2]、\G、\{、\} 等
const ESCAPE_CODE = /\\(?:[A-Za-z]+\[\d+\]|[{}$.|!><^\\]|G)/g;
const PLACEHOLDERS = [/\{\w+\}/g, /%\d+/g, ESCAPE_CODE];
const lineUnits = (line) => [...line.replace(ESCAPE_CODE, "")]
  .reduce((sum, ch) => sum + (/[ᄀ-ￜ]/.test(ch) ? 1 : 0.55), 0);

function loadCatalog(locale) {
  return fs.existsSync(catalogPath(locale)) ? JSON.parse(fs.readFileSync(catalogPath(locale), "utf8")) : {};
}

function check() {
  const { entries, problems } = collect();
  const required = entries.filter((entry) => entry.group !== "database");
  const known = new Set(entries.map((entry) => entry.source));
  let errors = problems.length;
  for (const problem of problems) console.log(`error  ${problem}`);

  for (const locale of LOCALES) {
    const catalog = loadCatalog(locale);
    const translated = (entry) => typeof catalog[entry.source] === "string" && catalog[entry.source];
    const missing = required.filter((entry) => !translated(entry));
    for (const entry of missing) {
      errors++;
      console.log(`error  [${locale}] 缺少譯文（${entry.where}）：${JSON.stringify(entry.source)}`);
    }
    for (const entry of entries.filter(translated)) {
      const translation = catalog[entry.source];
      for (const pattern of PLACEHOLDERS) {
        if (tokens(entry.source, pattern) !== tokens(translation, pattern)) {
          errors++;
          console.log(`error  [${locale}] 佔位符或控制字元與原文不一致（${entry.where}）：${JSON.stringify(entry.source)} → ${JSON.stringify(translation)}`);
          break;
        }
      }
      if (!entry.isMessage) continue;
      const lines = translation.split("\n");
      if (lines.length > MESSAGE_WINDOW_LINES) {
        errors++;
        console.log(`error  [${locale}] 對話超過 ${MESSAGE_WINDOW_LINES} 行（${entry.where}）：${JSON.stringify(translation)}`);
      }
      for (const line of lines) {
        if (lineUnits(line) > MESSAGE_LINE_UNITS) console.log(`warning [${locale}] 這一行可能超出訊息視窗（${entry.where}）：${JSON.stringify(line)}`);
      }
    }
    const unused = Object.keys(catalog).filter((source) => !known.has(source));
    for (const source of unused) console.log(`warning [${locale}] 專案裡已經沒有這段原文：${JSON.stringify(source)}`);
    const database = entries.filter((entry) => entry.group === "database");
    console.log(`-- ${locale}: 必要 ${required.length - missing.length}/${required.length}，資料庫（選擇性）${database.filter(translated).length}/${database.length}`);
  }

  for (const [file, count] of Object.entries(unwrappedPluginStrings())) {
    console.log(`warning ${file}: ${count} 個中文字串沒有用 tr() 包起來，其他語言會看到原文`);
  }
  console.log(`-- ${errors} error(s)`);
  process.exit(errors ? 1 : 0);
}

function sync(withDatabase) {
  const { entries } = collect();
  for (const locale of LOCALES) {
    const catalog = loadCatalog(locale);
    const next = {};
    for (const entry of entries) {
      const translation = typeof catalog[entry.source] === "string" && catalog[entry.source] ? catalog[entry.source] : null;
      if (entry.group === "database" && !withDatabase && translation === null) continue;
      next[entry.source] = translation;
    }
    fs.mkdirSync(path.dirname(catalogPath(locale)), { recursive: true });
    fs.writeFileSync(catalogPath(locale), JSON.stringify(next, null, 2) + "\n");
    const total = Object.keys(next).length;
    console.log(`${locale}: ${total} 筆，其中 ${Object.values(next).filter((value) => value === null).length} 筆未翻譯`);
  }
}

function list(locale) {
  if (!LOCALES.includes(locale)) throw new Error(`語言必須是 ${LOCALES.join(" / ")}`);
  const catalog = loadCatalog(locale);
  for (const entry of collect().entries) {
    if (entry.group !== "database" && !catalog[entry.source]) console.log(`${entry.where}\t${JSON.stringify(entry.source)}`);
  }
}

const [command, ...args] = process.argv.slice(2);
if (command === "check") check();
else if (command === "sync") sync(args.includes("--database"));
else if (command === "list") list(args[0]);
else {
  console.log("用法：node tools/i18n.mjs check | sync [--database] | list <語言>");
  process.exit(command ? 1 : 0);
}
