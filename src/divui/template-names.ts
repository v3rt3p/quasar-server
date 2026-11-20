// Template names are scoped to their source. A known name is not proof that a card can resolve it.

/** Names found in global-template bodies shipped in Chiron launcher assets. Cache population is card-dependent. */
export type ChironBundledGlobalTemplateName =
  | 'browser_skeleton_global_template'
  | 'close_button_wrapper_global_template'
  | 'icon_type_alice_logo_global_template'
  | 'icon_type_music_logo_global_template'
  | 'icon_type_smart_home_logo_global_template'
  | 'icon_type_wave_mini_icon_global_template'
  | 'icon_type_wave_pause_global_template'
  | 'icon_type_wave_play_global_template'
  | 'music_album_gallery_item_new_global_template'
  | 'music_album_skeleton_content_global_template'
  | 'music_artist_gallery_item_new_global_template'
  | 'music_artist_skeleton_content_global_template'
  | 'music_cover_global_template'
  | 'music_playlist_gallery_item_new_global_template'
  | 'music_playlist_skeleton_content_global_template'
  | 'music_skeleton_blank_global_template'
  | 'music_track_gallery_item_cover_global_template'
  | 'music_track_gallery_item_info_global_template'
  | 'music_vertical_block_global_template'
  | 'music_vertical_skeleton_global_template'
  | 'my_wave_button_global_template'
  | 'skills_vertical_phrase_global_template'
  | 'skills_vertical_phrases_title_global_template'
  | 'weather_day_skeleton_global_template'
  | 'youtube_main_screen_skeleton_content_global_template'

export type ChironBundledTemplateName = ChironBundledGlobalTemplateName | DivKitWarmUpTemplateName

/** Historical renderer/source evidence; not a firmware availability guarantee. */
export type ChironSourceTemplateName =
  | 'back_image'
  | 'close_image'
  | 'default_loader_content'
  | 'dual_screen'
  | 'dual_screen_inverse'
  | 'dual_screen_with_orientation'
  | 'dual_screen_with_orientation_inverse'
  | 'label_text'
  | 'music_card'
  | 'music_card_with_subtitle'
  | 'music_loader'
  | 'music_playing'
  | 'smarthome_wv'
  | 'weatherCard'
  | 'weatherDayCard'
  | 'weekendDay'

/** Observed in a Chiron weather card; definition not found in the scanned assets or source. */
export type ChironWeatherObservedTemplateReference =
  | 'icon_type_weather_icon_winter_night_cloudy_global_template'

/** Local to warm_up_div.json, bundled in Chiron and TV Alice / ServicesIosdk. */
export type DivKitWarmUpTemplateName =
  | 'tv_text'
  | 'tv_text_18'
  | 'tv_text_21'
  | 'weather_gallery'
  | 'weather_gallery_icon'
  | 'weather_gallery_text'
  | 'weather_hour_card'
  | 'weather_now_card'
  | 'weather_now_card_text'
  | 'weather_splitter'

export type TvHomeBundledTemplateName =
  | TvHomeFeatureTemplateName
  | TvHomeInlineTemplateName
  | TvHomePromoblockTemplateName
  | TvHomeSportTemplateName

/** Keys of the TV Home Feature dictionary (div_home_templates_2.json). */
export type TvHomeFeatureTemplateName =
  | 'animated_text'
  | 'branch_image'
  | 'error_card'
  | 'f_button'
  | 'init_card'
  | 'rating_container'
  | 'std_button'

/** Names local to individual TV Home assets, including payment screens. */
export type TvHomeInlineTemplateName =
  | 'action_button'
  | 'add_new_card_method'
  | 'agreement_point'
  | 'base_button'
  | 'bind_button'
  | 'content_select_method_view'
  | 'header_button'
  | 'items_separator'
  | 'one_image_view'
  | 'pay_button'
  | 'sbp_image_view'
  | 'select_method_icon_selected_view'
  | 'text_stub'

/** Keys of the TV Home Promoblock dictionary (div_home_templates.json). */
export type TvHomePromoblockTemplateName =
  | 'animated_text'
  | 'base_button'
  | 'description'
  | 'error_card'
  | 'gradient_button'
  | 'init_card'
  | 'legal_logo'
  | 'meta'
  | 'promo_item'
  | 'rating'
  | 'std_button'
  | 'subscription'
  | 'thumbnail'
  | 'title'
  | 'title_image'

/** Keys of the bundled TV Home sport dictionary (div_sport_templates.json). */
export type TvHomeSportTemplateName =
  | 'animated_text'
  | 'branch_image'
  | 'error_card'
  | 'f_button'
  | 'init_card'
  | 'rating_container'
  | 'std_button'

/** Names local to YandexPayment assets. */
export type TvPaymentBundledTemplateName =
  | 'action_button'
  | 'add_new_card_method'
  | 'agreement_point'
  | 'base_button'
  | 'bind_button'
  | 'content_select_method_view'
  | 'header_button'
  | 'items_separator'
  | 'one_image_view'
  | 'pay_button'
  | 'sbp_image_view'
  | 'select_method_icon_selected_view'

/** Names local to TV Services assets, including gift promo and payment cards. */
export type TvServicesBundledTemplateName =
  | 'action_button'
  | 'add_new_card_method'
  | 'agreement_point'
  | 'base_button'
  | 'bind_button'
  | 'content_select_method_view'
  | 'header_button'
  | 'init_card'
  | 'items_separator'
  | 'one_image_view'
  | 'pay_button'
  | 'promo_button'
  | 'promo_card'
  | 'promo_description'
  | 'promo_hint'
  | 'promo_title'
  | 'sbp_image_view'
  | 'select_method_icon_selected_view'
  | 'std_button'
