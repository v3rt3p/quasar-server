import { Span, startInactiveSpan } from '@sentry/node'
import { Sema } from 'async-sema'
import { randomUUID } from 'node:crypto'
import { RawData, WebSocket } from 'ws'

import { AudioMetadataBackend, MusicBackend, ProcessorBackend, STTBackend, TTSBackend } from '../../backend/backend'
import { getLogger } from '../../logger'
import { MusicManager } from '../../music/manager'
import { decodeProtobufStruct, getValue } from '../../protobuf'
import proto from '../../protos/protos'
import { StationInfoProvider } from '../../storage/types'
import { getDirectiveFunctionProvider } from '../alice/base-provider'
import { applyPlayerPlaybackQueueDirective, audioPlayDirective, DirectiveFunctionProvider, mmSemanticFrame, RawDirective, setAudioPlayerSequenceStateDirective, setLocationDirective, setTimezoneDirective, stackRecoverNextTrackDirective, WrappedDirective } from '../alice/directives'
import { continueSessionStage2SemanticFrame, ttsSemanticFrame } from '../alice/typed-payloads'
import { AlarmMetadata, InputHandler, InputMetadata, InputResult, TextInput, TimerMetadata } from './input-handler'
import { MultiActivationHandler } from './multi-activation'
import { VoiceInputHandler } from './voice-input-handler'

type TServerMessage = proto.NAlice.NAliceApi.ITServerMessage
const TServerMessageClass = proto.NAlice.NAliceApi.TServerMessage

type TClientMessage = proto.NAlice.NAliceApi.ITClientMessage
const TClientMessageClass = proto.NAlice.NAliceApi.TClientMessage

const TSemanticFrameRequestDataClass = proto.NAlice.NAliceApi.TSemanticFrameRequestData
const TTypedCallbackRequestClass = proto.NAlice.TTypedCallbackRequest

enum CloseDialogReason {
  CLIENT_CANCEL = 'clientCancel',
  INTERRUPTION = 'interruption',
  SERVER_CANCEL = 'serverCancel',
  SERVER_FINISHED = 'serverFinished',
  WEBSOCKET_CLOSE = 'webSocketClose'
}

export interface UniProxyConnectionParameters {
  audioMetadata: AudioMetadataBackend
  multiActivationHandler: MultiActivationHandler
  music: MusicBackend
  musicManager: MusicManager
  processor: ProcessorBackend
  storage: StationInfoProvider
  stt: STTBackend
  tts: TTSBackend
}

const spotterToAssistantNameMapping: Record<string, string> = {
  alisa: 'Алиса',
  yandex: 'Яндекс',
  yasmina: 'Ясмина'
}

export class UniProxyConnection {
  private dialogId: null | string = null
  private dialogSpan: Span | undefined = undefined

  private readonly directiveFunctionProvider: DirectiveFunctionProvider

  private readonly fetchStateRequestsResolvers: Map<string, (state: InputMetadata) => void> = new Map()

  private inputHandler: InputHandler

  private inputHandlerOpenSessionPromise: null | Promise<void> = null
  private inputSpan: Span | undefined = undefined
  private lastOutputAudioStreamId: number = 1024
  private readonly logger = getLogger<UniProxyConnection>()

  private readonly sendLock = new Sema(1)

  private readonly sessionId = randomUUID()

  private voiceInputHandler: VoiceInputHandler

  private voiceInputReferenceMessageId: string = ''

  private voiceInputReferenceRequestId: string = ''

  private voiceInputReferenceSequenceNumber: number = -1

  private voiceInputStreamId: Long | number = -1

  constructor (private readonly webSocket: WebSocket,
    private readonly deviceId: string,
    private readonly platform: string,
    private readonly parameters: UniProxyConnectionParameters) {
    this.voiceInputHandler = new VoiceInputHandler(parameters)
    this.directiveFunctionProvider = getDirectiveFunctionProvider(platform)
    this.inputHandler = new InputHandler({
      ...parameters,
      directiveFunctionProvider: this.directiveFunctionProvider
    })

    this.setupWebSocketHandlers()
    this.setupVoiceInputHandlers()
  }

  async fetchState (): Promise<InputMetadata> {
    const requestId = randomUUID()

    const promise = Promise.withResolvers<InputMetadata>()

    this.fetchStateRequestsResolvers.set(requestId, state => promise.resolve(state))

    await this.sendServerMessage({
      Event: {
        Header: {
          Ack: Date.now(),
          MessageId: requestId,
        },
        SyncPush: {
          DeduplicationPushId: requestId,
          PushId: requestId,
          SyncRequest: {
            GetDeviceState: {
              GetDeviceStateOptions: {},
              GetEnvironmentStateOptions: {}
            }
          }
        }
      }
    })

    setTimeout(() => {
      this.fetchStateRequestsResolvers.delete(requestId)
      promise.reject(new Error('timeout'))
    }, 5000) // TODO 5s for now

    return promise.promise
  }

  getDeviceId (): string {
    return this.deviceId
  }

  getDirectiveFunctionProvider (): DirectiveFunctionProvider {
    return this.directiveFunctionProvider
  }

  getPlatform (): string {
    return this.platform
  }

