class_name ElevatorHUD
extends PanelContainer

## Automatic in-cabin floor selector panel for ElevatorSystem, styled with
## MansionNoirTheme (ADR-014). Opens automatically when the Master enters the
## elevator cabin and hides when stepping out (no [E] prompt required inside).

signal floor_selected(storey: int)

const ElevatorSystemScript := preload("res://scripts/world/elevator_system.gd")

const HUD_WIDTH := 228.0

var title_label: Label
var status_label: Label
var buttons_vbox: VBoxContainer

var _elevator: ElevatorSystemScript = null
var _floor_buttons: Dictionary = {} # int storey -> Button


func _init() -> void:
	name = "ElevatorHUD"
	visible = false
	custom_minimum_size = Vector2(HUD_WIDTH, 0.0)
	size_flags_horizontal = Control.SIZE_SHRINK_END
	size_flags_vertical = Control.SIZE_SHRINK_END
	mouse_filter = Control.MOUSE_FILTER_STOP

	# Anchored bottom-right, positioned cleanly to the left of FloorSelectorHUD
	# so it never overlaps FloorSelectorHUD or the bottom-center PromptLabel.
	anchor_left = 1.0
	anchor_right = 1.0
	anchor_top = 1.0
	anchor_bottom = 1.0
	grow_horizontal = Control.GROW_DIRECTION_BEGIN
	grow_vertical = Control.GROW_DIRECTION_BEGIN
	offset_left = -HUD_WIDTH - 86.0
	offset_right = -86.0
	offset_top = -220.0
	offset_bottom = -20.0

	var panel_sb := MansionNoirTheme.make_panel_style(
		MansionNoirTheme.SURFACE_OVERLAY_BG,
		10,
		MansionNoirTheme.COLOR_ACCENT_MUTED
	)
	panel_sb.content_margin_left = 14
	panel_sb.content_margin_right = 14
	panel_sb.content_margin_top = 12
	panel_sb.content_margin_bottom = 12
	add_theme_stylebox_override("panel", panel_sb)

	_build_ui()


func _build_ui() -> void:
	var vbox := VBoxContainer.new()
	vbox.name = "VBox"
	vbox.add_theme_constant_override("separation", 8)
	add_child(vbox)

	title_label = Label.new()
	title_label.name = "TitleLabel"
	title_label.text = "ELEVADOR PANORÂMICO"
	title_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	title_label.add_theme_font_size_override("font_size", 11)
	title_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	vbox.add_child(title_label)

	status_label = Label.new()
	status_label.name = "StatusLabel"
	status_label.text = "Aguardando"
	status_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	status_label.add_theme_font_size_override("font_size", 13)
	status_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)
	vbox.add_child(status_label)

	var divider := ColorRect.new()
	divider.name = "Divider"
	divider.color = MansionNoirTheme.COLOR_BORDER_SUBTLE
	divider.custom_minimum_size = Vector2(0.0, 1.0)
	divider.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(divider)

	buttons_vbox = VBoxContainer.new()
	buttons_vbox.name = "FloorButtons"
	buttons_vbox.add_theme_constant_override("separation", 6)
	vbox.add_child(buttons_vbox)


func bind_elevator(elevator: ElevatorSystemScript) -> void:
	if _elevator == elevator and _elevator != null:
		_sync_from_elevator()
		visible = _elevator.is_player_inside()
		return

	_disconnect_elevator()
	_elevator = elevator
	if _elevator == null or not is_instance_valid(_elevator):
		visible = false
		return

	_elevator.state_changed.connect(_on_elevator_state_changed)
	_elevator.floor_arrived.connect(_on_elevator_arrived)
	_elevator.cabin_occupancy_changed.connect(_on_cabin_occupancy_changed)
	_rebuild_floor_buttons()
	_sync_from_elevator()
	visible = _elevator.is_player_inside()


func unbind_elevator() -> void:
	_disconnect_elevator()
	_elevator = null
	_clear_floor_buttons()
	visible = false


func get_floor_button(storey: int) -> Button:
	return _floor_buttons.get(storey) as Button


