class_name PauseMenuPanel
extends Control

## Elegante Menu de Pausa (ESC) para o Godot 4.7 — Ambiente B.
## Unifica Continuar, Configurações (Controles, Idioma, Gráficos, Áudio) e Sair
## com confirmação consciente de execuções ativas no backend sem interromper IAs.

signal resume_requested
signal graphics_apply_requested
signal graphics_reset_requested
## Frame-rate cap or performance overlay changed: applied at once, no "Aplicar" needed.
signal graphics_frame_settings_changed
signal preferences_sync_requested
signal shutdown_check_requested
signal quit_confirmed
signal panel_visibility_changed(is_open: bool)

const InputSettingsScript := preload("res://scripts/settings/input_settings.gd")
const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const AudioSettingsScript := preload("res://scripts/settings/audio_settings.gd")
const LocalizationScript := preload("res://scripts/i18n/localization_manager.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

var _i18n: LocalizationScript
var _input_settings: InputSettingsScript
var _graphics_settings: GraphicsSettingsScript
var _audio_settings: AudioSettingsScript

var _card: PanelContainer
var _root_stack: Control
var _main_view: VBoxContainer
var _settings_view: VBoxContainer
var _quit_view: VBoxContainer

var _pause_title: Label
var _pause_subtitle: Label
var _resume_btn: Button
var _settings_btn: Button
var _controls_shortcut_btn: Button
var _quit_btn: Button

var _settings_header_label: Label
var _settings_back_btn: Button
var _tabs: TabContainer

# Controls tab
var _controls_rows_box: VBoxContainer
var _controls_status_label: Label
var _capturing_action: String = ""
var _pending_bindings: Dictionary = {}
var _control_buttons: Dictionary = {}

# Language tab
var _lang_title: Label
var _lang_desc: Label
var _lang_opt: OptionButton
var _lang_status: Label

# Graphics tab
var _gfx_style_opt: OptionButton
var _gfx_pixel_row: HBoxContainer
var _gfx_pixel_opt: OptionButton
var _gfx_mode_opt: OptionButton
var _gfx_res_opt: OptionButton
var _gfx_quality_opt: OptionButton
var _gfx_shadow_opt: OptionButton
var _gfx_grass_opt: OptionButton
var _gfx_vsync_chk: CheckButton
var _gfx_fps_opt: OptionButton
var _gfx_fps_hint: Label
var _gfx_perf_chk: CheckButton
var _gfx_scale_slider: HSlider
var _gfx_scale_val: Label
var _gfx_fx_chk: CheckButton
var _gfx_msaa_opt: OptionButton
var _gfx_time_mode_opt: OptionButton
var _gfx_time_speed_opt: OptionButton
var _gfx_info_label: Label
var _gfx_apply_btn: Button
var _gfx_reset_btn: Button

# Audio tab
var _aud_enabled_chk: CheckButton
var _aud_master_slider: HSlider
var _aud_master_val: Label
var _aud_ambient_slider: HSlider
var _aud_ambient_val: Label
var _aud_sfx_slider: HSlider
var _aud_sfx_val: Label
var _aud_note: Label

# Quit confirmation view
var _quit_title: Label
var _quit_body: Label
var _quit_confirm_btn: Button
var _quit_cancel_btn: Button

var _built := false
var _last_shutdown_status: Dictionary = {}

func _ready() -> void:
	name = "PauseMenuPanel"
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	_build_ui()

func bind_systems(
	i18n: LocalizationScript,
	input_cfg: InputSettingsScript,
	gfx_cfg: GraphicsSettingsScript,
	aud_cfg: AudioSettingsScript
) -> void:
	_i18n = i18n
	_input_settings = input_cfg
	_graphics_settings = gfx_cfg
	_audio_settings = aud_cfg
	if _i18n != null and not _i18n.locale_changed.is_connected(_on_locale_changed):
		_i18n.locale_changed.connect(_on_locale_changed)
	_build_ui()
	_refresh_texts()
	sync_all_from_settings()

func open_menu(initial_view: String = "main", settings_tab: int = 0) -> void:
	_build_ui()
	_capturing_action = ""
	if _input_settings != null:
		_pending_bindings = _input_settings.bindings.duplicate()
	sync_all_from_settings()
	visible = true
	if initial_view == "settings":
		_show_subview("settings")
		_tabs.current_tab = clampi(settings_tab, 0, _tabs.get_tab_count() - 1)
	elif initial_view == "quit":
		_show_subview("quit")
		shutdown_check_requested.emit()
	else:
		_show_subview("main")
	panel_visibility_changed.emit(true)

func close_menu() -> void:
	_capturing_action = ""
	visible = false
	panel_visibility_changed.emit(false)

func handle_escape_key() -> bool:
	if not visible:
		return false
	if _capturing_action != "":
		_capturing_action = ""
		_refresh_control_rows()
		_controls_status_label.text = _t("controls.cancel")
		return true
	if _quit_view.visible or _settings_view.visible:
		_show_subview("main")
		return true
	close_menu()
	resume_requested.emit()
	return true

func is_capturing_key() -> bool:
	return visible and _capturing_action != ""

func _input(event: InputEvent) -> void:
	if not visible or _capturing_action == "":
		return
	if event is InputEventKey:
		var kev := event as InputEventKey
		if not kev.pressed or kev.echo:
			return
		var code := int(kev.keycode if kev.keycode != 0 else kev.physical_keycode)
		if code == KEY_ESCAPE:
			_capturing_action = ""
			_refresh_control_rows()
			_controls_status_label.text = _t("controls.cancel")
			get_viewport().set_input_as_handled()
			return
		if code > 0 and _input_settings != null:
			var conflict := ""
			for aid in _pending_bindings.keys():
				if str(aid) != _capturing_action and int(_pending_bindings[aid]) == code:
					conflict = str(aid)
					break
			if conflict != "":
				_controls_status_label.text = _t("controls.conflict", {
					"key": OS.get_keycode_string(code),
					"other": _t("controls.%s" % conflict),
				})
				_controls_status_label.add_theme_color_override("font_color", Color(1.0, 0.55, 0.50))
			else:
				_pending_bindings[_capturing_action] = code
				_controls_status_label.text = "%s -> %s" % [_t("controls.%s" % _capturing_action), OS.get_keycode_string(code)]
				_controls_status_label.add_theme_color_override("font_color", Color(0.65, 0.92, 0.72))
			_capturing_action = ""
			_refresh_control_rows()
			get_viewport().set_input_as_handled()

func update_shutdown_status(status: Dictionary) -> void:
	_last_shutdown_status = status
	_refresh_quit_copy()

func update_graphics_summary(summary: Dictionary) -> void:
	if _gfx_info_label == null:
		return
	var mon = summary.get("monitor_native", Vector2i.ZERO)
	var win = summary.get("window_size", Vector2i.ZERO)
	var sv = summary.get("subviewport_size", Vector2i.ZERO)
	var scale_pct := int(round(float(summary.get("render_scale", 1.0)) * 100.0))
	_gfx_info_label.text = "Monitor: %s | Janela: %s | 3D: %s | Escala: %d%%" % [
		str(mon), str(win), str(sv), scale_pct
	]

func sync_all_from_settings() -> void:
	if not _built:
		return
	if _input_settings != null:
		if _pending_bindings.is_empty():
			_pending_bindings = _input_settings.bindings.duplicate()
		_refresh_control_rows()
	if _i18n != null and _lang_opt != null:
		_lang_opt.selected = 1 if _i18n.current_locale == "en-US" else 0
	if _graphics_settings != null:
		_sync_graphics_controls()
	if _audio_settings != null:
		_sync_audio_controls()

func _sync_graphics_controls() -> void:
	_gfx_style_opt.selected = 1 if _graphics_settings.render_style == GraphicsSettingsScript.RENDER_STYLE_PIXELATED else 0
	_gfx_pixel_row.visible = (_gfx_style_opt.selected == 1)
	_gfx_pixel_opt.selected = clampi(_graphics_settings.pixel_scale - 2, 0, 2)
	match _graphics_settings.display_mode:
		GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS:
			_gfx_mode_opt.selected = 1
		GraphicsSettingsScript.DISPLAY_MODE_FULLSCREEN:
			_gfx_mode_opt.selected = 2
		_:
			_gfx_mode_opt.selected = 0

	var presets := GraphicsSettingsScript.RESOLUTION_PRESETS
	_gfx_res_opt.selected = 0
	for i in range(presets.size()):
		if str(presets[i]["id"]) == _graphics_settings.resolution_preset:
			_gfx_res_opt.selected = i
			break

	match _graphics_settings.quality_preset:
		GraphicsSettingsScript.QUALITY_LOW:
			_gfx_quality_opt.selected = 0
		GraphicsSettingsScript.QUALITY_MEDIUM:
			_gfx_quality_opt.selected = 1
		GraphicsSettingsScript.QUALITY_HIGH:
			_gfx_quality_opt.selected = 2
		GraphicsSettingsScript.QUALITY_ULTRA:
			_gfx_quality_opt.selected = 3
		_:
			_gfx_quality_opt.selected = 4

	match _graphics_settings.shadow_quality:
		"low":
			_gfx_shadow_opt.selected = 0
		"medium":
			_gfx_shadow_opt.selected = 1
		_:
			_gfx_shadow_opt.selected = 2

	_gfx_grass_opt.selected = maxi(0, GraphicsSettingsScript.GRASS_DENSITY_OPTIONS.find(_graphics_settings.grass_density))
	_gfx_vsync_chk.button_pressed = _graphics_settings.vsync_enabled
	sync_frame_limit_controls()
	_gfx_scale_slider.value = _graphics_settings.render_scale * 100.0
	_gfx_scale_val.text = "%d%%" % int(round(_graphics_settings.render_scale * 100.0))
	_gfx_fx_chk.button_pressed = _graphics_settings.visual_effects_enabled

	var msaa_idx := 0
	match _graphics_settings.msaa_override:
		"off": msaa_idx = 1
		"2x": msaa_idx = 2
		"4x": msaa_idx = 3
		"8x": msaa_idx = 4
	_gfx_msaa_opt.selected = msaa_idx

	if _gfx_time_mode_opt != null:
		_gfx_time_mode_opt.selected = 1 if _graphics_settings.time_mode == "realtime" else 0
	if _gfx_time_speed_opt != null:
		match _graphics_settings.time_speed:
			"paused": _gfx_time_speed_opt.selected = 0
			"slow": _gfx_time_speed_opt.selected = 1
			"fast": _gfx_time_speed_opt.selected = 3
			_: _gfx_time_speed_opt.selected = 2
		_gfx_time_speed_opt.disabled = (_graphics_settings.time_mode == "realtime")

func _sync_audio_controls() -> void:
	_aud_enabled_chk.button_pressed = _audio_settings.enabled
	_aud_master_slider.value = _audio_settings.master_volume * 100.0
	_aud_master_val.text = "%d%%" % int(round(_audio_settings.master_volume * 100.0))
	_aud_ambient_slider.value = _audio_settings.ambient_volume * 100.0
	_aud_ambient_val.text = "%d%%" % int(round(_audio_settings.ambient_volume * 100.0))
	_aud_sfx_slider.value = _audio_settings.sfx_volume * 100.0
	_aud_sfx_val.text = "%d%%" % int(round(_audio_settings.sfx_volume * 100.0))

func _t(key: String, vars: Dictionary = {}) -> String:
	return _i18n.t(key, vars) if _i18n != null else key

func _on_locale_changed(_loc: String) -> void:
	_refresh_texts()

func _refresh_texts() -> void:
	if not _built:
		return
	_pause_title.text = _t("pause.title")
	_pause_subtitle.text = _t("pause.subtitle")
	_resume_btn.text = _t("pause.resume")
	_settings_btn.text = _t("pause.settings")
	_controls_shortcut_btn.text = _t("pause.controls")
	_quit_btn.text = _t("pause.quit")
	_settings_header_label.text = _t("pause.settings")
	_settings_back_btn.text = _t("pause.back")
	if _tabs.get_tab_count() >= 4:
		_tabs.set_tab_title(0, _t("settings.tab.controls"))
		_tabs.set_tab_title(1, _t("settings.tab.language"))
		_tabs.set_tab_title(2, _t("settings.tab.graphics"))
		_tabs.set_tab_title(3, _t("settings.tab.audio"))
	_lang_title.text = _t("language.title")
	_lang_desc.text = _t("language.desc")
	_gfx_apply_btn.text = _t("graphics.apply")
	_gfx_reset_btn.text = _t("graphics.reset")
	_aud_enabled_chk.text = _t("audio.enabled")
	_aud_note.text = _t("audio.note")
	_quit_title.text = _t("quit.title")
	_quit_confirm_btn.text = _t("quit.confirm")
	_quit_cancel_btn.text = _t("quit.cancel")
	_refresh_control_rows()
	_refresh_quit_copy()

func _refresh_quit_copy() -> void:
	if _quit_body == null:
		return
	var turns := int(_last_shutdown_status.get("activeTurnsCount", 0))
	var tasks := int(_last_shutdown_status.get("runningTasksCount", 0))
	var approvals := int(_last_shutdown_status.get("pendingApprovalsCount", 0))
	var safe := bool(_last_shutdown_status.get("safeToQuit", true))
	if safe and turns == 0 and tasks == 0 and approvals == 0:
		_quit_body.text = _t("quit.safe_body")
		_quit_body.add_theme_color_override("font_color", Color(0.86, 0.88, 0.94))
	else:
		_quit_body.text = _t("quit.warning_active", {
			"turns": turns,
			"tasks": tasks,
			"approvals": approvals,
		}) + "\n\n" + _t("quit.safe_body")
		_quit_body.add_theme_color_override("font_color", Color(1.0, 0.78, 0.42))

func _show_subview(which: String) -> void:
	_main_view.visible = (which == "main")
	_settings_view.visible = (which == "settings")
	_quit_view.visible = (which == "quit")
	if which == "main":
		_card.custom_minimum_size = Vector2(460, 320)
	elif which == "quit":
		_card.custom_minimum_size = Vector2(520, 260)
	else:
		_card.custom_minimum_size = Vector2(760, 560)

func _build_ui() -> void:
	if _built:
		return
	_built = true

	var backdrop := ColorRect.new()
	backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	backdrop.color = Color(0.031, 0.035, 0.047, 0.70)
	add_child(backdrop)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)

	_card = PanelContainer.new()
	_card.custom_minimum_size = Vector2(460, 320)
	var style := MansionNoirTheme.make_panel_style(MansionNoirTheme.SURFACE_OVERLAY_BG, 12, MansionNoirTheme.COLOR_BORDER_STRONG)
	style.set_border_width_all(2)
	style.set_corner_radius_all(12)
	style.set_content_margin_all(22)
	_card.add_theme_stylebox_override("panel", style)
	center.add_child(_card)

	_root_stack = VBoxContainer.new()
	_root_stack.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_root_stack.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_card.add_child(_root_stack)

	# 1. Main Pause View
	_main_view = VBoxContainer.new()
	_main_view.add_theme_constant_override("separation", 12)
	_main_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_root_stack.add_child(_main_view)

	_pause_title = Label.new()
	_pause_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_pause_title.add_theme_font_size_override("font_size", 22)
	_pause_title.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	_main_view.add_child(_pause_title)

	_pause_subtitle = Label.new()
	_pause_subtitle.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_pause_subtitle.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_pause_subtitle.add_theme_font_size_override("font_size", 12)
	_pause_subtitle.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	_main_view.add_child(_pause_subtitle)

	_resume_btn = _make_menu_button(func() -> void:
		close_menu()
		resume_requested.emit()
	)
	_settings_btn = _make_menu_button(func() -> void:
		_show_subview("settings")
		_tabs.current_tab = 0
	)
	_controls_shortcut_btn = _make_menu_button(func() -> void:
		_show_subview("settings")
		_tabs.current_tab = 0
	)
	_quit_btn = _make_menu_button(func() -> void:
		_show_subview("quit")
		shutdown_check_requested.emit()
	)
	_main_view.add_child(_resume_btn)
	_main_view.add_child(_settings_btn)
	_main_view.add_child(_controls_shortcut_btn)
	_main_view.add_child(_quit_btn)

	# 2. Settings View (Tabbed inside same modal)
	_settings_view = VBoxContainer.new()
	_settings_view.visible = false
	_settings_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_settings_view.add_theme_constant_override("separation", 10)
	_root_stack.add_child(_settings_view)

	var sh_row := HBoxContainer.new()
	_settings_view.add_child(sh_row)
	_settings_header_label = Label.new()
	_settings_header_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_settings_header_label.add_theme_font_size_override("font_size", 18)
	_settings_header_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	sh_row.add_child(_settings_header_label)

	_settings_back_btn = Button.new()
	_settings_back_btn.pressed.connect(func() -> void:
		_capturing_action = ""
		_show_subview("main")
	)
	sh_row.add_child(_settings_back_btn)

	_tabs = TabContainer.new()
	_tabs.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_settings_view.add_child(_tabs)

	_build_controls_tab()
	_build_language_tab()
	_build_graphics_tab()
	_build_audio_tab()

	# 3. Quit Confirmation View
	_quit_view = VBoxContainer.new()
	_quit_view.visible = false
	_quit_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_quit_view.add_theme_constant_override("separation", 14)
	_root_stack.add_child(_quit_view)

	_quit_title = Label.new()
	_quit_title.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_quit_title.add_theme_font_size_override("font_size", 18)
	_quit_title.add_theme_color_override("font_color", MansionNoirTheme.STATUS_WARNING)
	_quit_view.add_child(_quit_title)

	_quit_body = Label.new()
	_quit_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_quit_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_quit_body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_quit_view.add_child(_quit_body)

	var q_btns := HBoxContainer.new()
	q_btns.alignment = BoxContainer.ALIGNMENT_CENTER
	q_btns.add_theme_constant_override("separation", 16)
	_quit_view.add_child(q_btns)

	_quit_cancel_btn = Button.new()
	_quit_cancel_btn.custom_minimum_size = Vector2(140, 36)
	_quit_cancel_btn.pressed.connect(func() -> void: _show_subview("main"))
	q_btns.add_child(_quit_cancel_btn)

	_quit_confirm_btn = Button.new()
	_quit_confirm_btn.custom_minimum_size = Vector2(160, 36)
	_quit_confirm_btn.pressed.connect(func() -> void: quit_confirmed.emit())
	q_btns.add_child(_quit_confirm_btn)

