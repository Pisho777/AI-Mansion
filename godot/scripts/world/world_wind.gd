class_name WorldWind
extends RefCounted

## Shared wind for every vegetation shader (VIS-B). The values live in the global
## shader uniforms declared in project.godot ([shader_globals]), so grass, bushes and
## tree canopies sway with the same gusts and one setting changes all of them.
##
## strength: 0 = no wind, 1 = default breeze, 2 = strong. speed: gust speed multiplier.

const DEFAULT_DIRECTION := Vector2(0.94, 0.34)
const STRENGTH_PRESETS := {"calm": 0.35, "breeze": 1.0, "windy": 1.6}
const SPEED_PRESETS := {"slow": 0.6, "normal": 1.0, "fast": 1.6}

static var strength: float = 1.0
static var speed: float = 1.0
static var base_strength: float = 1.0
static var base_direction: Vector2 = DEFAULT_DIRECTION
static var current_strength: float = 1.0
static var current_direction: Vector2 = DEFAULT_DIRECTION
static var _time: float = 0.0


static func apply(p_strength: float, p_speed: float, direction: Vector2 = DEFAULT_DIRECTION) -> void:
	base_strength = clampf(p_strength, 0.0, 2.5)
	strength = base_strength
	speed = clampf(p_speed, 0.1, 3.0)
	base_direction = direction.normalized() if direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	current_strength = base_strength
	current_direction = base_direction
	RenderingServer.global_shader_parameter_set("wind_strength", current_strength)
	RenderingServer.global_shader_parameter_set("wind_speed", speed)
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)


static func tick(delta: float) -> void:
	_time += maxf(delta, 0.0) * speed
	if base_strength <= 0.0:
		current_strength = 0.0
		current_direction = base_direction
		return
	# Smooth ±28° organic drift via two incommensurate sine waves.
	var drift_rad := (sin(_time * 0.23) * 0.65 + sin(_time * 0.37 + 1.4) * 0.35) * deg_to_rad(28.0)
	current_direction = base_direction.rotated(drift_rad).normalized()
	# Gust intensity modulates smoothly in [0.72, 1.32] * base_strength.
	var gust_t := 0.5 + 0.5 * (sin(_time * 0.41 + 0.7) * 0.6 + sin(_time * 0.67 + 2.3) * 0.4)
	current_strength = lerpf(0.72, 1.32, gust_t) * base_strength
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)
	RenderingServer.global_shader_parameter_set("wind_strength", current_strength)


static func strength_for(preset: String) -> float:
	return float(STRENGTH_PRESETS.get(preset, 1.0))


static func speed_for(preset: String) -> float:
	return float(SPEED_PRESETS.get(preset, 1.0))
