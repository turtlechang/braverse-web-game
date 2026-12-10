import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { CustomDeck, GameCommand, PlayerId } from '../../src/game'
import {
  isClientMessage,
  type PublicIntentDraft,
  type AttackSelectionPreview,
  type ClientMessage,
  type ServerMessage,
} from '../../src/net/onlineProtocol'
import {
  RoomStore,
  maskedStateFor,
  openingSnapshotFor,
  publicIntentFor,
  publicIntentSequenceFor,
  stateVersionFor,
  type Room,
} from './rooms'

export interface SocketLike {
  send(data: string): void
}

interface ConnectionInfo {
  code: string
  playerId: PlayerId
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : '發生未知錯誤。'

const INVALID_CLIENT_MESSAGE_REASON = '用戶端訊息格式無效。'
const RATE_LIMIT_EXCEEDED_REASON = '操作過於頻繁，請稍後再試。'

const DEFAULT_MAX_MESSAGES_PER_WINDOW = 120
const DEFAULT_RATE_LIMIT_WINDOW_MS = 10_000
export const DEFAULT_RECONNECT_GRACE_MS = 45_000

const createReconnectToken = (): string =>
  randomBytes(24).toString('base64url')

const tokensMatch = (expected: string, provided: string): boolean => {
  const expectedBuf = Buffer.from(expected)
  const providedBuf = Buffer.from(provided)
  return (
    expectedBuf.length === providedBuf.length &&
    timingSafeEqual(expectedBuf, providedBuf)
  )
}

export interface ConnectionManagerOptions {
  maxMessagesPerWindow?: number
  rateLimitWindowMs?: number
  reconnectGraceMs?: number
  now?: () => number
  generateReconnectToken?: () => string
}

interface SlotConnectionState {
  socket: SocketLike | null
  reconnectToken: string
  disconnectTimer: ReturnType<typeof setTimeout> | null
}

interface RateLimitState {
  windowStart: number
  count: number
}

const opponentOf = (playerId: PlayerId): PlayerId =>
  playerId === 'player-one' ? 'player-two' : 'player-one'

/**
 * 處理 ws 訊息的核心邏輯,不依賴真實網路連線,方便單元測試直接呼叫 mock socket。
 * server/src/index.ts 只負責把真實的 WebSocket 接上這裡。
 */
export class ConnectionManager {
  private connections = new Map<SocketLike, ConnectionInfo>()
  private roomSlots = new Map<string, Partial<Record<PlayerId, SlotConnectionState>>>()
  private rateLimits = new WeakMap<SocketLike, RateLimitState>()
  private readonly maxMessagesPerWindow: number
  private readonly rateLimitWindowMs: number
  private readonly reconnectGraceMs: number
  private readonly now: () => number
  private readonly generateReconnectToken: () => string

  constructor(
    private readonly store: RoomStore,
    options: ConnectionManagerOptions = {},
  ) {
    this.maxMessagesPerWindow =
      options.maxMessagesPerWindow ?? DEFAULT_MAX_MESSAGES_PER_WINDOW
    this.rateLimitWindowMs =
      options.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS
    this.reconnectGraceMs =
      options.reconnectGraceMs ?? DEFAULT_RECONNECT_GRACE_MS
    this.now = options.now ?? (() => Date.now())
    this.generateReconnectToken =
      options.generateReconnectToken ?? createReconnectToken
  }

  get activeConnectionCount(): number {
    return this.connections.size
  }

  private destroyRoom(code: string): void {
    const slots = this.roomSlots.get(code)
    if (slots) {
      for (const slot of Object.values(slots)) {
        if (!slot) continue
        if (slot.disconnectTimer !== null) {
          clearTimeout(slot.disconnectTimer)
          slot.disconnectTimer = null
        }
        if (slot.socket) {
          this.connections.delete(slot.socket)
        }
      }
      this.roomSlots.delete(code)
    }
    for (const [socket, info] of this.connections.entries()) {
      if (info.code === code) {
        this.connections.delete(socket)
      }
    }
    this.store.deleteRoom(code)
  }

  private send(socket: SocketLike, message: ServerMessage): void {
    try {
      socket.send(JSON.stringify(message))
    } catch {
      // Ignore send errors on half-closed or already-closed sockets.
    }
  }

  private sendToSlot(room: Room, playerId: PlayerId, message: ServerMessage): void {
    const slot = playerId === 'player-one' ? room.playerOne : room.playerTwo
    if (!slot) return
    try {
      slot.send(JSON.stringify(message))
    } catch {
      // Ignore send errors on half-closed or already-closed sockets.
    }
  }

  private isRateLimited(socket: SocketLike): boolean {
    const current = this.now()
    const state = this.rateLimits.get(socket)
    if (!state || current - state.windowStart >= this.rateLimitWindowMs) {
      this.rateLimits.set(socket, { windowStart: current, count: 1 })
      return false
    }
    state.count += 1
    return state.count > this.maxMessagesPerWindow
  }