func _build_controls_tab() -> void:
	var tab := VBoxContainer.new()
	tab.name = "Controles"
	tab.add_theme_constant_override("separation", 8)
	_tabs.add_child(tab)

	var scroll := ScrollContainer.new()
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	tab.add_child(scroll)

	_controls_rows_box = VBoxContainer.new()
	_controls_rows_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_controls_rows_box.add_theme_constant_override("separation", 6)
	scroll.add_child(_controls_rows_box)

	_controls_status_label = Label.new()
	_controls_status_label.add_theme_font_size_override("font_size", 12)
	_controls_status_label.text = ""
	tab.add_child(_controls_status_label)

	var footer := HBoxContainer.new()
	footer.add_theme_constant_override("separation", 10)
	tab.add_child(footer)

	var reset_btn := Button.new()
	reset_btn.text = "Restaurar Padrão"
	reset_btn.pressed.connect(func() -> void:
		if _input_settings != null:
			_input_settings.reset_defaults(true)
			_input_settings.save_to_disk()
			_pending_bindings = _input_settings.bindings.duplicate()
			_refresh_control_rows()
			_controls_status_label.text = _t("controls.saved")
			preferences_sync_requested.emit()
	)
	footer.add_child(reset_btn)

	var cancel_btn := Button.new()
	cancel_btn.text = "Descartar Alterações"
	cancel_btn.pressed.connect(func() -> void:
		_capturing_action = ""
		if _input_settings != null:
			_pending_bindings = _input_settings.bindings.duplicate()
		_refresh_control_rows()
		_controls_status_label.text = ""
	)
	footer.add_child(cancel_btn)

	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	footer.add_child(spacer)

	var save_btn := Button.new()
	save_btn.text = "Salvar Controles"
	save_btn.pressed.connect(func() -> void:
		if _input_settings == null:
			return
		for aid in _pending_bindings.keys():
			_input_settings.bindings[aid] = int(_pending_bindings[aid])
		_input_settings.apply_to_input_map()
		_input_settings.save_to_disk()
		_controls_status_label.text = _t("controls.saved")
		_controls_status_label.add_theme_color_override("font_color", Color(0.65, 0.92, 0.72))
		preferences_sync_requested.emit()
	)
	footer.add_child(save_btn)