  async processWrappedDirectives (directives: WrappedDirective[],
    metadata?: InputMetadata): Promise<RawDirective[]> {
    const sortedDirectives = directives
      .filter(item => item.priority !== undefined)
      .toSorted((a, b) => b.priority! - a.priority!)

    let index = 0

    const resultDirectives = directives.map(item =>
      item.priority == null ? item : sortedDirectives[index++]!
    )

    const rawDirectives: RawDirective[] = []
    for (const directive of resultDirectives) {
      if (directive.quasarDirective) {
        rawDirectives.push(directive.quasarDirective)
      }
      if (directive.internalDirective) {
        switch (directive.internalDirective.type) {
          case 'music_next_track': {
            await this.parameters.musicManager.advanceQueueForward(this.deviceId)
            const track = await this.parameters.musicManager.getCurrentTrack(this.deviceId)
            if (track) {
              rawDirectives.push(
                applyPlayerPlaybackQueueDirective(track).quasarDirective,
                setAudioPlayerSequenceStateDirective(track).quasarDirective,
                audioPlayDirective(track).quasarDirective,
                stackRecoverNextTrackDirective.quasarDirective
              )
            }
            break
          }
          case 'music_play': {
            const track = await this.parameters.musicManager.getCurrentTrack(this.deviceId)
            if (track) {
              const lastSavedPosition =
                  this.parameters.musicManager.getLastSavedPosition(this.deviceId)
              const position = lastSavedPosition?.trackId === track.id ? lastSavedPosition.position : undefined
              rawDirectives.push(
                applyPlayerPlaybackQueueDirective(track).quasarDirective,
                setAudioPlayerSequenceStateDirective(track).quasarDirective,
                audioPlayDirective(track, position).quasarDirective,
                stackRecoverNextTrackDirective.quasarDirective
              )
            }
            break
          }
          case 'music_previous_track': {
            await this.parameters.musicManager.advanceQueueBackward(this.deviceId)
            const track = await this.parameters.musicManager.getCurrentTrack(this.deviceId)
            if (track) {
              rawDirectives.push(
                applyPlayerPlaybackQueueDirective(track).quasarDirective,
                setAudioPlayerSequenceStateDirective(track).quasarDirective,
                audioPlayDirective(track).quasarDirective,
                stackRecoverNextTrackDirective.quasarDirective
              )
            }
            break
          }
          case 'music_recover_commit': {
            await this.parameters.musicManager.recoverCommit(this.deviceId,
              directive.internalDirective.recoverCommitToken)
            break
          }
          case 'music_recover_next_track': {
            const recover = await this.parameters.musicManager.getNextTrack(this.deviceId)
            if (recover) {
              rawDirectives.push(
                applyPlayerPlaybackQueueDirective(recover.track).quasarDirective,
                setAudioPlayerSequenceStateDirective(recover.track).quasarDirective,
                audioPlayDirective(recover.track, 0, recover.recoverCommitToken).quasarDirective,
                stackRecoverNextTrackDirective.quasarDirective
              )
            }
            break
          }
          case 'music_stop': {
            const position = metadata?.internal.deviceState?.AudioPlayer?.OffsetMs
            const trackId = metadata?.internal.deviceState?.AudioPlayer?.CurrentlyPlaying?.StreamId
            if (position && trackId) {
              this.parameters.musicManager.savePosition(this.deviceId, {
                position,
                trackId
              })
            }
            break
          }
          case 'set_location': {
            const deviceInfo = await this.parameters.storage.getInfo(this.deviceId, this.platform)
            const location = deviceInfo.quasarConfig.deviceConfig.location ?? {
              latitude: 59.93,
              longitude: 30.34
            }

            rawDirectives.push(setLocationDirective(location.longitude,
              location.latitude, directive.internalDirective.isPayloadRaw).quasarDirective)
            break
          }
          case 'set_timezone': {
            const deviceInfo = await this.parameters.storage.getInfo(this.deviceId, this.platform)
            const timezone = deviceInfo.quasarConfig.timezone

            rawDirectives.push(setTimezoneDirective(timezone.name,
              timezone.offsetSeconds, directive.internalDirective.isPayloadRaw).quasarDirective)
            break
          }
        }
      }
    }
    return rawDirectives
  }

  async pushDirectives (...directives: WrappedDirective[]): Promise<void> {
    const rawDirectives = await this.processWrappedDirectives(directives)
    await this.pushRawDirectives(...rawDirectives)
  }

  async pushRawDirectives (...directives: proto.NAlice.NAliceApi.ITDirective[]): Promise<void> {
    await this.sendPush(directives)
  }

  async pushTts (text: string): Promise<void> {
    await this.pushDirectives(mmSemanticFrame(false, ttsSemanticFrame(text)))
  }

  private closeConnection (): void {
    this.webSocket.close()
  }

  private closeDialog (reason: CloseDialogReason): void {
    if (this.dialogId === null) {
      return
    }

    this.inputSpan?.end()
    this.inputSpan = undefined

    this.dialogSpan?.setAttribute('endReason', reason)
    this.dialogSpan?.end()
    this.dialogSpan = undefined

    this.logger.info(`Dialog ${this.dialogId} ended: ${reason}`)
    this.dialogId = null
  }

  private getTimings (): proto.NAlice.NAliceApi.TServerMessage.ITTimings {
    return {
      SendingTime: {
        seconds: Math.floor(Date.now() / 1000)
      }
    }
  }

  private async handleAudioMessage (streamId: number, audioData: Buffer): Promise<void> {
    if (longEquals(streamId, this.voiceInputStreamId)) {
      await this.voiceInputHandler.handleVoiceInputAudioEvent({
        buffer: audioData
      })
    }
  }

