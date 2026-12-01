import { describe, expect, it } from 'vitest'
import { OFFICIAL_RED_STARTER_DECK, type CustomDeck } from '../../src/game'
import type { ServerMessage } from '../../src/net/onlineProtocol'
import { ConnectionManager, type SocketLike } from './connection'
import { RoomCapacityError, RoomStore } from './rooms'

const createTestDeck = (id: string): CustomDeck => ({
  id,
  name: `測試牌組 ${id}`,
  entries: OFFICIAL_RED_STARTER_DECK,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
})

class MockSocket implements SocketLike {
  received: ServerMessage[] = []
  throwOnSend = false

  send(data: string): void {
    if (this.throwOnSend) {
      throw new Error('EPIPE: socket closed')
    }
    this.received.push(JSON.parse(data) as ServerMessage)
  }

  last(): ServerMessage | undefined {
    return this.received[this.received.length - 1]
  }
}

describe('Server hardening (TTL, capacity, leak prevention, rate limit)', () => {
  it('enforces maxRooms capacity and reclaims expired waiting rooms automatically', () => {
    let clock = 1_000
    const store = new RoomStore({
      maxRooms: 2,
      waitingRoomTtlMs: 10_000,
      now: () => clock,
    })
    const noop = () => {}

    const r1 = store.createRoom(createTestDeck('1'), noop)
    const r2 = store.createRoom(createTestDeck('2'), noop)
    expect(store.roomCount).toBe(2)

    expect(() => store.createRoom(createTestDeck('3'), noop)).toThrow(
      RoomCapacityError,
    )

    // Advance past waiting TTL: expired waiting rooms are pruned on next createRoom
    clock += 10_000
    const r3 = store.createRoom(createTestDeck('3'), noop)
    expect(store.getRoom(r1.code)).toBeUndefined()
    expect(store.getRoom(r2.code)).toBeUndefined()
    expect(store.getRoom(r3.code)).toBeDefined()
    expect(store.roomCount).toBe(1)
  })

  it('distinguishes waiting TTL from active room idle TTL and touches activity', () => {
    let clock = 1_000
    const store = new RoomStore({
      waitingRoomTtlMs: 5_000,
      activeRoomIdleTtlMs: 30_000,
      now: () => clock,
    })
    const noop = () => {}

    const waitingRoom = store.createRoom(createTestDeck('w'), noop)
    const activeRoom = store.createRoom(createTestDeck('a1'), noop)
    store.joinRoom(activeRoom.code, createTestDeck('a2'), noop)

    clock += 6_000
    const pruned1 = store.pruneExpiredRooms()
    expect(pruned1.map((r) => r.code)).toEqual([waitingRoom.code])
    expect(store.getRoom(activeRoom.code)).toBeDefined()

    // Touch activity via RPS action extends active room lifetime
    clock += 20_000
    store.submitOpeningAction(activeRoom, 'player-one', {
      kind: 'rps',
      choice: 'rock',
    })

    clock += 15_000
    expect(store.pruneExpiredRooms()).toEqual([])

    clock += 15_000
    const pruned2 = store.pruneExpiredRooms()
    expect(pruned2.map((r) => r.code)).toEqual([activeRoom.code])
    expect(store.roomCount).toBe(0)
  })

  it('prevents room leaks when the same socket sends create-room repeatedly', () => {
    const store = new RoomStore()
    const manager = new ConnectionManager(store)
    const socket = new MockSocket()

    manager.handleMessage(
      socket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('one') }),
    )
    const firstCreated = socket.last()
    expect(firstCreated?.type).toBe('room-created')
    const firstCode =
      firstCreated?.type === 'room-created' ? firstCreated.code : ''
    expect(store.roomCount).toBe(1)

    // Sending create-room again on the same socket must release the first room
    manager.handleMessage(
      socket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('two') }),
    )
    const secondCreated = socket.last()
    expect(secondCreated?.type).toBe('room-created')
    const secondCode =
      secondCreated?.type === 'room-created' ? secondCreated.code : ''

    expect(secondCode).not.toBe(firstCode)
    expect(store.getRoom(firstCode)).toBeUndefined()
    expect(store.getRoom(secondCode)).toBeDefined()
    expect(store.roomCount).toBe(1)
  })

  it('rate-limits excessive messages per socket and recovers after window', () => {
    let clock = 10_000
    const store = new RoomStore({ now: () => clock })
    const manager = new ConnectionManager(store, {
      maxMessagesPerWindow: 3,
      rateLimitWindowMs: 5_000,
      now: () => clock,
    })
    const socket = new MockSocket()

    // First 3 messages are allowed (even if invalid JSON)
    manager.handleMessage(socket, 'not-json')
    manager.handleMessage(socket, 'not-json')
    manager.handleMessage(socket, 'not-json')
    expect(socket.last()).toEqual({
      type: 'room-join-error',
      reason: '用戶端訊息格式無效。',
    })

    // 4th message in same window hits rate limit
    manager.handleMessage(
      socket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('blocked') }),
    )
    expect(socket.last()).toEqual({
      type: 'room-join-error',
      reason: '操作過於頻繁，請稍後再試。',
    })
    expect(store.roomCount).toBe(0)

    // After window elapses, socket is allowed again
    clock += 5_000
    manager.handleMessage(
      socket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('ok') }),
    )
    expect(socket.last()?.type).toBe('room-created')
    expect(store.roomCount).toBe(1)
  })

  it('notifies connected peers and cleans connections on pruneIdleRooms, tolerating broken sockets', () => {
    let clock = 1_000
    const store = new RoomStore({
      waitingRoomTtlMs: 5_000,
      now: () => clock,
    })
    const manager = new ConnectionManager(store, { now: () => clock })
    const healthySocket = new MockSocket()
    const brokenSocket = new MockSocket()

    manager.handleMessage(
      healthySocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('h') }),
    )
    manager.handleMessage(
      brokenSocket,
      JSON.stringify({ type: 'create-room', deck: createTestDeck('b') }),
    )
    brokenSocket.throwOnSend = true

    clock += 5_000
    expect(() => manager.pruneIdleRooms()).not.toThrow()
    expect(store.roomCount).toBe(0)
    expect(healthySocket.last()).toEqual({
      type: 'match-ended',
      reason: 'opponent-disconnected',
    })
  })
})
