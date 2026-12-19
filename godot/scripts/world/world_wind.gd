class_name WorldWind
extends RefCounted

## Shared wind for every vegetation and water shader (VIS-B, WorldWind 2.0, WorldWind 3).
## The values live in the global shader uniforms declared in project.godot ([shader_globals])
## and are read by shaders/wind_field.gdshaderinc, so grass, flowers, bushes, tree canopies
## and the pool water answer the same three wind periods:
##   1. Brisa Permanente (continuous gentle oscillation, always on)
##   2. Rajadas Moderadas (intermittent local fronts every 8-25 s lasting 3-7 s)
##   3. Vento Forte Global (rare map-wide fronts every 70-150 s lasting 14-24 s)
##
## WorldWind 3 (ENV-WIND-WATER): every gust/strong event is a front with its own origin,
## direction and head distance (wind_gust_front, wind_strong_front, wind_front_dirs).
## Fronts are born upwind of `focus` (the camera target) so they cross what is on screen.
## The direction of a front is fixed when it is born: before, the pattern was sampled with
## the drifting direction around the world origin, with an arm as long as the whole
## distance the wind had travelled, and the grass trembled more the longer the game ran.
##
## strength: 0 = no wind, 1 = default breeze, 2 = strong. speed: gust speed multiplier.

const DEFAULT_DIRECTION := Vector2(0.94, 0.34)
const STRENGTH_PRESETS := {"calm": 0.35, "breeze": 1.0, "windy": 1.6}
const SPEED_PRESETS := {"slow": 0.6, "normal": 1.0, "fast": 1.6}

const MODERATE_INTERVAL_MIN := 8.0
const MODERATE_INTERVAL_MAX := 25.0
const MODERATE_DURATION_MIN := 3.0
const MODERATE_DURATION_MAX := 7.0
const STRONG_INTERVAL_MIN := 70.0
const STRONG_INTERVAL_MAX := 150.0
const STRONG_DURATION_MIN := 14.0
const STRONG_DURATION_MAX := 24.0

## Front kinematics (m/s at speed 1). A moderate gust is a local cell; a strong front
## starts far upwind and sweeps the whole map.
const GUST_FRONT_SPEED := 8.0
const STRONG_FRONT_SPEED := 14.0
const STRONG_FRONT_REACH := 95.0
const STRONG_FRONT_LEAD := 16.0
## Maximum slow drift of the breeze direction around base_direction.
const DRIFT_MAX_DEG := 18.0

static var strength: float = 1.0
static var speed: float = 1.0
static var base_strength: float = 1.0
static var base_direction: Vector2 = DEFAULT_DIRECTION
static var current_strength: float = 1.0
static var current_direction: Vector2 = DEFAULT_DIRECTION
static var wind_scroll: Vector2 = Vector2.ZERO
static var gust_scroll: Vector2 = Vector2.ZERO
static var strong_scroll: Vector2 = Vector2.ZERO
static var cloud_scroll: Vector2 = Vector2.ZERO
static var gust_offset: Vector2 = Vector2.ZERO
static var wind_phase: float = 0.0
static var breeze_strength: float = 0.28
static var gust_strength: float = 0.0
static var strong_strength: float = 0.0
static var gust_wave_speed: float = 3.4
static var manual_direction_lock: bool = false
## World XZ point the fronts are aimed at (main.gd feeds the camera target).
static var focus: Vector2 = Vector2.ZERO
static var gust_dir: Vector2 = DEFAULT_DIRECTION.normalized()
static var gust_origin: Vector2 = Vector2.ZERO
static var gust_head: float = 0.0
static var gust_half_width: float = 18.0
static var gust_seed: float = 0.0
static var strong_dir: Vector2 = DEFAULT_DIRECTION.normalized()
static var strong_origin: Vector2 = Vector2.ZERO
static var strong_head: float = 0.0
static var strong_seed: float = 0.0
static var _time: float = 0.0