  private async handleBinaryMessage (message: Buffer): Promise<void> {
    if (message.length < 4) {
      throw new Error(`Wrong message length? ${message.length}`)
    }
    if (message.subarray(0, 4).equals(new Uint8Array([0x41, 0x41, 0x50, 0x49]))) {
      const rawClientMessage = message.subarray(4)
      const clientMessage = TClientMessageClass.decode(rawClientMessage)
      this.logger.debug('Client message:', JSON.stringify(clientMessage.toJSON(), undefined, 4))
      await this.handleClientMessage(clientMessage)
    } else {
      const streamId = new DataView(message.buffer, message.byteOffset, message.length).getUint32(0, false)
      const audioData = message.subarray(4)
      await this.handleAudioMessage(streamId, audioData)
    }
  }

  private handleClientCancel (): void {
    this.inputSpan?.setAttribute('endReason', 'clientCancel')
    this.inputSpan?.end()
    this.inputSpan = undefined
    this.inputHandler.closeSession()
    this.closeDialog(CloseDialogReason.CLIENT_CANCEL)
    this.voiceInputHandler.handleVoiceInputCancelEvent({})
  }

  private async handleClientMessage (clientMessage: TClientMessage): Promise<void> {
    if (clientMessage.StreamControl) {
      await this.handleStreamControl(clientMessage)
    }
    if (clientMessage.Event) {
      this.logger.debug(`Received event: ${JSON.stringify(Object.keys(clientMessage.Event))}`)
      if (clientMessage.Event.TextInput) {
        await this.handleTextInputEvent(clientMessage)
      }
      if (clientMessage.Event.VoiceInput) {
        await this.handleVoiceInputEvent(clientMessage)
      }
      if (clientMessage.Event.LogSpotter) {
        await this.handleLogSpotterEvent(clientMessage)
      }
      if (clientMessage.Event.MatchedUser) {
        await this.handleMatchedUserEvent(clientMessage)
      }
      if (clientMessage.Event.SyncPushResponse) {
        await this.handleSyncPushResponseEvent(clientMessage)
      }
      if (clientMessage.Event.SynchronizeStateRequest) {
        await this.handleSynchronizeStateRequestEvent(clientMessage)
      }
      if (clientMessage.Event.RequestStat) {
        await this.handleRequestStatEvent(clientMessage)
      }
    }
  }

  private async handleClose (): Promise<void> {
    this.inputHandler.closeSession()
    this.closeDialog(CloseDialogReason.WEBSOCKET_CLOSE)
    this.voiceInputHandler.close()
  }

  private async handleLogSpotterEvent (clientMessage: TClientMessage): Promise<void> {
    await this.sendServerMessage({
      Event: {
        Header: {
          MessageId: randomUUID(),
          RefMessageId: clientMessage.Event!.Header!.MessageId
        },
        LogAck: {}
      },
      Timings: this.getTimings()
    })
  }

  private async handleMatchedUserEvent (clientMessage: TClientMessage): Promise<void> {
    if (!this.voiceInputHandler) {
      return
    }

    const biometryInfo = clientMessage?.Event?.MatchedUser?.Request?.Event?.BiometryClassification?.Simple
    if (!biometryInfo) {
      return
    }

    const ageClassNames: Record<string, string> = {
      adult: 'adult',
      child: 'child'
    }

    const genderClassNames: Record<string, string> = {
      female: 'female',
      male: 'male'
    }

    await this.voiceInputHandler.handleVoiceInputSpeakerMetadataEvent({
      metadata: {
        internal: {
          age: ageClassNames[biometryInfo.find(item => item.Tag === 'children')!.ClassName!] ?? 'unknown',
          gender: genderClassNames[biometryInfo.find(item => item.Tag === 'gender')!.ClassName!] ?? 'unknown',
        },
        readyToUse: {
          inputPersonAge: {
            description: 'age of person who talked to you',
            value: ageClassNames[biometryInfo.find(item => item.Tag === 'children')!.ClassName!] ?? 'unknown',
          },
          inputPersonGender: {
            description: 'gender of person who talked to you',
            value: genderClassNames[biometryInfo.find(item => item.Tag === 'gender')!.ClassName!] ?? 'unknown',
          }
        }
      }
    })
  }

  private async handleMessage (message: RawData, isBinary: boolean): Promise<void> {
    const simplifiedMessage = Array.isArray(message) ? Buffer.concat(message) : Buffer.from(message as ArrayBuffer)
    await (isBinary ? this.handleBinaryMessage(simplifiedMessage) : this.handleTextMessage(simplifiedMessage.toString('utf8')))
  }

  private async handleRequestStatEvent (clientMessage: TClientMessage): Promise<void> {
    const referenceMessageId = clientMessage.Event?.Header?.MessageId ?? randomUUID()

    await this.sendServerMessage({
      Event: {
        Header: {
          MessageId: randomUUID(),
          RefMessageId: referenceMessageId
        },
        RequestStatAck: {}
      },
      Timings: this.getTimings()
    })
  }

  private handleServerCancel (): void {
    this.inputHandler.closeSession()
    this.voiceInputHandler.handleVoiceInputCancelEvent({})

    this.inputSpan?.setAttribute('endReason', 'serverCancel')
    this.inputSpan?.end()
    this.inputSpan = undefined

    this.closeDialog(CloseDialogReason.SERVER_CANCEL)

    this.sendAsrResult('', true).catch(error => {
      this.logger.warn('Failed to send AsrResult in handleServerCancel: ', error)
      this.closeConnection()
    })
  }

