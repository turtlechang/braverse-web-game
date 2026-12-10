import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  CustomDeck,
  GameCommand,
  GameState,
  PlayerId,
} from '../game/core'
import type {
  AttackSelectionPreview,
  ClientMessage,
  OnlineOpeningAction,
  OnlineOpeningSnapshot,
  PublicIntent,
  PublicIntentDraft,
  ServerMessage,
} from '../net/onlineProtocol'
import { isPublicIntent } from '../net/onlineProtocol'

export type OnlineMatchStatus =
  | 'idle'
  | 'connecting'
  | 'reconnecting'
  | 'waiting-for-opponent'
  | 'opening'
  | 'in-progress'
  | 'ended'
  | 'error'

export type OnlineConnectionMode = 'syncing' | null

export interface OpponentReconnectingState {
  graceEndsAt: string
}

export const ONLINE_SOCKET_OPEN_TIMEOUT_MS = 90_000
export const ONLINE_SERVER_ACK_TIMEOUT_MS = 10_000
export const ONLINE_RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000] as const
export const ONLINE_RECONNECT_MAX_WINDOW_MS = 45_000
export const ONLINE_SYNC_TIMEOUT_MS = 10_000

const CONNECT_FAILED_MESSAGE = '無法連線至對戰伺服器，請稍後再試。'
const CONNECT_TIMEOUT_MESSAGE =
  '連線逾時，對戰伺服器可能正在啟動，請稍後再試。'
const SERVER_ACK_TIMEOUT_MESSAGE = '對戰伺服器未回應，請稍後再試。'
const CONNECTION_LOST_MESSAGE =
  '與對戰伺服器的連線已中斷，請重新進入線上對戰。'
const PROTOCOL_ERROR_MESSAGE =
  '對戰伺服器回傳了無法辨識的資料，請稍後再試。'
const PROTOCOL_ERROR_CLOSE_CODE = 4002

const EMPTY_ATTACK_SELECTION: AttackSelectionPreview = {
  attackerInstanceId: null,
  supportPaymentIds: [],
}

const EMPTY_PUBLIC_INTENTS: Partial<Record<PlayerId, PublicIntent>> = {}

type ConnectionPhase =
  | 'opening'
  | 'awaiting-server'
  | 'waiting-for-opponent'
  | 'in-progress'

interface ActiveConnection {
  socket: WebSocket
  phase: ConnectionPhase
  intentional: boolean
  terminal: boolean
  openTimer: ReturnType<typeof setTimeout> | null
  ackTimer: ReturnType<typeof setTimeout> | null
}

