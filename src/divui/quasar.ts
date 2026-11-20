import type {
  DivVideoSource,
  IDivAccessibility,
  IDivTextEllipsis,
  IDivTextImage,
  IDivTextRange,
  IDivAction as OriginalAction,
  IDivData as OriginalCard,
  Div as OriginalDiv,
  DivExpression as OriginalExpression,
  IDivPatch as OriginalPatch,
  DivActionTyped as OriginalTypedAction,
  TemplateBlock,
  Type
} from '@divkitframework/jsonbuilder'

import type { ChironDivProfile } from './chiron'
import type { DivExpression, DivTemplateFields, DivTemplateInstance, JsonObject, JsonValue } from './json'
import type { TvAliceDivProfile, TvHomeDivProfile } from './tv'

export type QuasarAction<Target extends QuasarTarget> = Wire<OriginalAction, never, TargetProfiles[Target]>
export type QuasarCard<Target extends QuasarTarget,
  Templates extends string = never> = Card<Templates, TargetProfiles[Target]>

export type QuasarCardDocument<Target extends QuasarTarget,
  Names extends string = never> = CardDocument<Names, TargetProfiles[Target]>

export type QuasarDiv<Target extends QuasarTarget, Templates extends string = never> =
  Wire<OriginalDiv, Templates, TargetProfiles[Target]>
export type QuasarPatch<Target extends QuasarTarget, Templates extends string = never> = Replace<
  Wire<OriginalPatch, Templates, TargetProfiles[Target]>,
  {
    changes: NonEmpty<Wire<OriginalPatch['changes'][number], Templates, TargetProfiles[Target]>>;
    on_applied_actions?: never;
    on_failed_actions?: never;
  }
>
/** DivKit patch downloader envelope. Device directives carry the bare patch separately. */
export type QuasarPatchDocument<Target extends QuasarTarget, Names extends string = never> = {
  patch: QuasarPatch<Target, Names>;
  templates?: QuasarTemplates<Target, Names>;
}
export type QuasarTarget = 'chiron' | 'tv-alice' | 'tv-home'

export type QuasarTemplates<Target extends QuasarTarget,
  Names extends string = never> = TemplatesFor<Names, TargetProfiles[Target]>

/** Bundled payment assets before Android injects localized text. */
export type TvPaymentCardAsset<Names extends string = never> =
  CardDocument<Names, TvHomeDivProfile & { unbound_text: true }>

type BuilderReference = Type<never>

type BuiltinDiv = Exclude<OriginalDiv, TemplateBlock>

type Card<Templates extends string, Profile extends DivProfile> = Replace<
  Wire<OriginalCard, Templates, Profile>,
  {
    functions?: never;
    states: NonEmpty<Wire<OriginalCard['states'][number], Templates, Profile>>;
  }
>

type CardDocument<Names extends string, Profile extends DivProfile> = {
  card: Card<Names, Profile>;
  templates?: TemplatesFor<Names, Profile>;
}

type DeviceElementFields<T extends BuiltinDiv, Profile extends DivProfile> =
  | (T['type'] extends 'input' ? Profile extends ChironDivProfile ? never : 'is_enabled' : never)
  | (T['type'] extends 'slider' ? Profile extends TvHomeDivProfile ? 'secondary_value_accessibility' : never : never)
  | (T['type'] extends keyof RemovedElementFields ? RemovedElementFields[T['type']] : never)

interface DivProfile {
  custom: { custom_props?: object; custom_type: string; };
  extension: { id: string; params?: object };
  unbound_text?: true;
}

type ElementFields = 'animators' | 'capture_focus_on_action' | 'font_variation_settings' | 'font_weight_value' | 'functions' | 'hover_end_actions'
  | 'hover_start_actions' | 'layout_provider' | 'press_end_actions' | 'press_start_actions'
  | 'reuse_id' | 'variable_triggers' | 'variables'

type Forbid<T, Keys extends PropertyKey> = T extends unknown ? Omit<T, Keys> & { [K in Keys]?: never } : never

type IsTextRange<T> = T extends IDivTextRange ? 'top_offset' extends keyof T ? true : false : false

type NonEmpty<T> = readonly [T, ...T[]]

// Platform annotations in the public schema, not device version differences.
type PlatformFields =
  | 'active_font_variation_settings' | 'allow_suggestions_bar' | 'allow_tap_while_scroll'
  | 'background_accessibility_description' | 'inactive_font_variation_settings' | 'transformations'

