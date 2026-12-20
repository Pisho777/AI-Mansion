extends RefCounted

## Mansion Noir styling for the Builder (build mode) controls. Only tokens from
## MansionNoirTheme: no new palette. Selected = champagne border + tinted fill,
## hover = elevated graphite, disabled = faded, focus = champagne ring.

const T := preload("res://scripts/ui/mansion_noir_theme.gd")

const FONT_BAR := 13
const FONT_SMALL := 12
const FONT_TINY := 11


## Semi-transparent bar / panel surface (the 3D world stays visible behind it).
static func panel(radius: int = 8, pad_h: int = 8, pad_v: int = 6, bg: Color = T.SURFACE_SIDEBAR_BG) -> StyleBoxFlat:
	var sb := T.make_panel_style(bg, radius, T.COLOR_BORDER_SUBTLE)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	sb.shadow_color = Color(0, 0, 0, 0.28)
	sb.shadow_size = 4
	sb.shadow_offset = Vector2(0, 2)
	return sb


static func _btn(bg: Color, border: Color, radius: int, pad_h: int, pad_v: int, border_w: int = 1) -> StyleBoxFlat:
	var sb := T.make_button_style(bg, border, radius, pad_h, pad_v)
	sb.set_border_width_all(border_w)
	return sb


## Toggle/tool button: transparent at rest, champagne when selected.
static func apply_tool_button(btn: Button, font_size: int = FONT_BAR, pad_h: int = 8, pad_v: int = 5) -> void:
	var normal := _btn(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 6, pad_h, pad_v)
	var hover := _btn(Color(T.COLOR_SURFACE_ELEVATED, 0.92), T.COLOR_BORDER_STRONG, 6, pad_h, pad_v)
	var pressed := _btn(Color(T.COLOR_ACCENT_PRIMARY, 0.18), T.COLOR_ACCENT_PRIMARY, 6, pad_h, pad_v)
	var hover_pressed := _btn(Color(T.COLOR_ACCENT_PRIMARY, 0.26), T.COLOR_ACCENT_HOVER, 6, pad_h, pad_v)
	var disabled := _btn(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 6, pad_h, pad_v)
	var focus := _btn(Color(0, 0, 0, 0), Color(T.COLOR_ACCENT_PRIMARY, 0.75), 6, pad_h, pad_v)
	focus.draw_center = false
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_stylebox_override("hover_pressed", hover_pressed)
	btn.add_theme_stylebox_override("disabled", disabled)
	btn.add_theme_stylebox_override("focus", focus)
	btn.add_theme_color_override("font_color", T.COLOR_TEXT_SECONDARY)
	btn.add_theme_color_override("font_hover_color", T.COLOR_TEXT_PRIMARY)
	btn.add_theme_color_override("font_pressed_color", T.COLOR_ACCENT_HOVER)
	btn.add_theme_color_override("font_hover_pressed_color", T.COLOR_ACCENT_HOVER)
	btn.add_theme_color_override("font_focus_color", T.COLOR_TEXT_PRIMARY)
	btn.add_theme_color_override("font_disabled_color", Color(T.COLOR_TEXT_MUTED, 0.45))
	btn.add_theme_font_size_override("font_size", font_size)
	btn.focus_mode = Control.FOCUS_NONE


## Plain action button (graphite, subtle border); "danger" for destructive actions.
static func apply_action_button(btn: Button, variant: String = "secondary", font_size: int = FONT_SMALL) -> void:
	T.apply_button_variant(btn, variant)
	for st in ["normal", "hover", "pressed", "disabled", "focus"]:
		var sb := btn.get_theme_stylebox(st) as StyleBoxFlat
		if sb != null:
			sb.content_margin_left = 9
			sb.content_margin_right = 9
			sb.content_margin_top = 4
			sb.content_margin_bottom = 4
			sb.set_corner_radius_all(6)
	btn.add_theme_font_size_override("font_size", font_size)
	btn.focus_mode = Control.FOCUS_NONE


## Small pill used for subcategory filters.
static func apply_chip(btn: Button) -> void:
	apply_tool_button(btn, FONT_TINY, 8, 2)
	var normal := _btn(Color(T.COLOR_SURFACE_SECONDARY, 0.85), T.COLOR_BORDER_SUBTLE, 10, 8, 2)
	btn.add_theme_stylebox_override("normal", normal)
	for st in ["hover", "pressed", "hover_pressed", "disabled", "focus"]:
		var sb := btn.get_theme_stylebox(st) as StyleBoxFlat
		if sb != null:
			sb.set_corner_radius_all(10)


## Catalog tile (thumbnail + name).
static func apply_tile(btn: Button) -> void:
	var normal := _btn(T.SURFACE_CARD_BG, T.COLOR_BORDER_SUBTLE, 8, 4, 4)
	var hover := _btn(Color(T.COLOR_SURFACE_ELEVATED, 0.95), T.COLOR_BORDER_STRONG, 8, 4, 4)
	var pressed := _btn(Color(T.COLOR_ACCENT_PRIMARY, 0.16), T.COLOR_ACCENT_PRIMARY, 8, 4, 4, 2)
	var hover_pressed := _btn(Color(T.COLOR_ACCENT_PRIMARY, 0.22), T.COLOR_ACCENT_HOVER, 8, 4, 4, 2)
	var focus := _btn(Color(0, 0, 0, 0), Color(T.COLOR_ACCENT_PRIMARY, 0.6), 8, 4, 4)
	focus.draw_center = false
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_stylebox_override("hover_pressed", hover_pressed)
	btn.add_theme_stylebox_override("disabled", normal)
	btn.add_theme_stylebox_override("focus", focus)
	btn.focus_mode = Control.FOCUS_NONE


static func apply_input(ctrl: Control) -> void:
	var sb := T.make_input_style(6)
	sb.content_margin_top = 5
	sb.content_margin_bottom = 5
	var focus := sb.duplicate() as StyleBoxFlat
	focus.border_color = T.COLOR_ACCENT_MUTED
	ctrl.add_theme_stylebox_override("normal", sb)
	ctrl.add_theme_stylebox_override("focus", focus)
	ctrl.add_theme_font_size_override("font_size", FONT_SMALL)
	ctrl.add_theme_color_override("font_color", T.COLOR_TEXT_PRIMARY)
	ctrl.add_theme_color_override("font_placeholder_color", T.COLOR_TEXT_MUTED)


static func apply_option(ob: OptionButton) -> void:
	apply_action_button(ob, "secondary", FONT_SMALL)
	ob.add_theme_color_override("font_color", T.COLOR_TEXT_PRIMARY)


static func label(text: String, size: int = FONT_SMALL, color: Color = T.COLOR_TEXT_SECONDARY) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", size)
	l.add_theme_color_override("font_color", color)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


static func separator() -> VSeparator:
	var s := VSeparator.new()
	var line := StyleBoxLine.new()
	line.color = T.COLOR_BORDER_STRONG
	line.vertical = true
	line.thickness = 1
	line.grow_begin = -4
	line.grow_end = -4
	s.add_theme_stylebox_override("separator", line)
	s.add_theme_constant_override("separation", 10)
	s.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return s