const getWsUrl = (): string => {
  const envUrl = import.meta.env.VITE_WS_URL as string | undefined
  if (envUrl) return envUrl
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${protocol}://${window.location.host}/ws`
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPlayerId = (value: unknown): value is PlayerId =>
  value === 'player-one' || value === 'player-two'

const isRpsChoice = (value: unknown): boolean =>
  value === 'rock' || value === 'paper' || value === 'scissors'

const isPlayerStateEnvelope = (
  value: unknown,
  expectedId: PlayerId,
): boolean =>
  isRecord(value) &&
  value.id === expectedId &&
  typeof value.name === 'string' &&
  Array.isArray(value.deck) &&
  Array.isArray(value.hand) &&
  Array.isArray(value.battleArea) &&
  Array.isArray(value.supportArea) &&
  Array.isArray(value.breakArea) &&
  Array.isArray(value.discardPile) &&
  (value.stage === null || isRecord(value.stage)) &&
  typeof value.hasMulliganed === 'boolean' &&
  typeof value.startingCookieSelected === 'boolean'

const isGameStateEnvelope = (value: unknown): value is GameState => {
  if (!isRecord(value) || !isRecord(value.players)) return false

  return (
    isPlayerStateEnvelope(value.players['player-one'], 'player-one') &&
    isPlayerStateEnvelope(value.players['player-two'], 'player-two') &&
    isPlayerId(value.firstPlayerId) &&
    isPlayerId(value.activePlayerId) &&
    typeof value.turnNumber === 'number' &&
    Number.isInteger(value.turnNumber) &&
    typeof value.supportPlacedThisTurn === 'boolean' &&
    Array.isArray(value.skillUsesThisTurn) &&
    typeof value.nextBattleEntrySequence === 'number' &&
    Number.isInteger(value.nextBattleEntrySequence) &&
    Array.isArray(value.attackModifiers) &&
    Array.isArray(value.damageReceivedModifiers) &&
    isRecord(value.departedCookieCounts) &&
    (value.pendingReplacement === null || isRecord(value.pendingReplacement)) &&
    (value.pendingRefresh === null || isRecord(value.pendingRefresh)) &&
    (value.phase === 'active' ||
      value.phase === 'draw' ||
      value.phase === 'support' ||
      value.phase === 'main' ||
      value.phase === 'end') &&
    (value.status === 'setup' ||
      value.status === 'playing' ||
      value.status === 'finished') &&
    (value.result === null || isRecord(value.result))
  )
}

const isOnlineOpeningSnapshotEnvelope = (
  value: unknown,
): value is OnlineOpeningSnapshot => {
  if (!isRecord(value) || !isRecord(value.players)) return false
  const validStage =
    value.stage === 'rps' ||
    value.stage === 'choose-order' ||
    value.stage === 'mulligan' ||
    value.stage === 'forced-mulligan' ||
    value.stage === 'compensation' ||
    value.stage === 'starting-cookie'
  const validProgress = (progress: unknown) =>
    isRecord(progress) &&
    typeof progress.name === 'string' &&
    typeof progress.submitted === 'boolean'

  return (
    validStage &&
    Number.isInteger(value.round) &&
    (value.actorId === null || isPlayerId(value.actorId)) &&
    (value.firstPlayerId === null || isPlayerId(value.firstPlayerId)) &&
    validProgress(value.players['player-one']) &&
    validProgress(value.players['player-two']) &&
    Array.isArray(value.revealedNoCookieHand) &&
    (value.rpsResult === null ||
      (isRecord(value.rpsResult) &&
        isRecord(value.rpsResult.choices) &&
        isRpsChoice(value.rpsResult.choices['player-one']) &&
        isRpsChoice(value.rpsResult.choices['player-two']) &&
        (value.rpsResult.winnerId === null ||
          isPlayerId(value.rpsResult.winnerId))))
  )
}

const parseServerMessage = (data: unknown): ServerMessage | null => {
  if (typeof data !== 'string') return null

  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return null
  }

  if (!isRecord(parsed) || typeof parsed.type !== 'string') return null

  switch (parsed.type) {
    case 'room-created':
      return typeof parsed.code === 'string' &&
        (parsed.reconnectToken === undefined ||
          typeof parsed.reconnectToken === 'string')
        ? (parsed as ServerMessage)
        : null
    case 'session-issued':
      return typeof parsed.code === 'string' &&
        isPlayerId(parsed.viewerId) &&
        typeof parsed.reconnectToken === 'string'
        ? (parsed as ServerMessage)
        : null
    case 'opponent-reconnecting':
      return typeof parsed.graceEndsAt === 'string'
        ? (parsed as ServerMessage)
        : null
    case 'opponent-reconnected':
      return parsed as ServerMessage
    case 'room-join-error':
    case 'command-rejected':
      return typeof parsed.reason === 'string' ? (parsed as ServerMessage) : null
    case 'match-start':
      return (parsed.seed === null || Number.isFinite(parsed.seed)) &&
        isPlayerId(parsed.viewerId) &&
        isGameStateEnvelope(parsed.state)
        ? (parsed as ServerMessage)
        : null
    case 'state-update':
      return isGameStateEnvelope(parsed.state) &&
        (parsed.updatedBy === undefined || isPlayerId(parsed.updatedBy))
        ? (parsed as ServerMessage)
        : null
    case 'opponent-attack-selection':
      return isRecord(parsed.selection) &&
        (parsed.selection.attackerInstanceId === null ||
          typeof parsed.selection.attackerInstanceId === 'string') &&
        Array.isArray(parsed.selection.supportPaymentIds) &&
        parsed.selection.supportPaymentIds.every(
          (id) => typeof id === 'string',
        )
        ? (parsed as ServerMessage)
        : null
    case 'public-intent-update':
      return isPlayerId(parsed.playerId) &&
        typeof parsed.sequence === 'number' &&
        Number.isInteger(parsed.sequence) &&
        parsed.sequence >= 0 &&
        typeof parsed.stateVersion === 'number' &&
        Number.isInteger(parsed.stateVersion) &&
        parsed.stateVersion >= 0 &&
        (parsed.intent === null ||
          (isPublicIntent(parsed.intent) &&
            parsed.intent.actorId === parsed.playerId &&
            parsed.intent.sequence === parsed.sequence))
        ? (parsed as ServerMessage)
        : null
    case 'opening-update':
      return isPlayerId(parsed.viewerId) &&
        isOnlineOpeningSnapshotEnvelope(parsed.opening) &&
        (parsed.state === null || isGameStateEnvelope(parsed.state))
        ? (parsed as ServerMessage)
        : null
    case 'match-ended':
      return parsed.reason === 'victory' ||
        parsed.reason === 'defeat' ||
        parsed.reason === 'opponent-disconnected' ||
        parsed.reason === 'room-expired'
        ? (parsed as ServerMessage)
        : null
    default:
      return null
  }
}

