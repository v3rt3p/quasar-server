import type { DivCustomProps, DivExtensionParams, DivValue, JsonObject } from "./json";
import type { QuasarCardDocument, QuasarPatchDocument } from "./quasar";

interface ChironShortVideoProps {
  url: string;
  is_looped: boolean;
  preview_url: string | null;
}

interface ChironTransparentVideoProps {
  source_uri?: string;
  is_video_ready_var?: string;
  need_to_be_cached?: boolean;
  should_remove_on_gone?: boolean;
  is_transparent?: boolean;
  div_id?: { card_name?: string; card_id?: string };
}

interface ChironImageAnimationProps { type: "assets"; path: string }
type ChironLottieSource = { cacheKey?: string | null } & (
  | { type: "assets"; fileName: string }
  | { type: "json"; json_string: string }
  | { type: "url"; url: string }
);
type ChironLottieCount = { type: "finite"; times: number } | { type: "infinity" };
type ChironLottieScale =
  | "matrix" | "fit_xy" | "fit_start" | "fit_center" | "fit_end"
  | "center" | "center_crop" | "center_inside";
interface ChironLottieStep {
  source: ChironLottieSource;
  count: ChironLottieCount;
  scale?: ChironLottieScale;
}

interface ChironYoutubeInject {
  enable_player_auto_fullscreen?: boolean;
  enable_swipe_to_back?: boolean;
  player_controls_scale?: number;
  enable_media_session_client?: boolean;
  enable_player_auto_unmute?: boolean;
  enable_player_looks_pretty?: boolean;
  enable_player_icon_hiding?: boolean;
  disable_click_highlight?: boolean;
  enable_player_pseudo_fullscreen?: boolean;
  enable_image_loading_fallback?: boolean;
  image_loading_timeout?: number;
  enable_youtube_voice_navigation?: boolean;
  enable_youtube_voice_item_selection?: boolean;
  enable_youtube_shorts_player_autoplay?: boolean;
  enable_youtube_client?: boolean;
  enable_player_fixer?: boolean;
  player_codecs?: { enabled?: boolean; allowed?: readonly string[]; disallowed?: readonly string[] };
  enable_analytics?: boolean;
}

interface ChironWebViewProps {
  url: string;
  div_id: { card_name: string; card_id: string | null };
  home_url?: string | null;
  view_key?: string | null;
  media_session_id?: string | null;
  user_agent?: string | null;
  initial_scale?: number | null;
  force_dark?: boolean;
  youtube_embed_player?: boolean;
  allow_leave_youtube?: boolean;
  first_page_loading_finished?: { div_action: string; delay_ms?: number } | null;
  click_center_on_ready?: { delay_ms?: number } | null;
  youtube_inject?: ChironYoutubeInject | null;
  need_auth?: boolean;
  request_id?: string | null;
  content_provider?: string | null;
  on_ready_to_show?: string;
}

type ChironCustom =
  | DivCustomProps<"centaur_alice_answer", { answer?: string }>
  | DivCustomProps<"short_video", ChironShortVideoProps>
  | DivCustomProps<"transparent_video", ChironTransparentVideoProps>
  | DivCustomProps<"image_animation", ChironImageAnimationProps>
  | DivCustomProps<"lottie", { steps: readonly ChironLottieStep[] }>
  | DivCustomProps<"centaur_webview", ChironWebViewProps>
  | DivCustomProps<"telegram_login", { id?: string }>
  | DivCustomProps<
      | "centaur_streamed_alice_answer" | "telegram_login_settings" | "telegram_call_camera"
      | "telegram_call_recipient_video" | "telegram_call" | "telegram_outgoing_video"
      | "vertical_tg_calls" | "youtube_debug_view"
    >;

type ChironPorterDuffMode =
  | "CLEAR" | "SRC" | "DST" | "SRC_OVER" | "DST_OVER" | "SRC_IN" | "DST_IN"
  | "SRC_OUT" | "DST_OUT" | "SRC_ATOP" | "DST_ATOP" | "XOR" | "DARKEN"
  | "LIGHTEN" | "MULTIPLY" | "SCREEN" | "ADD" | "OVERLAY";

interface ChironShimmerParams {
  angle?: DivValue<number>;
  duration?: DivValue<number>;
  colors?: readonly string[];
  locations?: readonly DivValue<number>[];
  PORTER_DUFF_MODE?: ChironPorterDuffMode;
}

type ChironExternalValue =
  | { value_name: "timer_state" | "timer_remaining_formatted"; params: { timer_id: string } }
  | { value_name: "isNetworkConnected"; params?: JsonObject };

type ChironExtension =
  | DivExtensionParams<"external_values", Readonly<Record<string, ChironExternalValue>>>
  | DivExtensionParams<"centaur_tag", { value: string }>
  | DivExtensionParams<"shimmer", ChironShimmerParams>
  | DivExtensionParams<"clock_time", { pattern?: string; capitalized?: boolean }>
  | DivExtensionParams<"telegram-avatar", { user_id?: string }>
  | DivExtensionParams<"video-player-duration" | "video-player-progress", { content_id?: string }>
  | DivExtensionParams<"alice_voice_control", {
      voice_controls_raw?: readonly string[];
      voice_controls?: readonly ChironVoiceControl[];
    }>
  | DivExtensionParams<
      | "yandex-account-avatar" | "telegram-call-camera" | "telegram-call"
      | "telegram-call-recipient-video" | "telegram-call-timer" | "telegram-outgoing-video"
      | "telegram-phone" | "telegram-login"
      | "music-player-duration" | "music-player-progress" | "music-player-progressbar"
    >;

interface ChironVoiceControl {
  activation_conditions?: readonly (
    | { visible_condition: { visible_share?: number }; always_true_condition?: never }
    | { always_true_condition: Record<string, never>; visible_condition?: never }
  )[];
  actions?: readonly JsonObject[];
  external_entities_descriptions?: readonly JsonObject[];
}

export interface ChironDivProfile {
  custom: ChironCustom;
  extension: ChironExtension;
}

export type ChironCardDocument<Templates extends string = never> = QuasarCardDocument<"chiron", Templates>;
export type ChironPatchDocument<Templates extends string = never> = QuasarPatchDocument<"chiron", Templates>;

export type ChironActionUrl =
  | `centaur://local_command?${string}`
  | `centaur://text_command?${string}`
  | `centaur://${string}?${string}semantic_frames=${string}`
  | `dialog://${string}` | `dialog-action://${string}`;

/** Decoded entries in the `semantic_frames` query parameter. */
export interface ChironSemanticFrame {
  name: string;
  purpose: string;
  utterance?: string;
}

/** Decoded entries in the `directives` query parameter. */
export interface ChironDialogDirective {
  name: string;
  type?: string;
  payload?: JsonObject;
  endpoint_id?: string;
}

/** Decoded entries in the `local_commands` query parameter. */
export type ChironLocalCommand =
  | "io_service_toggle_play_pause" | "io_service_pause" | "io_service_stop_alarm"
  | "io_service_dislike" | "io_service_next" | "io_service_prev"
  | "io_service_start_conversation" | "io_service_stop_conversation"
  | "io_service_toggle_conversation" | "io_service_stop_tts" | "io_service_cancel_dialog"
  | {
      command: "video_service_play" | "video_service_stop" | "video_service_toggle_play_pause"
        | "video_service_next_10sec" | "video_service_prev_10sec";
      content_id: string;
    }
  | { command: "close_layer"; layer: "alarm" | "shutter" | "dialog" | "content" | "root"; stop_conversation?: boolean }
  | { command: "webview_go_back"; view_key?: string };
