import type { DivCustomProps as DivCustomProperties, DivExtensionParams as DivExtensionParameters, DivValue, JsonObject, JsonValue } from './json'
import type { QuasarAction, QuasarCardDocument, QuasarPatchDocument, QuasarTarget } from './quasar'

export type TvAliceAction =
  | TvUrlAction<'tv-alice', 'metrics://ctrViewClick' | 'metrics://ctrViewShow', JsonObject & { intent?: string; path?: string; }>
  | TvUrlAction<'tv-alice', 'metrics://suggestClick', JsonObject & { title?: string }>
  | TvUrlAction<'tv-alice', `dialog-action://${string}` | `dialog://${string}`>
export type TvAliceCardDocument<Templates extends string = never> = QuasarCardDocument<'tv-alice', Templates>

export interface TvAliceDivProfile { custom: TvAliceCustom; extension: TvAliceExtension }
export type TvAlicePatchDocument<Templates extends string = never> = QuasarPatchDocument<'tv-alice', Templates>

export type TvHomeAction =
  | TvHomePayloadAction<'metrics://cardClick' | 'metrics://cardShow', TvHomeCardMetrics>
  | TvHomePayloadAction<'metrics://carouselShow', TvHomeCarouselMetrics>
  | TvHomePayloadAction<'router://addFavourite' | 'router://removeFavourite', { video_item: string }>
  | TvHomePayloadAction<'router://openDetails' | 'router://sendUnstructuredServerRequest', JsonObject>
  | TvHomePayloadAction<'router://openIfAllowed', { checkIfAllowed?: boolean; readonly [key: string]: JsonValue | undefined }>
  | TvHomePayloadAction<'router://tvAction', { actions: readonly string[] }>
  | TvUrlAction<'tv-home', 'router://openWifiSettings' | 'router://retry'>
  | TvUrlAction<'tv-home', `constraint-action://set_constraint?${string}`>

export type TvHomeCardDocument<Templates extends string = never> = QuasarCardDocument<'tv-home', Templates>

export interface TvHomeDivProfile { custom: TvHomeCustom; extension: TvHomeExtension }
export type TvHomePatchDocument<Templates extends string = never> = QuasarPatchDocument<'tv-home', Templates>
export type TvPaymentAction = TvUrlAction<
  'tv-home',
  `payment-sdk://${'back' | 'checkbox' | 'close' | 'continue' | 'pay' | 'pay_button_click' | 'terms_click'}`
>

export type TvServicePromoAction =
  | TvUrlAction<'tv-home', 'div-action://finish'>
  | TvUrlAction<'tv-home', `intent:${string}`, { target: 'activity' | 'broadcast' }>
type TvAliceCustom = DivCustomProperties<'SCROLLER_TEXT'>
type TvAliceExtension =
  | DivExtensionParameters<'focus-after-load' | 'focus-child-on-click'>
  | DivExtensionParameters<'scaling_width_and_text_size', TvScalingWidthAndTextSizeParameters>
  | DivExtensionParameters<'scrollable_gallery', TvScrollableGalleryParameters>
type TvConstraint = { id: string } & (
  | { margin?: number; side: TvConstraintSide; target_id: string; target_side: TvConstraintSide; type: 'connect'; }
  | { margin?: number; side: TvConstraintSide; type: 'gone_margin' | 'margin'; }
  | { name: string; type: 'bool_attr'; value?: boolean }
  | { name: string; type: 'color_attr' | 'color_drawable_attr'; value: string }
  | { name: string; type: 'float_attr' | 'int_attr'; value?: number }
  | { name: string; type: 'string_attr'; value?: string }
  | { type: 'horizontal_chain_style' | 'vertical_chain_style'; value: 'packed' | 'spread' | 'spread_inside' }
  | { type: 'visibility'; value: 'gone' | 'invisible' | 'visible' }
  | { type: TvConstraintNumericType; value?: number }
)

