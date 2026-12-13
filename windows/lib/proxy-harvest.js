// Concurrent proxy verifier for opencode-unlimited.
// Dials each proxy, tunnels TLS to a trace endpoint and keeps only the ones
// that actually carry traffic, ranked by latency.
const net = require("node:net")
const tls = require("node:tls")
const fs = require("node:fs")

const MAX_HEADER_BYTES = 64 * 1024

function parseArgs(argv) {
  const out = {
    pool: "",
    out: "",
    extra: [],
    limit: 0,
    concurrency: 40,
    timeout: 7000,
    target: "cloudflare.com:443",
    path: "/cdn-cgi/trace",
    maxAgeMs: 12 * 3600000,
    help: false,
  }
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === "--pool") out.pool = argv[++i] ?? ""
    else if (arg === "--out") out.out = argv[++i] ?? ""
    else if (arg === "--extra") out.extra.push(argv[++i] ?? "")
    else if (arg === "--limit") out.limit = Number(argv[++i] || 0)
    else if (arg === "--concurrency") out.concurrency = Math.max(1, Number(argv[++i] || 40))
    else if (arg === "--timeout") out.timeout = Math.max(1000, Number(argv[++i] || 7000))
    else if (arg === "--target") out.target = argv[++i] || out.target
    else if (arg === "--path") out.path = argv[++i] || out.path
    else if (arg === "--max-age-hours") out.maxAgeMs = Math.max(0, Number(argv[++i] || 12)) * 3600000
    else if (arg === "--help" || arg === "-h") out.help = true
  }
  return out
}

function splitHostPort(value) {
  const text = String(value ?? "").trim()
  if (!text) return null
  const last = text.lastIndexOf(":")
  if (last < 0) return { host: text, port: 80 }
  const host = text.slice(0, last).replace(/^\[|\]$/g, "")
  const port = Number(text.slice(last + 1))
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return { host, port }
}

function parseProxyUrl(value) {
  const match = /^(socks5h?|https?):\/\/(?:([^:@/\s]+)(?::([^@/\s]*))?@)?(\[[^\]]+\]|[^:/\s]+):(\d{1,5})\/?$/i.exec(
    String(value ?? "").trim(),
  )
  if (!match) return null
  const scheme = match[1].toLowerCase()
  const host = match[4].replace(/^\[|\]$/g, "")
  const port = Number(match[5])
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null
  return {
    scheme,
    host,
    port,
    username: match[2] ? decodeURIComponent(match[2]) : "",
    password: match[3] ? decodeURIComponent(match[3]) : "",
  }
}

function dialHttp(proxy, target, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: proxy.host, port: proxy.port })
    let settled = false
    const timer = setTimeout(() => fail(new Error("connect timeout")), timeoutMs)
    const fail = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    socket.once("error", fail)
    socket.once("connect", () => {
      const auth =
        proxy.username || proxy.password
          ? "Proxy-Authorization: Basic " +
            Buffer.from(`${proxy.username}:${proxy.password}`).toString("base64") +
            "\r\n"
          : ""
      socket.write(
        `CONNECT ${target.host}:${target.port} HTTP/1.1\r\nHost: ${target.host}:${target.port}\r\n${auth}\r\n`,
      )
      let buffer = Buffer.alloc(0)
      const onData = (chunk) => {
        buffer = Buffer.concat([buffer, chunk])
        const end = buffer.indexOf("\r\n\r\n")
        if (end < 0) {
          if (buffer.length > MAX_HEADER_BYTES) fail(new Error("header too large"))
          return
        }
        socket.removeListener("data", onData)
        const status = Number(buffer.subarray(0, end).toString("latin1").split(" ")[1])
        if (status !== 200) return fail(new Error(`CONNECT ${status || "?"}`))
        clearTimeout(timer)
        settled = true
        resolve(socket)
      }
      socket.on("data", onData)
    })
  })
}

