import { monitorEventLoopDelay } from 'node:perf_hooks'

const hasIpc = typeof process.send === 'function'

if (hasIpc) {
    const histogram = monitorEventLoopDelay({ resolution: 10 })
    histogram.enable()

    let baselineCpu = process.cpuUsage()
    let baselineTimeNs = process.hrtime.bigint()

    process.on('message', (message) => {
        if (!message || typeof message !== 'object') return

        if (message.type === 'perf:reset') {
            histogram.reset()
            baselineCpu = process.cpuUsage()
            baselineTimeNs = process.hrtime.bigint()
            process.send({ type: 'perf:ack', requestId: message.requestId })
            return
        }

        if (message.type === 'perf:snapshot') {
            const elapsedNs = Number(process.hrtime.bigint() - baselineTimeNs)
            const elapsedUs = Math.max(1, elapsedNs / 1000)
            const cpu = process.cpuUsage(baselineCpu)
            const mem = process.memoryUsage()
            const totalCpuUs = cpu.user + cpu.system

            const toMs = (ns) => Number((ns / 1e6).toFixed(2))
            const toMb = (bytes) => Number((bytes / (1024 * 1024)).toFixed(2))

            process.send({
                type: 'perf:snapshot',
                requestId: message.requestId,
                metrics: {
                    elapsedMs: Number((elapsedUs / 1000).toFixed(1)),
                    cpuUserMs: Number((cpu.user / 1000).toFixed(1)),
                    cpuSystemMs: Number((cpu.system / 1000).toFixed(1)),
                    cpuPercent: Number(((totalCpuUs / elapsedUs) * 100).toFixed(1)),
                    rssMb: toMb(mem.rss),
                    heapUsedMb: toMb(mem.heapUsed),
                    heapTotalMb: toMb(mem.heapTotal),
                    externalMb: toMb(mem.external),
                    eventLoopLagMs: {
                        min: toMs(histogram.min),
                        mean: toMs(histogram.mean),
                        p50: toMs(histogram.percentile(50)),
                        p95: toMs(histogram.percentile(95)),
                        p99: toMs(histogram.percentile(99)),
                        max: toMs(histogram.max)
                    }
                }
            })
        }
    })
}
