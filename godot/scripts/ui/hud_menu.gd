extends Control

## HUD menu (HUD-MENU-01): a "⋮" button in the top-right corner that opens a small popup with
## the world actions and their keys (Construir, Central, Pets, Guarda-roupa, Gráficos, all shortcuts, Pausa).
## Replaces the permanent "Construir [B]" button; while the Builder is active its own
## "Sair do Builder" button takes this corner and the menu hides. Mansion Noir styling.
## Every key comes from InputSettings, so a remapped control shows its new key here.

signal action_chosen(action_id: String)

const NoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## [action id, locale key for the label, fallback label]
const ITEMS := [
	["toggle_builder", "controls.toggle_builder", "Modo Construção"],
	["master_central", "controls.master_central", "Central do Master"],
	["open_pets", "controls.open_pets", "Pets"],
	["open_wardrobe", "controls.open_wardrobe", "Guarda-roupa"],
	["graphics", "hud.menu_graphics", "Gráficos"],
	["controls_help", "hud.menu_shortcuts", "Todos os atalhos"],
	["pause_menu", "controls.pause_menu", "Menu de pausa"],
]
## Keys not remappable in InputSettings.
const FIXED_KEYS := {"graphics": "G"}

var _input_settings: RefCounted = null
var _i18n: RefCounted = null
var _button: Button
var _popup: PanelContainer
var _rows: VBoxContainer


func _init() -> void:
	name = "HudMenu"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_preset(Control.PRESET_FULL_RECT)
	_build()


func setup(input_settings: RefCounted, i18n: RefCounted) -> void:
	_input_settings = input_settings
	_i18n = i18n
	if _input_settings != null and _input_settings.has_signal("bindings_updated"):
		_input_settings.connect("bindings_updated", func(_b: Dictionary) -> void: refresh())
	refresh()


func is_open() -> bool:
	return _popup.visible


func open() -> void:
	refresh()
	_popup.visible = true
	_button.set_pressed_no_signal(true)


func close() -> void:
	_popup.visible = false
	_button.set_pressed_no_signal(false)


func toggle() -> void:
	if is_open():
		close()
	else:
		open()


## Hidden while the Builder is active (its exit button uses this corner).
func set_builder_active(active: bool) -> void:
	_button.visible = not active
	if active:
		close()


func get_menu_button() -> Button:
	return _button


## Rows as data: [{id, label, key}] (used by refresh() and tests).
func item_data() -> Array:
	var out: Array = []
	for it in ITEMS:
		out.append({"id": it[0], "label": _t(str(it[1]), str(it[2])), "key": key_label(str(it[0]))})
	return out


func key_label(action_id: String) -> String:
	if FIXED_KEYS.has(action_id):
		return str(FIXED_KEYS[action_id])
	if _input_settings != null and _input_settings.has_method("get_keycode"):
		var kc := int(_input_settings.call("get_keycode", action_id))
		if kc > 0:
			var s := OS.get_keycode_string(kc)
			return "Esc" if s == "Escape" else s
	return ""


func refresh() -> void:
	for ch in _rows.get_children():
		_rows.remove_child(ch)
		ch.queue_free()
	for row in item_data():
		_rows.add_child(_item_button(row))
	_popup.reset_size()
	_place_popup()


func _input(event: InputEvent) -> void:
	if not is_open():
		return
	if event is InputEventKey and event.pressed and not event.echo and (event as InputEventKey).keycode == KEY_ESCAPE:
		close()
		get_viewport().set_input_as_handled()
	elif event is InputEventMouseButton and event.pressed:
		var pos := (event as InputEventMouseButton).position
		if not _popup.get_global_rect().has_point(pos) and not _button.get_global_rect().has_point(pos):
			close()


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED:
		_place_popup()


# ------------------------------------------------------------------ construction