function dialSocks5(proxy, target, timeoutMs) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: proxy.host, port: proxy.port })
    let settled = false
    let stage = "greeting"
    let buffer = Buffer.alloc(0)
    const timer = setTimeout(() => fail(new Error("connect timeout")), timeoutMs)
    const fail = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    const hasAuth = Boolean(proxy.username || proxy.password)
    const take = (n) => {
      const slice = buffer.subarray(0, n)
      buffer = buffer.subarray(n)
      return slice
    }
    socket.once("error", fail)
    socket.once("connect", () => {
      socket.write(Buffer.from([0x05, hasAuth ? 2 : 1, 0x00, ...(hasAuth ? [0x02] : [])]))
      const onData = (chunk) => {
        buffer = Buffer.concat([buffer, chunk])
        while (!settled) {
          if (stage === "greeting") {
            if (buffer.length < 2) return
            const [version, method] = take(2)
            if (version !== 0x05) return fail(new Error("socks5: bad version"))
            if (method === 0xff) return fail(new Error("socks5: no auth method"))
            if (method === 0x02) {
              if (!hasAuth) return fail(new Error("socks5: auth required"))
              const user = Buffer.from(proxy.username, "utf8")
              const pass = Buffer.from(proxy.password, "utf8")
              socket.write(
                Buffer.concat([
                  Buffer.from([0x01, user.length]),
                  user,
                  Buffer.from([pass.length]),
                  pass,
                ]),
              )
              stage = "auth"
              continue
            }
            stage = "connect"
            continue
          }
          if (stage === "auth") {
            if (buffer.length < 2) return
            const [, status] = take(2)
            if (status !== 0x00) return fail(new Error("socks5: auth rejected"))
            stage = "connect"
            continue
          }
          if (stage === "connect") {
            const hostBuf = Buffer.from(target.host, "utf8")
            if (hostBuf.length > 255) return fail(new Error("socks5: host too long"))
            socket.write(
              Buffer.concat([
                Buffer.from([0x05, 0x01, 0x00, 0x03, hostBuf.length]),
                hostBuf,
                Buffer.from([(target.port >> 8) & 0xff, target.port & 0xff]),
              ]),
            )
            stage = "reply"
            continue
          }
          if (stage === "reply") {
            if (buffer.length < 2) return
            const [, reply] = buffer.subarray(0, 2)
            if (reply !== 0x00) return fail(new Error(`socks5: error ${reply}`))
            if (buffer.length < 5) return
            const addrType = buffer[3]
            const addrLen = addrType === 0x01 ? 4 : addrType === 0x04 ? 16 : buffer[4] + 1
            const total = 4 + addrLen + 2
            if (buffer.length < total) return
            take(total)
            socket.removeListener("data", onData)
            clearTimeout(timer)
            settled = true
            resolve(socket)
            return
          }
        }
      }
      socket.on("data", onData)
    })
  })
}

function tlsGet(socket, host, requestPath, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false
    const secure = tls.connect({ socket, servername: host, rejectUnauthorized: false })
    const timer = setTimeout(() => fail(new Error("tls timeout")), timeoutMs)
    const fail = (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      secure.destroy()
      reject(error)
    }
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(text)
    }
    let text = ""
    secure.once("error", fail)
    secure.once("secureConnect", () => {
      secure.write(
        `GET ${requestPath} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: opencode-unlimited-harvest\r\nConnection: close\r\n\r\n`,
      )
    })
    secure.on("data", (chunk) => {
      text += chunk.toString("utf8")
    })
    secure.once("end", finish)
    secure.once("close", finish)
  })
}

async function verifyOne(url, options) {
  const started = Date.now()
  let socket = null
  try {
    const proxy = parseProxyUrl(url)
    if (!proxy) throw new Error("bad url")
    const target = splitHostPort(options.target)
    if (!target) throw new Error("bad target")
    if (proxy.scheme === "http") {
      socket = await dialHttp(proxy, target, options.timeout)
    } else if (proxy.scheme === "socks5" || proxy.scheme === "socks5h") {
      socket = await dialSocks5(proxy, target, options.timeout)
    } else {
      throw new Error("scheme not supported")
    }
    const text = await tlsGet(socket, target.host, options.path, options.timeout)
    const ip = /(?:^|\n)ip=([^\n]+)/.exec(text)?.[1]?.trim() || ""
    const country = /(?:^|\n)loc=([^\n]+)/.exec(text)?.[1]?.trim() || ""
    if (!ip) throw new Error("no trace ip")
    return { ok: true, url, ms: Date.now() - started, ip, country, at: Date.now() }
  } catch (error) {
    try {
      if (socket) socket.destroy()
    } catch {
      void 0
    }
    return { ok: false, url, reason: String((error && error.message) || error).slice(0, 40) }
  }
}

