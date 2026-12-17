class_name FootstepController
extends Node

## Surface-aware 3D footstep audio controller (D2).
## Detects indoor room finishes (wood/stone), outdoor stone paths/plazas/pavilions,
## and lawn grass; loads optional WAV drop-ins or synthesizes warm 16-bit PCM variants
## in memory; enforces anti-overlap cooldown, L/R pitch nuance, and 3D distance attenuation.

const SURFACES := ["wood", "stone", "grass"]
const BASE_VOLUMES_DB := {
	"wood": -15.0,
	"stone": -14.0,
	"grass": -17.0,
}
const STEP_COOLDOWN_MSEC := 180
const POOL_SIZE := 4
const SAMPLE_RATE := 22050

const WOOD_FINISHES := ["walnut_parquet", "oak_planks"]
const STONE_FINISHES := ["marble_cream", "marble_checker", "terracotta", "flagstone"]

## Standard paved exterior rects (matches MansionArchitecture._build_ground) when no
## GroundCoverMask has been built yet (e.g. unit tests or early boot).
const FALLBACK_PATH_RECTS: Array[Rect2] = [
	Rect2(-8.0, 14.0, 16.0, 3.5),     # FrontPlaza
	Rect2(-1.6, 17.5, 3.2, 12.0),     # Path_Main
	Rect2(-5.0, 19.0, 10.0, 6.0),     # FountainPlaza_South
	Rect2(-6.0, -10.0, 12.0, 4.0),    # BackTerrace
	Rect2(-1.5, -11.0, 3.0, 1.0),     # Path_BackFountain
	Rect2(-4.0, -17.0, 8.0, 6.0),     # FountainPlaza_North
	Rect2(-23.5, -9.5, 52.1, 2.0),    # Ring_North
	Rect2(-23.5, -9.5, 2.0, 30.5),    # Ring_West
	Rect2(26.8, -9.5, 1.8, 30.5),     # Ring_East
	Rect2(-23.5, 19.0, 52.1, 2.0),    # Ring_South
	Rect2(-23.0, -10.0, 2.5, 0.5),    # Path_Greenhouse
	Rect2(20.0, -11.0, 2.0, 1.5),     # Path_Gazebo
	Rect2(-21.5, 1.5, 1.5, 1.5),      # Path_WestDoor
	Rect2(24.0, 1.5, 2.8, 1.5),       # Path_EastDoor
	Rect2(6.0, 11.75, 5.0, 1.5),      # Path_ServiceWest
	Rect2(6.0, 13.25, 2.0, 0.75),     # Path_ServiceWestLink
	Rect2(26.0, 11.8, 0.8, 1.4),      # Path_ServiceEast
]

var enabled: bool = true
var last_played_info: Dictionary = {}

var _streams: Dictionary = {} # surface -> Array[AudioStream]
var _pool: Array[AudioStreamPlayer3D] = []
var _pool_cursor: int = 0
var _actor_state: Dictionary = {} # actor_id -> { last_step_msec, last_variant_idx, left_foot }
var _rng := RandomNumberGenerator.new()


func _ready() -> void:
	_rng.randomize()
	_ensure_streams_loaded()
	_ensure_pool()


## Detects walkable surface ("wood", "stone", or "grass") at a world position.
static func detect_surface(pos: Vector3, ground_mask: GroundCoverMask = null) -> String:
	if WorldLevels.is_inside_building(pos):
		var storey := clampi(WorldLevels.storey_for_height(pos.y), -1, 1)
		var room_id := MansionPlan.room_at(pos.x, pos.z, storey)
		if room_id != "":
			var room := MansionPlan.get_room(room_id)
			if room.size() >= 6:
				var finish := str(room[5])
				if finish in WOOD_FINISHES:
					return "wood"
				if finish in STONE_FINISHES:
					return "stone"
		return "stone"

	var pav := MansionPlan.pavilion_at(pos.x, pos.z)
	if pav == "conservatory" or pav == "back_terrace":
		return "stone"

	var p2 := Vector2(pos.x, pos.z)
	if ground_mask != null and not ground_mask.path_rects.is_empty():
		for entry in ground_mask.path_rects:
			var rect: Variant = entry.get("rect", null)
			if rect is Rect2 and (rect as Rect2).has_point(p2):
				return "stone"
	else:
		for rect in FALLBACK_PATH_RECTS:
			if rect.has_point(p2):
				return "stone"

	return "grass"


