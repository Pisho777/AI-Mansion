class_name GraphicsSettingsPanel
extends PanelContainer

const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## Non-intrusive Graphics & Display Settings Overlay for AI MANSION (Godot 4.7).
## Exposes independent controls for Screen Mode / Resolution, Graphics Quality, and
## Rendering Style (Native 1:1 default vs optional Pixelated mode), with immediate preview & persistence.

signal apply_requested
signal reset_requested
## Frame-rate cap or performance overlay changed: applied at once.
signal frame_settings_changed
signal panel_visibility_changed(is_open: bool)

var _settings: GraphicsSettingsScript = null

var _style_opt: OptionButton
var _pixel_scale_opt: OptionButton
var _pixel_scale_row: HBoxContainer
var _display_opt: OptionButton
var _resolution_opt: OptionButton
var _quality_opt: OptionButton
var _msaa_opt: OptionButton
var _wind_opt: OptionButton
var _wind_speed_opt: OptionButton
var _time_mode_opt: OptionButton
var _time_speed_opt: OptionButton
var _fps_opt: OptionButton
var _fps_hint_lbl: Label
var _perf_chk: CheckButton
var _runtime_info_lbl: Label
var _apply_btn: Button
var _reset_btn: Button
var _close_btn: Button

var _ui_built: bool = false

func _ready() -> void:
	name = "GraphicsSettingsPanel"
	visible = false
	_build_ui()

func bind_settings(p_settings: GraphicsSettingsScript) -> void:
	_settings = p_settings
	sync_from_settings()

func open_panel() -> void:
	sync_from_settings()
	visible = true
	panel_visibility_changed.emit(true)

func close_panel() -> void:
	visible = false
	panel_visibility_changed.emit(false)

func update_runtime_summary(summary: Dictionary) -> void:
	if _runtime_info_lbl == null:
		return
	var win_sz: Variant = summary.get("window_size", Vector2i.ZERO)
	var vp_sz: Variant = summary.get("subviewport_size", Vector2i.ZERO)
	var mon_sz: Variant = summary.get("monitor_native", Vector2i.ZERO)
	var style_name := "Nativo 1:1" if str(summary.get("render_style", "native")) == "native" else "Pixelado (%dx)" % int(summary.get("pixel_scale", 3))
	_runtime_info_lbl.text = "Monitor: %s | Janela: %s | Viewport 3D: %s | Estilo: %s" % [
		str(mon_sz),
		str(win_sz),
		str(vp_sz),
		style_name,
	]

func sync_from_settings() -> void:
	if _settings == null or not _ui_built:
		return

	_select_by_metadata(_style_opt, _settings.render_style)
	_select_by_metadata(_pixel_scale_opt, _settings.pixel_scale)
	_select_by_metadata(_display_opt, _settings.display_mode)
	_select_by_metadata(_resolution_opt, _settings.resolution_preset)
	_select_by_metadata(_quality_opt, _settings.quality_preset)
	_select_by_metadata(_msaa_opt, _settings.msaa_override)
	_select_by_metadata(_wind_opt, _settings.wind_strength)
	_select_by_metadata(_wind_speed_opt, _settings.wind_speed)
	_select_by_metadata(_time_mode_opt, _settings.time_mode)
	_select_by_metadata(_time_speed_opt, _settings.time_speed)
	sync_frame_limit_controls()
	_refresh_pixel_scale_visibility()
	_refresh_time_speed_state()