const clearConnectionTimers = (connection: ActiveConnection): void => {
  if (connection.openTimer !== null) {
    clearTimeout(connection.openTimer)
    connection.openTimer = null
  }
  if (connection.ackTimer !== null) {
    clearTimeout(connection.ackTimer)
    connection.ackTimer = null
  }
}

const safelyCloseSocket = (socket: WebSocket, code?: number): void => {
  if (
    socket.readyState !== WebSocket.CONNECTING &&
    socket.readyState !== WebSocket.OPEN
  ) {
    return
  }

  try {
    socket.close(code)
  } catch {
    // The socket may transition between the readyState check and close().
  }
}

const getUnexpectedDisconnectMessage = (
  phase: ConnectionPhase,
): string =>
  phase === 'opening' || phase === 'awaiting-server'
    ? CONNECT_FAILED_MESSAGE
    : CONNECTION_LOST_MESSAGE

export function useOnlineMatch() {
  const [status, setStatus] = useState<OnlineMatchStatus>('idle')
  const [roomCode, setRoomCode] = useState<string | null>(null)
  const [viewerPlayerId, setViewerPlayerId] = useState<PlayerId | null>(null)
  const [seed, setSeed] = useState<number | null>(null)
  const [maskedGame, setMaskedGame] = useState<GameState | null>(null)
  const [openingSnapshot, setOpeningSnapshot] =
    useState<OnlineOpeningSnapshot | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [opponentAttackSelection, setOpponentAttackSelection] =
    useState<AttackSelectionPreview>(EMPTY_ATTACK_SELECTION)
  const [publicIntents, setPublicIntents] = useState<
    Partial<Record<PlayerId, PublicIntent>>
  >(EMPTY_PUBLIC_INTENTS)
  const [matchEndedReason, setMatchEndedReason] = useState<
    'victory' | 'defeat' | 'opponent-disconnected' | 'room-expired' | null
  >(null)
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null)
  const [connectionMode, setConnectionMode] = useState<OnlineConnectionMode>(null)
  const [opponentReconnecting, setOpponentReconnecting] =
    useState<OpponentReconnectingState | null>(null)

  const connectionRef = useRef<ActiveConnection | null>(null)
  const viewerPlayerIdRef = useRef<PlayerId | null>(null)
  const sessionRef = useRef<{ code: string; reconnectToken: string } | null>(null)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const reconnectAttemptRef = useRef(0)
  const reconnectStartedAtRef = useRef<number | null>(null)
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openSocketRef = useRef<
    | ((
        initialMessage: Extract<
          ClientMessage,
          { type: 'create-room' | 'join-room' | 'reconnect-room' }
        >,
        options: { isReconnect: boolean },
      ) => void)
    | null
  >(null)

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
  }, [])

  const clearSyncTimer = useCallback(() => {
    if (syncTimerRef.current !== null) {
      clearTimeout(syncTimerRef.current)
      syncTimerRef.current = null
    }
  }, [])

  const resetReconnectState = useCallback(() => {
    clearReconnectTimer()
    reconnectAttemptRef.current = 0
    reconnectStartedAtRef.current = null
  }, [clearReconnectTimer])

  const closeActiveConnection = useCallback(() => {
    clearReconnectTimer()
    clearSyncTimer()
    const connection = connectionRef.current
    if (!connection) return

    connectionRef.current = null
    connection.intentional = true
    clearConnectionTimers(connection)
    safelyCloseSocket(connection.socket)
  }, [clearReconnectTimer, clearSyncTimer])

  useEffect(() => closeActiveConnection, [closeActiveConnection])

  const openSocketConnection = useCallback(
    (
      initialMessage: Extract<
        ClientMessage,
        { type: 'create-room' | 'join-room' | 'reconnect-room' }
      >,
      options: { isReconnect: boolean },
    ) => {
      const existing = connectionRef.current
      if (existing) {
        connectionRef.current = null
        existing.intentional = true
        clearConnectionTimers(existing)
        safelyCloseSocket(existing.socket)
      }
      clearReconnectTimer()
      clearSyncTimer()

      if (!options.isReconnect) {
        resetReconnectState()
        sessionRef.current = null
        setStatus('connecting')
        setRoomCode(
          initialMessage.type === 'join-room' ? initialMessage.code : null,
        )
        setViewerPlayerId(null)
        setSeed(null)
        setMaskedGame(null)
        setOpeningSnapshot(null)
        setErrorMessage(null)
        setConnectionNotice('正在連線')
        setConnectionMode(null)
        setOpponentReconnecting(null)
        viewerPlayerIdRef.current = null
        setOpponentAttackSelection(EMPTY_ATTACK_SELECTION)
        setPublicIntents(EMPTY_PUBLIC_INTENTS)
        setMatchEndedReason(null)
      } else {
        setStatus('reconnecting')
        setConnectionMode(null)
        setConnectionNotice('連線中斷，正在嘗試自動重連…')
      }

      const scheduleReconnectOrFail = (fallbackMessage: string): void => {
        const session = sessionRef.current
        if (!session) {
          setStatus('error')
          setErrorMessage(fallbackMessage)
          setConnectionMode(null)
          setConnectionNotice('連線已中斷，請重新加入房間')
          return
        }

        const now = Date.now()
        if (reconnectStartedAtRef.current === null) {
          reconnectStartedAtRef.current = now
        }
        const elapsed = now - reconnectStartedAtRef.current
        const attempt = reconnectAttemptRef.current
        const delayMs =
          ONLINE_RECONNECT_DELAYS_MS[
            Math.min(attempt, ONLINE_RECONNECT_DELAYS_MS.length - 1)
          ]

        if (elapsed + delayMs > ONLINE_RECONNECT_MAX_WINDOW_MS) {
          resetReconnectState()
          sessionRef.current = null
          setStatus('error')
          setErrorMessage(CONNECTION_LOST_MESSAGE)
          setConnectionMode(null)
          setConnectionNotice('自動重連逾時，請重新加入房間')
          return
        }

        reconnectAttemptRef.current = attempt + 1
        setStatus('reconnecting')
        setConnectionMode(null)
        setConnectionNotice(
          `連線中斷，將於 ${Math.ceil(delayMs / 1_000)} 秒後嘗試第 ${attempt + 1} 次重連…`,
        )

        reconnectTimerRef.current = setTimeout(() => {
          reconnectTimerRef.current = null
          const activeSession = sessionRef.current
          if (!activeSession) return
          openSocketRef.current?.(
            {
              type: 'reconnect-room',
              code: activeSession.code,
              reconnectToken: activeSession.reconnectToken,
            },
            { isReconnect: true },
          )
        }, delayMs)
      }

      let socket: WebSocket
      try {
        socket = new WebSocket(getWsUrl())
      } catch {
        if (options.isReconnect) {
          scheduleReconnectOrFail(CONNECT_FAILED_MESSAGE)
          return
        }
        setStatus('error')
        setErrorMessage(CONNECT_FAILED_MESSAGE)
        setConnectionNotice('連線失敗，請確認伺服器狀態')
        return
      }

      const connection: ActiveConnection = {
        socket,
        phase: options.isReconnect ? 'in-progress' : 'opening',
        intentional: false,
        terminal: false,
        openTimer: null,
        ackTimer: null,
      }
      connectionRef.current = connection

      const finishConnection = (): void => {
        if (connectionRef.current === connection) {
          connectionRef.current = null
        }
        connection.terminal = true
        clearConnectionTimers(connection)
        clearSyncTimer()
        resetReconnectState()
        safelyCloseSocket(connection.socket)
      }

      const failConnection = (message: string, closeCode?: number): void => {
        if (
          connectionRef.current !== connection ||
          connection.intentional ||
          connection.terminal
        ) {
          return
        }

        connectionRef.current = null
        connection.terminal = true
        clearConnectionTimers(connection)
        clearSyncTimer()
        safelyCloseSocket(connection.socket, closeCode)

        const canReconnect =
          closeCode !== PROTOCOL_ERROR_CLOSE_CODE &&
          (options.isReconnect || connection.phase === 'in-progress') &&
          sessionRef.current !== null

        if (canReconnect) {
          scheduleReconnectOrFail(message)
          return
        }

        resetReconnectState()
        sessionRef.current = null
        setStatus('error')
        setErrorMessage(message)
        setConnectionMode(null)
        setConnectionNotice('連線已中斷，請重新加入房間')
      }

      connection.openTimer = setTimeout(() => {
        failConnection(CONNECT_TIMEOUT_MESSAGE)
      }, ONLINE_SOCKET_OPEN_TIMEOUT_MS)

      socket.addEventListener('open', () => {
        if (connectionRef.current !== connection || connection.terminal) return

        if (connection.openTimer !== null) {
          clearTimeout(connection.openTimer)
          connection.openTimer = null
        }
        if (!options.isReconnect) {
          connection.phase = 'awaiting-server'
        }

        try {
          socket.send(JSON.stringify(initialMessage))
        } catch {
          failConnection(CONNECT_FAILED_MESSAGE)
          return
        }

        connection.ackTimer = setTimeout(() => {
          failConnection(SERVER_ACK_TIMEOUT_MESSAGE)
        }, ONLINE_SERVER_ACK_TIMEOUT_MS)
      })

      socket.addEventListener('message', (event) => {
        if (connectionRef.current !== connection || connection.terminal) return

        const message = parseServerMessage(event.data)
        if (!message) {
          failConnection(PROTOCOL_ERROR_MESSAGE, PROTOCOL_ERROR_CLOSE_CODE)
          return
        }

        switch (message.type) {
          case 'room-created':
            if (connection.ackTimer !== null) {
              clearTimeout(connection.ackTimer)
              connection.ackTimer = null
            }
            connection.phase = 'waiting-for-opponent'
            if (message.reconnectToken) {
              sessionRef.current = {
                code: message.code,
                reconnectToken: message.reconnectToken,
              }
            }
            setRoomCode(message.code)
            setStatus('waiting-for-opponent')
            setConnectionNotice('房間已建立，等待對手加入')
            break
          case 'session-issued':
            sessionRef.current = {
              code: message.code,
              reconnectToken: message.reconnectToken,
            }
            viewerPlayerIdRef.current = message.viewerId
            setRoomCode(message.code)
            setViewerPlayerId(message.viewerId)
            break
          case 'opponent-reconnecting':
            setOpponentReconnecting({ graceEndsAt: message.graceEndsAt })
            setConnectionNotice('對手暫時斷線，等待對手重新連線中…')
            break
          case 'opponent-reconnected':
            setOpponentReconnecting(null)
            setConnectionNotice('對手已重新連線')
            break
          case 'room-join-error':
            sessionRef.current = null
            finishConnection()
            setStatus('error')
            setErrorMessage(message.reason)
            break
          case 'match-start':
            if (connection.ackTimer !== null) {
              clearTimeout(connection.ackTimer)
              connection.ackTimer = null
            }
            resetReconnectState()
            connection.phase = 'in-progress'
            viewerPlayerIdRef.current = message.viewerId
            setViewerPlayerId(message.viewerId)
            setSeed(message.seed)
            setMaskedGame(message.state)
            setPublicIntents(EMPTY_PUBLIC_INTENTS)
            setOpeningSnapshot(null)
            setErrorMessage(null)
            setStatus('in-progress')
            setConnectionNotice(
              options.isReconnect ? '已重新連線並同步盤面' : '已連線，等待對戰同步',
            )
            break
          case 'opening-update':
            if (connection.ackTimer !== null) {
              clearTimeout(connection.ackTimer)
              connection.ackTimer = null
            }
            resetReconnectState()
            connection.phase = 'in-progress'
            viewerPlayerIdRef.current = message.viewerId
            setViewerPlayerId(message.viewerId)
            setOpeningSnapshot(message.opening)
            setMaskedGame(message.state)
            setPublicIntents(EMPTY_PUBLIC_INTENTS)
            setErrorMessage(null)
            setStatus('opening')
            setConnectionNotice(
              options.isReconnect ? '已重新連線並同步開局進度' : '開局資訊已同步',
            )
            break
          case 'state-update':
            clearSyncTimer()
            setMaskedGame(message.state)
            setOpponentAttackSelection(EMPTY_ATTACK_SELECTION)
            setErrorMessage(null)
            setConnectionMode(null)
            setConnectionNotice(
              message.updatedBy && message.updatedBy !== viewerPlayerIdRef.current
                ? '已收到對手操作'
                : '已同步你的操作',
            )
            break
          case 'opponent-attack-selection':
            setOpponentAttackSelection(message.selection)
            break
          case 'public-intent-update':
            setPublicIntents((current) => {
              const previous = current[message.playerId]
              if (
                previous &&
                (message.sequence < previous.sequence ||
                  (message.sequence === previous.sequence &&
                    message.stateVersion < previous.stateVersion))
              ) {
                return current
              }

              const next = { ...current }
              if (message.intent === null) {
                delete next[message.playerId]
              } else {
                next[message.playerId] = message.intent
              }
              return next
            })
            setConnectionNotice(
              message.playerId === viewerPlayerIdRef.current
                ? '操作提示已同步'
                : '已收到對手操作提示',
            )
            break
          case 'command-rejected':
            clearSyncTimer()
            setErrorMessage(message.reason)
            setConnectionMode(null)
            setConnectionNotice('伺服器拒絕操作')
            break
          case 'match-ended':
            sessionRef.current = null
            setOpponentReconnecting(null)
            finishConnection()
            setMatchEndedReason(message.reason)
            setStatus('ended')
            setConnectionMode(null)
            setConnectionNotice(
              message.reason === 'opponent-disconnected'
                ? '對手已離線'
                : message.reason === 'room-expired'
                  ? '房間因閒置已過期'
                  : '對戰已結束',
            )
            break
        }
      })

      socket.addEventListener('error', () => {
        if (connection.intentional || connection.terminal) return
        setConnectionMode(null)
        setConnectionNotice('連線發生錯誤')
        failConnection(getUnexpectedDisconnectMessage(connection.phase))
      })

      socket.addEventListener('close', () => {
        if (connection.intentional || connection.terminal) return
        setConnectionMode(null)
        setConnectionNotice('連線已中斷，請重新加入房間')
        failConnection(getUnexpectedDisconnectMessage(connection.phase))
      })
    },
    [clearReconnectTimer, clearSyncTimer, resetReconnectState],
  )

  useEffect(() => {
    openSocketRef.current = openSocketConnection
  }, [openSocketConnection])

  const connect = useCallback(
    (initialMessage: Extract<ClientMessage, { type: 'create-room' | 'join-room' }>) => {
      openSocketConnection(initialMessage, { isReconnect: false })
    },
    [openSocketConnection],
  )

  const send = useCallback((message: ClientMessage): boolean => {
    const connection = connectionRef.current
    if (!connection || connection.socket.readyState !== WebSocket.OPEN) {
      return false
    }

    try {
      connection.socket.send(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }, [])

  const createRoom = useCallback(
    (deck: CustomDeck, playerName = 'Player One') => {
      connect({ type: 'create-room', deck, playerName })
    },
    [connect],
  )

  const joinRoom = useCallback(
    (code: string, deck: CustomDeck, playerName = 'Player Two') => {
      connect({ type: 'join-room', code, deck, playerName })
    },
    [connect],
  )

  const sendCommand = useCallback(
    (command: GameCommand) => {
      clearSyncTimer()
      setConnectionMode('syncing')
      setConnectionNotice('同步中')
      if (!send({ type: 'submit-command', command })) {
        setConnectionMode(null)
        setConnectionNotice('尚未連線，操作未送出')
        return
      }
      syncTimerRef.current = setTimeout(() => {
        syncTimerRef.current = null
        setConnectionMode(null)
        setConnectionNotice('操作同步逾時，請確認網路狀態')
      }, ONLINE_SYNC_TIMEOUT_MS)
    },
    [clearSyncTimer, send],
  )

  const sendOpeningAction = useCallback(
    (action: OnlineOpeningAction) => {
      send({ type: 'submit-opening-action', action })
    },
    [send],
  )

  const sendAttackSelection = useCallback(
    (selection: AttackSelectionPreview) => {
      send({ type: 'update-attack-selection', selection })
    },
    [send],
  )

  const sendPublicIntent = useCallback(
    (intent: PublicIntentDraft) => {
      send({ type: 'set-public-intent', intent })
    },
    [send],
  )

  const clearPublicIntent = useCallback(
    (intentId?: string) => {
      send({ type: 'clear-public-intent', intentId })
    },
    [send],
  )

  const leave = useCallback(() => {
    sessionRef.current = null
    resetReconnectState()
    send({ type: 'leave-room' })
    closeActiveConnection()
    setStatus('idle')
    setRoomCode(null)
    setViewerPlayerId(null)
    setSeed(null)
    setMaskedGame(null)
    setOpeningSnapshot(null)
    setErrorMessage(null)
    setConnectionNotice(null)
    setConnectionMode(null)
    setOpponentReconnecting(null)
    viewerPlayerIdRef.current = null
    setOpponentAttackSelection(EMPTY_ATTACK_SELECTION)
    setPublicIntents(EMPTY_PUBLIC_INTENTS)
    setMatchEndedReason(null)
  }, [send, closeActiveConnection, resetReconnectState])

  return {
    status,
    roomCode,
    viewerPlayerId,
    seed,
    maskedGame,
    openingSnapshot,
    errorMessage,
    opponentAttackSelection,
    publicIntents,
    matchEndedReason,
    connectionNotice,
    connectionMode,
    opponentReconnecting,
    createRoom,
    joinRoom,
    sendCommand,
    sendOpeningAction,
    sendAttackSelection,
    sendPublicIntent,
    clearPublicIntent,
    leave,
  } as const
}
