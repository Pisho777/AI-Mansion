extends PanelContainer

## Controls help card (CTRL-01), toggled with F1 (or H while H is free).
##
## Replaces the permanent "WASD Mover | [E] Interagir | ..." ribbon. Every key comes
## from InputSettings, so a remapped control shows its new key here. Mansion Noir:
## dark ink card, thin champagne rim, champagne keycaps.

const NoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## Rows in display order; "move" is the four movement keys on one row.
const ROWS := [
	"move",
	"interact",
	"camera_rotate_left",
	"camera_rotate_right",
	"master_central",
	"pause_menu",
	"toggle_builder",
	"open_pets",
	"open_wardrobe",
	"run",
	"jump",
	"toggle_camera",
	"controls_help",
]

var _input_settings: RefCounted = null
var _i18n: RefCounted = null
var _title: Label
var _rows_box: VBoxContainer
var _footer: Label


func _init() -> void:
	name = "ControlsHelpCard"
	visible = false
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb := StyleBoxFlat.new()
	sb.bg_color = NoirTheme.SURFACE_OVERLAY_BG
	sb.border_color = Color(NoirTheme.COLOR_ACCENT_PRIMARY.r, NoirTheme.COLOR_ACCENT_PRIMARY.g, NoirTheme.COLOR_ACCENT_PRIMARY.b, 0.55)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(10)
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 12
	sb.content_margin_bottom = 12
	sb.shadow_color = Color(0, 0, 0, 0.38)
	sb.shadow_size = 6
	add_theme_stylebox_override("panel", sb)
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 6)
	vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(vb)
	_title = Label.new()
	_title.add_theme_font_size_override("font_size", 15)
	_title.add_theme_color_override("font_color", NoirTheme.COLOR_ACCENT_PRIMARY)
	vb.add_child(_title)
	_rows_box = VBoxContainer.new()
	_rows_box.add_theme_constant_override("separation", 4)
	_rows_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vb.add_child(_rows_box)
	_footer = Label.new()
	_footer.add_theme_font_size_override("font_size", 12)
	_footer.add_theme_color_override("font_color", NoirTheme.COLOR_TEXT_MUTED)
	vb.add_child(_footer)


func setup(input_settings: RefCounted, i18n: RefCounted) -> void:
	_input_settings = input_settings
	_i18n = i18n
	if _input_settings != null and _input_settings.has_signal("bindings_updated"):
		_input_settings.connect("bindings_updated", func(_b: Dictionary) -> void: refresh())
	refresh()


func toggle() -> void:
	if visible:
		close()
	else:
		open()


func open() -> void:
	refresh()
	visible = true


func close() -> void:
	visible = false


func is_open() -> bool:
	return visible


## Key label for an action as the Master has bound it now.
func key_label(action_id: String) -> String:
	if _input_settings != null and _input_settings.has_method("get_keycode"):
		var kc := int(_input_settings.call("get_keycode", action_id))
		return OS.get_keycode_string(kc) if kc > 0 else _t("controls.unbound")
	return "?"


## Rows as data: [{label, keys: Array[String]}] (used by refresh() and tests).
func row_data() -> Array:
	var out: Array = []
	for row in ROWS:
		if row == "move":
			out.append({"id": "move", "label": _t("help.move"), "keys": [
				key_label("move_up"), key_label("move_left"), key_label("move_down"), key_label("move_right")]})
			continue
		out.append({"id": row, "label": _t("controls.%s" % row), "keys": [key_label(row)]})
	return out


func refresh() -> void:
	if _rows_box == null:
		return
	_title.text = _t("help.title")
	for ch in _rows_box.get_children():
		_rows_box.remove_child(ch)
		ch.queue_free()
	for row in row_data():
		var hb := HBoxContainer.new()
		hb.add_theme_constant_override("separation", 4)
		hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		for k in row["keys"]:
			hb.add_child(_keycap(str(k)))
		var lbl := Label.new()
		lbl.text = "  " + str(row["label"])
		lbl.add_theme_font_size_override("font_size", 13)
		lbl.add_theme_color_override("font_color", NoirTheme.COLOR_TEXT_PRIMARY)
		hb.add_child(lbl)
		_rows_box.add_child(hb)
	_footer.text = _t("help.close", {"key": "%s / Esc" % key_label("controls_help")})
	reset_size()


func _keycap(text: String) -> Label:
	var cap := Label.new()
	cap.text = text
	cap.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	cap.custom_minimum_size = Vector2(24, 0)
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


func _t(key: String, vars: Dictionary = {}) -> String:
	if _i18n != null and _i18n.has_method("t"):
		return str(_i18n.call("t", key, vars))
	return key
