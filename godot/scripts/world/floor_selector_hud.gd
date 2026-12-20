class_name FloorSelectorHUD
extends PanelContainer

## Compact right-edge vertical dock for floor switching (Auto / Manual) and
## 90-degree isometric camera rotation, styled with MansionNoirTheme (ADR-014).

signal floor_step_requested(delta: int)
signal auto_mode_toggled(enabled: bool)
signal rotate_camera_requested(delta_step: int)

const DOCK_WIDTH := 56.0
const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

var up_button: Button
var floor_label: Label
var down_button: Button
var auto_button: Button
var rotate_ccw_button: Button
var rotate_cw_button: Button

var _auto_mode: bool = true
var _displayed_storey: int = WorldLevels.GROUND_STOREY
var _yaw_step: int = 0


func _init() -> void:
	name = "FloorSelectorHUD"
	custom_minimum_size = Vector2(DOCK_WIDTH, 0.0)
	size_flags_horizontal = Control.SIZE_SHRINK_END
	size_flags_vertical = Control.SIZE_SHRINK_CENTER
	mouse_filter = Control.MOUSE_FILTER_STOP

	anchor_left = 1.0
	anchor_right = 1.0
	anchor_top = 0.5
	anchor_bottom = 0.5
	grow_horizontal = Control.GROW_DIRECTION_BEGIN
	grow_vertical = Control.GROW_DIRECTION_BOTH
	offset_left = -DOCK_WIDTH - 14.0
	offset_right = -14.0
	offset_top = -120.0
	offset_bottom = 120.0

	var panel_sb := MansionNoirTheme.make_panel_style(
		MansionNoirTheme.SURFACE_MAIN_BG,
		10,
		MansionNoirTheme.COLOR_BORDER_SUBTLE
	)
	panel_sb.content_margin_left = 6
	panel_sb.content_margin_right = 6
	panel_sb.content_margin_top = 8
	panel_sb.content_margin_bottom = 8
	add_theme_stylebox_override("panel", panel_sb)

	_build_ui()
	sync_state(true, WorldLevels.GROUND_STOREY, 0, true)


func _build_ui() -> void:
	var vbox := VBoxContainer.new()
	vbox.name = "VBox"
	vbox.add_theme_constant_override("separation", 5)
	vbox.alignment = BoxContainer.ALIGNMENT_CENTER
	add_child(vbox)

	up_button = _make_compact_button("▲", "Subir andar")
	up_button.name = "UpBtn"
	up_button.pressed.connect(func() -> void:
		floor_step_requested.emit(1)
	)
	vbox.add_child(up_button)

	floor_label = Label.new()
	floor_label.name = "FloorLabel"
	floor_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	floor_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	floor_label.custom_minimum_size = Vector2(0.0, 24.0)
	floor_label.mouse_filter = Control.MOUSE_FILTER_PASS
	floor_label.add_theme_font_size_override("font_size", 13)
	floor_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	vbox.add_child(floor_label)

	down_button = _make_compact_button("▼", "Descer andar")
	down_button.name = "DownBtn"
	down_button.pressed.connect(func() -> void:
		floor_step_requested.emit(-1)
	)
	vbox.add_child(down_button)

	auto_button = _make_compact_button("Auto", "Seguir andar do personagem automaticamente")
	auto_button.name = "AutoBtn"
	auto_button.toggle_mode = true
	auto_button.add_theme_font_size_override("font_size", 11)
	auto_button.toggled.connect(func(pressed: bool) -> void:
		auto_mode_toggled.emit(pressed)
	)
	vbox.add_child(auto_button)

	var divider := ColorRect.new()
	divider.name = "Divider"
	divider.color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	divider.custom_minimum_size = Vector2(0.0, 1.0)
	divider.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(divider)

	rotate_ccw_button = _make_compact_button("⟲", "")
	rotate_ccw_button.name = "RotateCCWBtn"
	rotate_ccw_button.pressed.connect(func() -> void:
		rotate_camera_requested.emit(-1)
	)
	vbox.add_child(rotate_ccw_button)

	rotate_cw_button = _make_compact_button("⟳", "")
	rotate_cw_button.name = "RotateCWBtn"
	rotate_cw_button.pressed.connect(func() -> void:
		rotate_camera_requested.emit(1)
	)
	vbox.add_child(rotate_cw_button)
	refresh_key_hints()


