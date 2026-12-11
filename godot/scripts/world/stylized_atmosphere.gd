class_name StylizedAtmosphere
extends RefCounted

## Painterly time-of-day grading for the main world (VIS-AFK-01).
##
## Art direction: warm sun against cool lavender shade, soft saturated colors and a
## gentle bloom on lit windows and lamps, in the spirit of storybook fantasy games.
## Instead of three hard states (day / dusk / night) the look is interpolated between
## keyframes over the 24 h clock with a periodic cubic curve, and the light follows a
## real sun arc (and a moon arc at night), so the cycle never pops (VIS-D).
##
## Pure presentation: it only touches the DirectionalLight3D and the Environment. The
## quality toggles (SSAO / glow on or off) stay with GraphicsSettings; this module
## only tunes their parameters when they are on.

## Sun path (VIS-D): rises in the east, arcs over the south side of the house (the
## side the camera looks at) and sets in the west. Hours and angles in degrees.
const SUNRISE := 6.0
const SUNSET := 18.8
const SUN_PEAK_ELEVATION := 58.0
const SUN_YAW_RISE := 105.0
const SUN_YAW_SET := -75.0
## The moon takes over at night on its own, lower arc.
const MOONRISE := 18.9
const MOONSET := 29.9 # 05:54 of the next day
const MOON_PEAK_ELEVATION := 46.0
const MOON_YAW_RISE := 110.0
const MOON_YAW_SET := -70.0
const MOON_ENERGY := 0.28
const MOON_COLOR := Color(0.52, 0.60, 0.98)
## Lowest angle used for the light itself, so shadows never stretch to infinity; the
## light is almost off by then.
const MIN_LIGHT_ELEVATION := 7.0

## hour, sun color, sun energy, (unused, kept for reference), ambient color,
## ambient energy, sky top, sky horizon. Interpolated with a periodic cubic curve
## (no kinks or plateaus at the keys).
const KEYS: Array = [
	[0.0, Color(0.50, 0.58, 0.98), 0.26, 0.0, Color(0.38, 0.42, 0.62), 0.34, Color(0.05, 0.07, 0.18), Color(0.16, 0.17, 0.36)],
	[4.5, Color(0.50, 0.58, 0.98), 0.26, 0.0, Color(0.38, 0.42, 0.62), 0.34, Color(0.06, 0.08, 0.20), Color(0.18, 0.18, 0.38)],
	[6.5, Color(1.00, 0.70, 0.60), 0.62, 0.0, Color(0.70, 0.62, 0.82), 0.46, Color(0.36, 0.44, 0.72), Color(0.98, 0.72, 0.62)],
	[9.0, Color(1.00, 0.90, 0.76), 0.98, 0.0, Color(0.70, 0.76, 0.96), 0.56, Color(0.38, 0.60, 0.92), Color(0.86, 0.90, 0.98)],
	[13.0, Color(1.00, 0.95, 0.85), 1.10, 0.0, Color(0.72, 0.78, 0.98), 0.60, Color(0.34, 0.58, 0.94), Color(0.84, 0.90, 1.00)],
	[16.5, Color(1.00, 0.84, 0.62), 1.04, 0.0, Color(0.74, 0.72, 0.92), 0.56, Color(0.40, 0.56, 0.88), Color(1.00, 0.84, 0.66)],
	[18.3, Color(1.00, 0.60, 0.46), 0.62, 0.0, Color(0.62, 0.52, 0.80), 0.44, Color(0.26, 0.28, 0.58), Color(0.98, 0.58, 0.48)],
	[19.7, Color(0.50, 0.58, 0.98), 0.28, 0.0, Color(0.40, 0.44, 0.64), 0.36, Color(0.07, 0.09, 0.22), Color(0.20, 0.20, 0.42)],
]


## Sun elevation in degrees (negative below the horizon), continuous over 24 h.
static func sun_elevation(hours: float) -> float:
	var h := fposmod(hours, 24.0)
	var day_len := SUNSET - SUNRISE
	if h >= SUNRISE and h <= SUNSET:
		return SUN_PEAK_ELEVATION * sin(PI * (h - SUNRISE) / day_len)
	var night_len := 24.0 - day_len
	var since := fposmod(h - SUNSET, 24.0)
	return -30.0 * sin(PI * since / night_len)