  private async handleStreamControl (clientMessage: TClientMessage): Promise<void> {
    const streamId = clientMessage.StreamControl!.StreamId!
    if (!longEquals(streamId, this.voiceInputStreamId)) {
      return
    }

    const closeReason = clientMessage.StreamControl!.Close?.Reason
    if (!closeReason) {
      return
    }

    switch (closeReason) {
      case proto.NAlice.NAliceApi.TStreamControl.TActionClose.EReason.CANCEL: {
        this.handleClientCancel()
        break
      }
      default: {
        this.voiceInputHandler.handleVoiceInputFinishEvent({})
        break
      }
    }
  }

  private async handleSynchronizeStateRequestEvent (clientMessage: TClientMessage): Promise<void> {
    const referenceMessageId = clientMessage.Event?.Header?.MessageId ?? randomUUID()

    await this.sendServerMessage({
      Event: {
        Header: {
          MessageId: randomUUID(),
          RefMessageId: referenceMessageId
        },
        SynchronizeStateResponse: {
          SessionId: this.sessionId
        }
      },
      Timings: this.getTimings()
    })
  }

  private async handleSyncPushResponseEvent (clientMessage: TClientMessage): Promise<void> {
    const syncPushResponse = clientMessage.Event!.SyncPushResponse!.SyncResponse!
    const requestId = clientMessage.Event!.Header!.RefMessageId!

    const metadata = await this.parseQuasarMetadata(syncPushResponse.GetDeviceStateResponse!.DeviceState!,
      syncPushResponse.GetDeviceStateResponse!.EnvironmentState!)

    const resolvers = [...this.fetchStateRequestsResolvers.values()]
    this.fetchStateRequestsResolvers.clear()

    for (const resolver of resolvers) {
      resolver(metadata)
    }

    this.fetchStateRequestsResolvers.delete(requestId)
  }