func _refresh_control_rows() -> void:
	if _controls_rows_box == null:
		return
	for ch in _controls_rows_box.get_children():
		ch.queue_free()
	_control_buttons.clear()

	for def in InputSettingsScript.ACTION_DEFINITIONS:
		var aid := str(def["id"])
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 8)
		_controls_rows_box.add_child(row)

		var lbl := Label.new()
		lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lbl.text = _t(str(def["label_key"]))
		row.add_child(lbl)

		var code := int(_pending_bindings.get(aid, int(def["default_keycode"])))
		var btn := Button.new()
		btn.custom_minimum_size = Vector2(180, 28)
		var key_text := OS.get_keycode_string(code) if code > 0 else _t("controls.unbound")
		btn.text = _t("controls.press_key") if _capturing_action == aid else key_text
		btn.pressed.connect(func() -> void:
			_capturing_action = aid
			_controls_status_label.text = _t("controls.press_key")
			_controls_status_label.add_theme_color_override("font_color", Color(0.95, 0.85, 0.56))
			_refresh_control_rows()
		)
		row.add_child(btn)
		_control_buttons[aid] = btn

func _build_language_tab() -> void:
	var tab := VBoxContainer.new()
	tab.name = "Idioma"
	tab.add_theme_constant_override("separation", 12)
	_tabs.add_child(tab)

	_lang_title = Label.new()
	_lang_title.add_theme_font_size_override("font_size", 15)
	tab.add_child(_lang_title)

	_lang_desc = Label.new()
	_lang_desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_lang_desc.add_theme_color_override("font_color", Color(0.78, 0.81, 0.88))
	tab.add_child(_lang_desc)

	_lang_opt = OptionButton.new()
	_lang_opt.add_item("Português (Brasil)", 0)
	_lang_opt.add_item("English (US)", 1)
	_lang_opt.item_selected.connect(func(idx: int) -> void:
		if _i18n != null:
			_i18n.set_locale("en-US" if idx == 1 else "pt-BR", true)
			_lang_status.text = _t("language.applied")
			preferences_sync_requested.emit()
	)
	tab.add_child(_lang_opt)

	_lang_status = Label.new()
	_lang_status.add_theme_color_override("font_color", Color(0.65, 0.92, 0.72))
	tab.add_child(_lang_status)