func _disconnect_elevator() -> void:
	if _elevator != null and is_instance_valid(_elevator):
		if _elevator.state_changed.is_connected(_on_elevator_state_changed):
			_elevator.state_changed.disconnect(_on_elevator_state_changed)
		if _elevator.floor_arrived.is_connected(_on_elevator_arrived):
			_elevator.floor_arrived.disconnect(_on_elevator_arrived)
		if _elevator.cabin_occupancy_changed.is_connected(_on_cabin_occupancy_changed):
			_elevator.cabin_occupancy_changed.disconnect(_on_cabin_occupancy_changed)


func _clear_floor_buttons() -> void:
	_floor_buttons.clear()
	if buttons_vbox == null:
		return
	for child in buttons_vbox.get_children():
		buttons_vbox.remove_child(child)
		child.queue_free()


func _rebuild_floor_buttons() -> void:
	_clear_floor_buttons()
	if _elevator == null or not is_instance_valid(_elevator):
		return

	var specs := _elevator.get_floor_specs()
	# Highest storey first down to lowest storey
	specs.reverse()
	for spec in specs:
		var s := int(spec["storey"])
		var label_text := str(spec["label"])
		var btn := Button.new()
		btn.name = "FloorBtn_%d" % s
		btn.text = label_text
		btn.focus_mode = Control.FOCUS_NONE
		btn.custom_minimum_size = Vector2(0.0, 32.0)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.add_theme_font_size_override("font_size", 13)
		btn.pressed.connect(func() -> void:
			floor_selected.emit(s)
			if _elevator != null and is_instance_valid(_elevator):
				_elevator.request_floor(s)
		)
		MansionNoirTheme.apply_button_variant(btn, "secondary")
		buttons_vbox.add_child(btn)
		_floor_buttons[s] = btn


func _on_elevator_state_changed(_state_name: String, _cur_storey: int, _tgt_storey: int) -> void:
	_sync_from_elevator()


func _on_elevator_arrived(_storey: int) -> void:
	_sync_from_elevator()


func _on_cabin_occupancy_changed(player_inside: bool, elevator: ElevatorSystemScript) -> void:
	if elevator != _elevator:
		return
	visible = player_inside
	if player_inside:
		_sync_from_elevator()


func _sync_from_elevator() -> void:
	if _elevator == null or not is_instance_valid(_elevator):
		return

	var cur_s := _elevator.current_storey
	var tgt_s := _elevator.target_storey
	var st := _elevator.state

	match st:
		ElevatorSystemScript.State.CLOSING, ElevatorSystemScript.State.MOVING:
			status_label.text = "Indo para %s..." % _elevator.get_storey_label(tgt_s)
			status_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_HOVER)
		ElevatorSystemScript.State.OPENING:
			status_label.text = "No %s" % _elevator.get_storey_label(cur_s)
			status_label.add_theme_color_override("font_color", MansionNoirTheme.STATUS_SUCCESS)
		_:
			status_label.text = "No %s" % _elevator.get_storey_label(cur_s)
			status_label.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_PRIMARY)

	var is_moving := st == ElevatorSystemScript.State.MOVING or st == ElevatorSystemScript.State.CLOSING
	for s_key in _floor_buttons.keys():
		var s := int(s_key)
		var btn := _floor_buttons[s_key] as Button
		if btn == null or not is_instance_valid(btn):
			continue
		if is_moving and s == tgt_s:
			MansionNoirTheme.apply_button_variant(btn, "primary")
			btn.disabled = false
		elif not is_moving and s == cur_s:
			_apply_current_floor_style(btn)
			btn.disabled = true
		else:
			MansionNoirTheme.apply_button_variant(btn, "secondary")
			btn.disabled = false


func _apply_current_floor_style(btn: Button) -> void:
	var active_sb := MansionNoirTheme.make_button_style(
		Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.16),
		MansionNoirTheme.COLOR_ACCENT_PRIMARY,
		8,
		12,
		7
	)
	btn.add_theme_stylebox_override("normal", active_sb)
	btn.add_theme_stylebox_override("hover", active_sb)
	btn.add_theme_stylebox_override("pressed", active_sb)
	btn.add_theme_stylebox_override("disabled", active_sb)
	btn.add_theme_color_override("font_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
	btn.add_theme_color_override("font_disabled_color", MansionNoirTheme.COLOR_ACCENT_PRIMARY)