// Names absent from the direct element parsers, beyond their inherited fields.
interface RemovedElementFields {
  container: 'item_spacing' | 'line_spacing';
  gallery: 'item_builder' | 'scroll_content_alignment';
  gif: 'preview_url';
  input: 'autocapitalization' | 'enter_key_actions' | 'enter_key_type' | 'filters' | 'max_length';
  pager: 'cross_axis_alignment' | 'item_builder' | 'item_count_variable' | 'multi_page_scroll'
    | 'page_transformation' | 'scroll_axis_alignment';
  slider: 'is_enabled';
  state: 'action' | 'action_animation' | 'actions' | 'clip_to_bounds' | 'doubletap_actions' | 'longtap_actions';
  tabs: 'tab_title_delimiter';
  text: 'font_feature_settings' | 'image_builder' | 'range_builder' | 'tighten_width' | 'truncate' | 'truncate_policy';
  video: 'playback_speed';
}

type RemovedObjectFields<T, Profile extends DivProfile> = Extract<keyof T, 'scope_id' | PlatformFields
  | (Profile extends TvHomeDivProfile ? 'target' : never)>
  | (IsTextRange<T> extends true
    ? 'alignment_vertical' | 'baseline_offset' | 'font_feature_settings' | 'font_variation_settings' | 'font_weight_value' | 'mask'
      | (Profile extends TvHomeDivProfile ? 'font_family' : never)
    : never)
  | (T extends IDivAccessibility ? 'is_checked' | 'menu' : never)
  | (T extends IDivTextEllipsis ? 'image_builder' | 'range_builder' : never)
  | (T extends IDivTextImage
    ? 'accessibility' | 'alignment_vertical' | 'baseline_offset' | 'indexing_direction'
      | (Profile extends ChironDivProfile ? never : 'preload_required')
    : never)

type Replace<T, Fields> = Fields & Omit<T, keyof Fields>

type RequiredElementFields<T> = T extends { type: 'image' } ? 'image_url'
  : T extends { type: 'gif' } ? 'gif_url' : never

type RequiredObjectFields<T> = ('typed' extends keyof T ? 'log_id' : never)
  | (IsTextRange<T> extends true ? 'end' | 'start' : never)

type RequireFields<T, Keys extends PropertyKey> = Required<Pick<T, Extract<Keys, keyof T>>> & T

type SupportedTypedAction<Profile extends DivProfile> =
  | 'array_insert_value' | 'array_remove_value' | 'copy_to_clipboard' | 'focus_element' | 'set_variable'
  | (Profile extends ChironDivProfile ? 'clear_focus' : never)

interface TargetProfiles {
  chiron: ChironDivProfile;
  'tv-alice': TvAliceDivProfile;
  'tv-home': TvHomeDivProfile;
}

type TemplatesFor<Names extends string, Profile extends DivProfile> = Readonly<Record<string,
  DivTemplateFields<Wire<BuiltinDiv, Names, Profile>> | DivTemplateInstance<Names>
>>

type Wire<T, Templates extends string, Profile extends DivProfile> =
  unknown extends T ? JsonValue
    : T extends BuilderReference ? never
      : T extends OriginalExpression ? DivExpression
        : T extends TemplateBlock ? DivTemplateInstance<Templates>
          : T extends { type: 'animated' | 'cloud' | 'property' } ? never
            : T extends BuiltinDiv ? WireElement<T, Templates, Profile>
              : T extends readonly (infer Item)[] ? readonly Wire<Item, Templates, Profile>[]
                : T extends object ? keyof T extends never ? JsonObject
                  : RequireFields<Forbid<WireFields<T, Templates, Profile>,
                  RemovedObjectFields<T, Profile>>, RequiredObjectFields<T>>
                  : T

type WireElement<T extends BuiltinDiv, Templates extends string, Profile extends DivProfile> =
  T extends { type: 'switch' } ? never
    : Replace<RequireFields<
        Forbid<WireFields<T, Templates, Profile>, Extract<keyof T,
        DeviceElementFields<T, Profile> | ElementFields | PlatformFields>>,
        RequiredElementFields<T>
      >, { extensions?: readonly Profile['extension'][] }> extends infer Node
      ? T extends { type: 'custom' }
        ? Omit<Node, 'custom_props' | 'custom_type'> & Profile['custom']
        : T extends { type: 'video' }
          ? Replace<Node, { video_sources: NonEmpty<Wire<DivVideoSource, Templates, Profile>> }>
          : T extends { type: 'text' }
            ? Profile extends { unbound_text: true }
              ? Node extends { text: infer Text } ? Replace<Node, { text?: Text }> : Node
              : Node
            : Node
      : never

type WireFields<T, Templates extends string, Profile extends DivProfile> = {
  [K in keyof T as K extends '_props' ? never : K]: K extends 'typed'
    ? Wire<Extract<T[K], OriginalTypedAction & { type: SupportedTypedAction<Profile> }>, Templates, Profile>
    : Wire<T[K], Templates, Profile>;
}