func _build_ui() -> void:
	if _ui_built:
		return
	_ui_built = true

	anchor_left = 0.5
	anchor_top = 0.5
	anchor_right = 0.5
	anchor_bottom = 0.5
	offset_left = -235.0
	offset_top = -360.0
	offset_right = 235.0
	offset_bottom = 360.0

	var style := MansionNoirTheme.make_panel_style(MansionNoirTheme.SURFACE_OVERLAY_BG, 12, MansionNoirTheme.COLOR_BORDER_STRONG)
	style.set_border_width_all(2)
	style.set_corner_radius_all(10)
	style.set_content_margin_all(16)
	add_theme_stylebox_override("panel", style)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 10)
	add_child(root)

	var header := HBoxContainer.new()
	root.add_child(header)

	var title := Label.new()
	title.text = "Gráficos, Resolução & Tela [G]"
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.add_theme_font_size_override("font_size", 16)
	title.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	header.add_child(title)

	_close_btn = Button.new()
	_close_btn.text = "Fechar"
	_close_btn.pressed.connect(close_panel)
	header.add_child(_close_btn)

	root.add_child(HSeparator.new())

	# 1. Estilo de Renderização (independente)
	_style_opt = OptionButton.new()
	_style_opt.add_item("Resolução Nativa (Padrão)", 0)
	_style_opt.set_item_metadata(0, GraphicsSettingsScript.RENDER_STYLE_NATIVE)
	_style_opt.add_item("Modo Pixelado Retrô (Opcional)", 1)
	_style_opt.set_item_metadata(1, GraphicsSettingsScript.RENDER_STYLE_PIXELATED)
	_style_opt.item_selected.connect(func(_idx: int) -> void: _refresh_pixel_scale_visibility())
	root.add_child(_make_row("Estilo de Renderização:", _style_opt))

	# Sub-opção de escala pixelada
	_pixel_scale_opt = OptionButton.new()
	_pixel_scale_opt.add_item("Suave (÷2)", 0)
	_pixel_scale_opt.set_item_metadata(0, 2)
	_pixel_scale_opt.add_item("Clássico (÷3 — Padrão Anterior)", 1)
	_pixel_scale_opt.set_item_metadata(1, 3)
	_pixel_scale_opt.add_item("Intenso (÷4)", 2)
	_pixel_scale_opt.set_item_metadata(2, 4)
	_pixel_scale_row = _make_row("Escala Pixelada:", _pixel_scale_opt)
	root.add_child(_pixel_scale_row)

	# 2. Modo de Tela
	_display_opt = OptionButton.new()
	_display_opt.add_item("Janela", 0)
	_display_opt.set_item_metadata(0, GraphicsSettingsScript.DISPLAY_MODE_WINDOWED)
	_display_opt.add_item("Janela sem Bordas", 1)
	_display_opt.set_item_metadata(1, GraphicsSettingsScript.DISPLAY_MODE_BORDERLESS)
	_display_opt.add_item("Tela Cheia", 2)
	_display_opt.set_item_metadata(2, GraphicsSettingsScript.DISPLAY_MODE_FULLSCREEN)
	root.add_child(_make_row("Modo de Exibição:", _display_opt))

	# 3. Resolução de Tela
	_resolution_opt = OptionButton.new()
	for i in range(GraphicsSettingsScript.RESOLUTION_PRESETS.size()):
		var preset: Dictionary = GraphicsSettingsScript.RESOLUTION_PRESETS[i]
		_resolution_opt.add_item(str(preset["label"]), i)
		_resolution_opt.set_item_metadata(i, str(preset["id"]))
	root.add_child(_make_row("Resolução da Tela:", _resolution_opt))

	# 4. Qualidade Gráfica
	_quality_opt = OptionButton.new()
	var qdefs := [
		["Baixa (Leve)", GraphicsSettingsScript.QUALITY_LOW],
		["Média (Equilibrada)", GraphicsSettingsScript.QUALITY_MEDIUM],
		["Alta (Recomendada)", GraphicsSettingsScript.QUALITY_HIGH],
		["Ultra (Máxima Nitidez)", GraphicsSettingsScript.QUALITY_ULTRA],
	]
	for i in range(qdefs.size()):
		_quality_opt.add_item(qdefs[i][0], i)
		_quality_opt.set_item_metadata(i, qdefs[i][1])
	root.add_child(_make_row("Qualidade Gráfica:", _quality_opt))

	# 5. Antialiasing (MSAA)
	_msaa_opt = OptionButton.new()
	var mdefs := [
		["Automático (pelo preset)", "auto"],
		["Desligado", "off"],
		["MSAA 2x", "2x"],
		["MSAA 4x", "4x"],
		["MSAA 8x", "8x"],
	]
	for i in range(mdefs.size()):
		_msaa_opt.add_item(mdefs[i][0], i)
		_msaa_opt.set_item_metadata(i, mdefs[i][1])
	root.add_child(_make_row("Suavização (MSAA 3D):", _msaa_opt))

	# 6. Mundo: vento na grama e nas plantas (VIS-B)
	_wind_opt = OptionButton.new()
	for i in range(3):
		var wd: Array = [["Calmo", "calm"], ["Brisa (Padrão)", "breeze"], ["Ventania", "windy"]][i]
		_wind_opt.add_item(wd[0], i)
		_wind_opt.set_item_metadata(i, wd[1])
	root.add_child(_make_row("Vento na vegetação:", _wind_opt))
	_wind_speed_opt = OptionButton.new()
	for i in range(3):
		var sd: Array = [["Lento", "slow"], ["Normal", "normal"], ["Rápido", "fast"]][i]
		_wind_speed_opt.add_item(sd[0], i)
		_wind_speed_opt.set_item_metadata(i, sd[1])
	root.add_child(_make_row("Velocidade do vento:", _wind_speed_opt))

	# 7. Horário do mundo (VIS-D)
	_time_mode_opt = OptionButton.new()
	for i in range(2):
		var md: Array = [["Jogo (relógio próprio)", "game"], ["Tempo real (relógio do PC)", "realtime"]][i]
		_time_mode_opt.add_item(md[0], i)
		_time_mode_opt.set_item_metadata(i, md[1])
	_time_mode_opt.item_selected.connect(func(_idx: int) -> void: _on_time_option_changed())
	root.add_child(_make_row("Horário do mundo:", _time_mode_opt))
	_time_speed_opt = OptionButton.new()
	for i in range(4):
		var td: Array = [["Parado", "paused"], ["Lento (48 min/dia)", "slow"], ["Normal (24 min/dia)", "normal"], ["Rápido (6 min/dia)", "fast"]][i]
		_time_speed_opt.add_item(td[0], i)
		_time_speed_opt.set_item_metadata(i, td[1])
	_time_speed_opt.item_selected.connect(func(_idx: int) -> void: _on_time_option_changed())
	root.add_child(_make_row("Velocidade do dia (modo Jogo):", _time_speed_opt))

	# 8. Limite de FPS (PERF-001): aplicado na hora, independente do VSync.
	_fps_opt = OptionButton.new()
	for i in range(GraphicsSettingsScript.FPS_LIMIT_OPTIONS.size()):
		var fv: int = GraphicsSettingsScript.FPS_LIMIT_OPTIONS[i]
		_fps_opt.add_item(GraphicsSettingsScript.fps_option_label(fv), i)
		_fps_opt.set_item_metadata(i, fv)
	_fps_opt.item_selected.connect(func(_idx: int) -> void:
		if _settings == null:
			return
		_settings.max_fps = int(_selected_meta(_fps_opt, 0))
		frame_settings_changed.emit()
		sync_frame_limit_controls()
	)
	root.add_child(_make_row("Limite de FPS:", _fps_opt))
	_fps_hint_lbl = Label.new()
	_fps_hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_fps_hint_lbl.add_theme_font_size_override("font_size", 11)
	_fps_hint_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	root.add_child(_fps_hint_lbl)
	_perf_chk = CheckButton.new()
	_perf_chk.text = "Monitor de desempenho (diagnóstico, F3)"
	_perf_chk.toggled.connect(func(on: bool) -> void:
		if _settings == null or _settings.perf_overlay_enabled == on:
			return
		_settings.perf_overlay_enabled = on
		frame_settings_changed.emit()
	)
	root.add_child(_perf_chk)

	_runtime_info_lbl = Label.new()
	_runtime_info_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_runtime_info_lbl.add_theme_font_size_override("font_size", 11)
	_runtime_info_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	_runtime_info_lbl.text = "Monitor: — | Janela: — | Viewport 3D: —"
	root.add_child(_runtime_info_lbl)

	var actions := HBoxContainer.new()
	actions.add_theme_constant_override("separation", 8)
	root.add_child(actions)

	_reset_btn = Button.new()
	_reset_btn.text = "Restaurar Padrão"
	_reset_btn.pressed.connect(func() -> void: reset_requested.emit())
	actions.add_child(_reset_btn)

	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	actions.add_child(spacer)

	_apply_btn = Button.new()
	_apply_btn.text = "Aplicar & Salvar"
	_apply_btn.pressed.connect(_on_apply_pressed)
	actions.add_child(_apply_btn)