func _build_graphics_tab() -> void:
	var scroll := ScrollContainer.new()
	scroll.name = "Gráficos"
	_tabs.add_child(scroll)

	var tab := VBoxContainer.new()
	tab.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tab.add_theme_constant_override("separation", 8)
	scroll.add_child(tab)

	_gfx_style_opt = OptionButton.new()
	_gfx_style_opt.add_item("Resolução Nativa 1:1 (Padrão)", 0)
	_gfx_style_opt.add_item("Modo Pixelado Retrô (Opcional)", 1)
	_gfx_style_opt.item_selected.connect(func(idx: int) -> void:
		_gfx_pixel_row.visible = (idx == 1)
	)
	tab.add_child(_make_labeled_row("Estilo de Renderização:", _gfx_style_opt))

	_gfx_pixel_opt = OptionButton.new()
	_gfx_pixel_opt.add_item("2x Pixelado", 0)
	_gfx_pixel_opt.add_item("3x Clássico", 1)
	_gfx_pixel_opt.add_item("4x Forte", 2)
	_gfx_pixel_row = _make_labeled_row("Fator de Pixelização:", _gfx_pixel_opt)
	tab.add_child(_gfx_pixel_row)

	_gfx_mode_opt = OptionButton.new()
	_gfx_mode_opt.add_item("Janela", 0)
	_gfx_mode_opt.add_item("Janela sem Bordas", 1)
	_gfx_mode_opt.add_item("Tela Cheia", 2)
	tab.add_child(_make_labeled_row("Modo de Exibição:", _gfx_mode_opt))

	_gfx_res_opt = OptionButton.new()
	for idx in range(GraphicsSettingsScript.RESOLUTION_PRESETS.size()):
		_gfx_res_opt.add_item(str(GraphicsSettingsScript.RESOLUTION_PRESETS[idx]["label"]), idx)
	tab.add_child(_make_labeled_row("Resolução:", _gfx_res_opt))

	_gfx_quality_opt = OptionButton.new()
	_gfx_quality_opt.add_item("Baixo", 0)
	_gfx_quality_opt.add_item("Médio", 1)
	_gfx_quality_opt.add_item("Alto (Padrão)", 2)
	_gfx_quality_opt.add_item("Ultra", 3)
	_gfx_quality_opt.add_item("Personalizado", 4)
	_gfx_quality_opt.item_selected.connect(func(idx: int) -> void:
		if idx < 4:
			_gfx_scale_slider.value = 100.0
			_gfx_scale_val.text = "100%"
	)
	tab.add_child(_make_labeled_row("Qualidade Gráfica:", _gfx_quality_opt))

	_gfx_shadow_opt = OptionButton.new()
	_gfx_shadow_opt.add_item("Baixa (1024px)", 0)
	_gfx_shadow_opt.add_item("Média (2048px)", 1)
	_gfx_shadow_opt.add_item("Alta (4096px)", 2)
	_gfx_shadow_opt.item_selected.connect(func(_idx: int) -> void:
		_gfx_quality_opt.selected = 4
	)
	tab.add_child(_make_labeled_row("Sombras:", _gfx_shadow_opt))

	_gfx_grass_opt = OptionButton.new()
	var grass_labels := ["50% (Leve)", "100% (Padrão)", "150% (Alta)", "200% (Muito Alta)", "300% (Máxima)"]
	for i in range(grass_labels.size()):
		_gfx_grass_opt.add_item(grass_labels[i], i)
	tab.add_child(_make_labeled_row("Densidade da Grama:", _gfx_grass_opt))

	_gfx_vsync_chk = CheckButton.new()
	_gfx_vsync_chk.text = "VSync (Sincronização Vertical)"
	tab.add_child(_gfx_vsync_chk)

	_gfx_fps_opt = OptionButton.new()
	for i in range(GraphicsSettingsScript.FPS_LIMIT_OPTIONS.size()):
		var v: int = GraphicsSettingsScript.FPS_LIMIT_OPTIONS[i]
		_gfx_fps_opt.add_item(GraphicsSettingsScript.fps_option_label(v), i)
		_gfx_fps_opt.set_item_metadata(i, v)
	_gfx_fps_opt.item_selected.connect(func(idx: int) -> void:
		if _graphics_settings == null:
			return
		_graphics_settings.max_fps = int(_gfx_fps_opt.get_item_metadata(idx))
		graphics_frame_settings_changed.emit()
		sync_frame_limit_controls()
	)
	tab.add_child(_make_labeled_row("Limite de FPS:", _gfx_fps_opt))

	_gfx_fps_hint = Label.new()
	_gfx_fps_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_gfx_fps_hint.add_theme_font_size_override("font_size", 11)
	_gfx_fps_hint.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	tab.add_child(_gfx_fps_hint)

	_gfx_perf_chk = CheckButton.new()
	_gfx_perf_chk.text = "Monitor de desempenho (diagnóstico, F3)"
	_gfx_perf_chk.toggled.connect(func(on: bool) -> void:
		if _graphics_settings == null or _graphics_settings.perf_overlay_enabled == on:
			return
		_graphics_settings.perf_overlay_enabled = on
		graphics_frame_settings_changed.emit()
	)
	tab.add_child(_gfx_perf_chk)

	_gfx_fx_chk = CheckButton.new()
	_gfx_fx_chk.text = "Efeitos Visuais (SSAO / Glow / FXAA)"
	_gfx_fx_chk.toggled.connect(func(_on: bool) -> void:
		_gfx_quality_opt.selected = 4
	)
	tab.add_child(_gfx_fx_chk)

	var scale_box := HBoxContainer.new()
	scale_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_gfx_scale_slider = HSlider.new()
	_gfx_scale_slider.min_value = 70.0
	_gfx_scale_slider.max_value = 100.0
	_gfx_scale_slider.step = 5.0
	_gfx_scale_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_gfx_scale_slider.value_changed.connect(func(v: float) -> void:
		_gfx_scale_val.text = "%d%%" % int(round(v))
		if v < 100.0:
			_gfx_quality_opt.selected = 4
	)
	_gfx_scale_val = Label.new()
	_gfx_scale_val.custom_minimum_size = Vector2(48, 0)
	scale_box.add_child(_gfx_scale_slider)
	scale_box.add_child(_gfx_scale_val)
	tab.add_child(_make_labeled_row("Escala 3D:", scale_box))

	_gfx_msaa_opt = OptionButton.new()
	_gfx_msaa_opt.add_item("Automático (Preset)", 0)
	_gfx_msaa_opt.add_item("Desligado", 1)
	_gfx_msaa_opt.add_item("MSAA 2x", 2)
	_gfx_msaa_opt.add_item("MSAA 4x", 3)
	_gfx_msaa_opt.add_item("MSAA 8x", 4)
	tab.add_child(_make_labeled_row("MSAA 3D:", _gfx_msaa_opt))

	_gfx_time_mode_opt = OptionButton.new()
	_gfx_time_mode_opt.add_item("Ciclo do Jogo", 0)
	_gfx_time_mode_opt.set_item_metadata(0, "game")
	_gfx_time_mode_opt.add_item("Sincronizado com Horário Real", 1)
	_gfx_time_mode_opt.set_item_metadata(1, "realtime")
	_gfx_time_mode_opt.item_selected.connect(func(_idx: int) -> void:
		_on_pause_time_setting_changed()
	)
	tab.add_child(_make_labeled_row("Modo de Horário:", _gfx_time_mode_opt))

	_gfx_time_speed_opt = OptionButton.new()
	_gfx_time_speed_opt.add_item("Pausado", 0)
	_gfx_time_speed_opt.set_item_metadata(0, "paused")
	_gfx_time_speed_opt.add_item("Lento", 1)
	_gfx_time_speed_opt.set_item_metadata(1, "slow")
	_gfx_time_speed_opt.add_item("Normal", 2)
	_gfx_time_speed_opt.set_item_metadata(2, "normal")
	_gfx_time_speed_opt.add_item("Rápido", 3)
	_gfx_time_speed_opt.set_item_metadata(3, "fast")
	_gfx_time_speed_opt.item_selected.connect(func(_idx: int) -> void:
		_on_pause_time_setting_changed()
	)
	tab.add_child(_make_labeled_row("Velocidade do Ciclo:", _gfx_time_speed_opt))

	_gfx_info_label = Label.new()
	_gfx_info_label.add_theme_font_size_override("font_size", 11)
	_gfx_info_label.add_theme_color_override("font_color", Color(0.65, 0.85, 0.96))
	tab.add_child(_gfx_info_label)

	var btns := HBoxContainer.new()
	btns.add_theme_constant_override("separation", 10)
	tab.add_child(btns)
	_gfx_reset_btn = Button.new()
	_gfx_reset_btn.pressed.connect(func() -> void: graphics_reset_requested.emit())
	btns.add_child(_gfx_reset_btn)
	var sp := Control.new()
	sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btns.add_child(sp)
	_gfx_apply_btn = Button.new()
	_gfx_apply_btn.pressed.connect(_on_graphics_apply_clicked)
	btns.add_child(_gfx_apply_btn)

