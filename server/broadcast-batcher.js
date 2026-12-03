export function createRoomBroadcastBatcher({
    io,
    intervalMs = 25,
    maxBatchSize = 200
} = {}) {
    const safeIntervalMs = Math.max(0, Number(intervalMs) || 0)
    const safeMaxBatchSize = Math.max(1, Number(maxBatchSize) || 200)

    function flush(board) {
        if (!board) return 0
        if (board.broadcastTimer) {
            clearTimeout(board.broadcastTimer)
            board.broadcastTimer = null
        }
        const pending = board.pendingBroadcasts
        if (!pending || pending.length === 0) return 0

        board.pendingBroadcasts = []
        if (board.sockets && board.sockets.size > 0) {
            io.to(board.id).emit('externalMouseBatch', pending)
        }
        return pending.length
    }

    function enqueue(socket, board, data) {
        if (!board || !board.sockets || board.sockets.size <= 1) {
            return false
        }

        if (safeIntervalMs <= 0) {
            socket.broadcast.to(board.id).emit('externalMouseEvent', data)
            return true
        }

        if (!board.pendingBroadcasts) {
            board.pendingBroadcasts = []
        }
        board.pendingBroadcasts.push(data)

        if (board.pendingBroadcasts.length >= safeMaxBatchSize) {
            flush(board)
            return true
        }

        if (!board.broadcastTimer) {
            board.broadcastTimer = setTimeout(() => {
                board.broadcastTimer = null
                flush(board)
            }, safeIntervalMs)
            if (typeof board.broadcastTimer.unref === 'function') {
                board.broadcastTimer.unref()
            }
        }

        return true
    }

    function clear(board) {
        if (!board) return
        if (board.broadcastTimer) {
            clearTimeout(board.broadcastTimer)
            board.broadcastTimer = null
        }
        if (board.pendingBroadcasts) {
            board.pendingBroadcasts.length = 0
        }
    }

    return {
        enqueue,
        flush,
        clear,
        intervalMs: safeIntervalMs,
        maxBatchSize: safeMaxBatchSize
    }
}
