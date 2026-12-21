class_name MasterPlayer
extends Character2DIn3D

## Playable Master entity (2D pixel-art character in 3D isometric space).
## Independent from AI agents/runtimes. Supports 8-direction WASD/Arrows movement,
## 3D collisions via move_and_slide(), furniture anchor usage (sit/sleep/work/drink),
## proximity interaction, and position persistence.

signal interact_requested(target_node: Node)
signal nearby_prompt_changed(prompt_text: String)
signal step_taken
signal footstep_triggered(world_pos: Vector3, is_running: bool)

const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")

## Pace names and numbers live in LocomotionProfile.for_master() (LOCO-01).
@export var interact_radius: float = 1.75
## Proximity indicator (CTRL-01). The current target is kept until it leaves
## interact_radius + target_keep_margin, or until another one scores better by
## target_switch_margin: no flicker at the edge or between two equidistant targets.
@export var target_keep_margin: float = 0.35
@export var target_switch_margin: float = 0.2
## AI agents win close ties against furniture (VIS-UI-03).
const AGENT_PRIORITY_BONUS := 0.35
## Small bonus for a target in front of the Master (last walking direction).
const FACING_BONUS := 0.25

var input_enabled: bool = true
var is_using_anchor: bool = false
var _anchor_restore_pos: Vector3 = Vector3.ZERO
## Anchor animations done on a chair when there is one at the anchor (SEAT-POSE-01).
const SEATED_ANIMS: Array[String] = ["sitting", "seated", "working", "reading", "drinking"]
## Furniture anchors hold the body this far above the floor.
const ANCHOR_LIFT := 0.16
var motor := CharacterMotor.new()
var _last_prompt: String = ""
var _nearby_target: Node = null
var _prev_anim_phase: float = -1.0
var _prev_anim_name: String = ""
var _stride_dist_acc: float = 0.0
var _prev_foot_pos: Vector3 = Vector3.ZERO
## Last horizontal walking direction (world space), used for the facing bonus.
var facing_world_dir: Vector3 = Vector3.ZERO

func _ready() -> void:
	character_id = "master"
	display_name = "Master"
	metadata_path = "res://assets/characters/master/master.json"
	super._ready()
	# The pool edge stops only who walks by on a route: the Master goes in when they want to.
	collision_mask = NpcMover.WORLD_LAYER | NpcMover.NPC_LAYER | PoolStructure.POOL_LAYER
	motor.setup(self, LocomotionProfile.for_master())
	motor.landed.connect(_on_landed)
	platform_floor_layers &= ~NpcMover.NPC_LAYER
	_prev_foot_pos = global_position
	add_to_group("master_player")
	add_to_group(WorldNameplates.GROUP)

func get_nameplate_info() -> Dictionary:
	var info := super.get_nameplate_info()
	info["kind"] = "player"
	info["priority"] = -1
	return info

func enter_furniture_anchor(world_pos: Vector3, dir: String, anim_name: String) -> void:
	if not is_using_anchor:
		_anchor_restore_pos = global_position
	is_using_anchor = true
	# The anchor may be beside the chair: sit on the chair itself, facing where it faces.
	var seat: Node3D = null
	if SEATED_ANIMS.has(anim_name.get_slice("_", 0)):
		seat = SeatFit.find_seat(get_tree(), world_pos, 0.8 if anim_name.begins_with("s") else 0.4)
	settle_at(world_pos)
	motor.reset()
	if chibi_visual != null:
		chibi_visual.steer_dir = Vector3.ZERO
	facing = dir
	play_state_animation(anim_name)
	if seat != null or anim_name.begins_with("sit"):
		sit_on(seat, world_pos - Vector3(0.0, ANCHOR_LIFT, 0.0), MaidAutonomousLife._dir_string_to_vector(dir))

func exit_furniture_anchor() -> void:
	if not is_using_anchor:
		return
	is_using_anchor = false
	stand_from_seat()
	settle_at(_anchor_restore_pos)
	motor.reset()
	play_directional_animation(false)

func _unhandled_input(event: InputEvent) -> void:
	if not input_enabled:
		return
	if event.is_action_pressed("interact"):
		if is_using_anchor:
			exit_furniture_anchor()
			get_viewport().set_input_as_handled()
			return
		var target := get_nearby_target()
		if target != null and is_target_usable(target):
			interact_requested.emit(target)
			get_viewport().set_input_as_handled()