## Plays one attenuated 3D footstep for `actor_id`, returning the surface name or "" if skipped.
func play_step(
	world_pos: Vector3,
	actor_id: String = "master",
	is_running: bool = false,
	ground_mask: GroundCoverMask = null
) -> String:
	if not enabled:
		return ""
	_ensure_streams_loaded()
	_ensure_pool()

	var now_msec := Time.get_ticks_msec()
	var state: Dictionary = _actor_state.get(actor_id, {
		"last_step_msec": -100000,
		"last_variant_idx": -1,
		"left_foot": false,
	})

	if now_msec - int(state["last_step_msec"]) < STEP_COOLDOWN_MSEC:
		return ""

	var surface := detect_surface(world_pos, ground_mask)
	var variants: Array = _streams.get(surface, [])
	if variants.is_empty():
		return ""

	var last_idx := int(state["last_variant_idx"])
	var variant_idx := 0
	if variants.size() > 1:
		var candidates: Array[int] = []
		for i in range(variants.size()):
			if i != last_idx:
				candidates.append(i)
		variant_idx = candidates[_rng.randi_range(0, candidates.size() - 1)]

	var is_left := not bool(state["left_foot"])
	var foot_offset := 0.025 if is_left else -0.025
	var pitch := clampf(_rng.randf_range(0.92, 1.08) + foot_offset, 0.85, 1.15)
	var base_db := float(BASE_VOLUMES_DB.get(surface, -15.0))
	var volume_db := base_db + _rng.randf_range(-1.2, 1.2) + (1.5 if is_running else 0.0)

	var player := _acquire_player()
	if player == null:
		return ""

	player.global_position = world_pos
	player.stream = variants[variant_idx] as AudioStream
	player.pitch_scale = pitch
	player.volume_db = volume_db
	player.play()

	state["last_step_msec"] = now_msec
	state["last_variant_idx"] = variant_idx
	state["left_foot"] = is_left
	_actor_state[actor_id] = state

	last_played_info = {
		"actor_id": actor_id,
		"surface": surface,
		"variant_idx": variant_idx,
		"pitch_scale": pitch,
		"volume_db": volume_db,
		"is_running": is_running,
		"left_foot": is_left,
		"timestamp_msec": now_msec,
	}
	return surface


func get_pool_players() -> Array[AudioStreamPlayer3D]:
	_ensure_pool()
	return _pool.duplicate()


func get_variants_for(surface: String) -> Array:
	_ensure_streams_loaded()
	return (_streams.get(surface, []) as Array).duplicate()


func _ensure_pool() -> void:
	if not _pool.is_empty():
		return
	if AudioServer.get_bus_index("SFX") == -1:
		var idx := AudioServer.bus_count
		AudioServer.add_bus(idx)
		AudioServer.set_bus_name(idx, "SFX")
		AudioServer.set_bus_send(idx, "Master")

	for i in range(POOL_SIZE):
		var p := AudioStreamPlayer3D.new()
		p.name = "FootstepPlayer_%d" % i
		p.bus = &"SFX"
		p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_INVERSE_DISTANCE
		p.unit_size = 4.5
		p.max_distance = 14.0
		add_child(p)
		_pool.append(p)


func _acquire_player() -> AudioStreamPlayer3D:
	for p in _pool:
		if is_instance_valid(p) and not p.playing:
			return p
	if _pool.is_empty():
		return null
	var chosen := _pool[_pool_cursor % _pool.size()]
	_pool_cursor = (_pool_cursor + 1) % _pool.size()
	return chosen


func _ensure_streams_loaded() -> void:
	if not _streams.is_empty():
		return
	for surface in SURFACES:
		var loaded: Array = []
		var base_path := "res://assets/audio/sfx/step_%s.wav" % surface
		if ResourceLoader.exists(base_path):
			var st := load(base_path) as AudioStream
			if st != null:
				loaded.append(st)
		for idx in range(1, 4):
			var p := "res://assets/audio/sfx/step_%s_%d.wav" % [surface, idx]
			if ResourceLoader.exists(p):
				var st := load(p) as AudioStream
				if st != null:
					loaded.append(st)
		if loaded.is_empty():
			for v in range(3):
				loaded.append(_synthesize_step_wav(surface, v))
		_streams[surface] = loaded