type TvConstraintNumericType =
  | 'alpha' | 'elevation' | 'guideline_begin' | 'guideline_end' | 'guideline_percent' | 'height'
  | 'horizontal_bias' | 'horizontal_weight' | 'max_height' | 'max_width'
  | 'min_height' | 'min_width' | 'rotation' | 'rotation_x' | 'rotation_y'
  | 'scale_x' | 'scale_y' | 'translation_x' | 'translation_y' | 'vertical_bias' | 'vertical_weight' | 'width'
type TvConstraintSide = 'baseline' | 'bottom' | 'end' | 'left' | 'right' | 'start' | 'top'
interface TvConstraintState {
  constraints?: readonly TvConstraint[];
  state_id: string;
}
interface TvHomeCardMetrics {
  'analytics-info'?: JsonObject;
  carousel: TvHomeCarouselMetrics;
  'content-item': {
    content_id?: string;
    content_type?: string;
    onto_id?: string;
    req_info?: { 'apphost-reqid'?: string; reqid?: string; };
  };
  position?: number;
}
interface TvHomeCarouselMetrics {
  carousel_id?: string;
  place?: string;
  position?: number;
  title?: string;
}
type TvHomeCustom =
  | DivCustomProperties<'constraint_layout', { states: readonly TvConstraintState[] }>
  | DivCustomProperties<'video', TvHomeCustomVideoProperties>
  | DivCustomProperties<
      | 'apply_button_progress' | 'blur_animated' | 'card_input' | 'constraint_empty_view'
      | 'cvv_confirm_fragment_cvv_input_type' | 'spinner'
    >

/** Legacy custom video in TV Home assets; distinct from native DivVideo. */
interface TvHomeCustomVideoProperties {
  fade_ms?: number;
  on_end?: readonly QuasarAction<'tv-home'>[];
  on_start?: readonly QuasarAction<'tv-home'>[];
  repeat?: number;
  video_url: string;
  volume?: number;
}
type TvHomeExtension =
  | DivExtensionParameters<'check_will_watch', TvWillWatchParameters>
  | DivExtensionParameters<'id_ext' | 'id_extension_for_list', { id: string }>
  | DivExtensionParameters<'request_focus' | 'resizable_text'>
  | DivExtensionParameters<'select_method_gallery_pressed_color_extension', { value: string }>
  | DivExtensionParameters<'text_icons_colors', TvTextIconsColorsParameters>
  | DivExtensionParameters<'transition', { name: string; target: string }>

type TvHomePayloadAction<Url extends string, Payload extends object> =
  TvUrlAction<'tv-home', Url, Payload> & { payload: Payload }
interface TvScalingWidthAndTextSizeParameters {
  max_adaptation_size?: number;
  min_adaptation_size?: number;
  target?: string;
  text_sizes?: readonly number[];
}

interface TvScrollableGalleryParameters {
  disable_focus?: boolean;
  fading_edge_length: number;
  requires_fading_edge?: 'horizontal' | 'vertical';
  scroll_step: number;
}

interface TvTextIconsColorsParameters {
  colors?: {
    background?: string;
    change_duration?: number;
    focused_background?: string;
    focused_icon?: string;
    focused_text?: string;
    icon?: string;
    text?: string;
  };
  horizontally_scrolling?: boolean;
  icons?: { bottom?: string; left?: string; padding?: DivValue<number>; right?: string; top?: string; };
}

/** Action envelopes stay ordinary DivKit actions; these are the integration-specific URLs and payloads. */
type TvUrlAction<Target extends QuasarTarget, Url extends string, Payload extends object = JsonObject> =
  Omit<QuasarAction<Target>, 'payload' | 'url'> & { payload?: Payload; url: Url; }

interface TvWillWatchParameters {
  content_id?: string;
  on_add?: readonly QuasarAction<'tv-home'>[];
  on_remove?: readonly QuasarAction<'tv-home'>[];
  onto_id?: string;
}