func sync_frame_limit_controls() -> void:
	if _graphics_settings == null or _gfx_fps_opt == null:
		return
	var cur := GraphicsSettingsScript.normalize_max_fps(_graphics_settings.max_fps)
	for i in range(_gfx_fps_opt.item_count):
		if int(_gfx_fps_opt.get_item_metadata(i)) == cur:
			_gfx_fps_opt.selected = i
	_gfx_fps_hint.text = "%s\n%s" % [_graphics_settings.describe_frame_limit(), "O FPS real também depende do hardware e da frequência do monitor; com VSync ligado, o monitor é o teto."]
	_gfx_perf_chk.set_pressed_no_signal(_graphics_settings.perf_overlay_enabled)


func _on_graphics_apply_clicked() -> void:
	if _graphics_settings == null:
		return
	_graphics_settings.render_style = GraphicsSettingsScript.RENDER_STYLE_PIXELATED if _gfx_style_opt.selected == 1 else GraphicsSettingsScript.RENDER_STYLE_NATIVE
	_graphics_settings.pixel_scale = _gfx_pixel_opt.selected + 2
	match _gfx_mode_opt.selected:
		1: _graphics_settings.display_mode = GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS
		2: _graphics_settings.display_mode = GraphicsSettingsScript.DISPLAY_MODE_FULLSCREEN
		_: _graphics_settings.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
	var presets := GraphicsSettingsScript.RESOLUTION_PRESETS
	_graphics_settings.resolution_preset = str(presets[clampi(_gfx_res_opt.selected, 0, presets.size() - 1)]["id"])
	match _gfx_quality_opt.selected:
		0: _graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_LOW
		1: _graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_MEDIUM
		2: _graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_HIGH
		3: _graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_ULTRA
		_: _graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_CUSTOM
	_graphics_settings.shadow_quality = ["low", "medium", "high"][clampi(_gfx_shadow_opt.selected, 0, 2)]
	_graphics_settings.grass_density = GraphicsSettingsScript.GRASS_DENSITY_OPTIONS[clampi(_gfx_grass_opt.selected, 0, 4)]
	_graphics_settings.vsync_enabled = _gfx_vsync_chk.button_pressed
	_graphics_settings.visual_effects_enabled = _gfx_fx_chk.button_pressed
	_graphics_settings.render_scale = clampf(_gfx_scale_slider.value / 100.0, 0.7, 1.0)
	_graphics_settings.msaa_override = ["auto", "off", "2x", "4x", "8x"][clampi(_gfx_msaa_opt.selected, 0, 4)]
	if _gfx_time_mode_opt != null:
		_graphics_settings.time_mode = "realtime" if _gfx_time_mode_opt.selected == 1 else "game"
	if _gfx_time_speed_opt != null:
		_graphics_settings.time_speed = ["paused", "slow", "normal", "fast"][clampi(_gfx_time_speed_opt.selected, 0, 3)]
		_gfx_time_speed_opt.disabled = (_graphics_settings.time_mode == "realtime")
	graphics_apply_requested.emit()
	preferences_sync_requested.emit()

