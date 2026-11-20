import { MusicTrack, MusicTrackWithUrl } from '@v3rt3p/types/music'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import z from 'zod'

import { QuasarCardDocument, QuasarTarget, QuasarTemplates } from '../../divui/quasar'
import { getBlurredUrl } from '../../helpers'
import { getLogger } from '../../logger'
import { encodeProtobufStruct } from '../../protobuf'
import proto from '../../protos/protos'
import { InputMetadata } from '../uniproxy/input-handler'

export interface DirectiveCallData {
  arguments: unknown,
  name: string,
}

export type DirectiveFunctionHandler<T> = (argument: T, metadata: InputMetadata) => WrappedDirective

export interface DirectiveFunctionProvider {
  convertToWrappedDirective(call: DirectiveCallData, metadata: InputMetadata): null | WrappedDirective
  getSupportedFunctions(): DirectiveFunctions
}

export type DirectiveFunctions = Record<string, {
  arguments: z.ZodType<unknown>,
  description: string
}>

export type InternalDirective = MusicDirective<'next_track'> | MusicDirective<'play'> | MusicDirective<'previous_track'> |
  MusicDirective<'recover_next_track'> | MusicDirective<'stop'> | MusicRecoverCommitDirective |
  SimplePayloadRawInternalDirective<'set_location'> | SimplePayloadRawInternalDirective<'set_timezone'>

export type MusicDirective<T extends string> = SimpleInternalDirective<`music_${T}`>

export interface MusicRecoverCommitDirective extends MusicDirective<'recover_commit'> {
  recoverCommitToken: string
}

export type RawDirective = proto.NAlice.NAliceApi.ITDirective

export interface SimpleInternalDirective<T extends string> {
  type: T
}

export interface SimplePayloadRawInternalDirective<T extends string> extends SimpleInternalDirective<T> {
  isPayloadRaw: boolean
}

export interface WrappedDirective {
  internalDirective?: InternalDirective
  priority?: number
  quasarDirective?: RawDirective
}

export class AbstractDirectiveFunctionProvider implements DirectiveFunctionProvider {
  private readonly functionHandlerMap: Map<string, {
    description: string
    handler: DirectiveFunctionHandler<unknown>
    schema: z.ZodType<unknown>
  }> = new Map()

  private readonly logger = getLogger<AbstractDirectiveFunctionProvider>()

  convertToWrappedDirective (call: DirectiveCallData, metadata: InputMetadata): null | WrappedDirective {
    this.logger.info(`Converting directive '${call.name}' from '${JSON.stringify(call.arguments)}'`)
    const name = call.name.replace(/^smart_speaker_/, '')

    const handler = this.functionHandlerMap.get(name)
    if (!handler) {
      this.logger.warn(`directive function '${name}' not found`)
      return null
    }

    try {
      return handler.handler(handler.schema.parse(call.arguments), metadata)
    } catch (error) {
      this.logger.warn('failed to convert to directive', error)
    }

    return null
  }

  getSupportedFunctions (): DirectiveFunctions {
    return Object.fromEntries([...this.functionHandlerMap.entries()].map(
      (item) => [`smart_speaker_${item[0]}`, {
        arguments: item[1].schema,
        description: item[1].description
      }]))
  }

  protected addFunction<T>(name: string, description: string,
    schema: z.ZodType<T>, handler: DirectiveFunctionHandler<T>): void {
    if (this.functionHandlerMap.has(name)) {
      throw new Error(`directive function handler with name '${name}' already registered`)
    }
    this.functionHandlerMap.set(name, {
      description,
      handler: handler as DirectiveFunctionHandler<unknown>,
      schema
    })
  }
}

export const pushUpdateConfigDirective = {
  quasarDirective: {
    Name: 'push_update_config',
    Type: 'client_action'
  }
}

export const ttsPlayPlaceholderDirective = (onFinish?: proto.NAlice.NAliceApi.TDirective.ITOnFinishEvent) => ({
  priority: -1,
  quasarDirective: {
    AnalyticsType: 'tts_play_placeholder',
    IsLedSilent: true,
    Name: 'tts_play_placeholder',
    Payload: encodeProtobufStruct({
      channel: 'Dialog'
    }),
    Type: 'client_action',
    ...(onFinish
      ? {
          OnFinish: onFinish
        }
      : {})
  }
})

