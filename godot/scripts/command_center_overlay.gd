class_name CommandCenterOverlay
extends Control

## Companion Central Coordinator & Lightweight Backend Summary Overlay (TAB) for Godot 4.7.
## Never duplicates administrative business rules or React CRUD forms in GDScript:
## triggers Electron's full React Central window via LocalBridgeServer when available,
## and renders a clean read-only status/quick-jump view in isolated/headless mode.

signal overlay_visibility_changed(is_open: bool)
signal open_chat_requested(character_id: String)
signal close_central_requested

const BackendClientScript := preload("res://scripts/backend_client.gd")
const LocalizationScript := preload("res://scripts/i18n/localization_manager.gd")
const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")
const BACKDROP_BLUR_SHADER := preload("res://shaders/central_backdrop_blur.gdshader")

var _client: BackendClientScript = null
var _i18n: LocalizationScript = null
var _companion_open: bool = false
var _companion_requested: bool = false

var _backdrop: ColorRect
var _card: PanelContainer
var _title_label: Label
var _subtitle_label: Label
var _stats_label: Label
var _return_btn: Button
var _refresh_btn: Button

var _built := false

func _ready() -> void:
	name = "CommandCenterOverlay"
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	_build_ui()

func bind_systems(client: BackendClientScript, i18n: LocalizationScript) -> void:
	_client = client
	_i18n = i18n
	if _client != null:
		if not _client.snapshot_received.is_connected(_on_snapshot_received):
			_client.snapshot_received.connect(_on_snapshot_received)
		if _client.has_signal("central_state_changed") and not _client.central_state_changed.is_connected(_on_central_state_changed):
			_client.central_state_changed.connect(_on_central_state_changed)
	if _i18n != null and not _i18n.locale_changed.is_connected(_on_locale_changed):
		_i18n.locale_changed.connect(_on_locale_changed)
	_build_ui()
	_refresh_copy()

func toggle_central() -> void:
	# TAB pressed inside Godot means the world has focus. When the Electron Central is already
	# open behind it, bring it back to the front instead of closing it (it closes from its own
	# window or from "Voltar ao mundo").
	if visible and _companion_open:
		open_overlay()
	elif visible:
		close_overlay(true)
	else:
		open_overlay()

func open_overlay(initial_tab: String = "", initial_agent_id: String = "") -> void:
	_build_ui()
	visible = true
	var has_backend := _client != null and _client.is_backend_connected
	_companion_requested = has_backend
	if _card != null:
		_card.visible = not has_backend
	overlay_visibility_changed.emit(true)
	if has_backend:
		_client.toggle_central_window(true, initial_tab, initial_agent_id)
		_client.fetch_snapshot()
	_refresh_copy()

func close_overlay(notify_backend: bool = true) -> void:
	if not visible:
		return
	visible = false
	_companion_open = false
	_companion_requested = false
	if _card != null:
		_card.visible = false
	if notify_backend and _client != null and _client.is_backend_connected:
		_client.toggle_central_window(false)
	overlay_visibility_changed.emit(false)

func _on_central_state_changed(state: Dictionary) -> void:
	var is_open := bool(state.get("open", false))
	var host_avail := bool(state.get("companionHostAvailable", false))
	_companion_open = is_open and host_avail
	if not is_open:
		_companion_requested = false
	if _card != null:
		_card.visible = is_open and not host_avail and not _companion_requested
	if is_open != visible:
		visible = is_open
		overlay_visibility_changed.emit(visible)
	_refresh_copy()

func _on_snapshot_received(snap: Dictionary) -> void:
	if not visible:
		return
	var chars := BackendClientScript.safe_array(snap, "characters")
	var tasks := BackendClientScript.safe_array(snap, "tasks")
	var approvals := BackendClientScript.safe_array(snap, "pendingApprovals")
	var connected_cnt := 0
	var busy_cnt := 0
	for ch in chars:
		if ch is Dictionary:
			if BackendClientScript.safe_bool(ch, "connected", false):
				connected_cnt += 1
			if BackendClientScript.safe_bool(ch, "busy", false):
				busy_cnt += 1
	var running_tasks := 0
	for t in tasks:
		if t is Dictionary and BackendClientScript.safe_str(t, "status") == "running":
			running_tasks += 1
	if _stats_label != null:
		_stats_label.text = "Agentes conectados: %d/%d   |   Ocupados: %d   |   Tarefas em execução: %d   |   Aprovações pendentes: %d" % [
			connected_cnt,
			chars.size(),
			busy_cnt,
			running_tasks,
			approvals.size(),
		]

func _on_locale_changed(_loc: String) -> void:
	_refresh_copy()

func _t(key: String) -> String:
	return _i18n.t(key) if _i18n != null else key

func _refresh_copy() -> void:
	if not _built:
		return
	if _companion_open:
		_title_label.text = _t("central.banner_title")
		_subtitle_label.text = _t("central.banner_hint")
	else:
		_title_label.text = _t("central.fallback_title")
		_subtitle_label.text = _t("central.fallback_subtitle")
	_return_btn.text = _t("central.return_world")
	_refresh_btn.text = _t("central.refresh")
	if _client != null and not _client.last_snapshot.is_empty():
		_on_snapshot_received(_client.last_snapshot)

func _build_ui() -> void:
	if _built:
		return
	_built = true

	_backdrop = ColorRect.new()
	_backdrop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_backdrop.color = Color(0.031, 0.035, 0.047, 1.0)
	var blur_mat := ShaderMaterial.new()
	blur_mat.shader = BACKDROP_BLUR_SHADER
	_backdrop.material = blur_mat
	add_child(_backdrop)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(center)

	_card = PanelContainer.new()
	_card.visible = false
	_card.custom_minimum_size = Vector2(620, 240)
	var style := MansionNoirTheme.make_panel_style(MansionNoirTheme.SURFACE_OVERLAY_BG, 12, MansionNoirTheme.COLOR_BORDER_STRONG)
	style.set_border_width_all(2)
	style.set_corner_radius_all(12)
	style.set_content_margin_all(22)
	_card.add_theme_stylebox_override("panel", style)
	center.add_child(_card)

	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	_card.add_child(vbox)

	_title_label = Label.new()
	_title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_title_label.add_theme_font_size_override("font_size", 20)
	_title_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	vbox.add_child(_title_label)

	_subtitle_label = Label.new()
	_subtitle_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_subtitle_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_subtitle_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
	vbox.add_child(_subtitle_label)

	_stats_label = Label.new()
	_stats_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_stats_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_stats_label.add_theme_font_size_override("font_size", 13)
	_stats_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_INFO)
	_stats_label.text = "Aguardando snapshot do backend..."
	vbox.add_child(_stats_label)

	var btns := HBoxContainer.new()
	btns.alignment = BoxContainer.ALIGNMENT_CENTER
	btns.add_theme_constant_override("separation", 12)
	vbox.add_child(btns)

	_refresh_btn = Button.new()
	_refresh_btn.custom_minimum_size = Vector2(120, 34)
	_refresh_btn.pressed.connect(func() -> void:
		if _client != null:
			_client.fetch_snapshot()
	)
	btns.add_child(_refresh_btn)

	_return_btn = Button.new()
	_return_btn.custom_minimum_size = Vector2(180, 34)
	_return_btn.pressed.connect(func() -> void:
		close_overlay(true)
		close_central_requested.emit()
	)
	btns.add_child(_return_btn)