## Water clocks (WATER-CAUSTICS-01): phases and drifts that grow by "rate now x dt". The
## shader only reads the sum; before, it multiplied the whole time played by the wind of the
## moment, and each gust shook the caustics more the longer the game ran.
const WATER_TURNS := 64.0 # WB_K in water_common.gdshaderinc
const WATER_PERIOD := TAU * WATER_TURNS
const WATER_LATTICE := 256.0 # WB_LATTICE
const CAUSTIC_RATE_CALM := 0.9
## A full gust makes the light dance this much faster, never more.
const CAUSTIC_RATE_WIND := 0.55
const WATER_EASE := 1.1
const WATER_MAX_DT := 0.1
static var water_phase: Vector4 = Vector4(0.0, 2.0, 0.0, 0.0)
static var water_drift: Vector4 = Vector4.ZERO
static var water_agitation: float = 0.0

static var _event_rng := RandomNumberGenerator.new()
static var _rng_initialized := false

static var _mod_active: bool = false
static var _mod_cooldown: float = 12.0
static var _mod_elapsed: float = 0.0
static var _mod_duration: float = 5.0
static var _mod_peak: float = 1.0

static var _strong_active: bool = false
static var _strong_cooldown: float = 65.0
static var _strong_elapsed: float = 0.0
static var _strong_duration: float = 8.0
static var _strong_peak: float = 1.0
static var _strong_veer_target: float = 0.0
static var _strong_veer_current: float = 0.0


static func _ensure_rng() -> void:
	if not _rng_initialized:
		_event_rng.randomize()
		_rng_initialized = true
		_reset_period_timers()


static func _reset_period_timers() -> void:
	_mod_active = false
	_mod_elapsed = 0.0
	_mod_duration = _event_rng.randf_range(MODERATE_DURATION_MIN, MODERATE_DURATION_MAX)
	_mod_peak = 1.0
	_mod_cooldown = _event_rng.randf_range(MODERATE_INTERVAL_MIN, MODERATE_INTERVAL_MAX)

	_strong_active = false
	_strong_elapsed = 0.0
	_strong_duration = _event_rng.randf_range(STRONG_DURATION_MIN, STRONG_DURATION_MAX)
	_strong_peak = 1.0
	_strong_cooldown = _event_rng.randf_range(STRONG_INTERVAL_MIN, STRONG_INTERVAL_MAX)
	_strong_veer_target = 0.0
	_strong_veer_current = 0.0
	gust_offset = Vector2(_event_rng.randf_range(-80.0, 80.0), _event_rng.randf_range(-80.0, 80.0))


## A new moderate gust: a local front born upwind of the focus, aimed so its edge
## reaches the focus about a third of the way into the event.
static func _start_gust_front() -> void:
	gust_offset = Vector2(_event_rng.randf_range(-80.0, 80.0), _event_rng.randf_range(-80.0, 80.0))
	gust_dir = current_direction.normalized() if current_direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	var perp := Vector2(-gust_dir.y, gust_dir.x)
	var approach := GUST_FRONT_SPEED * maxf(0.1, speed) * _mod_duration * 0.35 + _event_rng.randf_range(-4.0, 6.0)
	gust_origin = focus - gust_dir * approach + perp * _event_rng.randf_range(-14.0, 14.0)
	gust_head = 0.0
	gust_half_width = _event_rng.randf_range(14.0, 24.0)
	gust_seed = fposmod(gust_offset.x * 0.37 + gust_offset.y * 0.11, 97.0)
	gust_scroll = Vector2.ZERO


## A new strong front: born far upwind so it sweeps across the whole visible map.
static func _start_strong_front() -> void:
	strong_dir = current_direction.normalized() if current_direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	var perp := Vector2(-strong_dir.y, strong_dir.x)
	strong_origin = focus - strong_dir * STRONG_FRONT_REACH + perp * _event_rng.randf_range(-20.0, 20.0)
	strong_head = 0.0
	strong_seed = _event_rng.randf_range(0.0, 97.0)
	strong_scroll = Vector2.ZERO


static func set_seed(p_seed: int) -> void:
	_event_rng.seed = p_seed
	_rng_initialized = true
	_time = 0.0
	reset_to_breeze()


