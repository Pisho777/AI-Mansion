class_name MansionNoirTheme
extends RefCounted

## Native Godot 4.7 Design System tokens & StyleBox helpers matching ADR-014 (Mansion Noir).
## Canonical hex values mirror `src/renderer/styles/tokens.css` and `tokens.ts`.

const COLOR_CANVAS := Color("#08090C")
const COLOR_SURFACE_PRIMARY := Color("#111218")
const COLOR_SURFACE_SECONDARY := Color("#15161B")
const COLOR_SURFACE_ELEVATED := Color("#1B1C23")

const COLOR_BORDER_SUBTLE := Color("#24252B")
const COLOR_BORDER_STRONG := Color("#34353D")

const COLOR_ACCENT_PRIMARY := Color("#C5AA72")
const COLOR_ACCENT_HOVER := Color("#D5BD8B")
const COLOR_ACCENT_MUTED := Color("#746344")

const COLOR_TEXT_PRIMARY := Color("#D8D2C5")
const COLOR_TEXT_SECONDARY := Color("#A09E9A")
const COLOR_TEXT_MUTED := Color("#85858F")
const COLOR_TEXT_ON_ACCENT := Color("#111218")

const STATUS_SUCCESS := Color("#55B99A")
const STATUS_WARNING := Color("#D9A441")
const STATUS_ERROR := Color("#D76D70")
const STATUS_NEUTRAL := Color("#85858F")
const STATUS_INFO := Color("#83A9D4")

const SURFACE_MAIN_BG := Color(0.031, 0.035, 0.047, 0.70)
const SURFACE_SIDEBAR_BG := Color(0.031, 0.035, 0.047, 0.75)
const SURFACE_CARD_BG := Color(0.082, 0.086, 0.106, 0.72)
const SURFACE_OVERLAY_BG := Color(0.031, 0.035, 0.047, 0.88)


static func make_panel_style(bg_color: Color = SURFACE_MAIN_BG, radius: int = 10, border_color: Color = COLOR_BORDER_SUBTLE) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = bg_color
	style.border_color = border_color
	style.set_border_width_all(1)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 14
	style.content_margin_right = 14
	style.content_margin_top = 12
	style.content_margin_bottom = 12
	style.anti_aliasing = true
	return style


static func make_card_style(radius: int = 10) -> StyleBoxFlat:
	return make_panel_style(SURFACE_CARD_BG, radius, COLOR_BORDER_SUBTLE)


static func make_input_style(radius: int = 8) -> StyleBoxFlat:
	var style := make_panel_style(Color(0.067, 0.071, 0.094, 0.85), radius, COLOR_BORDER_SUBTLE)
	style.content_margin_left = 10
	style.content_margin_right = 10
	style.content_margin_top = 7
	style.content_margin_bottom = 7
	return style


static func make_button_style(bg: Color, border: Color, radius: int = 8, pad_h: int = 12, pad_v: int = 7) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	sb.anti_aliasing = true
	return sb


static func apply_button_variant(btn: Button, variant: String = "secondary") -> void:
	if btn == null:
		return
	var normal: StyleBoxFlat
	var hover: StyleBoxFlat
	var pressed: StyleBoxFlat
	var disabled: StyleBoxFlat
	var text_col := COLOR_TEXT_PRIMARY
	var hover_text := COLOR_TEXT_PRIMARY

	match variant:
		"primary":
			normal = make_button_style(COLOR_ACCENT_PRIMARY, COLOR_ACCENT_PRIMARY)
			hover = make_button_style(COLOR_ACCENT_HOVER, COLOR_ACCENT_HOVER)
			pressed = make_button_style(COLOR_ACCENT_MUTED, COLOR_ACCENT_MUTED)
			disabled = make_button_style(Color(COLOR_ACCENT_MUTED, 0.45), Color(COLOR_ACCENT_MUTED, 0.45))
			text_col = COLOR_TEXT_ON_ACCENT
			hover_text = COLOR_TEXT_ON_ACCENT
		"danger":
			normal = make_button_style(Color(STATUS_ERROR, 0.14), Color(STATUS_ERROR, 0.35))
			hover = make_button_style(Color(STATUS_ERROR, 0.24), STATUS_ERROR)
			pressed = make_button_style(Color(STATUS_ERROR, 0.30), STATUS_ERROR)
			disabled = make_button_style(Color(STATUS_ERROR, 0.08), Color(STATUS_ERROR, 0.2))
			text_col = STATUS_ERROR
			hover_text = STATUS_ERROR
		"ghost":
			normal = make_button_style(Color(0, 0, 0, 0), Color(0, 0, 0, 0))
			hover = make_button_style(Color(1, 1, 1, 0.06), Color(0, 0, 0, 0))
			pressed = make_button_style(Color(1, 1, 1, 0.10), Color(0, 0, 0, 0))
			disabled = make_button_style(Color(0, 0, 0, 0), Color(0, 0, 0, 0))
			text_col = COLOR_TEXT_SECONDARY
			hover_text = COLOR_TEXT_PRIMARY
		_:
			normal = make_button_style(COLOR_SURFACE_SECONDARY, COLOR_BORDER_SUBTLE)
			hover = make_button_style(COLOR_SURFACE_ELEVATED, COLOR_BORDER_STRONG)
			pressed = make_button_style(COLOR_SURFACE_PRIMARY, COLOR_ACCENT_MUTED)
			disabled = make_button_style(Color(COLOR_SURFACE_SECONDARY, 0.45), Color(COLOR_BORDER_SUBTLE, 0.45))

	var focus := hover.duplicate() as StyleBoxFlat
	focus.border_color = COLOR_ACCENT_PRIMARY
	focus.set_border_width_all(2)

	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_stylebox_override("disabled", disabled)
	btn.add_theme_stylebox_override("focus", focus)
	btn.add_theme_color_override("font_color", text_col)
	btn.add_theme_color_override("font_hover_color", hover_text)
	btn.add_theme_color_override("font_pressed_color", text_col)
	btn.add_theme_color_override("font_disabled_color", Color(text_col, 0.45))