  private async handleTextInputEvent (clientMessage: TClientMessage): Promise<void> {
    let textInput: null | TextInput = null

    let dialogId = clientMessage.Event?.TextInput?.Header?.DialogId

    const event = clientMessage.Event!.TextInput!.Request!.Event!

    const metadata = await this.parseQuasarMetadata(
      proto.NAlice.NAliceApi.TDeviceState.decode(
        clientMessage.Event!.TextInput!.Request!.DeviceStateRaw!),
      proto.NAlice.NAliceApi.TEnvironmentState.decode(
        clientMessage.Event!.TextInput!.Request!.EnvironmentStateRaw!)
    )

    switch (event.Type) {
      case proto.NAlice.EEventType.server_action: {
        switch (event.Name) {
          case '@@mm_semantic_frame': {
            if (event.PayloadRaw) {
              const rawPayload = Buffer.from(event.PayloadRaw)
              const decoded = TSemanticFrameRequestDataClass.decode(rawPayload)
              if (decoded?.TypedSemanticFrame?.MusicPlaySemanticFrame) {
                textInput = {
                  data: {
                    kind: 'playButtonPressPlay'
                  },
                  metadata
                }
              } else if (decoded?.TypedSemanticFrame?.PlayerContinueSemanticFrame) {
                textInput = {
                  data: {
                    kind: 'playButtonPressPlay'
                  },
                  metadata
                }
              } else if (decoded?.TypedSemanticFrame?.PlayerNextTrackSemanticFrame) {
                textInput = {
                  data: {
                    kind: 'playNextTrackSemanticFrame'
                  },
                  metadata
                }
              } else if (decoded?.TypedSemanticFrame?.PlayerPrevTrackSemanticFrame) {
                textInput = {
                  data: {
                    kind: 'playPrevTrackSemanticFrame'
                  },
                  metadata
                }
              } else {
                this.logger.info(`Received unknown TextInput semantic frame with raw payload: ${JSON.stringify(decoded)} ${JSON.stringify(event)}`)
              }
            } else if (event.Payload) {
              const payload = decodeProtobufStruct(event.Payload)
              if (getValue(payload, 'any', 'typed_semantic_frame', 'music_play_semantic_frame')) {
                textInput = {
                  data: {
                    kind: 'playButtonPressPlay'
                  },
                  metadata
                }
              } else if (getValue(payload, 'string', 'typed_semantic_frame', 'tts_semantic_frame', 'text')) {
                textInput = {
                  data: {
                    kind: 'tts',
                    text: getValue(payload, 'string', 'typed_semantic_frame', 'tts_semantic_frame', 'text')!
                  },
                  metadata
                }
              } else if (getValue(payload, 'any', 'typed_semantic_frame', 'continue_session_stage1_semantic_frame')) {
                await this.pushDirectives(mmSemanticFrame(false, continueSessionStage2SemanticFrame(this.dialogId)))
              } else if (getValue(payload, 'any', 'typed_semantic_frame', 'continue_session_stage2_semantic_frame')) {
                dialogId = getValue(payload, 'string', 'typed_semantic_frame', 'continue_session_stage2_semantic_frame', 'dialog_id')
                textInput = {
                  data: {
                    kind: 'continue'
                  },
                  metadata
                }
              } else if (getValue(payload, 'string', 'music', 'type') === 'fetchNextTrack') {
                textInput = {
                  data: {
                    kind: 'musicFetchNextTrack'
                  },
                  metadata
                }
              } else if (getValue(payload, 'string', 'music', 'type') === 'recoverCommit') {
                textInput = {
                  data: {
                    kind: 'musicRecoverCommit',
                    recoverCommitToken: getValue(payload, 'string', 'music', 'recoverCommitToken')!
                  },
                  metadata
                }
              } else {
                this.logger.info(`Received unknown TextInput semantic frame with payload: ${JSON.stringify(payload)} ${JSON.stringify(event)}`)
              }
            } else {
              this.logger.info(`Received unknown TextInput semantic frame: ${JSON.stringify(event)}`)
            }
            break
          }
          case '@@mm_stack_engine_get_next': {
            if (event.PayloadRaw) {
              this.logger.info(`Received unknown TextInput stack engine get next with raw payload: ${JSON.stringify(event)}`)
            } else if (event.Payload) {
              const payload = decodeProtobufStruct(event.Payload)
              if (getValue(payload, 'string', 'music', 'type') === 'fetchNextTrack') {
                textInput = {
                  data: {
                    kind: 'musicFetchNextTrack'
                  },
                  metadata
                }
              } else {
                this.logger.info(`Received unknown TextInput stack engine get next with payload: ${JSON.stringify(payload)} ${JSON.stringify(event)}`)
              }
            } else {
              this.logger.info(`Received unknown TextInput stack engine get next: ${JSON.stringify(event)}`)
            }
            break
          }
          case '@@mm_typed_callback': {
            let isPayloadRaw = false
            let rawSerialiedTypedCallback: Buffer | null = null
            if (event.PayloadRaw) {
              isPayloadRaw = true
              const rawPayload = Buffer.from(event.PayloadRaw)
              const decoded = TTypedCallbackRequestClass.decode(rawPayload)
              rawSerialiedTypedCallback = Buffer.from(
                Buffer.from(decoded.TypedCallbackSerialized!).toString('ascii'), 'base64')
            } else if (event.Payload) {
              const base64SerializedTypedCallback = getValue(
                decodeProtobufStruct(event.Payload), 'string', 'typed_callback_serialized')
              if (base64SerializedTypedCallback !== undefined) {
                rawSerialiedTypedCallback = Buffer.from(base64SerializedTypedCallback, 'base64')
              }
            }

            if (!rawSerialiedTypedCallback) {
              this.logger.info(`Received unknown TextInput typed callback: ${JSON.stringify(event)}`)
              break
            }

            this.logger.debug(`Received @@mm_typed_callback: ${JSON.stringify(event)} ${rawSerialiedTypedCallback.toString('base64')}`)

            const decodedSerialized = proto.google.protobuf.Any.decode(rawSerialiedTypedCallback)
            switch (decodedSerialized.typeUrl) {
              case 'continueSessionStage1SemanticFrame': {
                await this.pushDirectives(mmSemanticFrame(false, continueSessionStage2SemanticFrame(this.dialogId)))
                break
              }
              case 'type.googleapis.com/NAlice.TDeviceControlTimesyncTypedCallback': {
                const data = proto.NAlice.TDeviceControlTimesyncTypedCallback.decode(decodedSerialized.value!)
                textInput = {
                  data: {
                    isPayloadRaw,
                    kind: 'syncTimezoneLocation',
                    location: !!data.SyncLocation,
                    timezone: !!data.SyncTimezone
                  },
                  metadata
                }
                break
              }
              case 'type.googleapis.com/NAlice.TMusicTouchTypedCallback': {
                const data = proto.NAlice.TMusicTouchTypedCallback.decode(decodedSerialized.value!)
                if (data.Command?.Continue) {
                  textInput = {
                    data: {
                      kind: 'playButtonPressPlay'
                    },
                    metadata
                  }
                } else if (data.Command?.MusicPlay) {
                  if (data.Command.MusicPlay.ContentId?.Id) {
                    const id = data.Command.MusicPlay.ContentId.Id
                    if (id !== 'user:onyourwave') {
                      const startFromItemId = data.Command.MusicPlay.StartFromTrackId
                      await this.parameters.music.createQueue(this.deviceId, id, startFromItemId ?? undefined, false)
                    }
                  }
                  textInput = {
                    data: {
                      kind: 'playButtonPressPlay'
                    },
                    metadata
                  }
                } else {
                  this.logger.info(`Received unknown TMusicTouchTypedCallback TextInput typed callback: ${JSON.stringify(data)} ${JSON.stringify(event)}`)
                }
                break
              }
              default: {
                this.logger.info(`Received unknown serialized TextInput typed callback: ${JSON.stringify(event)}`)
              }
            }
            break
          }
          case 'music_thin_client_on_started': {
            if (event.PayloadRaw) {
              this.logger.info(`Received unknown TextInput music thin client on started with raw payload: ${JSON.stringify(event)}`)
            } else if (event.Payload) {
              const payload = decodeProtobufStruct(event.Payload)
              if (getValue(payload, 'string', 'music', 'type') === 'recoverCommit') {
                textInput = {
                  data: {
                    kind: 'musicRecoverCommit',
                    recoverCommitToken: getValue(payload, 'string', 'music', 'recoverCommitToken')!
                  },
                  metadata
                }
              } else {
                this.logger.info(`Received unknown TextInput music thin client on started with payload: ${JSON.stringify(payload)} ${JSON.stringify(event)}`)
              }
            } else {
              this.logger.info(`Received unknown TextInput music thin client on started: ${JSON.stringify(event)}`)
            }
            break
          }
          case 'music_thin_client_on_stopped': {
            if (event.PayloadRaw) {
              this.logger.info(`Received unknown TextInput music thin client on stopped with raw payload: ${JSON.stringify(event)}`)
            } else if (event.Payload) {
              const payload = decodeProtobufStruct(event.Payload)
              if (getValue(payload, 'string', 'music', 'type') === 'stopped') {
                textInput = {
                  data: {
                    kind: 'musicStopped'
                  },
                  metadata
                }
              } else {
                this.logger.info(`Received unknown TextInput music thin client on stopped with payload: ${JSON.stringify(payload)} ${JSON.stringify(event)}`)
              }
            } else {
              this.logger.info(`Received unknown TextInput music thin client on stopped: ${JSON.stringify(event)}`)
            }
            break
          }
          default: {
            this.logger.info(`Received unknown TextInput server action: ${JSON.stringify(event)}`)
            break
          }
        }
        break
      }
      case proto.NAlice.EEventType.text_input: {
        textInput = {
          data: {
            kind: 'text',
            text: event.Text!
          },
          metadata
        }
        break
      }
      default: {
        this.logger.info(`Received unknown TextInput: ${JSON.stringify(event)}`)
        break
      }
    }

    if (textInput === null) {
      return
    }

    if (!dialogId || dialogId !== this.dialogId) {
      this.closeDialog(CloseDialogReason.INTERRUPTION)
      this.openDialog()
    }

    this.inputSpan = startInactiveSpan({
      name: 'TextInput processing',
      op: 'text-input',
      parentSpan: this.dialogSpan
    })

    let inputResult: InputResult

    try {
      inputResult = await this.inputHandler.processTextInput(textInput,
        this.inputSpan ?? this.dialogSpan, this.dialogSpan)
    } catch (error) {
      this.logger.warn('Failed to processTextInput on InputHandler: ', error)
      this.handleServerCancel()
      return
    }

    try {
      await this.sendInputResult(inputResult, metadata, clientMessage.Event!.TextInput!.Header!.RequestId!,
        clientMessage.Event!.Header!.MessageId!, clientMessage.Event!.TextInput!.Header!.SequenceNumber!)
    } catch (error) {
      this.logger.warn('Failed to send input result: ', error)
      this.closeConnection()
    }

    this.inputSpan?.setAttribute('result', JSON.stringify(inputResult, undefined, 2))
    this.inputSpan?.setAttribute('endReason', 'finish')
    this.inputSpan?.end()
    this.inputSpan = undefined

    if (inputResult.dialogFinished) {
      this.inputHandler.closeSession()
      this.closeDialog(CloseDialogReason.SERVER_FINISHED)
    }
  }

