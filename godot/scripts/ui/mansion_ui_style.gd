class_name MansionUIStyle
extends RefCounted

## Shared storybook-fantasy HUD styling for the world view (VIS-AFK-04).
##
## Look: warm parchment banners with gilded rims, soft drop shadows and rounded
## corners; dark ink nameplates with a colored underline per character. Built only
## from StyleBoxFlat so it needs no new art assets.

const INK := Color(0.23, 0.15, 0.09)
const PARCHMENT := Color(0.99, 0.95, 0.84, 0.96)
const PARCHMENT_EDGE := Color(0.78, 0.58, 0.26)
const GOLD := Color(0.96, 0.76, 0.32)
const GOLD_DEEP := Color(0.66, 0.44, 0.14)
const NIGHT_INK := Color(0.09, 0.08, 0.17, 0.82)
const SHADOW := Color(0.10, 0.06, 0.12, 0.35)


static func _base(bg: Color, radius: int, pad_h: int, pad_v: int) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	sb.anti_aliasing = true
	return sb


## Parchment banner for the location name.
static func banner() -> StyleBoxFlat:
	var sb := _base(PARCHMENT, 12, 16, 5)
	sb.border_color = PARCHMENT_EDGE
	sb.set_border_width_all(2)
	sb.border_width_bottom = 3
	sb.shadow_color = SHADOW
	sb.shadow_size = 6
	sb.shadow_offset = Vector2(0, 3)
	return sb


## Floating name tag over a character; `accent` underlines it.
static func nameplate(accent: Color) -> StyleBoxFlat:
	var sb := _base(NIGHT_INK, 9, 9, 3)
	sb.border_color = Color(accent.r, accent.g, accent.b, 0.95)
	sb.border_width_bottom = 2
	sb.border_width_top = 0
	sb.border_width_left = 0
	sb.border_width_right = 0
	sb.shadow_color = Color(0, 0, 0, 0.25)
	sb.shadow_size = 3
	sb.shadow_offset = Vector2(0, 2)
	return sb


## Small parchment board floating over a "Lote disponível" sign (VIS-UI-02).
static func sign_plate() -> StyleBoxFlat:
	var sb := _base(PARCHMENT, 7, 9, 3)
	sb.border_color = PARCHMENT_EDGE
	sb.set_border_width_all(1)
	sb.border_width_bottom = 2
	sb.shadow_color = Color(0.10, 0.06, 0.12, 0.30)
	sb.shadow_size = 3
	sb.shadow_offset = Vector2(0, 2)
	return sb


## Keycap for the interaction prompt ("E", "F"...).
static func keycap() -> StyleBoxFlat:
	var sb := _base(Color(1.0, 0.93, 0.74), 6, 7, 1)
	sb.border_color = GOLD_DEEP
	sb.set_border_width_all(1)
	sb.border_width_bottom = 3
	return sb


## Interaction prompt ("[E] Interagir").
static func prompt(pad_left: int = 16) -> StyleBoxFlat:
	var sb := _base(Color(0.12, 0.09, 0.18, 0.88), 16, 16, 6)
	sb.content_margin_left = pad_left
	sb.border_color = GOLD
	sb.set_border_width_all(2)
	sb.shadow_color = SHADOW
	sb.shadow_size = 6
	sb.shadow_offset = Vector2(0, 3)
	return sb


## Soft dark ribbon behind the controls hint.
static func ribbon() -> StyleBoxFlat:
	var sb := _base(Color(0.08, 0.07, 0.15, 0.55), 14, 14, 4)
	sb.border_color = Color(1.0, 0.86, 0.55, 0.35)
	sb.set_border_width_all(1)
	return sb


## Gilded action button states: normal, hover, pressed, disabled, focus.
static func gold_button_styles() -> Dictionary:
	var normal := _base(GOLD, 12, 16, 6)
	normal.border_color = GOLD_DEEP
	normal.set_border_width_all(2)
	normal.border_width_bottom = 4
	normal.shadow_color = SHADOW
	normal.shadow_size = 5
	normal.shadow_offset = Vector2(0, 3)
	var hover := normal.duplicate() as StyleBoxFlat
	hover.bg_color = Color(1.0, 0.85, 0.45)
	var pressed := normal.duplicate() as StyleBoxFlat
	pressed.bg_color = Color(0.86, 0.64, 0.24)
	pressed.border_width_bottom = 2
	pressed.content_margin_top = 8
	pressed.content_margin_bottom = 4
	pressed.shadow_size = 2
	var disabled := normal.duplicate() as StyleBoxFlat
	disabled.bg_color = Color(0.62, 0.58, 0.52, 0.8)
	disabled.border_color = Color(0.42, 0.38, 0.34)
	var focus := StyleBoxFlat.new()
	focus.draw_center = false
	focus.border_color = Color(1.0, 0.97, 0.85, 0.9)
	focus.set_border_width_all(2)
	focus.set_corner_radius_all(13)
	focus.expand_margin_left = 2
	focus.expand_margin_right = 2
	focus.expand_margin_top = 2
	focus.expand_margin_bottom = 2
	return {"normal": normal, "hover": hover, "pressed": pressed, "disabled": disabled, "focus": focus}


static func apply_gold_button(btn: Button) -> void:
	if btn == null:
		return
	var st := gold_button_styles()
	for k in st.keys():
		btn.add_theme_stylebox_override(k, st[k])
	btn.add_theme_color_override("font_color", INK)
	btn.add_theme_color_override("font_hover_color", INK)
	btn.add_theme_color_override("font_pressed_color", INK)
	btn.add_theme_color_override("font_focus_color", INK)
	btn.add_theme_color_override("font_disabled_color", Color(0.25, 0.22, 0.2))
	btn.add_theme_constant_override("outline_size", 0)


## Full-screen soft vignette that frames the world like a painting. Purely visual,
## never blocks input.
static func make_vignette() -> ColorRect:
	var rect := ColorRect.new()
	rect.name = "Vignette"
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var sh := Shader.new()
	sh.code = """
shader_type canvas_item;
uniform vec4 tint : source_color = vec4(0.16, 0.08, 0.22, 1.0);
uniform float strength = 0.28;
void fragment() {
	vec2 d = UV - vec2(0.5);
	d.x *= 1.2;
	float v = smoothstep(0.42, 0.86, length(d));
	COLOR = vec4(tint.rgb, v * strength);
}
"""
	var mat := ShaderMaterial.new()
	mat.shader = sh
	rect.material = mat
	return rect