export const mmSemanticFrame = (isLedSilent: boolean,
  payload?: proto.google.protobuf.IStruct, payloadRaw?: Buffer) => ({
  quasarDirective: {
    IsLedSilent: isLedSilent,
    Name: '@@mm_semantic_frame',
    Payload: payload,
    PayloadRaw: payloadRaw,
    Type: 'server_action'
  }
})

export const setAudioPlayerSequenceStateDirective = (track: MusicTrack) => ({
  quasarDirective: {
    Name: 'set_audio_player_sequence_state_directive',
    PayloadRaw: proto.NAlice.TAudioPlayerCapability.TSetSequenceStateDirective.encode({
      SequenceState: {
        CurrentItem: {
          Track: {
            Id: track.id,
            Uuid: track.id
          }
        },
        MetaStorage: {
          ProviderAlbumMeta: {
            MUSIC_PROVIDER_YANDEX_MUSIC: {
              AlbumMeta: Object.fromEntries(track.albums.map(album => ([album.id, {
                backgroundImageUrl: getBlurredUrl(album.imageUrl),
                id: album.id,
                imageUrl: album.imageUrl,
                title: album.name,
                year: album.year
              }])))
            }
          },
          ProviderArtistMeta: {
            MUSIC_PROVIDER_YANDEX_MUSIC: {
              ArtistMeta: Object.fromEntries(track.artists.map(artist => ([artist.id, {
                id: artist.id,
                imageUrl: artist.imageUrl,
                name: artist.name
              }])))
            }
          },
          ProviderInfo: {
            MUSIC_PROVIDER_YANDEX_MUSIC: {
              ScreenDevicesImageUrl: 'https://quasar.v3rt3p/logo.png',
              TvImageUrl: 'https://quasar.v3rt3p/logo.png'
            }
          },
          ProviderTrackMeta: {
            MUSIC_PROVIDER_YANDEX_MUSIC: {
              TrackMeta: {
                [track.id]: {
                  albumId: track.albums[0]?.id,
                  artistIds: track.artists.map(artist => artist.id),
                  artistRelations: track.artists.map(artist => ({
                    id: artist.id
                  })),
                  backgroundImageUrl: getBlurredUrl(track.imageUrl),
                  id: track.id,
                  imageUrl: track.imageUrl,
                  title: track.title
                }
              }
            }
          }
        }
      }
    }).finish(),
    Type: 'client_action'
  }
})

export const applyPlayerPlaybackQueueDirective = (track: MusicTrack) => ({
  quasarDirective: {
    Name: 'apply_player_playback_queue_directive',
    PayloadRaw: proto.NAlice.TMusicPlatformQueueCapability.TApplyMusicPlatformQueueDirective.encode({
      MusicPlatformQueue: {
        CurrentEntityIndex: 0,
        Entities: [{
          MusicProvider: proto.Alice.Music.MusicProvider.MUSIC_PROVIDER_YANDEX_MUSIC,
          PlaybackEntity: {
            TrackEntity: {
              Track: {
                Id: track.id,
                Uuid: track.id
              },
              Uuid: track.id
            }
          }
        }],
        MusicPlatformMetaStorage: {
          ProviderMeta: {
            MUSIC_PROVIDER_YANDEX_MUSIC: {}
          }
        }
      }
    }).finish(),
    Type: 'client_action'
  }
})

export const audioPlayDirective = (track: MusicTrackWithUrl, offsetMs?: number, recoverCommitToken?: string) => ({
  quasarDirective: {
    Name: 'audio_play',
    Payload: encodeProtobufStruct({
      background_mode: 'Ducking',
      callbacks: {
        ...(recoverCommitToken
          ? {
              on_started: {
                name: 'music_thin_client_on_started',
                payload: {
                  music: {
                    recoverCommitToken,
                    type: 'recoverCommit'
                  }
                }
              }
            }
          : {}),
        on_stopped: {
          name: 'music_thin_client_on_stopped',
          payload: {
            music: {
              type: 'stopped'
            }
          }
        }
      },
      screen_type: 'Music',
      stream: {
        format: track.format,
        ...(offsetMs ? { offset_ms: offsetMs } : {}),
        id: track.id,
        type: 'Track',
        url: track.url
      },
    }),
    Type: 'client_action'
  }
})