  pruneIdleRooms(): number {
    const pruned = this.store.pruneExpiredRooms()
    if (pruned.length === 0) return 0

    for (const room of pruned) {
      this.sendToSlot(room, 'player-one', {
        type: 'match-ended',
        reason: 'room-expired',
      })
      if (room.playerTwo) {
        this.sendToSlot(room, 'player-two', {
          type: 'match-ended',
          reason: 'room-expired',
        })
      }
      this.destroyRoom(room.code)
    }
    return pruned.length
  }

  private sendOpeningUpdate(room: Room): void {
    for (const playerId of ['player-one', 'player-two'] as const) {
      const opening = openingSnapshotFor(room, playerId)
      if (!opening) continue
      this.sendToSlot(room, playerId, {
        type: 'opening-update',
        viewerId: playerId,
        opening,
        state: maskedStateFor(room, playerId),
      })
    }
  }

  private sendMatchStart(room: Room): void {
    if (!room.state) return
    for (const playerId of ['player-one', 'player-two'] as const) {
      this.sendToSlot(room, playerId, {
        type: 'match-start',
        seed: null,
        viewerId: playerId,
        state: maskedStateFor(room, playerId)!,
      })
    }
  }

  private rejectInvalidMessage(socket: SocketLike): void {
    if (this.connections.has(socket)) {
      this.send(socket, {
        type: 'command-rejected',
        reason: INVALID_CLIENT_MESSAGE_REASON,
      })
      return
    }

    this.send(socket, {
      type: 'room-join-error',
      reason: INVALID_CLIENT_MESSAGE_REASON,
    })
  }

  handleMessage(socket: SocketLike, raw: string): void {
    if (this.isRateLimited(socket)) {
      if (this.connections.has(socket)) {
        this.send(socket, {
          type: 'command-rejected',
          reason: RATE_LIMIT_EXCEEDED_REASON,
        })
      } else {
        this.send(socket, {
          type: 'room-join-error',
          reason: RATE_LIMIT_EXCEEDED_REASON,
        })
      }
      return
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      this.rejectInvalidMessage(socket)
      return
    }

    if (!isClientMessage(parsed)) {
      this.rejectInvalidMessage(socket)
      return
    }

    const message: ClientMessage = parsed

    switch (message.type) {
      case 'create-room':
        this.handleCreateRoom(
          socket,
          message.deck,
          message.playerName ?? 'Player One',
        )
        return
      case 'join-room':
        this.handleJoinRoom(
          socket,
          message.code,
          message.deck,
          message.playerName ?? 'Player Two',
        )
        return
      case 'reconnect-room':
        this.handleReconnectRoom(socket, message.code, message.reconnectToken)
        return
      case 'submit-opening-action':
        this.handleOpeningAction(socket, message.action)
        return
      case 'submit-command':
        this.handleSubmitCommand(socket, message.command)
        return
      case 'update-attack-selection':
        this.handleAttackSelection(socket, message.selection)
        return
      case 'set-public-intent':
        this.handleSetPublicIntent(socket, message.intent)
        return
      case 'clear-public-intent':
        this.handleClearPublicIntent(socket, message.intentId)
        return
      case 'leave-room':
        this.handleLeaveRoom(socket)
        return
    }
  }

  handleLeaveRoom(socket: SocketLike): void {
    const info = this.connections.get(socket)
    if (!info) return

    const room = this.store.getRoom(info.code)
    if (room) {
      this.sendToSlot(room, opponentOf(info.playerId), {
        type: 'match-ended',
        reason: 'opponent-disconnected',
      })
    }
    this.destroyRoom(info.code)
  }

  handleDisconnect(socket: SocketLike): void {
    const info = this.connections.get(socket)
    if (!info) return
    this.connections.delete(socket)

    const room = this.store.getRoom(info.code)
    if (!room) return

    const slots = this.roomSlots.get(info.code)
    const slotState = slots?.[info.playerId]
    if (slotState && slotState.socket !== socket) return

    if (room.status === 'waiting' || !slotState) {
      this.sendToSlot(room, opponentOf(info.playerId), {
        type: 'match-ended',
        reason: 'opponent-disconnected',
      })
      this.destroyRoom(info.code)
      return
    }

    slotState.socket = null
    if (slotState.disconnectTimer !== null) {
      clearTimeout(slotState.disconnectTimer)
    }

    const graceEndsAt = new Date(
      this.now() + this.reconnectGraceMs,
    ).toISOString()
    this.sendToSlot(room, opponentOf(info.playerId), {
      type: 'opponent-reconnecting',
      graceEndsAt,
    })

    slotState.disconnectTimer = setTimeout(() => {
      slotState.disconnectTimer = null
      const currentRoom = this.store.getRoom(info.code)
      if (!currentRoom) return
      this.sendToSlot(currentRoom, opponentOf(info.playerId), {
        type: 'match-ended',
        reason: 'opponent-disconnected',
      })
      this.destroyRoom(info.code)
    }, this.reconnectGraceMs)
  }

