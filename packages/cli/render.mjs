#!/usr/bin/env node
// Render a Factorio blueprint string to a PNG with FBE running in headless Chromium.
//
//   npm run render -- <blueprint-file|-> -o out.png [options]
//
// By default it starts the website's vite dev server in-process and serves the exported game
// data (packages/exporter/data/output) itself, so nothing else has to be running.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../..')

const HELP = `Usage: fbe-render <blueprint-file | -> [options]

Renders a blueprint (or the selected blueprint of a book) to a PNG using FBE's "take picture".
The blueprint string is read from the file, or from stdin when the file is "-".

Options:
  -o, --output <file>      PNG to write (default: <input name>.png, or blueprint.png for stdin)
  -i, --index <n>          blueprint index inside a book (default: the book's active blueprint)
      --schedule <file>    also save a screenshot of the train schedule viewer
      --export <file>      also save the blueprint string exported back by FBE (round trip)
      --screenshot <file>  also save a screenshot of the editor view
      --url <url>          use an already running FBE instead of starting one
      --data <dir>         exported game data (default: packages/exporter/data/output)
      --chromium <path>    Chromium/Chrome executable (default: $FBE_CHROMIUM, then playwright's)
      --timeout <seconds>  give up after this long (default: 300)
  -q, --quiet              only print errors
  -h, --help               show this help

Exit code is 1 if the blueprint can't be loaded or rendered. Console errors of the page are
printed to stderr.`

const { values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        output: { type: 'string', short: 'o' },
        index: { type: 'string', short: 'i' },
        schedule: { type: 'string' },
        export: { type: 'string' },
        screenshot: { type: 'string' },
        url: { type: 'string' },
        data: { type: 'string' },
        chromium: { type: 'string' },
        timeout: { type: 'string', default: '300' },
        quiet: { type: 'boolean', short: 'q', default: false },
        help: { type: 'boolean', short: 'h', default: false },
    },
})

if (opts.help || positionals.length !== 1) {
    console.log(HELP)
    process.exit(opts.help ? 0 : 1)
}

const log = (...args) => {
    if (!opts.quiet) console.error(...args)
}
const fail = msg => {
    console.error(`fbe-render: ${msg}`)
    process.exitCode = 1
}

const input = positionals[0]
const bpString = (
    input === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(input, 'utf8')
).replace(/\s/g, '')
if (!bpString) {
    fail('empty blueprint string')
    process.exit()
}
const output =
    opts.output || (input === '-' ? 'blueprint.png' : `${input.replace(/\.[^./\\]+$/, '')}.png`)
const timeout = Number(opts.timeout) * 1000