export const stackRecoverNextTrackDirective = {
  quasarDirective: {
    Name: '@@mm_stack_engine_get_next',
    Payload: encodeProtobufStruct({
      music: {
        type: 'fetchNextTrack'
      }
    }),
    Type: 'server_action'
  }
}

export const setTimezoneDirective = (name: string, offsetSeconds: number, isPayloadRaw: boolean) => ({
  quasarDirective: {
    Name: 'set_timezone',
    ...(isPayloadRaw
      ? {
          PayloadRaw: proto.NAlice.TGeoSyncCapability.TSetTimezoneDirective.encode({
            Name: 'set_device_timezone_directive',
            Timezone: {
              OffsetSeconds: offsetSeconds,
              TimezoneName: name
            }
          }).finish()
        }
      : {
          Payload: encodeProtobufStruct({
            next_timezone: null,
            timezone: {
              offset_seconds: offsetSeconds,
              timezone_name: name
            }
          }),
        }),
    Type: 'client_action'
  }
})

export const setLocationDirective = (longitude: number, latitude: number, isPayloadRaw: boolean) => ({
  quasarDirective: {
    Name: 'set_location',
    ...(isPayloadRaw
      ? {
          PayloadRaw: proto.NAlice.TGeoSyncCapability.TSetLocationDirective.encode({
            Location: {
              Latitude: latitude,
              Longitude: longitude
            },
            Name: 'set_device_location_directive'
          }).finish()
        }
      : {
          Payload: encodeProtobufStruct({
            laas_real_location: null,
            location: {
              latitude,
              longitude
            }
          }),
        }),
    Type: 'client_action'
  }
})

export const divUiShowViewDirective = <
  Target extends QuasarTarget,
  Names extends string = never
>(globalTemplates: Record<string, QuasarTemplates<Target, Names>>,
    body: QuasarCardDocument<Target, Names>,
    terminateActions: string[], cardId: string, cardName: string, priority?: number): WrappedDirective => ({
    priority,
    quasarDirective: {
      IsLedSilent: true,
      Name: 'divui_show_view',
      PayloadRaw: proto.NAlice.TLayeredDivUICapability.TDivUIShowViewDirective.encode({
        Div2Card: {
          CardName: 'default_div_text_card_name',
          GlobalTemplates: Object.fromEntries(Object.entries(globalTemplates).map(([key, value]) => ([key, {
            StringBody: JSON.stringify(value)
          }]))),
          Id: {
            CardId: cardId,
            CardName: cardName
          },
          StringBody: JSON.stringify(body)
        },
        Name: 'default_div_text_card',
        OverlayBehaviour: proto.NAlice.TLayeredDivUICapability.TDivUIShowViewDirective.EOverlayBehaviour.Hide,
        TerminateActions: terminateActions
      }).finish(),
      Type: 'client_action',
    }
  })