## Shift runs, Alt walks slowly; with both held, running wins.
func wanted_pace() -> int:
	if Input.is_action_pressed("run"):
		return CharacterMotor.Pace.RUN
	if Input.is_action_pressed("slow_walk"):
		return CharacterMotor.Pace.SLOW
	return CharacterMotor.Pace.WALK


func _physics_process(delta: float) -> void:
	var input_vec := Vector2.ZERO
	var jump := false
	if input_enabled:
		input_vec = Vector2(
			float(Input.is_action_pressed("move_right")) - float(Input.is_action_pressed("move_left")),
			float(Input.is_action_pressed("move_down")) - float(Input.is_action_pressed("move_up")))
		# Same speed in the eight directions.
		input_vec = input_vec.normalized()
		jump = Input.is_action_pressed("jump")

	if is_using_anchor:
		if input_vec == Vector2.ZERO and not jump:
			_update_proximity()
			return
		exit_furniture_anchor()
		# The press that stood the Master up is not also a jump.
		_jump_blocked = jump
	_jump_blocked = _jump_blocked and jump
	jump = jump and not _jump_blocked
	var wish := _camera_direction(input_vec)
	if input_vec != Vector2.ZERO:
		facing = _vector_to_8dir(input_vec)
		facing_world_dir = wish
	motor.move(delta, wish, wanted_pace(), jump)
	LocomotionAnimator.apply(self, motor, wish)
	_update_footsteps()
	_update_proximity()


var _jump_blocked: bool = false


func _camera_direction(input_vec: Vector2) -> Vector3:
	if input_vec == Vector2.ZERO:
		return Vector3.ZERO
	var right := Vector3(1.0, 0.0, 1.0)
	var back := Vector3(-1.0, 0.0, 1.0)
	var cam := get_viewport().get_camera_3d()
	if cam != null:
		right = cam.global_transform.basis.x
		back = cam.global_transform.basis.z
	right.y = 0.0
	back.y = 0.0
	return (right.normalized() * input_vec.x + back.normalized() * input_vec.y).normalized()


func _on_landed(speed: float) -> void:
	if not motor.is_in_water():
		_emit_footstep(speed > 4.0)

func _update_footsteps() -> void:
	var horiz_speed := Vector2(velocity.x, velocity.z).length()
	var moving_on_floor := not is_using_anchor and motor.grounded and not motor.swimming and horiz_speed > 0.35
	if not moving_on_floor:
		_prev_anim_phase = -1.0
		_prev_anim_name = ""
		_stride_dist_acc = 0.0
		_prev_foot_pos = global_position
		return

	var anim_driven := false
	if chibi_visual != null and chibi_visual.anim_player != null and chibi_visual.anim_player.is_playing():
		var cur_anim := str(chibi_visual.anim_player.current_animation)
		var bare := ChibiModelVisual._bare(cur_anim)
		if bare == "walk" or bare == "run" or bare == "slow_walk":
			var anim_len := chibi_visual.anim_player.current_animation_length
			if anim_len > 0.05:
				anim_driven = true
				var phase := fposmod(chibi_visual.anim_player.current_animation_position / anim_len, 1.0)
				if cur_anim != _prev_anim_name or _prev_anim_phase < 0.0:
					_prev_anim_name = cur_anim
					_prev_anim_phase = phase
				else:
					var crossed := _phase_crossed(_prev_anim_phase, phase, 0.22) or _phase_crossed(_prev_anim_phase, phase, 0.72)
					_prev_anim_phase = phase
					if crossed:
						_emit_footstep(bare == "run" or horiz_speed >= 2.8)

	if not anim_driven:
		_prev_anim_phase = -1.0
		_prev_anim_name = ""
		var step_dist := Vector2(global_position.x - _prev_foot_pos.x, global_position.z - _prev_foot_pos.z).length()
		_stride_dist_acc += step_dist
		if _stride_dist_acc >= 0.88:
			_stride_dist_acc = fmod(_stride_dist_acc, 0.88)
			_emit_footstep(horiz_speed >= 2.8)

	_prev_foot_pos = global_position

static func _phase_crossed(prev_p: float, cur_p: float, target_p: float) -> bool:
	if cur_p >= prev_p:
		return prev_p < target_p and cur_p >= target_p
	return prev_p < target_p or cur_p >= target_p

func _emit_footstep(is_running: bool) -> void:
	footstep_triggered.emit(global_position, is_running)
	step_taken.emit()

