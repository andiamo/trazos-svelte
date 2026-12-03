export function createBoardReplayManager({ maxEventsPerBoard = 2000 } = {}) {
    const safeMaxEvents = Math.max(0, Number(maxEventsPerBoard) || 0)

    function ensureReplayState(board) {
        if (!Array.isArray(board.replayBuffer)) {
            board.replayBuffer = []
        }
        if (!Number.isInteger(board.seq)) {
            board.seq = 0
        }
        if (!Number.isInteger(board.evictedBeforeSeq)) {
            board.evictedBeforeSeq = 0
        }
        if (!Number.isInteger(board.lastResetSeq)) {
            board.lastResetSeq = 0
        }
    }

    function trimBuffer(board) {
        if (safeMaxEvents === 0) {
            if (board.replayBuffer.length > 0) {
                const last = board.replayBuffer[board.replayBuffer.length - 1]
                board.evictedBeforeSeq = Math.max(board.evictedBeforeSeq, last.seq)
                board.replayBuffer.length = 0
            }
            return
        }

        const overflow = board.replayBuffer.length - safeMaxEvents
        if (overflow <= 0) return

        const dropped = board.replayBuffer.splice(0, overflow)
        const lastDropped = dropped[dropped.length - 1]
        if (lastDropped) {
            board.evictedBeforeSeq = Math.max(board.evictedBeforeSeq, lastDropped.seq)
        }
    }

    function recordDraw(board, data, timestamp = new Date()) {
        ensureReplayState(board)
        board.seq += 1
        const seq = board.seq

        if (safeMaxEvents > 0) {
            board.replayBuffer.push({
                seq,
                kind: 'draw',
                data,
                timestamp,
                layer: Number(data?.layer || 0),
                trazosId: data?.id == null ? null : String(data.id),
                gestureId: data?.gesture_id == null ? null : String(data.gesture_id)
            })
            trimBuffer(board)
        } else {
            board.evictedBeforeSeq = seq
        }

        return seq
    }

    function matchesDelete(entry, deleteData) {
        if (entry.kind !== 'draw') return false
        if (deleteData?.gesture_id) {
            return entry.gestureId === String(deleteData.gesture_id)
        }
        if (deleteData?.id == null) return false
        if (entry.trazosId !== String(deleteData.id)) return false
        if (deleteData.layer == null) return true
        return entry.layer === Number(deleteData.layer)
    }

    function recordDelete(board, deleteData, timestamp = new Date()) {
        ensureReplayState(board)
        if (board.replayBuffer.length > 0 && deleteData) {
            board.replayBuffer = board.replayBuffer.filter((entry) => !matchesDelete(entry, deleteData))
        }

        board.seq += 1
        const seq = board.seq

        if (safeMaxEvents > 0) {
            board.replayBuffer.push({
                seq,
                kind: 'delete',
                data: deleteData,
                timestamp
            })
            trimBuffer(board)
        } else {
            board.evictedBeforeSeq = seq
        }

        return seq
    }

    function recordBoardReset(board) {
        ensureReplayState(board)
        board.replayBuffer.length = 0
        board.seq += 1
        board.lastResetSeq = board.seq
        board.evictedBeforeSeq = board.seq
        return board.seq
    }

    function parseSinceSeq(value) {
        if (value == null || value === '') return null
        const parsed = Number(value)
        if (!Number.isInteger(parsed) || parsed < 0) return null
        return parsed
    }

    function toWireItem(entry) {
        return {
            kind: entry.kind,
            data: entry.data,
            timestamp: entry.timestamp,
            seq: entry.seq
        }
    }

    function getReplayForClient(board, rawSinceSeq) {
        ensureReplayState(board)
        const sinceSeq = parseSinceSeq(rawSinceSeq)
        const currentSeq = board.seq

        const canServeDelta = (
            sinceSeq !== null &&
            sinceSeq <= currentSeq &&
            sinceSeq >= board.lastResetSeq &&
            sinceSeq >= board.evictedBeforeSeq
        )

        if (canServeDelta) {
            const lines = sinceSeq === currentSeq
                ? []
                : board.replayBuffer
                    .filter((entry) => entry.seq > sinceSeq)
                    .map(toWireItem)

            return {
                mode: 'delta',
                lines,
                currentSeq
            }
        }

        const lines = board.replayBuffer
            .filter((entry) => entry.kind === 'draw')
            .map(toWireItem)

        return {
            mode: 'snapshot',
            lines,
            currentSeq
        }
    }

    return {
        recordDraw,
        recordDelete,
        recordBoardReset,
        getReplayForClient,
        maxEventsPerBoard: safeMaxEvents
    }
}
