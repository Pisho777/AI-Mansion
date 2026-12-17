class_name WorldClock
extends RefCounted

## The world's time of day (VIS-D), kept apart from the visuals.
##
## Two modes:
## - "game": a game clock that advances at a configurable speed and is saved, so the
##   world resumes at the hour it was left.
## - "realtime": follows the computer's local clock (hours, minutes and seconds).
##
## The clock only produces `hours` (0..24). StylizedAtmosphere and the light system
## read it; nothing here touches nodes. A short eased "travel" lets the HUD button jump
## to the next period without a visual cut.

const MODE_GAME := "game"
const MODE_REALTIME := "realtime"
const MODES := [MODE_GAME, MODE_REALTIME]

## Game hours per real second. normal = one game day in 24 real minutes.
const SPEED_PRESETS := {
	"paused": 0.0,
	"slow": 24.0 / (48.0 * 60.0),
	"normal": 24.0 / (24.0 * 60.0),
	"fast": 24.0 / (6.0 * 60.0),
}

## Targets for the HUD button: morning, afternoon, golden hour, night.
const PERIODS := [8.0, 13.5, 18.0, 21.5]

var mode: String = MODE_GAME
var speed_preset: String = "normal"
var hours: float = 14.0
var _saved_game_hours: float = 14.0

var _travel_from: float = 0.0
var _travel_span: float = 0.0
var _travel_t: float = 1.0
var _travel_duration: float = 2.5


static func speed_for(preset: String) -> float:
	return float(SPEED_PRESETS.get(preset, SPEED_PRESETS["normal"]))


## Local time of the operating system as fractional hours.
static func system_hours() -> float:
	var t := Time.get_time_dict_from_system()
	return float(t.get("hour", 12)) + float(t.get("minute", 0)) / 60.0 + float(t.get("second", 0)) / 3600.0


func configure(p_mode: String, p_speed: String, saved_hours: float = -1.0) -> void:
	var prev_mode := mode
	mode = p_mode if MODES.has(p_mode) else MODE_GAME
	speed_preset = p_speed if SPEED_PRESETS.has(p_speed) else "normal"
	if saved_hours >= 0.0:
		_saved_game_hours = fposmod(saved_hours, 24.0)
		hours = _saved_game_hours
	elif prev_mode == MODE_GAME and mode == MODE_REALTIME:
		_saved_game_hours = fposmod(hours, 24.0)
	elif prev_mode == MODE_REALTIME and mode == MODE_GAME:
		hours = fposmod(_saved_game_hours, 24.0)
	if mode == MODE_REALTIME:
		hours = system_hours()
		_travel_t = 1.0


## Switches between "game" and "realtime" live without losing the saved game hour.
func set_mode(new_mode: String, new_speed: String = "") -> void:
	var target_mode := new_mode if MODES.has(new_mode) else MODE_GAME
	if new_speed != "" and SPEED_PRESETS.has(new_speed):
		speed_preset = new_speed
	if target_mode == mode:
		if mode == MODE_REALTIME:
			hours = system_hours()
			_travel_t = 1.0
		return
	if target_mode == MODE_REALTIME:
		_saved_game_hours = fposmod(hours, 24.0)
		mode = MODE_REALTIME
		hours = system_hours()
		_travel_t = 1.0
	else:
		mode = MODE_GAME
		hours = fposmod(_saved_game_hours, 24.0)
		_travel_t = 1.0


func is_traveling() -> bool:
	return _travel_t < 1.0


## Advances the clock by `delta` real seconds and returns the hour.
func tick(delta: float) -> float:
	if _travel_t < 1.0:
		_travel_t = minf(1.0, _travel_t + delta / _travel_duration)
		# Ease in and out, always moving forward in time.
		var e := _travel_t * _travel_t * (3.0 - 2.0 * _travel_t)
		hours = fposmod(_travel_from + _travel_span * e, 24.0)
		_saved_game_hours = hours
		return hours
	if mode == MODE_REALTIME:
		hours = system_hours()
	else:
		hours = fposmod(hours + delta * speed_for(speed_preset), 24.0)
		_saved_game_hours = hours
	return hours


## Moves forward to `target` over `duration` seconds (game mode only).
func travel_to(target: float, duration: float = 2.5) -> void:
	if mode == MODE_REALTIME:
		return
	var span := fposmod(target - hours, 24.0)
	if span < 0.01:
		return
	_travel_from = hours
	_travel_span = span
	_travel_duration = maxf(0.1, duration)
	_travel_t = 0.0


## The next period after the current hour (wraps to the morning).
func next_period() -> float:
	for p in PERIODS:
		if float(p) > hours + 0.25:
			return float(p)
	return float(PERIODS[0])


## Sets the hour at once (tours, tests, saved state).
func set_hours(h: float) -> void:
	hours = fposmod(h, 24.0)
	if mode == MODE_GAME:
		_saved_game_hours = hours
	_travel_t = 1.0