  private handleCreateRoom(
    socket: SocketLike,
    deck: CustomDeck,
    playerName: string,
  ): void {
    // 防止同條連線重複建房時覆蓋映射而洩漏舊房間
    if (this.connections.has(socket)) {
      this.handleLeaveRoom(socket)
    }
    try {
      const room = this.store.createRoom(
        deck,
        (data) => socket.send(data),
        playerName,
      )
      const reconnectToken = this.generateReconnectToken()
      this.roomSlots.set(room.code, {
        'player-one': {
          socket,
          reconnectToken,
          disconnectTimer: null,
        },
      })
      this.connections.set(socket, { code: room.code, playerId: 'player-one' })
      this.send(socket, {
        type: 'room-created',
        code: room.code,
        reconnectToken,
      })
    } catch (error) {
      this.send(socket, { type: 'room-join-error', reason: errorMessage(error) })
    }
  }

  private handleJoinRoom(
    socket: SocketLike,
    code: string,
    deck: CustomDeck,
    playerName: string,
  ): void {
    // 防止同條連線已加入其他房間時覆蓋映射而洩漏舊房間
    if (this.connections.has(socket)) {
      this.handleLeaveRoom(socket)
    }
    let room: Room
    try {
      room = this.store.joinRoom(
        code,
        deck,
        (data) => socket.send(data),
        undefined,
        playerName,
      )
    } catch (error) {
      this.send(socket, { type: 'room-join-error', reason: errorMessage(error) })
      return
    }

    const reconnectToken = this.generateReconnectToken()
    const slots = this.roomSlots.get(room.code) ?? {}
    slots['player-two'] = {
      socket,
      reconnectToken,
      disconnectTimer: null,
    }
    this.roomSlots.set(room.code, slots)
    this.connections.set(socket, { code: room.code, playerId: 'player-two' })

    this.send(socket, {
      type: 'session-issued',
      code: room.code,
      viewerId: 'player-two',
      reconnectToken,
    })
    this.sendOpeningUpdate(room)
  }

  private handleReconnectRoom(
    socket: SocketLike,
    code: string,
    reconnectToken: string,
  ): void {
    if (this.connections.has(socket)) {
      this.handleLeaveRoom(socket)
    }

    const room = this.store.getRoom(code)
    const slots = this.roomSlots.get(code)
    if (!room || !slots || room.status === 'ended') {
      this.send(socket, {
        type: 'room-join-error',
        reason: '房間已結束或不存在。',
      })
      return
    }

    const matchedPlayerId = (['player-one', 'player-two'] as const).find(
      (playerId) => {
        const slot = slots[playerId]
        return slot ? tokensMatch(slot.reconnectToken, reconnectToken) : false
      },
    )
    if (!matchedPlayerId) {
      this.send(socket, {
        type: 'room-join-error',
        reason: '重連驗證失敗。',
      })
      return
    }

    const slotState = slots[matchedPlayerId]!
    if (slotState.disconnectTimer !== null) {
      clearTimeout(slotState.disconnectTimer)
      slotState.disconnectTimer = null
    }
    if (slotState.socket && slotState.socket !== socket) {
      this.connections.delete(slotState.socket)
    }
    slotState.socket = socket

    const roomSlot =
      matchedPlayerId === 'player-one' ? room.playerOne : room.playerTwo
    if (roomSlot) {
      roomSlot.send = (data) => socket.send(data)
    }
    this.connections.set(socket, { code: room.code, playerId: matchedPlayerId })
    this.store.touchRoom(room)

    this.send(socket, {
      type: 'session-issued',
      code: room.code,
      viewerId: matchedPlayerId,
      reconnectToken: slotState.reconnectToken,
    })

    if (room.status === 'opening') {
      const opening = openingSnapshotFor(room, matchedPlayerId)
      if (opening) {
        this.send(socket, {
          type: 'opening-update',
          viewerId: matchedPlayerId,
          opening,
          state: maskedStateFor(room, matchedPlayerId),
        })
      }
    } else if (room.status === 'in-progress' && room.state) {
      this.send(socket, {
        type: 'match-start',
        seed: null,
        viewerId: matchedPlayerId,
        state: maskedStateFor(room, matchedPlayerId)!,
      })
      for (const actorId of ['player-one', 'player-two'] as const) {
        const intent = publicIntentFor(room, actorId)
        if (!intent) continue
        this.send(socket, {
          type: 'public-intent-update',
          playerId: actorId,
          sequence: publicIntentSequenceFor(room, actorId),
          stateVersion: stateVersionFor(room),
          intent,
        })
      }
    }

    this.sendToSlot(room, opponentOf(matchedPlayerId), {
      type: 'opponent-reconnected',
    })
  }

