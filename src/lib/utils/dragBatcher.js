export function createDragBatcher({
    emit,
    intervalMs = 33,
    maxPoints = 16
} = {}) {
    const safeIntervalMs = Math.max(0, Number(intervalMs) || 0)
    const safeMaxPoints = Math.max(1, Number(maxPoints) || 16)

    let pendingMeta = null
    let pendingPoints = []
    let flushTimer = null

    function clearTimer() {
        if (flushTimer !== null) {
            clearTimeout(flushTimer)
            flushTimer = null
        }
    }

    function flush() {
        clearTimer()
        if (!pendingMeta || pendingPoints.length === 0) {
            pendingMeta = null
            pendingPoints = []
            return 0
        }

        const meta = pendingMeta
        const points = pendingPoints
        pendingMeta = null
        pendingPoints = []

        if (points.length === 1) {
            const [x, y, t] = points[0]
            emit({
                e: 'DRAGGED',
                x,
                y,
                t,
                layer: meta.layer,
                gesture_id: meta.gestureId,
                id: meta.id
            })
            return 1
        }

        emit({
            e: 'DRAGGED_BATCH',
            layer: meta.layer,
            gesture_id: meta.gestureId,
            id: meta.id,
            points
        })
        return points.length
    }

    function push({ x, y, t, layer, gestureId, id }) {
        if (
            pendingMeta &&
            (pendingMeta.gestureId !== gestureId || pendingMeta.layer !== layer || pendingMeta.id !== id)
        ) {
            flush()
        }

        if (!pendingMeta) {
            pendingMeta = { layer, gestureId, id }
        }
        pendingPoints.push([x, y, t])

        if (safeIntervalMs <= 0 || pendingPoints.length >= safeMaxPoints) {
            flush()
            return
        }

        if (flushTimer === null) {
            flushTimer = setTimeout(() => {
                flushTimer = null
                flush()
            }, safeIntervalMs)
        }
    }

    function clear() {
        clearTimer()
        pendingMeta = null
        pendingPoints = []
    }

    return {
        push,
        flush,
        clear
    }
}