## Only the frame-cap controls (other unapplied edits in the panel are kept).
func sync_frame_limit_controls() -> void:
	if _settings == null or _fps_opt == null:
		return
	_select_by_metadata(_fps_opt, GraphicsSettingsScript.normalize_max_fps(_settings.max_fps))
	_fps_hint_lbl.text = "%s\n%s" % [_settings.describe_frame_limit(), "O FPS real também depende do hardware e da frequência do monitor; com VSync ligado, o monitor é o teto."]
	_perf_chk.set_pressed_no_signal(_settings.perf_overlay_enabled)

func _on_apply_pressed() -> void:
	if _settings != null:
		_settings.render_style = str(_selected_meta(_style_opt, GraphicsSettingsScript.RENDER_STYLE_NATIVE))
		_settings.pixel_scale = clampi(int(_selected_meta(_pixel_scale_opt, 3)), 2, 4)
		_settings.display_mode = str(_selected_meta(_display_opt, GraphicsSettingsScript.DISPLAY_MODE_WINDOWED))
		_settings.resolution_preset = str(_selected_meta(_resolution_opt, "native"))
		_settings.quality_preset = str(_selected_meta(_quality_opt, GraphicsSettingsScript.QUALITY_HIGH))
		_settings.msaa_override = str(_selected_meta(_msaa_opt, "auto"))
		_settings.wind_strength = str(_selected_meta(_wind_opt, "breeze"))
		_settings.wind_speed = str(_selected_meta(_wind_speed_opt, "normal"))
		_settings.time_mode = str(_selected_meta(_time_mode_opt, "game"))
		_settings.time_speed = str(_selected_meta(_time_speed_opt, "normal"))
	apply_requested.emit()