  private async handleTextMessage (_message: string): Promise<void> {
    // ignore for now
  }

  private async handleVoiceInputEvent (clientMessage: TClientMessage): Promise<void> {
    const voiceInputHeader = clientMessage.Event!.VoiceInput!.Header!
    const eventHeader = clientMessage.Event!.Header!

    this.voiceInputReferenceMessageId = eventHeader.MessageId!
    const canActivate = await this.parameters.multiActivationHandler.allowActivation(this.deviceId)
    if (!canActivate) {
      this.handleServerCancel()
      return
    }

    if (!voiceInputHeader.DialogId || voiceInputHeader.DialogId !== this.dialogId) {
      this.inputHandler.closeSession()
      this.closeDialog(CloseDialogReason.INTERRUPTION)
      this.openDialog()
    }
    this.openSession()

    if (this.dialogSpan) {
      this.inputSpan = startInactiveSpan({
        name: 'VoiceInput processing',
        op: 'voice-input',
        parentSpan: this.dialogSpan
      })
    }

    this.voiceInputStreamId = eventHeader.StreamId!
    this.voiceInputReferenceRequestId = voiceInputHeader.RequestId!
    this.voiceInputReferenceSequenceNumber = voiceInputHeader.SequenceNumber!

    this.voiceInputHandler.handleVoiceInputEvent({
      metadata: await this.parseQuasarMetadata(
        proto.NAlice.NAliceApi.TDeviceState.decode(
          clientMessage.Event!.VoiceInput!.Request!.DeviceStateRaw!),
        proto.NAlice.NAliceApi.TEnvironmentState.decode(
          clientMessage.Event!.VoiceInput!.Request!.EnvironmentStateRaw!)
      ),
      parentSpan: this.inputSpan ?? this.dialogSpan
    })
  }

  private openDialog (): void {
    if (this.dialogId) {
      this.closeDialog(CloseDialogReason.INTERRUPTION)
    }
    this.dialogId = randomUUID()
    this.dialogSpan = startInactiveSpan({
      attributes: {
        dialogId: this.dialogId
      },
      name: `Dialog ${this.dialogId}`,
      op: 'dialog',
      parentSpan: null
    })

    this.logger.info(`Dialog ${this.dialogId} started`)
  }

  private openSession (): void {
    this.inputHandlerOpenSessionPromise = this.inputHandler.openSession(this.dialogSpan).catch(error => {
      this.logger.error('Failed to open InputHandler session: ', error)
      this.handleServerCancel()
    })
  }

