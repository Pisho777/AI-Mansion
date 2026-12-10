class_name StylizedAtmosphere
extends RefCounted

## Painterly time-of-day grading for the main world (VIS-AFK-01).
##
## Art direction: warm sun against cool lavender shade, soft saturated colors and a
## gentle bloom on lit windows and lamps, in the spirit of storybook fantasy games.
## Instead of three hard states (day / dusk / night) the look is interpolated between
## keyframes over the 24 h clock, so the continuous day/night cycle never pops.
##
## Pure presentation: it only touches the DirectionalLight3D and the Environment. The
## quality toggles (SSAO / glow on or off) stay with GraphicsSettings; this module
## only tunes their parameters when they are on.

const SUN_YAW_DEG := 40.0

## hour, sun color, sun energy, sun pitch (deg below horizon), ambient color,
## ambient energy, sky top, sky horizon
const KEYS: Array = [
	[0.0, Color(0.50, 0.58, 0.98), 0.26, 52.0, Color(0.38, 0.42, 0.62), 0.34, Color(0.05, 0.07, 0.18), Color(0.16, 0.17, 0.36)],
	[5.0, Color(0.50, 0.58, 0.98), 0.26, 52.0, Color(0.38, 0.42, 0.62), 0.34, Color(0.05, 0.07, 0.18), Color(0.16, 0.17, 0.36)],
	[6.5, Color(1.00, 0.70, 0.60), 0.62, 18.0, Color(0.70, 0.62, 0.82), 0.46, Color(0.36, 0.44, 0.72), Color(0.98, 0.72, 0.62)],
	[9.0, Color(1.00, 0.90, 0.76), 0.98, 38.0, Color(0.70, 0.76, 0.96), 0.56, Color(0.38, 0.60, 0.92), Color(0.86, 0.90, 0.98)],
	[13.0, Color(1.00, 0.95, 0.85), 1.10, 55.0, Color(0.72, 0.78, 0.98), 0.60, Color(0.34, 0.58, 0.94), Color(0.84, 0.90, 1.00)],
	[16.5, Color(1.00, 0.84, 0.62), 1.04, 32.0, Color(0.74, 0.72, 0.92), 0.56, Color(0.40, 0.56, 0.88), Color(1.00, 0.84, 0.66)],
	[18.3, Color(1.00, 0.60, 0.46), 0.62, 16.0, Color(0.62, 0.52, 0.80), 0.44, Color(0.26, 0.28, 0.58), Color(0.98, 0.58, 0.48)],
	[19.5, Color(0.50, 0.58, 0.98), 0.28, 52.0, Color(0.40, 0.44, 0.64), 0.36, Color(0.07, 0.09, 0.22), Color(0.20, 0.20, 0.42)],
	[24.0, Color(0.50, 0.58, 0.98), 0.26, 52.0, Color(0.38, 0.42, 0.62), 0.34, Color(0.05, 0.07, 0.18), Color(0.16, 0.17, 0.36)],
]


## Returns the interpolated look for `hours` as a Dictionary (also used by tests).
static func sample(hours: float) -> Dictionary:
	var h := fposmod(hours, 24.0)
	var a: Array = KEYS[0]
	var b: Array = KEYS[KEYS.size() - 1]
	for i in range(KEYS.size() - 1):
		var k0: Array = KEYS[i]
		var k1: Array = KEYS[i + 1]
		if h >= float(k0[0]) and h <= float(k1[0]):
			a = k0
			b = k1
			break
	var span := maxf(0.0001, float(b[0]) - float(a[0]))
	var t := clampf((h - float(a[0])) / span, 0.0, 1.0)
	t = t * t * (3.0 - 2.0 * t) # smoothstep: no visible kinks between keys
	return {
		"sun_color": (a[1] as Color).lerp(b[1], t),
		"sun_energy": lerpf(a[2], b[2], t),
		"sun_pitch": lerpf(a[3], b[3], t),
		"ambient_color": (a[4] as Color).lerp(b[4], t),
		"ambient_energy": lerpf(a[5], b[5], t),
		"sky_top": (a[6] as Color).lerp(b[6], t),
		"sky_horizon": (a[7] as Color).lerp(b[7], t),
	}


## Applies the grade. `interior_bias` (0..1) slightly lowers the sun inside rooms,
## where walls already block most of it; the previous lighting did the same.
static func apply(env: Environment, sun: DirectionalLight3D, hours: float, interior_bias: float = 0.0) -> void:
	var s := sample(hours)
	if sun != null:
		sun.light_color = s["sun_color"]
		sun.light_energy = float(s["sun_energy"]) * lerpf(1.0, 0.85, interior_bias)
		sun.rotation_degrees = Vector3(-float(s["sun_pitch"]), SUN_YAW_DEG, 0.0)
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
	# Slightly richer, storybook colors.
	env.adjustment_enabled = true
	env.adjustment_brightness = 1.0
	env.adjustment_contrast = 1.06
	env.adjustment_saturation = 1.05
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


static func is_night(hours: float) -> bool:
	var h := fposmod(hours, 24.0)
	return h >= 19.0 or h < 6.0


static func is_dusk(hours: float) -> bool:
	var h := fposmod(hours, 24.0)
	return (h >= 17.0 and h < 19.0) or (h >= 6.0 and h < 8.0)