static func moon_elevation(hours: float) -> float:
	var h := fposmod(hours - MOONRISE, 24.0)
	var arc_len := MOONSET - MOONRISE
	if h <= arc_len:
		return MOON_PEAK_ELEVATION * sin(PI * h / arc_len)
	return -20.0 * sin(PI * (h - arc_len) / (24.0 - arc_len))


static func _sun_yaw(hours: float) -> float:
	var t := clampf((fposmod(hours, 24.0) - SUNRISE) / (SUNSET - SUNRISE), 0.0, 1.0)
	return lerpf(SUN_YAW_RISE, SUN_YAW_SET, t)


static func _moon_yaw(hours: float) -> float:
	var t := clampf(fposmod(hours - MOONRISE, 24.0) / (MOONSET - MOONRISE), 0.0, 1.0)
	return lerpf(MOON_YAW_RISE, MOON_YAW_SET, t)


## 0 by day, 1 at night, continuous through dusk and dawn. Drives lamps, windows and
## interior lights (VIS-D).
static func night_factor(hours: float) -> float:
	return 1.0 - smoothstep(-6.0, 14.0, sun_elevation(hours))


static func _hermite(p0: Variant, p1: Variant, m0: Variant, m1: Variant, t: float, span: float) -> Variant:
	var t2 := t * t
	var t3 := t2 * t
	var h00 := 2.0 * t3 - 3.0 * t2 + 1.0
	var h10 := t3 - 2.0 * t2 + t
	var h01 := -2.0 * t3 + 3.0 * t2
	var h11 := t3 - t2
	if p0 is Color:
		var c0 := p0 as Color
		var c1 := p1 as Color
		var d0 := m0 as Color
		var d1 := m1 as Color
		return Color(
			c0.r * h00 + d0.r * h10 * span + c1.r * h01 + d1.r * h11 * span,
			c0.g * h00 + d0.g * h10 * span + c1.g * h01 + d1.g * h11 * span,
			c0.b * h00 + d0.b * h10 * span + c1.b * h01 + d1.b * h11 * span)
	return float(p0) * h00 + float(m0) * h10 * span + float(p1) * h01 + float(m1) * h11 * span


## Periodic Catmull-Rom tangent of column `col` at key `i`.
static func _tangent(col: int, i: int) -> Variant:
	var n := KEYS.size()
	var prev: Array = KEYS[(i - 1 + n) % n]
	var next: Array = KEYS[(i + 1) % n]
	var tp := float(prev[0])
	var tn := float(next[0])
	var ti := float((KEYS[i] as Array)[0])
	if tp > ti:
		tp -= 24.0
	if tn < ti:
		tn += 24.0
	var dt := maxf(0.0001, tn - tp)
	if prev[col] is Color:
		return ((next[col] as Color) - (prev[col] as Color)) * (1.0 / dt)
	return (float(next[col]) - float(prev[col])) / dt


static func _curve(col: int, h: float) -> Variant:
	var n := KEYS.size()
	var i := n - 1
	for k in range(n):
		if float((KEYS[k] as Array)[0]) <= h:
			i = k
	var j := (i + 1) % n
	var t0 := float((KEYS[i] as Array)[0])
	var t1 := float((KEYS[j] as Array)[0])
	if t1 <= t0:
		t1 += 24.0
	var hh := h if h >= t0 else h + 24.0
	var span := t1 - t0
	var t := clampf((hh - t0) / span, 0.0, 1.0)
	return _hermite((KEYS[i] as Array)[col], (KEYS[j] as Array)[col], _tangent(col, i), _tangent(col, j), t, span)