  private handleOpeningAction(
    socket: SocketLike,
    action: Extract<ClientMessage, { type: 'submit-opening-action' }>['action'],
  ): void {
    const info = this.connections.get(socket)
    if (!info) return
    const room = this.store.getRoom(info.code)
    if (!room) return

    try {
      this.store.submitOpeningAction(room, info.playerId, action)
    } catch (error) {
      this.send(socket, { type: 'command-rejected', reason: errorMessage(error) })
      return
    }

    if (room.status === 'in-progress') {
      this.sendMatchStart(room)
      return
    }
    this.sendOpeningUpdate(room)
  }

  private handleSubmitCommand(socket: SocketLike, command: GameCommand): void {
    const info = this.connections.get(socket)
    if (!info) return
    const room = this.store.getRoom(info.code)
    if (!room) return

    try {
      this.store.applyCommand(room, info.playerId, command)
    } catch (error) {
      this.send(socket, { type: 'command-rejected', reason: errorMessage(error) })
      return
    }

    const clearedPublicIntent = this.store.clearPublicIntent(
      room,
      info.playerId,
    )

    this.sendToSlot(room, 'player-one', {
      type: 'state-update',
      state: maskedStateFor(room, 'player-one')!,
      updatedBy: info.playerId,
    })
    this.sendToSlot(room, 'player-two', {
      type: 'state-update',
      state: maskedStateFor(room, 'player-two')!,
      updatedBy: info.playerId,
    })

    if (clearedPublicIntent) {
      this.broadcastPublicIntent(room, info.playerId)
    }

    const result = room.state?.result
    if (room.state?.status !== 'playing' && result) {
      this.sendToSlot(room, result.winnerId, { type: 'match-ended', reason: 'victory' })
      this.sendToSlot(room, result.loserId, { type: 'match-ended', reason: 'defeat' })
      this.destroyRoom(room.code)
    }
  }

  private broadcastPublicIntent(room: Room, playerId: PlayerId): void {
    const message: ServerMessage = {
      type: 'public-intent-update',
      playerId,
      sequence: publicIntentSequenceFor(room, playerId),
      stateVersion: stateVersionFor(room),
      intent: publicIntentFor(room, playerId),
    }

    this.sendToSlot(room, 'player-one', message)
    this.sendToSlot(room, 'player-two', message)
  }

  private handleSetPublicIntent(
    socket: SocketLike,
    draft: PublicIntentDraft,
  ): void {
    const info = this.connections.get(socket)
    if (!info) return
    const room = this.store.getRoom(info.code)
    if (!room || room.status !== 'in-progress' || !room.state) return

    const intent = this.store.setPublicIntent(room, info.playerId, draft)
    const message: ServerMessage = {
      type: 'public-intent-update',
      playerId: info.playerId,
      sequence: intent.sequence,
      stateVersion: intent.stateVersion,
      intent,
    }
    this.sendToSlot(room, 'player-one', message)
    this.sendToSlot(room, 'player-two', message)
  }

  private handleClearPublicIntent(
    socket: SocketLike,
    intentId?: string,
  ): void {
    const info = this.connections.get(socket)
    if (!info) return
    const room = this.store.getRoom(info.code)
    if (!room || room.status !== 'in-progress') return

    if (this.store.clearPublicIntent(room, info.playerId, intentId)) {
      this.broadcastPublicIntent(room, info.playerId)
    }
  }

  private handleAttackSelection(
    socket: SocketLike,
    selection: AttackSelectionPreview,
  ): void {
    const info = this.connections.get(socket)
    if (!info) return
    const room = this.store.getRoom(info.code)
    const state = room?.state
    if (!room || !state) return

    const player = state.players[info.playerId]
    const canPreviewAttack = state.activePlayerId === info.playerId
    const attackerInstanceId =
      canPreviewAttack &&
      selection.attackerInstanceId !== null &&
      player.battleArea.some(
        (cookie) => cookie.card.instanceId === selection.attackerInstanceId,
      )
        ? selection.attackerInstanceId
        : null
    const availableSupportIds = new Set(
      player.supportArea
        .filter((support) => !support.rested)
        .map((support) => support.card.instanceId),
    )
    const supportPaymentIds = attackerInstanceId
      ? [...new Set(selection.supportPaymentIds)].filter((id) =>
          availableSupportIds.has(id),
        )
      : []

    this.sendToSlot(room, opponentOf(info.playerId), {
      type: 'opponent-attack-selection',
      selection: { attackerInstanceId, supportPaymentIds },
    })
  }
}
