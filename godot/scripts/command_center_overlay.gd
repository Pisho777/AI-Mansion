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
var _blur_panel: ColorRect
var _card: PanelContainer
var _title_label: Label
var _subtitle_label: Label
var _stats_label: Label
var _return_btn: Button
var _refresh_btn: Button

var _companion_bounds: Rect2 = Rect2()
var _has_companion_bounds: bool = false
var _companion_window_visible: bool = false
var _last_win_pos: Vector2i = Vector2i(-999999, -999999)
var _last_win_size: Vector2i = Vector2i(-1, -1)
var _last_vp_size: Vector2 = Vector2(-1.0, -1.0)
var _last_win_focused: bool = false

var _built := false

func _ready() -> void:
	name = "CommandCenterOverlay"
	visible = false
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	set_process(false)
	_build_ui()

func _process(_delta: float) -> void:
	if visible and _companion_open:
		_update_blur_panel_rect(false)

static func compute_viewport_blur_rect(screen_bounds: Rect2, win_pos: Vector2, win_size: Vector2, vp_size: Vector2) -> Rect2:
	if screen_bounds.size.x <= 0.0 or screen_bounds.size.y <= 0.0:
		return Rect2()
	if win_size.x <= 0.0 or win_size.y <= 0.0 or vp_size.x <= 0.0 or vp_size.y <= 0.0:
		return Rect2()
	var rel_min := screen_bounds.position - win_pos
	var rel_max := screen_bounds.end - win_pos
	var uv_min := Vector2(rel_min.x / win_size.x, rel_min.y / win_size.y).clamp(Vector2.ZERO, Vector2.ONE)
	var uv_max := Vector2(rel_max.x / win_size.x, rel_max.y / win_size.y).clamp(Vector2.ZERO, Vector2.ONE)
	var rect_size := Vector2((uv_max.x - uv_min.x) * vp_size.x, (uv_max.y - uv_min.y) * vp_size.y)
	if rect_size.x <= 1.0 or rect_size.y <= 1.0:
		return Rect2()
	return Rect2(Vector2(uv_min.x * vp_size.x, uv_min.y * vp_size.y), rect_size)

func _sync_backdrop_style() -> void:
	if _backdrop == null:
		return
	if _card != null and _card.visible:
		_backdrop.color = Color(0.031, 0.035, 0.047, 0.45)
	else:
		_backdrop.color = Color(0.0, 0.0, 0.0, 0.0)

func _update_blur_panel_rect(force: bool = false) -> void:
	if _blur_panel == null:
		return
	if not visible or not _companion_open or not _companion_window_visible or not _has_companion_bounds:
		_blur_panel.visible = false
		return

	var is_headless := DisplayServer.get_name() == "headless"
	var win_focused := false if is_headless else DisplayServer.window_is_focused()
	var win_pos_i := DisplayServer.window_get_position()
	var win_size_i := DisplayServer.window_get_size()
	var vp_size := get_viewport_rect().size

	if not force and win_pos_i == _last_win_pos and win_size_i == _last_win_size and vp_size == _last_vp_size and win_focused == _last_win_focused:
		return

	_last_win_pos = win_pos_i
	_last_win_size = win_size_i
	_last_vp_size = vp_size
	_last_win_focused = win_focused

	if win_focused:
		_blur_panel.visible = false
		return

	var win_pos := Vector2(win_pos_i)
	var win_size := Vector2(win_size_i)
	if is_headless and (win_size_i.x <= 0 or win_size_i.y <= 0):
		win_pos = Vector2.ZERO
		win_size = vp_size

	var mapped := compute_viewport_blur_rect(_companion_bounds, win_pos, win_size, vp_size)
	if mapped.size.x <= 1.0 or mapped.size.y <= 1.0:
		_blur_panel.visible = false
		return

	_blur_panel.position = mapped.position
	_blur_panel.size = mapped.size
	_blur_panel.visible = true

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
	_sync_backdrop_style()
	set_process(visible and _companion_open)
	_update_blur_panel_rect(true)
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
	_has_companion_bounds = false
	_companion_window_visible = false
	set_process(false)
	if _blur_panel != null:
		_blur_panel.visible = false
	if _card != null:
		_card.visible = false
	_sync_backdrop_style()
	if notify_backend and _client != null and _client.is_backend_connected:
		_client.toggle_central_window(false)
	overlay_visibility_changed.emit(false)

func _on_central_state_changed(state: Dictionary) -> void:
	var is_open := bool(state.get("open", false))
	var host_avail := bool(state.get("companionHostAvailable", false))
	_companion_open = is_open and host_avail
	if not is_open:
		_companion_requested = false
		_has_companion_bounds = false
		_companion_window_visible = false
	else:
		if state.has("bounds"):
			var raw_bounds: Variant = state.get("bounds")
			if raw_bounds is Dictionary:
				var b := raw_bounds as Dictionary
				var bw := float(b.get("width", 0.0))
				var bh := float(b.get("height", 0.0))
				if bw > 0.0 and bh > 0.0:
					_companion_bounds = Rect2(float(b.get("x", 0.0)), float(b.get("y", 0.0)), bw, bh)
					_has_companion_bounds = true
				else:
					_has_companion_bounds = false
			else:
				_has_companion_bounds = false
		if state.has("visible"):
			_companion_window_visible = bool(state.get("visible", false))
		else:
			_companion_window_visible = _companion_open and _has_companion_bounds
	if _card != null:
		_card.visible = is_open and not host_avail and not _companion_requested
	if is_open != visible:
		visible = is_open
		overlay_visibility_changed.emit(visible)
	_sync_backdrop_style()
	set_process(visible and _companion_open)
	_update_blur_panel_rect(true)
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
	_backdrop.color = Color(0.0, 0.0, 0.0, 0.0)
	_backdrop.material = null
	add_child(_backdrop)

	_blur_panel = ColorRect.new()
	_blur_panel.name = "CentralWindowBlurPanel"
	_blur_panel.visible = false
	_blur_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_blur_panel.color = Color(1.0, 1.0, 1.0, 1.0)
	var blur_mat := ShaderMaterial.new()
	blur_mat.shader = BACKDROP_BLUR_SHADER
	_blur_panel.material = blur_mat
	add_child(_blur_panel)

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