async function runPool(items, worker, limit) {
  const results = new Array(items.length)
  let next = 0
  const runners = []
  for (let i = 0; i < Math.min(limit, items.length); i += 1) {
    runners.push(
      (async () => {
        while (true) {
          const index = next
          next += 1
          if (index >= items.length) return
          results[index] = await worker(items[index])
        }
      })(),
    )
  }
  await Promise.all(runners)
  return results
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""))
  } catch {
    return null
  }
}

function loadCandidates(options) {
  const seen = new Set()
  const list = []
  const add = (value) => {
    const url = String(value ?? "").trim()
    if (!url || seen.has(url)) return
    if (!/^(socks5h?|https?):\/\//i.test(url)) return
    seen.add(url)
    list.push(url)
  }
  for (const entry of options.extra) add(entry)
  if (options.pool) {
    let text = ""
    try {
      text = fs.readFileSync(options.pool, "utf8").replace(/^\uFEFF/, "")
    } catch {
      text = ""
    }
    const trimmed = text.trim()
    if (trimmed.startsWith("{")) {
      let cache = null
      try {
        cache = JSON.parse(trimmed)
      } catch {
        cache = null
      }
      for (const entry of Array.isArray(cache?.proxies) ? cache.proxies : []) add(entry)
    } else {
      for (const line of trimmed.split(/\r?\n/)) add(line)
    }
  }
  if (options.limit > 0 && list.length > options.limit) return list.slice(0, options.limit)
  return list
}

function mergeOldOk(file, candidates, maxAgeMs) {
  const data = readJson(file)
  const now = Date.now()
  const tested = new Set(candidates)
  const kept = []
  for (const entry of Array.isArray(data?.ok) ? data.ok : []) {
    const url = String(entry?.url ?? "")
    const at = Number(entry?.at ?? 0)
    if (!url || tested.has(url)) continue
    if (at > 0 && now - at > maxAgeMs) continue
    kept.push({ ...entry, url, at })
  }
  return kept
}

async function main() {
  const options = parseArgs(process.argv)
  if (options.help) {
    process.stdout.write(
      "usage: node proxy-harvest.js --out verified.json [--pool pool.json] [--extra url ...]\n" +
        "         [--limit N] [--concurrency N] [--timeout ms] [--target host:port] [--path /cdn-cgi/trace]\n",
    )
    return
  }
  const candidates = loadCandidates(options)
  if (!candidates.length) {
    process.stdout.write("==> harvest: no candidates to check\n")
    return
  }
  const started = Date.now()
  process.stdout.write(
    `==> harvest: checking ${candidates.length} proxies, ${Math.min(options.concurrency, candidates.length)} at a time, ${options.timeout} ms cap\n`,
  )
  const results = await runPool(
    candidates,
    async (url) => {
      const result = await verifyOne(url, options)
      if (result.ok) {
        process.stdout.write(
          `  ok   ${String(result.ms).padStart(5)} ms  ${result.ip.padEnd(15)} ${(result.country || "").padEnd(2)}  ${url}\n`,
        )
      }
      return result
    },
    options.concurrency,
  )
  const ok = results.filter((row) => row.ok).sort((left, right) => left.ms - right.ms)
  const dead = results.filter((row) => !row.ok)
  const merged = ok.concat(mergeOldOk(options.out, candidates, options.maxAgeMs))
  merged.sort((left, right) => Number(left.ms || 0) - Number(right.ms || 0))
  const payload = {
    at: Date.now(),
    target: options.target,
    timeoutMs: options.timeout,
    checked: candidates.length,
    ok: merged,
    dead: dead.map((row) => ({ url: row.url, reason: row.reason })),
  }
  if (options.out) fs.writeFileSync(options.out, JSON.stringify(payload, null, 2) + "\n", "utf8")
  const seconds = Math.round((Date.now() - started) / 100) / 10
  process.stdout.write(
    `==> harvest done in ${seconds}s: ${ok.length} working, ${dead.length} dead of ${candidates.length} checked` +
      (merged.length > ok.length ? ` (${merged.length - ok.length} kept from earlier runs)` : "") +
      "\n",
  )
  if (!ok.length) process.stdout.write("==> no working proxy in this batch\n")
}

main().catch((error) => {
  process.stderr.write(`proxy-harvest: ${error && error.message ? error.message : error}\n`)
  process.exitCode = 1
})