func _build() -> void:
	_button = Button.new()
	_button.name = "HudMenuButton"
	_button.text = "⋮"
	_button.toggle_mode = true
	_button.tooltip_text = _t("hud.menu_tooltip", "Menu")
	_button.focus_mode = Control.FOCUS_NONE
	_button.anchor_left = 1.0
	_button.anchor_right = 1.0
	_button.offset_left = -58.0
	_button.offset_right = -16.0
	_button.offset_top = 10.0
	_button.offset_bottom = 46.0
	_button.add_theme_font_size_override("font_size", 24)
	for state in ["normal", "hover", "pressed", "hover_pressed", "focus"]:
		_button.add_theme_stylebox_override(state, _button_box(state))
	_button.add_theme_color_override("font_color", NoirTheme.COLOR_ACCENT_PRIMARY)
	_button.add_theme_color_override("font_hover_color", NoirTheme.COLOR_ACCENT_HOVER)
	_button.add_theme_color_override("font_pressed_color", NoirTheme.COLOR_TEXT_ON_ACCENT)
	_button.add_theme_color_override("font_hover_pressed_color", NoirTheme.COLOR_TEXT_ON_ACCENT)
	_button.toggled.connect(func(on: bool) -> void:
		if on:
			open()
		else:
			close()
	)
	add_child(_button)

	_popup = PanelContainer.new()
	_popup.name = "HudMenuPopup"
	_popup.visible = false
	var sb := StyleBoxFlat.new()
	sb.bg_color = NoirTheme.SURFACE_OVERLAY_BG
	sb.border_color = Color(NoirTheme.COLOR_ACCENT_PRIMARY, 0.55)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(10)
	sb.content_margin_left = 6
	sb.content_margin_right = 6
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	sb.shadow_color = Color(0, 0, 0, 0.38)
	sb.shadow_size = 6
	_popup.add_theme_stylebox_override("panel", sb)
	_rows = VBoxContainer.new()
	_rows.add_theme_constant_override("separation", 2)
	_popup.add_child(_rows)
	add_child(_popup)


func _place_popup() -> void:
	if _popup == null:
		return
	var sz := _popup.get_combined_minimum_size()
	_popup.size = sz
	_popup.position = Vector2(size.x - 16.0 - sz.x, 52.0)


func _item_button(row: Dictionary) -> Button:
	var b := Button.new()
	b.name = "Item_%s" % row["id"]
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(250, 36)
	b.alignment = HORIZONTAL_ALIGNMENT_LEFT
	b.text = "  " + str(row["label"])
	b.add_theme_font_size_override("font_size", 15)
	b.add_theme_color_override("font_color", NoirTheme.COLOR_TEXT_PRIMARY)
	b.add_theme_color_override("font_hover_color", NoirTheme.COLOR_ACCENT_HOVER)
	b.add_theme_color_override("font_pressed_color", NoirTheme.COLOR_ACCENT_PRIMARY)
	var flat := StyleBoxEmpty.new()
	var hover := StyleBoxFlat.new()
	hover.bg_color = NoirTheme.COLOR_SURFACE_ELEVATED
	hover.set_corner_radius_all(6)
	b.add_theme_stylebox_override("normal", flat)
	b.add_theme_stylebox_override("focus", flat)
	b.add_theme_stylebox_override("hover", hover)
	b.add_theme_stylebox_override("pressed", hover)
	if str(row["key"]) != "":
		var cap := _keycap(str(row["key"]))
		cap.anchor_left = 1.0
		cap.anchor_right = 1.0
		cap.anchor_top = 0.5
		cap.anchor_bottom = 0.5
		cap.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		cap.grow_vertical = Control.GROW_DIRECTION_BOTH
		cap.offset_right = -8.0
		b.add_child(cap)
	var id := str(row["id"])
	b.pressed.connect(func() -> void:
		close()
		action_chosen.emit(id)
	)
	return b


func _keycap(text: String) -> Label:
	var cap := Label.new()
	cap.text = text
	cap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	cap.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	cap.custom_minimum_size = Vector2(28, 0)
	cap.add_theme_font_size_override("font_size", 12)
	cap.add_theme_color_override("font_color", NoirTheme.COLOR_TEXT_ON_ACCENT)
	var sb := StyleBoxFlat.new()
	sb.bg_color = NoirTheme.COLOR_ACCENT_PRIMARY
	sb.border_color = NoirTheme.COLOR_ACCENT_MUTED
	sb.set_border_width_all(1)
	sb.border_width_bottom = 2
	sb.set_corner_radius_all(4)
	sb.content_margin_left = 6
	sb.content_margin_right = 6
	sb.content_margin_top = 1
	sb.content_margin_bottom = 1
	cap.add_theme_stylebox_override("normal", sb)
	return cap


func _button_box(state: String) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	var on := state == "pressed" or state == "hover_pressed"
	sb.bg_color = NoirTheme.COLOR_ACCENT_PRIMARY if on else (NoirTheme.COLOR_SURFACE_ELEVATED if state == "hover" else NoirTheme.SURFACE_OVERLAY_BG)
	sb.border_color = Color(NoirTheme.COLOR_ACCENT_PRIMARY, 0.7)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(10)
	sb.content_margin_left = 4
	sb.content_margin_right = 4
	sb.content_margin_top = 0
	sb.content_margin_bottom = 2
	sb.shadow_color = Color(0, 0, 0, 0.3)
	sb.shadow_size = 4
	if state == "focus":
		sb.draw_center = false
	return sb


func _t(key: String, fallback: String) -> String:
	if _i18n != null and _i18n.has_method("t"):
		var s := str(_i18n.call("t", key, {}))
		if s != key and s != "":
			return s
	return fallback
