import { afterEach, describe, expect, it, vi } from 'vitest'
import { OFFICIAL_RED_STARTER_DECK, type CustomDeck } from '../../src/game'
import type { ServerMessage } from '../../src/net/onlineProtocol'
import {
  ConnectionManager,
  DEFAULT_RECONNECT_GRACE_MS,
  type SocketLike,
} from './connection'
import { PUBLIC_INTENT_DEADLINE_MS, RoomStore } from './rooms'

const createTestDeck = (id: string): CustomDeck => ({
  id,
  name: `測試牌組 ${id}`,
  entries: OFFICIAL_RED_STARTER_DECK,
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
})

class MockSocket implements SocketLike {
  received: ServerMessage[] = []

  send(data: string): void {
    this.received.push(JSON.parse(data) as ServerMessage)
  }

  last(): ServerMessage | undefined {
    return this.received[this.received.length - 1]
  }
}

const submitOpeningAction = (
  manager: ConnectionManager,
  socket: MockSocket,
  action: Record<string, unknown>,
) =>
  manager.handleMessage(
    socket,
    JSON.stringify({ type: 'submit-opening-action', action }),
  )

const completeOpening = (
  manager: ConnectionManager,
  hostSocket: MockSocket,
  guestSocket: MockSocket,
) => {
  submitOpeningAction(manager, hostSocket, { kind: 'rps', choice: 'rock' })
  submitOpeningAction(manager, guestSocket, {
    kind: 'rps',
    choice: 'scissors',
  })
  submitOpeningAction(manager, hostSocket, {
    kind: 'choose-order',
    goFirst: true,
  })

  for (let step = 0; step < 100; step += 1) {
    if (hostSocket.last()?.type === 'match-start') return
    const update = hostSocket.last()
    if (update?.type !== 'opening-update') {
      throw new Error('missing opening update')
    }
    const actorSocket =
      update.opening.actorId === 'player-two' ? guestSocket : hostSocket
    switch (update.opening.stage) {
      case 'mulligan':
        submitOpeningAction(manager, actorSocket, {
          kind: 'mulligan',
          replaceAll: false,
        })
        break
      case 'forced-mulligan':
        submitOpeningAction(manager, actorSocket, { kind: 'force-mulligan' })
        break
      case 'compensation':
        submitOpeningAction(manager, actorSocket, {
          kind: 'mulligan-compensation',
          draw: false,
        })
        break
      case 'starting-cookie':
        for (const [playerId, socket] of [
          ['player-one', hostSocket],
          ['player-two', guestSocket],
        ] as const) {
          const current = socket.last()
          if (
            current?.type !== 'opening-update' ||
            current.opening.players[playerId].submitted
          ) {
            continue
          }
          const cookie = current.state?.players[playerId].hand.find(
            (card) => card.type === 'cookie',
          )
          if (!cookie) throw new Error('missing opening cookie')
          submitOpeningAction(manager, socket, {
            kind: 'starting-cookie',
            instanceId: cookie.instanceId,
          })
        }
        break
      default:
        throw new Error(`unexpected opening stage: ${update.opening.stage}`)
    }
  }
  throw new Error('opening did not finish')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Online reconnect grace period & lifecycle hardening', () => {
  it('allows reconnecting during opening phase and replays opening-update', () => {
    vi.useFakeTimers()
    let clock = 1_700_000_000_000
    const store = new RoomStore({ now: () => clock })
    const manager = new ConnectionManager(store, {
      now: () => clock,
      reconnectGraceMs: DEFAULT_RECONNECT_GRACE_MS,
    })

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created' || !created.reconnectToken) {
      throw new Error('missing room-created with reconnectToken')
    }

    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )

    // Host drops unexpectedly during RPS
    manager.handleDisconnect(hostSocket)
    expect(guestSocket.last()).toEqual({
      type: 'opponent-reconnecting',
      graceEndsAt: new Date(clock + DEFAULT_RECONNECT_GRACE_MS).toISOString(),
    })
    expect(store.getRoom(created.code)).toBeDefined()

    // Host reconnects before grace period expires
    vi.advanceTimersByTime(10_000)
    clock += 10_000
    const reconnectedHost = new MockSocket()
    manager.handleMessage(
      reconnectedHost,
      JSON.stringify({
        type: 'reconnect-room',
        code: created.code,
        reconnectToken: created.reconnectToken,
      }),
    )

    expect(reconnectedHost.received[0]).toEqual({
      type: 'session-issued',
      code: created.code,
      viewerId: 'player-one',
      reconnectToken: created.reconnectToken,
    })
    expect(reconnectedHost.last()).toMatchObject({
      type: 'opening-update',
      viewerId: 'player-one',
    })
    expect(guestSocket.last()).toEqual({ type: 'opponent-reconnected' })

    // Advancing past original grace deadline does NOT kill the room
    vi.advanceTimersByTime(DEFAULT_RECONNECT_GRACE_MS)
    expect(store.getRoom(created.code)).toBeDefined()
    expect(guestSocket.last()).toEqual({ type: 'opponent-reconnected' })
  })

  it('replays authoritative masked state and active public intent on in-progress reconnect', () => {
    vi.useFakeTimers()
    const clock = 1_700_000_000_000
    const store = new RoomStore({ now: () => clock })
    const manager = new ConnectionManager(store, { now: () => clock })

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created') throw new Error('missing room-created')

    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )
    const guestSession = guestSocket.received.find(
      (msg) => msg.type === 'session-issued',
    )
    if (guestSession?.type !== 'session-issued') {
      throw new Error('missing session-issued for guest')
    }

    completeOpening(manager, hostSocket, guestSocket)

    // Host sets a public intent while guest disconnects
    manager.handleMessage(
      hostSocket,
      JSON.stringify({
        type: 'set-public-intent',
        intent: {
          type: 'selecting-payment',
          requiredCount: 2,
          selectedCount: 1,
        },
      }),
    )

    manager.handleDisconnect(guestSocket)
    expect(hostSocket.last()).toMatchObject({ type: 'opponent-reconnecting' })

    const reconnectedGuest = new MockSocket()
    manager.handleMessage(
      reconnectedGuest,
      JSON.stringify({
        type: 'reconnect-room',
        code: created.code,
        reconnectToken: guestSession.reconnectToken,
      }),
    )

    expect(
      reconnectedGuest.received.some(
        (msg) => msg.type === 'match-start' && msg.viewerId === 'player-two',
      ),
    ).toBe(true)
    expect(
      reconnectedGuest.received.some(
        (msg) =>
          msg.type === 'public-intent-update' &&
          msg.playerId === 'player-one' &&
          msg.intent?.type === 'selecting-payment',
      ),
    ).toBe(true)
    expect(hostSocket.last()).toEqual({ type: 'opponent-reconnected' })
  })

  it('rejects invalid reconnect tokens without disturbing the active room', () => {
    vi.useFakeTimers()
    const store = new RoomStore()
    const manager = new ConnectionManager(store)

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created') throw new Error('missing room-created')

    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )

    const attackerSocket = new MockSocket()
    manager.handleMessage(
      attackerSocket,
      JSON.stringify({
        type: 'reconnect-room',
        code: created.code,
        reconnectToken: 'invalid-token-value-1234567890',
      }),
    )

    expect(attackerSocket.last()).toEqual({
      type: 'room-join-error',
      reason: '重連驗證失敗。',
    })
    expect(store.getRoom(created.code)).toBeDefined()
    expect(manager.activeConnectionCount).toBe(2)
  })

  it('ends match and cleans both connections when grace period expires', () => {
    vi.useFakeTimers()
    const store = new RoomStore()
    const manager = new ConnectionManager(store, { reconnectGraceMs: 45_000 })

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created') throw new Error('missing room-created')
    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )

    manager.handleDisconnect(hostSocket)
    expect(manager.activeConnectionCount).toBe(1)

    vi.advanceTimersByTime(45_000)

    expect(guestSocket.last()).toEqual({
      type: 'match-ended',
      reason: 'opponent-disconnected',
    })
    expect(store.getRoom(created.code)).toBeUndefined()
    expect(manager.activeConnectionCount).toBe(0)
  })

  it('immediately terminates room and cleans both connections on intentional leave-room', () => {
    vi.useFakeTimers()
    const store = new RoomStore()
    const manager = new ConnectionManager(store, { reconnectGraceMs: 45_000 })

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created') throw new Error('missing room-created')
    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )

    manager.handleMessage(hostSocket, JSON.stringify({ type: 'leave-room' }))

    expect(guestSocket.last()).toEqual({
      type: 'match-ended',
      reason: 'opponent-disconnected',
    })
    expect(store.getRoom(created.code)).toBeUndefined()
    expect(manager.activeConnectionCount).toBe(0)
  })

  it('sends room-expired and cleans all connections and timers on pruneIdleRooms', () => {
    vi.useFakeTimers()
    let clock = 10_000
    const store = new RoomStore({
      activeRoomIdleTtlMs: 30_000,
      now: () => clock,
    })
    const manager = new ConnectionManager(store, { now: () => clock })

    const hostSocket = new MockSocket()
    const guestSocket = new MockSocket()
    manager.handleMessage(
      hostSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const created = hostSocket.last()
    if (created?.type !== 'room-created') throw new Error('missing room-created')
    manager.handleMessage(
      guestSocket,
      JSON.stringify({
        type: 'join-room',
        code: created.code,
        deck: createTestDeck('two'),
      }),
    )

    clock += 30_000
    expect(manager.pruneIdleRooms()).toBe(1)
    expect(hostSocket.last()).toEqual({
      type: 'match-ended',
      reason: 'room-expired',
    })
    expect(guestSocket.last()).toEqual({
      type: 'match-ended',
      reason: 'room-expired',
    })
    expect(manager.activeConnectionCount).toBe(0)
  })

  it('uses injected RoomStore clock for setPublicIntent timestamps', () => {
    const fixedNow = 1_750_000_000_000
    const store = new RoomStore({ now: () => fixedNow })
    const room = store.createRoom(createTestDeck('one'), () => {})
    store.joinRoom(room.code, createTestDeck('two'), () => {})

    const intent = store.setPublicIntent(room, 'player-one', {
      type: 'selecting-payment',
      requiredCount: 1,
      selectedCount: 0,
    })

    expect(intent.updatedAt).toBe(new Date(fixedNow).toISOString())
    expect(intent.expiresAt).toBe(
      new Date(fixedNow + PUBLIC_INTENT_DEADLINE_MS).toISOString(),
    )
  })
})
