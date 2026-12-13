// Talks to Hiddify's Clash API to switch the active exit node (Linux layout).
// Reads the controller address and secret from Hiddify's own config files.
const fs = require("node:fs")
const path = require("node:path")

const HOME = process.env.HOME || ""
const GROUP_TYPES = new Set(["Selector", "URLTest", "Fallback", "LoadBalance", "Balancer", "Relay"])

function walk(dir, depth, found) {
  if (depth > 3 || found.length > 10) return
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isFile() && entry.name === "current-config.json") found.push(full)
    else if (entry.isDirectory()) walk(full, depth + 1, found)
  }
}

function configFiles() {
  if (process.env.HIDDIFY_CONFIG) return [process.env.HIDDIFY_CONFIG]
  const bases = []
  const xdg = process.env.XDG_CONFIG_HOME
  if (xdg) bases.push(xdg)
  bases.push(path.join(HOME, ".config"), path.join(HOME, ".local", "share"))
  const found = []
  for (const base of bases) {
    for (const name of ["Hiddify", "hiddify", "hiddify-app", "app.hiddify.com"]) {
      walk(path.join(base, name), 0, found)
    }
  }
  try {
    for (const app of fs.readdirSync(path.join(HOME, ".var", "app"))) {
      for (const sub of ["config", "data"]) {
        for (const name of ["Hiddify", "hiddify"]) walk(path.join(HOME, ".var", "app", app, sub, name), 0, found)
      }
    }
  } catch {
    void 0
  }
  return found
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
  } catch {
    return null
  }
}

async function apiGet(base, secret, route) {
  const response = await fetch(`http://${base}${route}`, {
    headers: secret ? { Authorization: `Bearer ${secret}` } : {},
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) throw new Error(`api ${response.status}`)
  return response.json()
}

async function apiPut(base, secret, route, body) {
  const response = await fetch(`http://${base}${route}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  })
  if (!response.ok) throw new Error(`api ${response.status}: ${await response.text()}`)
}

async function findApi() {
  for (const file of configFiles()) {
    const cfg = readJson(file)
    const clash = cfg?.experimental?.clash_api
    if (!clash?.external_controller) continue
    try {
      const select = await apiGet(clash.external_controller, clash.secret, "/proxies/select")
      if (select?.now) return { base: clash.external_controller, secret: clash.secret || "", select }
    } catch {
      continue
    }
  }
  return null
}

async function main() {
  const action = process.argv[2] || "status"
  const api = await findApi()
  if (!api) {
    process.stdout.write(JSON.stringify({ error: "hiddify api not reachable" }) + "\n")
    process.exitCode = 1
    return
  }
  if (action === "status") {
    process.stdout.write(
      JSON.stringify({ api: api.base, selector: api.select.now, choices: api.select.all.length }) + "\n",
    )
    return
  }
  if (action === "candidates") {
    const proxies = (await apiGet(api.base, api.secret, "/proxies")).proxies || {}
    const list = api.select.all
    const start = Math.max(0, list.indexOf(api.select.now))
    const candidates = []
    for (let step = 1; step <= list.length; step += 1) {
      const name = list[(start + step) % list.length]
      if (GROUP_TYPES.has(proxies[name]?.type || "")) continue
      candidates.push(name)
    }
    process.stdout.write(JSON.stringify({ now: api.select.now, candidates }) + "\n")
    return
  }
  if (action === "next") {
    const proxies = (await apiGet(api.base, api.secret, "/proxies")).proxies || {}
    const list = api.select.all
    const start = Math.max(0, list.indexOf(api.select.now))
    for (let step = 1; step <= list.length; step += 1) {
      const name = list[(start + step) % list.length]
      const type = proxies[name]?.type || ""
      if (GROUP_TYPES.has(type)) continue
      await apiPut(api.base, api.secret, "/proxies/select", { name })
      process.stdout.write(JSON.stringify({ previous: api.select.now, set: name }) + "\n")
      return
    }
    process.stdout.write(JSON.stringify({ error: "no concrete node in the selector" }) + "\n")
    process.exitCode = 1
    return
  }
  if (action === "use" && process.argv[3]) {
    await apiPut(api.base, api.secret, "/proxies/select", { name: process.argv[3] })
    process.stdout.write(JSON.stringify({ set: process.argv[3] }) + "\n")
    return
  }
  process.stdout.write(JSON.stringify({ error: "unknown action: " + action }) + "\n")
  process.exitCode = 2
}

main().catch((error) => {
  process.stdout.write(JSON.stringify({ error: String((error && error.message) || error) }) + "\n")
  process.exitCode = 1
})