/** Finds a chromium executable: --chromium, $FBE_CHROMIUM, playwright's default, ~/.cache/ms-playwright */
function findChromium() {
    const candidates = [opts.chromium, process.env.FBE_CHROMIUM]
    try {
        candidates.push(chromium.executablePath())
    } catch {
        // not installed for this playwright version
    }
    const cache =
        process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache/ms-playwright')
    if (fs.existsSync(cache)) {
        const dirs = fs
            .readdirSync(cache)
            .filter(d => /^chromium-\d+$/.test(d))
            .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
        for (const d of dirs) {
            candidates.push(
                path.join(cache, d, 'chrome-linux64/chrome'),
                path.join(cache, d, 'chrome-linux/chrome'),
                path.join(cache, d, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
                path.join(cache, d, 'chrome-win/chrome.exe')
            )
        }
    }
    return candidates.find(c => c && fs.existsSync(c))
}

const CONTENT_TYPES = {
    '.json': 'application/json',
    '.basis': 'application/octet-stream',
    '.png': 'image/png',
}

/** Starts the website dev server, serving /data from the exported game data directory */
async function startServer() {
    const dataDir = path.resolve(opts.data || path.join(repoRoot, 'packages/exporter/data/output'))
    if (!fs.existsSync(path.join(dataDir, 'data.json'))) {
        throw new Error(
            `game data not found in ${dataDir} (run the exporter first or pass --data / --url)`
        )
    }
    const { createServer } = await import('vite')
    const serveData = {
        name: 'fbe-cli-data',
        configureServer(server) {
            server.middlewares.use('/data', (req, res, next) => {
                const rel = decodeURIComponent(req.url.split('?')[0])
                const file = path.join(dataDir, rel)
                if (!file.startsWith(dataDir + path.sep) || !fs.existsSync(file)) return next()
                if (fs.statSync(file).isDirectory()) return next()
                res.setHeader(
                    'Content-Type',
                    CONTENT_TYPES[path.extname(file)] || 'application/octet-stream'
                )
                fs.createReadStream(file).pipe(res)
            })
        },
    }
    const server = await createServer({
        root: path.join(repoRoot, 'packages/website'),
        configFile: path.join(repoRoot, 'packages/website/vite.config.js'),
        logLevel: 'error',
        server: { port: 0, strictPort: false, host: '127.0.0.1', hmr: false },
        plugins: [serveData],
    })
    await server.listen()
    const address = server.httpServer.address()
    return { url: `http://127.0.0.1:${address.port}`, close: () => server.close() }
}

let server
let browser
try {
    if (opts.url) {
        server = { url: opts.url.replace(/\/$/, ''), close: async () => {} }
    } else {
        log('starting FBE...')
        server = await startServer()
    }

    const executablePath = findChromium()
    if (!executablePath) {
        throw new Error(
            'no Chromium found, pass --chromium <path>, set FBE_CHROMIUM or run `npx playwright install chromium`'
        )
    }
    browser = await chromium.launch({
        executablePath,
        // software WebGL so it works without a GPU
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    })
    const context = await browser.newContext({
        viewport: { width: 1600, height: 1000 },
        acceptDownloads: true,
    })
    if (opts.export) {
        await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
            origin: server.url,
        })
    }
    const page = await context.newPage()
    page.on('console', m => {
        if (m.type() === 'error') console.error(`[page] ${m.text()}`)
    })
    page.on('pageerror', e => console.error(`[page] ${e.message}`))

    const query = [`source=${bpString}`]
    if (opts.index !== undefined) query.push(`index=${Number(opts.index)}`)
    log('loading blueprint...')
    await page.goto(`${server.url}/?${query.join('&')}`, { timeout })
    const state = await page
        .waitForFunction(
            () => {
                const el = document.getElementById('loadingScreen')
                if (el.classList.contains('error')) return 'error'
                const toasts = [...document.querySelectorAll('.toasts-error')]
                if (toasts.length) return 'error'
                return el.classList.contains('active') ? false : 'ok'
            },
            null,
            { timeout }
        )
        .then(h => h.jsonValue())
    const toasts = await page.evaluate(() =>
        [...document.querySelectorAll('.toasts-toast')].map(t => ({
            type: [...t.classList].find(c => c.startsWith('toasts-') && c !== 'toasts-toast'),
            text: t.innerText.trim(),
        }))
    )
    for (const t of toasts) {
        if (t.type === 'toasts-error') console.error(`error: ${t.text}`)
        else if (t.type === 'toasts-warning') console.error(`warning: ${t.text}`)
    }
    if (state !== 'ok') throw new Error('the blueprint could not be loaded')
    // let the textures finish loading
    await page.waitForTimeout(2000)

    if (opts.screenshot) {
        await page.screenshot({ path: opts.screenshot })
        log(`saved ${opts.screenshot}`)
    }

    const [download] = await Promise.all([
        page.waitForEvent('download', { timeout }),
        page.keyboard.press('Control+KeyS'),
    ])
    await download.saveAs(output)
    log(`saved ${output}`)

    if (opts.export) {
        await page.evaluate(() => document.getElementById('editor').focus())
        await page.keyboard.press('Control+KeyC')
        await page.waitForTimeout(1000)
        const exported = await page.evaluate(() => navigator.clipboard.readText())
        if (!exported) throw new Error('nothing was exported')
        fs.writeFileSync(opts.export, `${exported}\n`)
        log(`saved ${opts.export}`)
    }

    if (opts.schedule) {
        await page.mouse.move(1, 1)
        await page.keyboard.press('KeyT')
        await page.waitForTimeout(1000)
        await page.screenshot({ path: opts.schedule })
        log(`saved ${opts.schedule}`)
    }
} catch (e) {
    fail(e.message)
} finally {
    await browser?.close()
    await server?.close()
}