func _update_proximity() -> void:
	if is_using_anchor:
		var stand_prompt := "[%s] / WASD: Levantar" % InteractionPrompt.key()
		if stand_prompt != _last_prompt:
			_last_prompt = stand_prompt
			nearby_prompt_changed.emit(stand_prompt)
		return

	var best_node := pick_interaction_target(get_tree().get_nodes_in_group("interactables"))
	var best_prompt := interact_prompt_for(best_node) if best_node != null else ""

	if best_node != _nearby_target and best_node != null and best_node.has_method("on_master_approached"):
		best_node.call("on_master_approached", self)
	_nearby_target = best_node
	if best_prompt != _last_prompt:
		_last_prompt = best_prompt
		nearby_prompt_changed.emit(best_prompt)

## Whether a node can be the interaction target at all right now.
static func is_target_usable(node: Node) -> bool:
	if not is_instance_valid(node) or not (node is Node3D):
		return false
	if not (node as Node3D).is_visible_in_tree():
		return false
	if node.has_method("is_interaction_possible") and not bool(node.call("is_interaction_possible")):
		return false
	return true

## Lower is better: distance, minus the AI-agent bonus, minus a facing bonus for
## targets in front of the Master.
func target_score(n3d: Node3D) -> float:
	var to_target := n3d.global_position - global_position
	var score := to_target.length()
	if n3d.is_in_group("ai_agents"):
		score -= AGENT_PRIORITY_BONUS
	var flat := Vector3(to_target.x, 0.0, to_target.z)
	if facing_world_dir.length_squared() > 0.0001 and flat.length_squared() > 0.0001:
		score -= FACING_BONUS * maxf(0.0, flat.normalized().dot(facing_world_dir.normalized()))
	return score

## Chooses one target among the candidates (CTRL-01): only usable ones inside the
## radius; the current one stays while it is inside radius + margin and nothing is
## clearly better.
func pick_interaction_target(candidates: Array) -> Node:
	var best: Node3D = null
	var best_score := INF
	for node in candidates:
		if not is_target_usable(node):
			continue
		var n3d := node as Node3D
		if global_position.distance_to(n3d.global_position) > interact_radius:
			continue
		var sc := target_score(n3d)
		if best == null or sc < best_score:
			best = n3d
			best_score = sc
	var current := _nearby_target
	if current != null and is_target_usable(current) and current in candidates:
		var cur3d := current as Node3D
		if global_position.distance_to(cur3d.global_position) <= interact_radius + target_keep_margin:
			if best == null or best == cur3d:
				return cur3d
			if best_score > target_score(cur3d) - target_switch_margin:
				return cur3d
	return best

## Prompt for a target (VIS-UI-03): its own get_interact_prompt(), otherwise a
## fallback that still names the object ("[F] Interagir com Estante"), never a bare
## "[F] Interagir". The key is the live interaction binding.
static func interact_prompt_for(target: Node) -> String:
	if target == null:
		return ""
	if target.has_method("get_interact_prompt"):
		var p := str(target.call("get_interact_prompt")).strip_edges()
		if p != "":
			return p
	return InteractionPrompt.format("Interagir com %s" % object_display_name(target))

static func object_display_name(target: Node) -> String:
	for prop in ["display_name", "title"]:
		if prop in target:
			var v := str(target.get(prop)).strip_edges()
			if v != "" and v != "Objeto" and v != "Character":
				return v
	# "Anchor_LivingSofa" / "garden_bench_2" -> "Living Sofa" / "Garden Bench".
	var raw := str(target.name)
	for prefix in ["Anchor_", "Light_", "Portal_", "Info_"]:
		raw = raw.trim_prefix(prefix)
	raw = raw.rstrip("0123456789_")
	return raw.capitalize() if raw != "" else "objeto"

## What the Master would interact with on the interaction key right now (null if nothing).
func get_nearby_target() -> Node:
	return _nearby_target if is_instance_valid(_nearby_target) else null

func _vector_to_8dir(v: Vector2) -> String:
	var angle := rad_to_deg(atan2(v.y, v.x))
	if angle >= -22.5 and angle < 22.5:
		return "east"
	if angle >= 22.5 and angle < 67.5:
		return "southeast"
	if angle >= 67.5 and angle < 112.5:
		return "south"
	if angle >= 112.5 and angle < 157.5:
		return "southwest"
	if angle >= -67.5 and angle < -22.5:
		return "northeast"
	if angle >= -112.5 and angle < -67.5:
		return "north"
	if angle >= -157.5 and angle < -112.5:
		return "northwest"
	return "west"