static func trigger_moderate_gust(duration: float = -1.0, peak: float = 1.0) -> void:
	_ensure_rng()
	_mod_active = true
	_mod_elapsed = 0.0
	_mod_duration = duration if duration > 0.0 else _event_rng.randf_range(MODERATE_DURATION_MIN, MODERATE_DURATION_MAX)
	_mod_peak = clampf(peak, 0.0, 2.0)
	_start_gust_front()


static func trigger_strong_wind(duration: float = -1.0, peak: float = 1.0) -> void:
	_ensure_rng()
	_strong_active = true
	_strong_elapsed = 0.0
	_strong_duration = duration if duration > 0.0 else _event_rng.randf_range(STRONG_DURATION_MIN, STRONG_DURATION_MAX)
	_strong_peak = clampf(peak, 0.0, 2.0)
	_strong_veer_target = deg_to_rad(_event_rng.randf_range(-10.0, 10.0))
	_start_strong_front()


static func reset_to_breeze() -> void:
	_ensure_rng()
	_reset_period_timers()
	gust_strength = 0.0
	strong_strength = 0.0
	if strength <= 0.0001 or base_strength <= 0.0001:
		current_strength = 0.0
		breeze_strength = 0.0
	else:
		breeze_strength = strength * 0.28
		current_strength = strength * 0.80
	current_direction = base_direction
	_push_globals()


static func get_period_state() -> Dictionary:
	return {
		"breeze": breeze_strength,
		"moderate": gust_strength,
		"strong": strong_strength,
		"mod_active": _mod_active,
		"mod_cooldown": _mod_cooldown,
		"strong_active": _strong_active,
		"strong_cooldown": _strong_cooldown,
		"gust_offset": gust_offset,
		"gust_dir": gust_dir,
		"gust_origin": gust_origin,
		"gust_head": gust_head,
		"strong_dir": strong_dir,
		"strong_origin": strong_origin,
		"strong_head": strong_head,
	}


static func apply(p_strength: float, p_speed: float, direction: Vector2 = DEFAULT_DIRECTION) -> void:
	_ensure_rng()
	base_strength = clampf(p_strength, 0.0, 2.5)
	strength = base_strength
	speed = clampf(p_speed, 0.1, 3.0)
	base_direction = direction.normalized() if direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	current_direction = base_direction
	_reset_period_timers()
	if strength <= 0.0001:
		current_strength = 0.0
		breeze_strength = 0.0
		gust_strength = 0.0
		strong_strength = 0.0
	else:
		current_strength = base_strength
		breeze_strength = strength * 0.28
		gust_strength = 0.0
		strong_strength = 0.0
	_push_globals()


static func set_direction_locked(p_direction: Vector2, locked: bool = true) -> void:
	base_direction = p_direction.normalized() if p_direction.length_squared() > 0.0001 else DEFAULT_DIRECTION.normalized()
	current_direction = base_direction
	manual_direction_lock = locked
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)


## How much the wind stirs the water now, 0 (calm) .. 1 (strong front), eased so that a gust
## comes and goes smoothly even if its strength changes at once.
static func _tick_water(dt: float) -> void:
	dt = minf(dt, WATER_MAX_DT)
	var target := clampf((breeze_strength * 0.5 + gust_strength * 0.55 + strong_strength * 0.8) / 1.2, 0.0, 1.0)
	water_agitation = lerpf(water_agitation, target, 1.0 - exp(-WATER_EASE * dt))
	var pace := maxf(0.25, speed)
	var rate := (CAUSTIC_RATE_CALM + CAUSTIC_RATE_WIND * water_agitation) * pace
	water_phase.x = fposmod(water_phase.x + rate * dt, WATER_PERIOD)
	water_phase.y = fposmod(water_phase.y + rate * 0.8 * dt, WATER_PERIOD)
	water_phase.z = fposmod(water_phase.z + pace * dt, WATER_PERIOD)
	var d := current_direction
	var step := dt * pace
	water_drift.x = fposmod(water_drift.x + d.x * (1.8 * 2.2 + 0.6) * step, WATER_LATTICE)
	water_drift.y = fposmod(water_drift.y + d.y * (1.8 * 2.2 + 0.6) * step, WATER_LATTICE)
	water_drift.z = fposmod(water_drift.z + (d.x * 1.8 * 1.3 + d.y * 0.9) * step, WATER_LATTICE)
	water_drift.w = fposmod(water_drift.w + (d.y * 1.8 * 1.3 + d.x * 0.9) * step, WATER_LATTICE)


