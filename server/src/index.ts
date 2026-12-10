import { createServer } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { ConnectionManager, DEFAULT_RECONNECT_GRACE_MS } from './connection'
import { createRoomStore } from './rooms'

// Render 等 PaaS 以 PORT 指定監聽埠；本機開發沿用 WS_PORT，預設 8787
const PORT = Number(process.env.PORT ?? process.env.WS_PORT ?? 8787)
const MAX_PAYLOAD_BYTES = Number(
  process.env.WS_MAX_PAYLOAD_BYTES ?? 128 * 1024,
)
const HEARTBEAT_INTERVAL_MS = Number(
  process.env.WS_HEARTBEAT_INTERVAL_MS ?? 30_000,
)
const ROOM_PRUNE_INTERVAL_MS = Number(
  process.env.ROOM_PRUNE_INTERVAL_MS ?? 60_000,
)
const RECONNECT_GRACE_MS = Number(
  process.env.WS_RECONNECT_GRACE_MS ?? DEFAULT_RECONNECT_GRACE_MS,
)

const store = createRoomStore()
const manager = new ConnectionManager(store, {
  reconnectGraceMs: RECONNECT_GRACE_MS,
})

const httpServer = createServer((req, res) => {
  if (req.url === '/healthz' || req.url === '/') {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
    res.end(
      JSON.stringify({
        ok: true,
        rooms: store.roomCount,
      }),
    )
    return
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('Not Found')
})

const wss = new WebSocketServer({
  server: httpServer,
  maxPayload: MAX_PAYLOAD_BYTES,
})

const aliveSockets = new WeakSet<WebSocket>()

wss.on('connection', (socket: WebSocket) => {
  aliveSockets.add(socket)

  socket.on('pong', () => {
    aliveSockets.add(socket)
  })

  socket.on('message', (data) => {
    aliveSockets.add(socket)
    manager.handleMessage(socket, data.toString())
  })

  socket.on('error', (error) => {
    console.warn('WebSocket 連線發生錯誤，將清理連線：', error.message)
    manager.handleDisconnect(socket)
  })

  socket.on('close', () => {
    manager.handleDisconnect(socket)
  })
})

const heartbeatTimer = setInterval(() => {
  for (const client of wss.clients) {
    if (client.readyState !== WebSocket.OPEN) continue
    if (!aliveSockets.has(client)) {
      client.terminate()
      continue
    }
    aliveSockets.delete(client)
    try {
      client.ping()
    } catch {
      client.terminate()
    }
  }
}, HEARTBEAT_INTERVAL_MS)
heartbeatTimer.unref()

const roomPruneTimer = setInterval(() => {
  manager.pruneIdleRooms()
}, ROOM_PRUNE_INTERVAL_MS)
roomPruneTimer.unref()

const shutdown = (signal: string) => {
  console.log(`收到 ${signal}，正在優雅關閉 Braverse 線上對戰 server...`)
  clearInterval(heartbeatTimer)
  clearInterval(roomPruneTimer)
  const forceExitTimer = setTimeout(() => {
    process.exit(0)
  }, 5_000)
  forceExitTimer.unref()
  for (const client of wss.clients) {
    try {
      client.close(1001, 'Server shutting down')
    } catch {
      client.terminate()
    }
  }
  wss.close(() => {
    httpServer.close(() => {
      clearTimeout(forceExitTimer)
      process.exit(0)
    })
  })
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

httpServer.listen(PORT, () => {
  console.log(
    `Braverse 線上對戰 server 已啟動 (port ${PORT}, maxPayload ${MAX_PAYLOAD_BYTES}B)`,
  )
})