## Rotation tooltips name the live keys ("[Q]" / "[E]"), so remapping shows here too.
func refresh_key_hints() -> void:
	if rotate_ccw_button != null:
		rotate_ccw_button.tooltip_text = "Girar câmera -90° [%s]" % InteractionPrompt.action_key_label("camera_rotate_left", "Q")
	if rotate_cw_button != null:
		rotate_cw_button.tooltip_text = "Girar câmera +90° [%s]" % InteractionPrompt.action_key_label("camera_rotate_right", "E")


func _make_compact_button(label_text: String, tip: String) -> Button:
	var btn := Button.new()
	btn.text = label_text
	btn.tooltip_text = tip
	btn.focus_mode = Control.FOCUS_NONE
	btn.custom_minimum_size = Vector2(42.0, 28.0)
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn.add_theme_font_size_override("font_size", 12)
	_style_secondary_compact(btn)
	return btn


func _style_secondary_compact(btn: Button) -> void:
	MansionNoirTheme.apply_button_variant(btn, "secondary")
	for state_name in ["normal", "hover", "pressed", "disabled"]:
		var sb := btn.get_theme_stylebox(state_name)
		if sb is StyleBoxFlat:
			var copy := (sb as StyleBoxFlat).duplicate() as StyleBoxFlat
			copy.content_margin_left = 4
			copy.content_margin_right = 4
			copy.content_margin_top = 4
			copy.content_margin_bottom = 4
			btn.add_theme_stylebox_override(state_name, copy)


func _apply_auto_button_style(active: bool) -> void:
	if active:
		var normal := MansionNoirTheme.make_button_style(
			Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.16),
			MansionNoirTheme.COLOR_ACCENT_PRIMARY,
			8,
			4,
			4
		)
		normal.set_border_width_all(1)
		var hover := MansionNoirTheme.make_button_style(
			Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.24),
			MansionNoirTheme.COLOR_ACCENT_HOVER,
			8,
			4,
			4
		)
		var pressed := MansionNoirTheme.make_button_style(
			Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.28),
			MansionNoirTheme.COLOR_ACCENT_PRIMARY,
			8,
			4,
			4
		)
		auto_button.add_theme_stylebox_override("normal", normal)
		auto_button.add_theme_stylebox_override("hover", hover)
		auto_button.add_theme_stylebox_override("pressed", pressed)
		auto_button.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
		auto_button.add_theme_color_override("font_hover_color", MansionNoirTheme.COLOR_ACCENT_HOVER)
		auto_button.add_theme_color_override("font_pressed_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	else:
		_style_secondary_compact(auto_button)


func sync_state(auto_mode: bool, displayed_storey: int, yaw_step: int, visible_in_mode: bool = true) -> void:
	_auto_mode = auto_mode
	_displayed_storey = displayed_storey
	_yaw_step = posmod(yaw_step, 4)
	visible = visible_in_mode

	var min_s := int(MansionPlan.STOREYS[0])
	var max_s := int(MansionPlan.STOREYS[0])
	for s in MansionPlan.STOREYS:
		min_s = mini(min_s, int(s))
		max_s = maxi(max_s, int(s))

	if displayed_storey == WorldLevels.GROUND_STOREY:
		floor_label.text = "Solo"
		floor_label.tooltip_text = "Solo (Exterior)"
		up_button.disabled = false
		down_button.disabled = false
	elif displayed_storey < 0:
		floor_label.text = "Sub" if displayed_storey == -1 else "Sub%d" % (-displayed_storey)
		floor_label.tooltip_text = WorldLevels.storey_display_name(displayed_storey)
		up_button.disabled = displayed_storey >= max_s
		down_button.disabled = displayed_storey <= min_s
	else:
		floor_label.text = "%dº" % (displayed_storey + 1)
		floor_label.tooltip_text = WorldLevels.storey_display_name(displayed_storey)
		up_button.disabled = displayed_storey >= max_s
		down_button.disabled = displayed_storey <= min_s

	auto_button.set_pressed_no_signal(auto_mode)
	_apply_auto_button_style(auto_mode)