static func tick(delta: float) -> void:
	_ensure_rng()
	var dt := maxf(delta, 0.0)
	if strength <= 0.0001 or base_strength <= 0.0001:
		current_strength = 0.0
		breeze_strength = 0.0
		gust_strength = 0.0
		strong_strength = 0.0
		_mod_active = false
		_mod_elapsed = 0.0
		_strong_active = false
		_strong_elapsed = 0.0
		_strong_veer_current = 0.0
		current_direction = base_direction
		_tick_water(dt)
		_push_globals()
		return
	var s := maxf(0.1, speed)
	_time += dt * s

	# Period 1 — Brisa Permanente: always active, gentle multi-frequency breathing.
	breeze_strength = strength * (0.28 + 0.08 * sin(_time * 0.55) + 0.06 * sin(_time * 0.23 + 1.4))

	# Period 2 — Rajadas Moderadas: intermittent fronts (8-25s apart, 3-7s long).
	var mod_env := 0.0
	if not _mod_active:
		_mod_cooldown -= dt
		if _mod_cooldown <= 0.0:
			_mod_active = true
			_mod_elapsed = 0.0
			_mod_duration = _event_rng.randf_range(MODERATE_DURATION_MIN, MODERATE_DURATION_MAX)
			_mod_peak = _event_rng.randf_range(0.78, 1.05)
			_start_gust_front()
	if _mod_active:
		_mod_elapsed += dt
		if _mod_elapsed >= _mod_duration:
			_mod_active = false
			_mod_elapsed = 0.0
			_mod_cooldown = _event_rng.randf_range(MODERATE_INTERVAL_MIN, MODERATE_INTERVAL_MAX)
			mod_env = 0.0
		else:
			var t_norm := clampf(_mod_elapsed / maxf(0.05, _mod_duration), 0.0, 1.0)
			if t_norm < 0.30:
				mod_env = smoothstep(0.0, 0.30, t_norm)
			else:
				var decay_u := (t_norm - 0.30) / 0.70
				mod_env = pow(clampf(1.0 - smoothstep(0.0, 1.0, decay_u), 0.0, 1.0), 1.25)
	gust_strength = mod_env * _mod_peak * strength

	# Period 3 — Vento Forte Global: rare landscape surges (45-120s apart, 5-12s long).
	var strong_env := 0.0
	if not _strong_active:
		_strong_cooldown -= dt
		if _strong_cooldown <= 0.0:
			_strong_active = true
			_strong_elapsed = 0.0
			_strong_duration = _event_rng.randf_range(STRONG_DURATION_MIN, STRONG_DURATION_MAX)
			_strong_peak = _event_rng.randf_range(0.82, 1.10)
			_strong_veer_target = deg_to_rad(_event_rng.randf_range(-10.0, 10.0))
			_start_strong_front()
	if _strong_active:
		_strong_elapsed += dt
		if _strong_elapsed >= _strong_duration:
			_strong_active = false
			_strong_elapsed = 0.0
			_strong_cooldown = _event_rng.randf_range(STRONG_INTERVAL_MIN, STRONG_INTERVAL_MAX)
			_strong_veer_target = 0.0
			strong_env = 0.0
		else:
			var st_norm := clampf(_strong_elapsed / maxf(0.05, _strong_duration), 0.0, 1.0)
			# Gradual entry (the front is still crossing the map) and a long, soft exit.
			if st_norm < 0.30:
				strong_env = smoothstep(0.0, 0.30, st_norm)
			elif st_norm < 0.60:
				strong_env = 1.0
			else:
				strong_env = 1.0 - smoothstep(0.60, 1.0, st_norm)
	strong_strength = strong_env * _strong_peak * strength

	# Direction drift: slow organic wander + temporary strong-wind veer, strictly within +/-26 deg.
	if manual_direction_lock:
		_strong_veer_current = 0.0
		current_direction = base_direction
	else:
		_strong_veer_current = lerpf(_strong_veer_current, _strong_veer_target * strong_env, minf(1.0, dt * 1.4))
		var base_drift := (sin(_time * 0.11) * 0.65 + sin(_time * 0.047 + 1.4) * 0.35) * deg_to_rad(DRIFT_MAX_DEG)
		var max_drift := deg_to_rad(26.0)
		var drift_rad := clampf(base_drift + _strong_veer_current, -max_drift, max_drift)
		current_direction = base_direction.rotated(drift_rad).normalized()

	# Smooth scalar total intensity bounded cleanly in [0.72, 1.32] * base_strength.
	var ambient_swell := 0.80 + 0.12 * (0.5 + 0.5 * sin(_time * 0.45))
	var combined_factor := ambient_swell + 0.20 * mod_env + 0.20 * strong_env
	current_strength = clampf(strength * combined_factor, strength * 0.72, strength * 1.32)

	# Separate monotonic advection scrolls per wind period (prevents dir(t) * TIME whipping).
	var scroll_speed := maxf(0.25, speed)
	wind_scroll += current_direction * (1.8 * scroll_speed) * dt
	cloud_scroll += current_direction * (0.35 * scroll_speed) * dt
	wind_phase += dt * (1.35 * scroll_speed)
	# Fronts travel along the direction they were born with (no swing around the origin).
	var gust_step := GUST_FRONT_SPEED * scroll_speed * dt
	var strong_step := STRONG_FRONT_SPEED * scroll_speed * dt
	gust_head += gust_step
	strong_head += strong_step
	gust_scroll += gust_dir * gust_step
	strong_scroll += strong_dir * strong_step
	_tick_water(dt)
	_push_globals()