const textDivUiTemplate: (text: string) => QuasarCardDocument<'chiron', 'background_lottie_speech_global_template' |
  'background_lottie_speech_vertical_global_template' |
  'close_button_wrapper_global_template'> = (text) => ({
    card: {
      log_id: 'conversation_page',
      states: [
        {
          div: {
            extensions: [
              {
                id: 'alice_voice_control',
                params: {
                  voice_controls_raw: [
                    Buffer.from(proto.NAlice.TVoiceControl.encode({
                      Actions: [{
                        ConditionalSemanticFrame: {
                          SmartScreenCloseCardSemanticFrame: {}
                        },
                        TypedCallbackSerialized: {
                          RequestParams: {
                            DisableOutputSpeech: false,
                            DisableShouldListen: true,
                            IsParallel: false,
                            RequestType: proto.NAlice.TRequestParams.ERequestType.Dialog
                          },
                          TypedCallbackSerialized: proto.google.protobuf.Any.encode({
                            typeUrl: 'type.googleapis.com/NAlice.TCentaurGoBackwardTypedCallback',
                            value: proto.NAlice.TCentaurGoBackwardTypedCallback.encode({
                              Identifier: {
                                CardId: 'conversation_page_key_static_key',
                                CardName: 'conversation'
                              }
                            }).finish()
                          }).finish()
                        }
                      }],
                      ActivationConditions: [{
                        AlwaysTrueCondition: {}
                      }]
                    }).finish()).toString('base64')
                  ]
                }
              }
            ],
            height: {
              type: 'match_parent'
            },
            items: [
              {
                close_button_wrapper_closeButtonProps_actions: [
                  {
                    log_id: 'close_fullscreen',
                    url: `centaur://local_command?local_commands=${encodeURIComponent(JSON.stringify([
                      'execute_terminate_actions'
                    ]))}&id=${encodeURIComponent(JSON.stringify({
                      cardId: 'conversation_page_key_static_key', cardName: 'conversation'
                    }))}`
                  }
                ],
                close_button_wrapper_closeButtonProps_background: [
                  {
                    color: '#0b0f14',
                    type: 'solid'
                  }
                ],
                close_button_wrapper_closeButtonProps_tint_color: '#80e6eef9',
                close_button_wrapper_items: [
                  {
                    background: [
                      {
                        color: '#0b0f14',
                        type: 'solid'
                      }
                    ],
                    height: {
                      type: 'match_parent'
                    },
                    items: [
                      {
                        id: 'BackgroundLottieSpeech',
                        states: [
                          {
                            div: {
                              type: 'background_lottie_speech_vertical_global_template'
                            },
                            state_id: 'vertical'
                          },
                          {
                            div: {
                              type: 'background_lottie_speech_global_template'
                            },
                            state_id: 'horizontal'
                          }
                        ],
                        type: 'state'
                      },
                      {
                        height: {
                          type: 'match_parent'
                        },
                        items: [
                          {
                            alignment_horizontal: 'center',
                            alignment_vertical: 'center',
                            height: {
                              type: 'match_parent'
                            },
                            items: [
                              {
                                font_size: '@{isVertical ? 56 : 64}',
                                font_weight: 'regular',
                                height: {
                                  type: 'match_parent'
                                },
                                letter_spacing: 1.2,
                                text,
                                text_alignment_horizontal: 'center',
                                text_alignment_vertical: 'center',
                                text_color: '#e6eef9',
                                type: 'text',
                                width: {
                                  type: 'match_parent'
                                }
                              }
                            ],
                            orientation: 'vertical',
                            paddings: {
                              bottom: '@{isVertical ? 48 : 168}',
                              left: '@{isVertical ? 48 : 168}',
                              right: '@{isVertical ? 48 : 168}',
                              top: '@{isVertical ? 48 : 148}'
                            },
                            type: 'gallery',
                            width: {
                              type: 'match_parent'
                            }
                          },
                          {
                            background: [
                              {
                                angle: 270,
                                colors: [
                                  '#990b0f14',
                                  '#000b0f14'
                                ],
                                type: 'gradient'
                              }
                            ],
                            delimiter_style: {
                              color: '#0fff'
                            },
                            height: {
                              type: 'fixed',
                              value: 168
                            },
                            type: 'separator',
                            width: {
                              type: 'match_parent'
                            }
                          }
                        ],
                        orientation: 'overlap',
                        type: 'container',
                        width: {
                          type: 'match_parent'
                        }
                      }
                    ],
                    orientation: 'overlap',
                    type: 'container',
                    width: {
                      type: 'match_parent'
                    }
                  }
                ],
                close_button_wrapper_suggests: [
                  {
                    delimiter_style: {
                      color: '#0fff'
                    },
                    type: 'separator'
                  }
                ],
                type: 'close_button_wrapper_global_template'
              },
              {
                alignment_horizontal: 'left',
                alignment_vertical: 'top',
                delimiter_style: {
                  color: '#0fff'
                },
                height: {
                  type: 'fixed',
                  value: 1
                },
                id: 'block_for_on_load_actions',
                type: 'separator',
                width: {
                  type: 'fixed',
                  value: 1
                }
              }
            ],
            orientation: 'overlap',
            type: 'container',
            width: {
              type: 'match_parent'
            }
          },
          state_id: 0
        }
      ],
      variable_triggers: [
        {
          actions: [
            {
              log_id: 'chvr1',
              url: 'div-action://set_variable?name=isVertical&value=true'
            },
            {
              log_id: 'set_orientation_vertical',
              url: 'div-action://set_state?state_id=0/BackgroundLottieSpeech/vertical&temporary=false'
            }
          ],
          condition: '@{isPortrait}'
        },
        {
          actions: [
            {
              log_id: 'chvr2',
              url: 'div-action://set_variable?name=isVertical&value=false'
            },
            {
              log_id: 'set_orientation_horizontal',
              url: 'div-action://set_state?state_id=0/BackgroundLottieSpeech/horizontal&temporary=false'
            }
          ],
          condition: '@{!isPortrait}'
        }
      ],
      variables: [
        {
          name: 'isVertical',
          type: 'boolean',
          value: false
        }
      ]
    },
    templates: {}
  })