  private async parseQuasarMetadata (deviceState?: proto.NAlice.NAliceApi.ITDeviceState,
    environmentState?: proto.NAlice.NAliceApi.ITEnvironmentState): Promise<InputMetadata> {
    const timers: TimerMetadata[] = []
    const alarms: AlarmMetadata[] = []

    if (environmentState) {
      const alarmCapability = findCapabilityInEnvironmentState(environmentState,
        proto.NAlice.TCapability.ECapabilityType.AlarmCapabilityType, proto.NAlice.TAlarmCapability.decode)

      if (alarmCapability) {
        const rawAlarms = alarmCapability.State?.Alarms
        if (rawAlarms) {
          for (const alarm of rawAlarms) {
            if (!alarm.Disabled) {
              alarms.push({
                currentlyPlaying: !!alarm.CurrentlyPlaying,
                days: alarm.ActivationDays?.map(day => day.Weekday ?? {
                  day: day.Date?.Day ?? undefined,
                  month: day.Date?.Month ?? undefined,
                  year: day.Date?.Year ?? undefined,
                }) ?? [],
                id: alarm.AlarmId!,
                time: {
                  hours: alarm.LocalTime?.Hours ?? undefined,
                  minutes: alarm.LocalTime?.Minutes ?? undefined,
                  seconds: alarm.LocalTime?.Seconds ?? undefined
                }
              })
            }
          }
        }

        const rawTimers = alarmCapability.State?.Timers
        if (rawTimers) {
          for (const timer of rawTimers) {
            if (!timer.Disabled) {
              timers.push({
                currentlyPlaying: !!timer.CurrentlyPlaying,
                duration: timer.Duration!,
                id: timer.TimerId!,
                remaining: timer.Remaining!
              })
            }
          }
        }
      }
    }

    const deviceInfo = await this.parameters.storage.getInfo(this.deviceId, this.platform)

    return {
      internal: {
        alarms,
        deviceId: this.deviceId,
        deviceState,
        environmentState,
        info: deviceInfo,
        platform: this.platform,
        timers
      },
      readyToUse: {
        alarms: {
          description: 'current set of alarms on speaker',
          value: JSON.stringify(alarms),
        },
        assistantName: {
          description: 'name of assistant (YOU)',
          value: spotterToAssistantNameMapping[deviceState?.DeviceConfig?.Spotter ?? ''] ?? 'unknown'
        },
        deviceId: {
          description: 'current smart speaker device ID',
          value: this.deviceId
        },
        deviceName: {
          description: 'current smart speaker name',
          value: deviceInfo.name
        },
        timers: {
          description: 'current set of timers on speaker',
          value: JSON.stringify(timers),
        }
      },
    }
  }

  private async sendAliceResponse (text: null | string, directives: RawDirective[],
    shouldListen: boolean, requestId: string,
    referenceMessageId: string, sequenceNumber: number) {
    await this.sendServerMessage({
      Event: {
        AliceResponse: {
          ForceServerRequest: false,
          Header: {
            DialogId: this.dialogId,
            RequestId: requestId,
            ResponseId: randomUUID(),
            SequenceNumber: sequenceNumber
          },
          Response: {
            Alice2EffectiveSettings: {
              EffectiveSettings: {
                Mode: 2,
                Preset: 'test-preset',
              },
              TrialState: {
                LeftCount: 9999,
                Limit: 9999,
                TimeLimitSec: 9999
              }
            },
            Cards: text
              ? [{
                  CardId: randomUUID(),
                  Text: text,
                  Type: 'simple_text'
                }]
              : [],
            Directives: directives,
            IsStreaming: false,
            Suggest: {
              Items: []
            }
          },
          VoiceResponse: {
            ...(text === null
              ? {}
              : {
                  OutputSpeech: {
                    Text: text
                  }
                }),
            HasVoiceResponse: text !== null,
            ShouldListen: shouldListen
          }
        },
        Header: {
          MessageId: randomUUID(),
          RefMessageId: referenceMessageId
        }
      },
      Timings: this.getTimings()
    })
  }

  private async sendAsrResult (text: string, endOfUtt: boolean): Promise<void> {
    await this.sendServerMessage({
      Event: {
        AsrResult: {
          EndOfUtt: endOfUtt,
          MessagesCount: 0,
          Recognition: text.length > 0
            ? [{
                Confidence: 0.999,
                Normalized: text,
                ParentModel: 'speechkit-emu',
                Words: text.split(' ').map(word => ({
                  Confidence: 0.999,
                  Value: word
                }))
              }]
            : [],
          ResponseCode: 0
        },
        Header: {
          MessageId: randomUUID(),
          RefMessageId: this.voiceInputReferenceMessageId
        }
      },
      Timings: this.getTimings()
    })
  }

  private async sendAudioDataMessage (streamId: number, audioData: Buffer): Promise<void> {
    const streamIdBuffer = new Uint8Array(4)
    const streamIdDataView = new DataView(streamIdBuffer.buffer, streamIdBuffer.byteOffset, streamIdBuffer.length)
    streamIdDataView.setUint32(0, streamId, false)
    const audioDataMessage = Buffer.concat([streamIdBuffer, audioData])
    await this.sendRawData(audioDataMessage, true)
  }

  private async sendInputResult (result: InputResult, metadata: InputMetadata, requestId: string,
    referenceMessageId: string, sequenceNumber: number): Promise<void> {
    try {
      const rawDirectives = await this.processWrappedDirectives(result.directives, metadata)
      await this.sendAliceResponse(result.text, rawDirectives, result.shouldListen,
        requestId, referenceMessageId, sequenceNumber)
    } catch (error) {
      this.logger.error('Failed to send AliceResponse in sendInputResult: ', error)
      this.closeConnection()
      return
    }

    if (result.text !== null) {
      this.logger.info(`Synthesizing: ${result.text}`)

      let span: Span | undefined

      if (this.inputSpan || this.dialogSpan) {
        span = startInactiveSpan({
          attributes: {
            text: result.text
          },
          name: 'TTS synthesizing',
          op: 'tts',
          parentSpan: this.inputSpan ?? this.dialogSpan
        })
      }

      let audioData: Buffer = Buffer.from([])
      try {
        if (result.text !== '') {
          const ttsResult = await this.parameters.tts.synthesize({
            parentSpan: span ?? this.inputSpan ?? this.dialogSpan,
            text: result.text
          })
          audioData = ttsResult.voiceOutput
        }
      } catch (error) {
        this.logger.error('Failed to synthesize TTS: ', error)
      }

      span?.end()

      this.logger.info(`Synthesized: ${audioData.length}`)

      try {
        await this.sendTTS(audioData, referenceMessageId)
      } catch (error) {
        this.logger.error('Failed to send TtsSpeak in sendInputResult: ', error)
        this.closeConnection()
      }
    }
  }