static func _push_globals() -> void:
	RenderingServer.global_shader_parameter_set("wind_direction", current_direction)
	RenderingServer.global_shader_parameter_set("wind_strength", current_strength)
	RenderingServer.global_shader_parameter_set("wind_speed", speed)
	RenderingServer.global_shader_parameter_set("wind_scroll", wind_scroll)
	RenderingServer.global_shader_parameter_set("wind_gust_scroll", gust_scroll)
	RenderingServer.global_shader_parameter_set("wind_strong_scroll", strong_scroll)
	RenderingServer.global_shader_parameter_set("wind_cloud_scroll", cloud_scroll)
	RenderingServer.global_shader_parameter_set("wind_gust_offset", gust_offset)
	RenderingServer.global_shader_parameter_set("wind_phase", wind_phase)
	RenderingServer.global_shader_parameter_set("water_phase", water_phase)
	RenderingServer.global_shader_parameter_set("water_drift", water_drift)
	RenderingServer.global_shader_parameter_set("wind_breeze_strength", breeze_strength)
	RenderingServer.global_shader_parameter_set("wind_gust_strength", gust_strength)
	RenderingServer.global_shader_parameter_set("wind_strong_strength", strong_strength)
	RenderingServer.global_shader_parameter_set("wind_base_direction", base_direction)
	RenderingServer.global_shader_parameter_set("wind_gust_front", Vector4(gust_origin.x, gust_origin.y, gust_head, gust_half_width))
	RenderingServer.global_shader_parameter_set("wind_strong_front", Vector4(strong_origin.x, strong_origin.y, strong_head, STRONG_FRONT_LEAD))
	RenderingServer.global_shader_parameter_set("wind_front_dirs", Vector4(gust_dir.x, gust_dir.y, strong_dir.x, strong_dir.y))
	var sp := maxf(0.25, speed)
	RenderingServer.global_shader_parameter_set("wind_event_params", Vector4(gust_seed, strong_seed, GUST_FRONT_SPEED * sp, STRONG_FRONT_SPEED * sp))


static func strength_for(preset: String) -> float:
	return float(STRENGTH_PRESETS.get(preset, 1.0))


static func speed_for(preset: String) -> float:
	return float(SPEED_PRESETS.get(preset, 1.0))