func _refresh_pixel_scale_visibility() -> void:
	if _pixel_scale_row == null or _style_opt == null:
		return
	var selected_style := str(_selected_meta(_style_opt, GraphicsSettingsScript.RENDER_STYLE_NATIVE))
	_pixel_scale_row.visible = (selected_style == GraphicsSettingsScript.RENDER_STYLE_PIXELATED)

func _refresh_time_speed_state() -> void:
	if _time_speed_opt == null or _time_mode_opt == null:
		return
	var is_realtime := str(_selected_meta(_time_mode_opt, "game")) == "realtime"
	_time_speed_opt.disabled = is_realtime

func _on_time_option_changed() -> void:
	_refresh_time_speed_state()
	if _settings != null:
		_settings.time_mode = str(_selected_meta(_time_mode_opt, "game"))
		_settings.time_speed = str(_selected_meta(_time_speed_opt, "normal"))
	apply_requested.emit()

func _make_row(label_text: String, ctrl: Control) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	var lbl := Label.new()
	lbl.text = label_text
	lbl.custom_minimum_size = Vector2(185, 0)
	lbl.add_theme_font_size_override("font_size", 13)
	row.add_child(lbl)
	ctrl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(ctrl)
	return row

func _select_by_metadata(opt: OptionButton, target: Variant) -> void:
	if opt == null:
		return
	for i in range(opt.item_count):
		if opt.get_item_metadata(i) == target:
			opt.select(i)
			return

func _selected_meta(opt: OptionButton, fallback: Variant) -> Variant:
	if opt == null or opt.selected < 0:
		return fallback
	return opt.get_item_metadata(opt.selected)