## Returns the interpolated look for `hours` as a Dictionary (also used by tests).
## `sun_energy`, `sun_color`, `light_pitch` and `light_yaw` describe the one
## directional light: the sun by day, the moon by night, crossing over near the
## horizon where both are almost dark.
static func sample(hours: float) -> Dictionary:
	var h := fposmod(hours, 24.0)
	var sun_el := sun_elevation(h)
	var moon_el := moon_elevation(h)
	var sun_fade := smoothstep(-2.0, 16.0, sun_el)
	var moon_fade := smoothstep(-2.0, 14.0, moon_el) * (1.0 - sun_fade)
	var key_color := _curve(1, h) as Color
	var key_energy := maxf(0.0, float(_curve(2, h)))
	var sun_e := key_energy * sun_fade
	var moon_e := MOON_ENERGY * moon_fade
	var use_sun := sun_e >= moon_e
	var w := sun_e / maxf(0.0001, sun_e + moon_e)
	var color := MOON_COLOR.lerp(key_color, w)
	return {
		"sun_color": Color(clampf(color.r, 0.0, 1.0), clampf(color.g, 0.0, 1.0), clampf(color.b, 0.0, 1.0)),
		"sun_energy": sun_e + moon_e,
		"sun_pitch": maxf(MIN_LIGHT_ELEVATION, sun_el if use_sun else moon_el),
		"light_yaw": _sun_yaw(h) if use_sun else _moon_yaw(h),
		"sun_elevation": sun_el,
		"night": night_factor(h),
		"ambient_color": _curve(4, h),
		"ambient_energy": maxf(0.05, float(_curve(5, h))),
		"sky_top": _curve(6, h),
		"sky_horizon": _curve(7, h),
	}


## Applies the grade. `interior_bias` (0..1) slightly lowers the sun inside rooms,
## where walls already block most of it; the previous lighting did the same.
static func apply(env: Environment, sun: DirectionalLight3D, hours: float, interior_bias: float = 0.0) -> void:
	var s := sample(hours)
	if sun != null:
		sun.light_color = s["sun_color"]
		sun.light_energy = float(s["sun_energy"]) * lerpf(1.0, 0.85, interior_bias)
		sun.rotation_degrees = Vector3(-float(s["sun_pitch"]), float(s["light_yaw"]), 0.0)
		# Soft painterly shadows: a little angular blur, shadows not pitch black.
		sun.light_angular_distance = 1.2
		sun.shadow_blur = 1.6
		sun.shadow_opacity = 0.82
	if env == null:
		return
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = s["ambient_color"]
	env.ambient_light_energy = s["ambient_energy"]
	if env.sky != null and env.sky.sky_material is ProceduralSkyMaterial:
		var sky := env.sky.sky_material as ProceduralSkyMaterial
		sky.sky_top_color = s["sky_top"]
		sky.sky_horizon_color = s["sky_horizon"]
		sky.ground_horizon_color = (s["sky_horizon"] as Color).darkened(0.25)
	# Filmic curve keeps bright windows and sunlit stone from clipping to white.
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.tonemap_exposure = 1.0
	env.tonemap_white = 5.0
	# Storybook colours graded by the hour (VIS-UI-05): richer and warmer in the golden
	# hour, a touch softer at noon, calmer and less saturated at night.
	var g := grade(hours)
	env.adjustment_enabled = true
	env.adjustment_brightness = float(g["brightness"])
	env.adjustment_contrast = float(g["contrast"])
	env.adjustment_saturation = float(g["saturation"])
	if env.glow_enabled:
		env.glow_intensity = 0.42
		env.glow_strength = 0.85
		env.glow_bloom = 0.04
		env.glow_hdr_threshold = 0.95
		env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SOFTLIGHT
	if env.ssao_enabled:
		# Soft contact shading without dirty dark halos.
		env.ssao_radius = 1.1
		env.ssao_intensity = 1.4
		env.ssao_light_affect = 0.15


## 0..1 bump while the sun is low above the horizon (late afternoon / early morning).
static func golden_factor(hours: float) -> float:
	var el := sun_elevation(hours)
	return smoothstep(-2.0, 6.0, el) * (1.0 - smoothstep(14.0, 26.0, el))


## Colour grade for the hour: contrast, saturation and brightness (VIS-UI-05).
static func grade(hours: float) -> Dictionary:
	var n := night_factor(hours)
	var gold := golden_factor(hours)
	return {
		"contrast": 1.05 + 0.04 * gold - 0.01 * n,
		"saturation": lerpf(1.04, 0.93, n) + 0.08 * gold,
		"brightness": 1.0 + 0.03 * n,
	}


## Labels only (HUD); lighting uses the continuous night_factor().
static func is_night(hours: float) -> bool:
	return night_factor(hours) > 0.85


static func is_dusk(hours: float) -> bool:
	var n := night_factor(hours)
	return n > 0.12 and n <= 0.85