const closeButtonImageBase64 = readFileSync(path.join(process.cwd(), 'assets', 'close.png')).toString('base64')

export const chironAliceResponseDivUiShowViewDirective = (text: string) =>
  divUiShowViewDirective({
    background_lottie_speech_global_template: {
      background_lottie_speech_global_template: {
        custom_props: {
          steps: [
            {
              count: {
                type: 'infinity'
              },
              scale: 'center',
              source: {
                cacheKey: '38bb69b3acd88363e54e52c4f7215dc8',
                fileName: 'lotties/speech.json',
                type: 'assets'
              }
            }
          ]
        },
        custom_type: 'lottie',
        height: {
          type: 'match_parent'
        },
        type: 'custom',
        width: {
          type: 'match_parent'
        }
      }
    },
    background_lottie_speech_vertical_global_template: {
      background_lottie_speech_vertical_global_template: {
        custom_props: {
          steps: [
            {
              count: {
                type: 'infinity'
              },
              scale: 'center',
              source: {
                cacheKey: '38bb69b3acd88363e54e52c4f7215dc8_vertical',
                fileName: 'lotties/speech_vertical.json',
                type: 'assets'
              }
            }
          ]
        },
        custom_type: 'lottie',
        height: {
          type: 'match_parent'
        },
        type: 'custom',
        width: {
          type: 'match_parent'
        }
      }
    } as QuasarTemplates<'chiron'>,
    close_button_wrapper_global_template: {
      close_button_wrapper_global_template: {
        height: {
          type: 'match_parent',
          weight: 1
        },
        items: [
          {
            $items: 'close_button_wrapper_items',
            height: {
              type: 'match_parent'
            },
            type: 'container',
            width: {
              type: 'match_parent'
            }
          },
          {
            alignment_horizontal: 'right',
            alignment_vertical: 'top',
            items: [
              {
                $actions: 'close_button_wrapper_closeButtonProps_actions',
                $alpha: 'close_button_wrapper_closeButtonProps_alpha',
                $background: 'close_button_wrapper_closeButtonProps_background',
                $visibility_actions: 'close_button_wrapper_closeButtonProps_visibility_actions',
                alignment_horizontal: 'right',
                border: {
                  corner_radius: 100
                },
                height: {
                  type: 'fixed',
                  value: 72
                },
                items: [
                  {
                    $tint_color: 'close_button_wrapper_closeButtonProps_tint_color',
                    appearance_animation: {
                      duration: 300,
                      interpolator: 'ease_in_out',
                      type: 'fade'
                    },
                    height: {
                      type: 'match_parent'
                    },
                    high_priority_preview_show: true,
                    image_url: '',
                    preview: closeButtonImageBase64,
                    type: 'image',
                    width: {
                      type: 'match_parent'
                    }
                  }
                ],
                margins: {
                  right: 36,
                  top: 36
                },
                paddings: {
                  bottom: 12,
                  left: 12,
                  right: 12,
                  top: 12
                },
                type: 'container',
                width: {
                  type: 'fixed',
                  value: 72
                }
              }
            ],
            type: 'container'
          },
          {
            $items: 'close_button_wrapper_suggests',
            alignment_horizontal: 'left',
            alignment_vertical: 'bottom',
            type: 'container',
            width: {
              type: 'match_parent',
              weight: 1
            }
          }
        ],
        orientation: 'overlap',
        type: 'container',
        width: {
          type: 'match_parent',
          weight: 1
        }
      }
    },
  }, textDivUiTemplate(text), [
    `dialog://?directives=${encodeURIComponent(JSON.stringify([
        {
            name: 'divui_hide_view',
            payload: {
                Identifier: {
                    CardId: 'conversation_page_key_static_key',
                    CardName: 'conversation'
                }
            },
            type: 'client_action'
        }
    ]))}`,
    `centaur://local_command?local_commands=${encodeURIComponent(JSON.stringify(['io_service_stop_conversaion']))}`
  ], 'conversation_page_key_static_key', 'conversation', -1)
