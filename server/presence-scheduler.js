export function createPresenceScheduler({
    io,
    debounceMs = 150,
    maxWaitMs = 400,
    getUsernames = (board) => Array.from(board.sockets.values()).map((u) => u.username).filter(Boolean)
} = {}) {
    const safeDebounceMs = Math.max(0, Number(debounceMs) || 0)
    const safeMaxWaitMs = Math.max(0, Number(maxWaitMs) || 0)

    function clear(board) {
        if (!board) return
        if (board.presenceTimer) {
            clearTimeout(board.presenceTimer)
            board.presenceTimer = null
        }
        board.presenceFirstScheduledAt = null
    }

    function flush(board) {
        if (!board) return false
        clear(board)
        if (!board.sockets || board.sockets.size < 1) return false

        io.to(board.id).emit('boardPresence', {
            roomId: board.id,
            onlineUsers: board.sockets.size,
            users: getUsernames(board)
        })
        return true
    }

    function schedule(board) {
        if (!board || !board.sockets || board.sockets.size < 1) {
            clear(board)
            return false
        }

        if (safeDebounceMs <= 0) {
            return flush(board)
        }

        const now = Date.now()
        if (!board.presenceFirstScheduledAt) {
            board.presenceFirstScheduledAt = now
        }

        if (board.presenceTimer) {
            clearTimeout(board.presenceTimer)
            board.presenceTimer = null
        }

        const elapsed = now - board.presenceFirstScheduledAt
        const delay = safeMaxWaitMs > 0
            ? Math.max(0, Math.min(safeDebounceMs, safeMaxWaitMs - elapsed))
            : safeDebounceMs

        if (delay <= 0) {
            return flush(board)
        }

        board.presenceTimer = setTimeout(() => {
            board.presenceTimer = null
            flush(board)
        }, delay)
        if (typeof board.presenceTimer.unref === 'function') {
            board.presenceTimer.unref()
        }

        return true
    }

    return {
        schedule,
        flush,
        clear,
        debounceMs: safeDebounceMs,
        maxWaitMs: safeMaxWaitMs
    }
}