## Generates subtle, warm 16-bit PCM AudioStreamWAV variants in memory (~85-125ms, 22050Hz).
func _synthesize_step_wav(surface: String, variant_idx: int) -> AudioStreamWAV:
	var gen := RandomNumberGenerator.new()
	gen.seed = hash("%s_%d" % [surface, variant_idx])

	var dur_sec := 0.105
	if surface == "stone":
		dur_sec = 0.088 + float(variant_idx) * 0.005
	elif surface == "wood":
		dur_sec = 0.100 + float(variant_idx) * 0.007
	else:
		dur_sec = 0.112 + float(variant_idx) * 0.006

	var num_samples := int(round(dur_sec * float(SAMPLE_RATE)))
	var pcm := PackedByteArray()
	pcm.resize(num_samples * 2)

	var lp_state := 0.0
	var lp_state_2 := 0.0
	var hp_prev_in := 0.0
	var hp_prev_out := 0.0
	var phase_main := 0.0
	var phase_body := 0.0

	var wood_f0 := 172.0 + float(variant_idx) * 11.0
	var wood_f1 := 88.0 + float(variant_idx) * 5.0
	var stone_f0 := 136.0 + float(variant_idx) * 9.0
	var stone_tap := 465.0 + float(variant_idx) * 32.0

	for i in range(num_samples):
		var t := float(i) / float(SAMPLE_RATE)
		var u := float(i) / float(maxi(1, num_samples - 1))
		var fade_in := smoothstep(0.0, 0.003, t)
		var fade_out := 1.0 - smoothstep(dur_sec - 0.014, dur_sec, t)
		var raw_noise := gen.randf_range(-1.0, 1.0)
		var sample := 0.0

		if surface == "wood":
			# Warm low-mid thud + brief hollow wooden resonance + soft brush transient
			var freq := lerpf(wood_f0, wood_f1, minf(1.0, t / 0.045))
			phase_main += TAU * freq / float(SAMPLE_RATE)
			phase_body += TAU * (wood_f0 * 1.65) / float(SAMPLE_RATE)
			lp_state = lerpf(lp_state, raw_noise, 0.22)
			var thud := sin(phase_main) * exp(-t * 46.0) * 0.56
			var body := sin(phase_body) * exp(-t * 72.0) * 0.20
			var brush := lp_state * exp(-t * 95.0) * 0.16
			sample = (thud + body + brush) * fade_in * fade_out
		elif surface == "stone":
			# Clean crisp muted heel tap + tight low thump
			phase_main += TAU * lerpf(stone_f0 * 1.25, stone_f0 * 0.85, minf(1.0, t / 0.03)) / float(SAMPLE_RATE)
			phase_body += TAU * stone_tap / float(SAMPLE_RATE)
			lp_state = lerpf(lp_state, raw_noise, 0.34)
			var thump := sin(phase_main) * exp(-t * 62.0) * 0.42
			var heel := sin(phase_body) * exp(-t * 112.0) * 0.28
			var grit := lp_state * exp(-t * 135.0) * 0.18
			sample = (thump + heel + grit) * fade_in * fade_out
		else:
			# Grass: soft band-filtered rustle envelope, zero tonal oscillator
			hp_prev_out = 0.86 * (hp_prev_out + raw_noise - hp_prev_in)
			hp_prev_in = raw_noise
			lp_state = lerpf(lp_state, hp_prev_out, 0.36)
			lp_state_2 = lerpf(lp_state_2, lp_state, 0.36)
			var swish_env := sin(PI * u) * exp(-u * 1.35)
			var blade_mod := 0.82 + 0.18 * sin(TAU * (38.0 + float(variant_idx) * 7.0) * t)
			sample = lp_state_2 * swish_env * blade_mod * 0.52 * fade_in * fade_out

		var s16 := clampi(int(round(clampf(sample, -1.0, 1.0) * 32767.0)), -32767, 32767)
		pcm.encode_s16(i * 2, s16)

	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.loop_mode = AudioStreamWAV.LOOP_DISABLED
	wav.data = pcm
	return wav
