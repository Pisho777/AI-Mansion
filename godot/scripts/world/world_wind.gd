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
static var wind_scroll: Vector2 = Vector2.ZERO
static var cloud_scroll: Vector2 = Vector2.ZERO
static var wind_phase: float = 0.0
static var breeze_strength: float = 0.35
static var gust_strength: float = 0.0
static var gust_wave_speed: float = 3.4
static var manual_direction_lock: bool = false
static var _time: float = 0.0


static func apply(p_strength: float, p_speed: float, direction: Vector2 = DEFAULT_DIRECTION) -> void:
	base_strength = clampf(p_strength, 0.0, 2.5)
	strength = base_strength
	speed = clampf(p_speed, 0.1, 3.0)
	base_direction = direction.normalized() if direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	current_direction = base_direction
	if strength <= 0.0001:
		current_strength = 0.0
		breeze_strength = 0.0
		gust_strength = 0.0
	else:
		current_strength = base_strength
		breeze_strength = strength * 0.35
		gust_strength = 0.0
	_push_globals()


static func set_direction_locked(p_direction: Vector2, locked: bool = true) -> void:
	base_direction = p_direction.normalized() if p_direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	current_direction = base_direction
	manual_direction_lock = locked
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)


static func tick(delta: float) -> void:
	var dt := maxf(delta, 0.0)
	if strength <= 0.0001 or base_strength <= 0.0001:
		current_strength = 0.0
		breeze_strength = 0.0
		gust_strength = 0.0
		current_direction = base_direction
		_push_globals()
		return
	var s := maxf(0.1, speed)
	_time += dt * s
	if manual_direction_lock:
		current_direction = base_direction
	else:
		# Smooth +/-26 deg organic drift via slow incommensurate sine waves.
		var drift_rad := (sin(_time * 0.14) * 0.65 + sin(_time * 0.06 + 1.4) * 0.35) * deg_to_rad(26.0)
		current_direction = base_direction.rotated(drift_rad).normalized()
	# Layer 1: continuous soft breeze modulation.
	breeze_strength = strength * (0.34 + 0.08 * sin(_time * 0.55) + 0.05 * sin(_time * 0.23 + 1.4))
	# Layer 2: spatial gust envelope.
	var raw_gust := clampf(0.5 + 0.36 * sin(_time * 0.42) + 0.24 * sin(_time * 0.21 + 1.9), 0.0, 1.0)
	var gust_env := smoothstep(0.28, 0.90, raw_gust)
	gust_strength = gust_env * strength
	# Total strength stays smoothly bounded within [0.72, 1.32] * base_strength.
	current_strength = clampf(strength * (0.76 + 0.54 * gust_env), strength * 0.72, strength * 1.32)
	# Monotonic integrated scroll & phase (prevents dir(t) * TIME whipping).
	var scroll_speed := maxf(0.25, speed)
	wind_scroll += current_direction * (gust_wave_speed * (0.65 + 0.55 * gust_env) * scroll_speed) * dt
	cloud_scroll += current_direction * (0.35 * scroll_speed) * dt
	wind_phase += dt * (1.35 * scroll_speed)
	_push_globals()


static func _push_globals() -> void:
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)
	RenderingServer.global_shader_parameter_set("wind_strength", current_strength)
	RenderingServer.global_shader_parameter_set("wind_speed", speed)
	RenderingServer.global_shader_parameter_set("wind_scroll", wind_scroll)
	RenderingServer.global_shader_parameter_set("wind_cloud_scroll", cloud_scroll)
	RenderingServer.global_shader_parameter_set("wind_phase", wind_phase)
	RenderingServer.global_shader_parameter_set("wind_breeze_strength", breeze_strength)
	RenderingServer.global_shader_parameter_set("wind_gust_strength", gust_strength)


static func strength_for(preset: String) -> float:
	return float(STRENGTH_PRESETS.get(preset, 1.0))


static func speed_for(preset: String) -> float:
	return float(SPEED_PRESETS.get(preset, 1.0))
