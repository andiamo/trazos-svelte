import { runClientLoadScenario, startTestServer } from './load-harness.js'

function parseArgs(argv) {
    const options = {
        clients: [10, 25, 50, 100],
        rooms: 1,
        drawerRatio: 0.3,
        rate: 30,
        durationMs: 3500,
        settleMs: 800,
        memoryEnabled: false,
        httpPollIntervalMs: 1000,
        clientBatch: true,
        url: '',
        json: false
    }

    for (const arg of argv) {
        if (arg === '--json') {
            options.json = true
        } else if (arg === '--client-batch=off') {
            options.clientBatch = false
        } else if (arg === '--client-batch=on') {
            options.clientBatch = true
        } else if (arg.startsWith('--clients=')) {
            options.clients = arg.slice('--clients='.length)
                .split(',')
                .map((v) => Number(v.trim()))
                .filter((v) => Number.isInteger(v) && v > 0)
        } else if (arg.startsWith('--rooms=')) {
            options.rooms = Math.max(1, Number(arg.slice('--rooms='.length)) || 1)
        } else if (arg.startsWith('--drawer-ratio=')) {
            const val = Number(arg.slice('--drawer-ratio='.length))
            if (Number.isFinite(val) && val > 0 && val <= 1) options.drawerRatio = val
        } else if (arg.startsWith('--rate=')) {
            options.rate = Math.max(1, Number(arg.slice('--rate='.length)) || 30)
        } else if (arg.startsWith('--duration=')) {
            options.durationMs = Math.max(500, Number(arg.slice('--duration='.length)) || 3500)
        } else if (arg.startsWith('--settle=')) {
            options.settleMs = Math.max(100, Number(arg.slice('--settle='.length)) || 800)
        } else if (arg === '--memory=on' || arg === '--memory') {
            options.memoryEnabled = true
        } else if (arg === '--memory=off') {
            options.memoryEnabled = false
        } else if (arg.startsWith('--http-poll=')) {
            options.httpPollIntervalMs = Math.max(0, Number(arg.slice('--http-poll='.length)) || 0)
        } else if (arg.startsWith('--url=')) {
            options.url = arg.slice('--url='.length).trim()
        } else if (arg === '--help' || arg === '-h') {
            printHelp()
            process.exit(0)
        }
    }

    return options
}

function printHelp() {
    console.log(`Trazos Server Load Benchmark

Usage:
  node ./server/load-benchmark.js [options]

Options:
  --clients=10,25,50,100   Comma-separated client counts to test (default: 10,25,50,100)
  --rooms=1                Number of rooms to distribute clients across (default: 1)
  --drawer-ratio=0.3       Fraction of clients actively drawing (default: 0.3)
  --rate=30                Events/sec per active drawer (default: 30)
  --duration=3500          Drawing phase duration per tier in ms (default: 3500)
  --settle=800             Post-draw settle window in ms (default: 800)
  --memory=off|on          Enable MongoDB persistence on spawned server (default: off)
  --client-batch=on|off    Coalesce DRAGGED points into DRAGGED_BATCH on clients (default: on)
  --http-poll=1000         Poll /api/boards/active every N ms, 0 disables (default: 1000)
  --url=http://...         Benchmark an already-running server instead of spawning locally
  --json                   Print raw JSON results instead of formatted table
`)
}

function formatTable(results) {
    const headers = [
        'Clients',
        'Rooms',
        'Drawers',
        'Join p95',
        'In/s',
        'Out/s',
        'OutPkt/s',
        'Deliv %',
        'Lat p50',
        'Lat p95',
        'Lat max',
        'CPU %',
        'RSS MB',
        'EL p95',
        'Errors'
    ]

    const rows = results.map((r) => [
        String(r.config.clientCount),
        String(r.config.roomCount),
        String(r.config.drawerCount),
        `${r.timing.joinMs.p95}ms`,
        String(r.throughput.inboundEventsPerSec),
        String(r.throughput.outboundBroadcastsPerSec),
        String(r.throughput.outboundPacketsPerSec),
        `${r.throughput.deliveryPercent}%`,
        `${r.timing.broadcastLatencyMs.p50}ms`,
        `${r.timing.broadcastLatencyMs.p95}ms`,
        `${r.timing.broadcastLatencyMs.max}ms`,
        r.serverMetrics ? `${r.serverMetrics.cpuPercent}%` : 'n/a',
        r.serverMetrics ? `${r.serverMetrics.rssMb}` : 'n/a',
        r.serverMetrics ? `${r.serverMetrics.eventLoopLagMs.p95}ms` : 'n/a',
        String(r.reliability.errorCount + r.reliability.unexpectedDisconnects)
    ])

    const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)))
    const padRow = (cols) => cols.map((col, i) => col.padStart(widths[i])).join(' | ')
    const sep = widths.map((w) => '-'.repeat(w)).join('-+-')

    return [padRow(headers), sep, ...rows.map(padRow)].join('\n')
}

async function main() {
    const options = parseArgs(process.argv.slice(2))
    const results = []

    if (!options.json) {
        console.log(
            `Running Trazos load benchmark: clients=[${options.clients.join(', ')}], ` +
            `rooms=${options.rooms}, drawerRatio=${options.drawerRatio}, ` +
            `rate=${options.rate}/s, duration=${options.durationMs}ms, ` +
            `target=${options.url || `local (memory=${options.memoryEnabled ? 'on' : 'off'})`}`
        )
    }

    for (const clientCount of options.clients) {
        const server = options.url
            ? null
            : await startTestServer({ memoryEnabled: options.memoryEnabled })

        try {
            const targetUrl = options.url || server.url
            const result = await runClientLoadScenario({
                url: targetUrl,
                clientCount,
                roomCount: options.rooms,
                roomPrefix: `bench-${clientCount}`,
                drawerRatio: options.drawerRatio,
                eventsPerSecondPerDrawer: options.rate,
                durationMs: options.durationMs,
                settleMs: options.settleMs,
                httpPollIntervalMs: options.httpPollIntervalMs,
                clientBatch: options.clientBatch,
                server
            })
            results.push(result)
            if (!options.json) {
                console.log(
                    `  [${clientCount} clients] outPts=${result.throughput.outboundBroadcastsPerSec}/s, ` +
                    `outPkts=${result.throughput.outboundPacketsPerSec}/s, ` +
                    `delivery=${result.throughput.deliveryPercent}%, ` +
                    `lat p50/p95=${result.timing.broadcastLatencyMs.p50}/${result.timing.broadcastLatencyMs.p95}ms` +
                    (result.serverMetrics
                        ? `, cpu=${result.serverMetrics.cpuPercent}%, rss=${result.serverMetrics.rssMb}MB, el_p95=${result.serverMetrics.eventLoopLagMs.p95}ms`
                        : '')
                )
            }
        } finally {
            if (server) await server.stop()
        }
    }

    if (options.json) {
        console.log(JSON.stringify(results, null, 2))
    } else {
        console.log('\nSummary:\n')
        console.log(formatTable(results))
    }
}

main().catch((err) => {
    console.error(err)
    process.exit(1)
})