func _on_pause_time_setting_changed() -> void:
	var mode_str: String = "realtime" if (_gfx_time_mode_opt != null and _gfx_time_mode_opt.selected == 1) else "game"
	var speed_str: String = str(["paused", "slow", "normal", "fast"][clampi(_gfx_time_speed_opt.selected if _gfx_time_speed_opt != null else 2, 0, 3)])
	if _gfx_time_speed_opt != null:
		_gfx_time_speed_opt.disabled = (mode_str == "realtime")
	if _graphics_settings != null:
		_graphics_settings.time_mode = mode_str
		_graphics_settings.time_speed = speed_str
		graphics_apply_requested.emit()
		preferences_sync_requested.emit()

func _build_audio_tab() -> void:
	var tab := VBoxContainer.new()
	tab.name = "Áudio"
	tab.add_theme_constant_override("separation", 12)
	_tabs.add_child(tab)

	_aud_enabled_chk = CheckButton.new()
	_aud_enabled_chk.toggled.connect(func(on: bool) -> void:
		if _audio_settings != null:
			_audio_settings.enabled = on
			_audio_settings.apply()
			_audio_settings.save_to_disk()
			preferences_sync_requested.emit()
	)
	tab.add_child(_aud_enabled_chk)

	_aud_master_slider = HSlider.new()
	_aud_master_slider.min_value = 0.0
	_aud_master_slider.max_value = 100.0
	_aud_master_slider.step = 5.0
	_aud_master_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_aud_master_val = Label.new()
	_aud_master_val.custom_minimum_size = Vector2(48, 0)
	_aud_master_slider.value_changed.connect(func(v: float) -> void:
		_aud_master_val.text = "%d%%" % int(round(v))
		if _audio_settings != null:
			_audio_settings.master_volume = v / 100.0
			_audio_settings.apply()
			_audio_settings.save_to_disk()
			preferences_sync_requested.emit()
	)
	var m_box := HBoxContainer.new()
	m_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	m_box.add_child(_aud_master_slider)
	m_box.add_child(_aud_master_val)
	tab.add_child(_make_labeled_row("Volume Geral:", m_box))

	_aud_ambient_slider = HSlider.new()
	_aud_ambient_slider.min_value = 0.0
	_aud_ambient_slider.max_value = 100.0
	_aud_ambient_slider.step = 5.0
	_aud_ambient_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_aud_ambient_val = Label.new()
	_aud_ambient_val.custom_minimum_size = Vector2(48, 0)
	_aud_ambient_slider.value_changed.connect(func(v: float) -> void:
		_aud_ambient_val.text = "%d%%" % int(round(v))
		if _audio_settings != null:
			_audio_settings.ambient_volume = v / 100.0
			_audio_settings.apply()
			_audio_settings.save_to_disk()
			preferences_sync_requested.emit()
	)
	var a_box := HBoxContainer.new()
	a_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	a_box.add_child(_aud_ambient_slider)
	a_box.add_child(_aud_ambient_val)
	tab.add_child(_make_labeled_row("Som Ambiente:", a_box))

	_aud_sfx_slider = HSlider.new()
	_aud_sfx_slider.min_value = 0.0
	_aud_sfx_slider.max_value = 100.0
	_aud_sfx_slider.step = 5.0
	_aud_sfx_slider.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_aud_sfx_val = Label.new()
	_aud_sfx_val.custom_minimum_size = Vector2(48, 0)
	_aud_sfx_slider.value_changed.connect(func(v: float) -> void:
		_aud_sfx_val.text = "%d%%" % int(round(v))
		if _audio_settings != null:
			_audio_settings.sfx_volume = v / 100.0
			_audio_settings.apply()
			_audio_settings.save_to_disk()
			preferences_sync_requested.emit()
	)
	var s_box := HBoxContainer.new()
	s_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	s_box.add_child(_aud_sfx_slider)
	s_box.add_child(_aud_sfx_val)
	tab.add_child(_make_labeled_row("Efeitos Sonoros (SFX):", s_box))

	_aud_note = Label.new()
	_aud_note.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_aud_note.add_theme_font_size_override("font_size", 11)
	_aud_note.add_theme_color_override("font_color", Color(0.68, 0.72, 0.80))
	tab.add_child(_aud_note)

func _make_menu_button(on_press: Callable) -> Button:
	var btn := Button.new()
	btn.custom_minimum_size = Vector2(0, 40)
	btn.pressed.connect(on_press)
	return btn

func _make_labeled_row(label_text: String, ctrl: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	var lbl := Label.new()
	lbl.text = label_text
	lbl.custom_minimum_size = Vector2(180, 0)
	row.add_child(lbl)
	ctrl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(ctrl)
	return row