  private async sendPush (directives: RawDirective[]): Promise<void> {
    await this.sendServerMessage({
      Event: {
        Header: {
          Ack: Date.now(),
          MessageId: randomUUID()
        },
        Push: {
          AnalyticsMetaInfo: {},
          DeduplicationPushId: randomUUID(),
          Directives: directives,
          PushIds: [
            randomUUID()
          ]
        }
      }
    })
  }

  private async sendRawData (data: Buffer, isBinary: boolean): Promise<void> {
    await this.sendLock.acquire()
    try {
      await new Promise<void>((resolve, reject) => {
        this.webSocket.send(data, {
          binary: isBinary
        }, error => {
          if (error) {
            reject(error)
            return
          }
          resolve()
        })
      })
    } finally {
      this.sendLock.release()
    }
  }

  private async sendServerMessage (serverMessage: TServerMessage): Promise<void> {
    this.logger.debug('Server message:', JSON.stringify(serverMessage, undefined, 4))
    const encoded = TServerMessageClass.encode(serverMessage).finish()
    await this.sendRawData(Buffer.concat([Buffer.from('AAPI', 'ascii'), encoded]), true)
  }

  private async sendTTS (audioData: Buffer, referenceMessageId: string): Promise<void> {
    this.lastOutputAudioStreamId++
    await this.sendServerMessage({
      Event: {
        Header: {
          MessageId: randomUUID(),
          RefMessageId: referenceMessageId,
          StreamId: this.lastOutputAudioStreamId
        },
        TtsSpeak: {
          Format: 'audio/opus',
          LazyTtsStreaming: false,
        }
      },
      Timings: this.getTimings()
    })
    await this.sendAudioDataMessage(this.lastOutputAudioStreamId, audioData)
    await this.sendServerMessage({
      StreamControl: {
        Close: {},
        MessageId: randomUUID(),
        StreamId: this.lastOutputAudioStreamId
      },
      Timings: this.getTimings()
    })
  }

  private setupVoiceInputHandlers (): void {
    this.voiceInputHandler.on('finish', async event => {
      this.voiceInputStreamId = -1

      try {
        await this.sendAsrResult(event.text, true)
      } catch (error) {
        this.logger.warn('Failed to send AsrResult on VoiceHandler finish: ', error)
        this.closeConnection()
        return
      }

      let inputResult: InputResult
      try {
        await this.inputHandlerOpenSessionPromise
        inputResult = await this.inputHandler.processVoiceInput({
          metadata: event.metadata,
          text: event.text
        }, this.inputSpan ?? this.dialogSpan)
      } catch (error) {
        this.logger.warn('Failed to processVoiceInput on InputHandler: ', error)
        this.handleServerCancel()
        return
      }

      try {
        await this.sendInputResult(inputResult, event.metadata, this.voiceInputReferenceRequestId,
          this.voiceInputReferenceMessageId, this.voiceInputReferenceSequenceNumber)
      } catch (error) {
        this.logger.warn('Failed to send input result: ', error)
        this.closeConnection()
        return
      }

      this.inputSpan?.setAttribute('result', JSON.stringify(inputResult, undefined, 2))
      this.inputSpan?.setAttribute('endReason', 'finish')
      this.inputSpan?.end()
      this.inputSpan = undefined

      if (inputResult.dialogFinished) {
        this.inputHandler.closeSession()
        this.closeDialog(CloseDialogReason.SERVER_FINISHED)
      }
    })
    this.voiceInputHandler.on('transcribed', async event => {
      try {
        await this.sendAsrResult(event.text, false)
      } catch (error) {
        this.logger.warn('Failed to send AsrResult on VoiceHandler finish: ', error)
        this.closeConnection()
      }
    })
    this.voiceInputHandler.on('error', event => {
      this.logger.error('Error happened in VoiceInputHandler: ', event.error)
      this.handleServerCancel()
    })
  }

  private setupWebSocketHandlers (): void {
    this.webSocket.on('message', (message, isBinary) => {
      this.handleMessage(message, isBinary).catch(error => {
        this.logger.error('Failed to handle WebSocket message: ', error)
      })
    })
    this.webSocket.on('close', () => {
      this.handleClose().catch(error => {
        this.logger.error('Failed to handle WebSocket close: ', error)
      })
    })
  }
}

function findCapabilityInEnvironmentState<T> (state: proto.NAlice.NAliceApi.ITEnvironmentState,
  type: proto.NAlice.TCapability.ECapabilityType, decoder: (data: Uint8Array) => T): null | T {
  const capability = state.Endpoints &&
      state.Endpoints[0]?.AnyCapabilities?.find(capability =>
        capability.CapabilityType === type)
  if (!capability || !capability.RawCapability) {
    return null
  }
  return decoder(capability.RawCapability)
}

function longEquals (a: Long | number, b: Long | number): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return a === b
  }
  if (typeof a === 'number' && typeof b !== 'number') {
    return b.equals(a)
  }
  if (typeof a !== 'number' && typeof b !== 'number') {
    return b.equals(a)
  }
  if (typeof a !== 'number' && typeof b === 'number') {
    return a.equals(b)
  }
  throw new Error('what do you want')
}
