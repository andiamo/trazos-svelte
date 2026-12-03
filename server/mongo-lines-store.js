export function createMongoLinesStore({
    getCollection,
    flushIntervalMs = 250,
    maxBatchSize = 200,
    defaultReplayLimit = 2000,
    logger = console
} = {}) {
    const safeFlushIntervalMs = Math.max(0, Number(flushIntervalMs) || 0)
    const safeMaxBatchSize = Math.max(1, Number(maxBatchSize) || 200)
    const safeDefaultReplayLimit = Math.max(0, Number(defaultReplayLimit) || 0)

    let pendingDocs = []
    let flushTimer = null
    let flushChain = Promise.resolve()

    function clearTimer() {
        if (flushTimer) {
            clearTimeout(flushTimer)
            flushTimer = null
        }
    }

    function enqueueInsert(doc) {
        const collection = getCollection()
        if (!collection || !doc) return false

        pendingDocs.push(doc)
        if (safeFlushIntervalMs <= 0 || pendingDocs.length >= safeMaxBatchSize) {
            void flush()
            return true
        }

        if (!flushTimer) {
            flushTimer = setTimeout(() => {
                flushTimer = null
                void flush()
            }, safeFlushIntervalMs)
            if (typeof flushTimer.unref === 'function') {
                flushTimer.unref()
            }
        }
        return true
    }

    function flush() {
        clearTimer()
        if (pendingDocs.length === 0) {
            return flushChain
        }

        const batch = pendingDocs
        pendingDocs = []

        flushChain = flushChain.then(async () => {
            const collection = getCollection()
            if (!collection || batch.length === 0) return 0
            try {
                await collection.insertMany(batch, { ordered: false })
                return batch.length
            } catch (err) {
                logger.error('Failed to persist board event batch:', err)
                return 0
            }
        })

        return flushChain
    }

    function runAfterPendingFlushes(task) {
        const next = flushChain.then(task)
        flushChain = next.catch(() => {})
        return next
    }

    function deleteBoard(boardId) {
        pendingDocs = pendingDocs.filter((doc) => doc.board !== boardId)
        return runAfterPendingFlushes(async () => {
            const collection = getCollection()
            if (!collection) return 0
            const result = await collection.deleteMany({ board: boardId })
            return result.deletedCount || 0
        })
    }

    function deleteUser(boardId, trazosId) {
        pendingDocs = pendingDocs.filter((doc) => {
            if (doc.board !== boardId) return true
            return doc.trazosId !== trazosId && doc.user !== trazosId
        })
        return runAfterPendingFlushes(async () => {
            const collection = getCollection()
            if (!collection) return 0
            const result = await collection.deleteMany({
                board: boardId,
                $or: [
                    { trazosId },
                    { user: trazosId }
                ]
            })
            return result.deletedCount || 0
        })
    }

    function deleteUserLayer(boardId, trazosId, layer) {
        const normalizedLayer = Number(layer || 0)
        pendingDocs = pendingDocs.filter((doc) => {
            if (doc.board !== boardId) return true
            if (Number(doc.layer || 0) !== normalizedLayer) return true
            return doc.trazosId !== trazosId && doc.user !== trazosId
        })
        return runAfterPendingFlushes(async () => {
            const collection = getCollection()
            if (!collection) return 0
            const result = await collection.deleteMany({
                board: boardId,
                layer: normalizedLayer,
                $or: [
                    { trazosId },
                    { user: trazosId }
                ]
            })
            return result.deletedCount || 0
        })
    }

    function deleteByGestureIds(boardId, gestureIds) {
        if (!Array.isArray(gestureIds) || gestureIds.length === 0) return Promise.resolve(0)
        const idSet = new Set(gestureIds.map(String))
        pendingDocs = pendingDocs.filter((doc) => {
            if (doc.board !== boardId) return true
            return !idSet.has(String(doc.id || ''))
        })
        return runAfterPendingFlushes(async () => {
            const collection = getCollection()
            if (!collection) return 0
            const result = await collection.deleteMany({
                board: boardId,
                id: { $in: gestureIds }
            })
            return result.deletedCount || 0
        })
    }

    async function loadBoardSnapshot(boardId, limit = safeDefaultReplayLimit) {
        await flush()
        const collection = getCollection()
        if (!collection) return []

        const effectiveLimit = Math.max(0, Number(limit) || 0)
        if (effectiveLimit > 0) {
            const latestDesc = await collection
                .find({ board: boardId })
                .project({ _id: 0, data: 1, timestamp: 1 })
                .sort({ timestamp: -1 })
                .limit(effectiveLimit)
                .toArray()
            return latestDesc.reverse()
        }

        return collection
            .find({ board: boardId })
            .project({ _id: 0, data: 1, timestamp: 1 })
            .sort({ timestamp: 1 })
            .toArray()
    }

    function pendingCount() {
        return pendingDocs.length
    }

    return {
        enqueueInsert,
        flush,
        deleteBoard,
        deleteUser,
        deleteUserLayer,
        deleteByGestureIds,
        loadBoardSnapshot,
        pendingCount,
        flushIntervalMs: safeFlushIntervalMs,
        maxBatchSize: safeMaxBatchSize,
        defaultReplayLimit: safeDefaultReplayLimit
    }
}
