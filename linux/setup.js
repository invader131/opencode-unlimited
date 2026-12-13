#!/usr/bin/env node
// One-shot setup for a fresh Linux machine that only has opencode and hiddify.
// Installs the tool, arms the always-on watcher, enables hiddify mode and gates
// the opencode launcher.
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const { spawnSync } = require("node:child_process")

const HOME = process.env.HOME || os.homedir()
const XDG_CONFIG = process.env.XDG_CONFIG_HOME || path.join(HOME, ".config")
const XDG_DATA = process.env.XDG_DATA_HOME || path.join(HOME, ".local", "share")
const ROOT = __dirname
const DEST = path.join(XDG_DATA, "opencode-unlimited", "tool")
const LOCALBIN = path.join(HOME, ".local", "bin")
const CONF = path.join(XDG_CONFIG, "opencode-unlimited")
const GUARD = path.join(DEST, "bin", "opencode-guard")

const args = process.argv.slice(2)
const skipGate = args.includes("--skip-gate")
const skipDaemon = args.includes("--skip-daemon")
const skipHiddify = args.includes("--skip-hiddify")

function ok(text) { console.log("  [+] " + text) }
function warn(text) { console.log("  [!] " + text) }
function info(text) { console.log("      " + text) }

function copyTree(source, target) {
  fs.mkdirSync(target, { recursive: true })
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === "setup.js") continue
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (entry.isDirectory()) copyTree(from, to)
    else fs.copyFileSync(from, to)
  }
}

function findOpencode() {
  const dirs = String(process.env.PATH || "").split(path.delimiter)
  for (const dir of dirs) {
    if (!dir) continue
    if (path.resolve(dir) === path.resolve(LOCALBIN)) continue
    const candidate = path.join(dir, "opencode")
    try {
      if (fs.existsSync(candidate)) return candidate
    } catch {
      void 0
    }
  }
  return ""
}

function writeWrapper(target, real) {
  const body = "#!/bin/sh\n# gated by opencode-unlimited\nexec \"" + GUARD + "\" \"" + real + "\" \"$@\"\n"
  fs.writeFileSync(target, body, { mode: 0o755 })
}

function patchLauncher() {
  const found = findOpencode()
  if (!found) {
    warn("opencode is not on PATH, the gate was not installed")
    return false
  }
  let real = found
  try {
    real = fs.realpathSync(found)
  } catch {
    void 0
  }
  let text = ""
  try {
    text = fs.readFileSync(real, "utf8")
  } catch {
    text = ""
  }
  if (text.includes("opencode-guard")) {
    info("already gated: " + real)
    return true
  }
  if (!text.startsWith("#!")) {
    warn("opencode launcher is not a script: " + real)
    return wrapperFallback(found)
  }
  try {
    fs.accessSync(real, fs.constants.W_OK)
  } catch {
    return wrapperFallback(found)
  }
  const backup = real + ".unlimited-real"
  if (!fs.existsSync(backup)) fs.renameSync(real, backup)
  writeWrapper(real, backup)
  ok("opencode gated: " + real)
  info("original kept as: " + backup)
  return true
}

function wrapperFallback(real) {
  fs.mkdirSync(LOCALBIN, { recursive: true })
  const wrapper = path.join(LOCALBIN, "opencode")
  if (fs.existsSync(wrapper)) {
    const text = fs.readFileSync(wrapper, "utf8")
    if (text.includes("opencode-guard")) {
      info("wrapper already installed: " + wrapper)
      return true
    }
  }
  writeWrapper(wrapper, real)
  ok("wrapper installed: " + wrapper)
  warn("make sure " + LOCALBIN + " comes before " + path.dirname(real) + " in PATH")
  return true
}

function link(name) {
  fs.mkdirSync(LOCALBIN, { recursive: true })
  const target = path.join(DEST, "bin", name)
  const linkPath = path.join(LOCALBIN, name)
  try {
    if (fs.lstatSync(linkPath).isSymbolicLink()) fs.unlinkSync(linkPath)
    else if (fs.existsSync(linkPath)) fs.renameSync(linkPath, linkPath + ".old")
  } catch {
    void 0
  }
  try {
    fs.symlinkSync(target, linkPath)
    ok("linked: " + linkPath + " -> " + target)
  } catch (error) {
    warn("could not link " + linkPath + ": " + error.message)
  }
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", ...options })
  return result.status === 0
}

function main() {
  console.log("==> opencode-unlimited setup (linux)")
  console.log("")
  console.log("==> [1/5] install the tool")
  if (path.resolve(ROOT) !== path.resolve(DEST)) {
    copyTree(ROOT, DEST)
    ok("copied to " + DEST)
  } else {
    ok("already running from the install location")
  }
  fs.mkdirSync(CONF, { recursive: true })
  for (const name of ["unlimited", "opencode-guard"]) {
    try {
      fs.chmodSync(path.join(DEST, "bin", name), 0o755)
    } catch {
      void 0
    }
  }
  link("unlimited")
  link("opencode-guard")

  console.log("")
  console.log("==> [2/5] hiddify egress mode")
  if (skipHiddify) {
    info("skipped")
  } else {
    run(process.execPath, [path.join(DEST, "bin", "unlimited"), "hiddify", "on"])
  }

  console.log("")
  console.log("==> [3/5] always on")
  if (skipDaemon) {
    info("skipped")
  } else {
    run(process.execPath, [path.join(DEST, "bin", "unlimited"), "daemon", "on"])
  }

  console.log("")
  console.log("==> [4/5] start gate")
  if (skipGate) {
    info("skipped")
  } else {
    patchLauncher()
  }

  console.log("")
  console.log("==> [5/5] check")
  run(process.execPath, [path.join(DEST, "bin", "unlimited"), "status"], { stdio: "inherit" })
  console.log("")
  console.log("  done.")
  info("gate  : opencode refuses to start unless hiddify runs and carries traffic")
  info("undo  : unlimited hiddify off ; unlimited daemon off")
  info("       restore the launcher from opencode.unlimited-real")
}

main()
