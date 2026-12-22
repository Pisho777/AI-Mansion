class_name ChibiModelVisual
extends Node3D

## Renders one 3D chibi character (GLB from the chibi pipeline) for a Character2DIn3D body.
## Only presentation lives here: which clip plays, how the model turns, materials,
## blinking, x-ray and level visibility. State decisions stay in the owner scripts,
## which keep calling play_named_animation() with the same logical ids the sprite
## system used, so no gameplay code depends on the representation.

signal clip_finished(logical_id: String)

const Catalog := preload("res://scripts/characters/character_visual_catalog.gd")
## Screen-relative sprite directions -> yaw offset from "toward the camera" (degrees).
const DIR_YAW := {
	"south": 0.0, "southeast": 45.0, "east": 90.0, "northeast": 135.0,
	"north": 180.0, "northwest": -135.0, "west": -90.0, "southwest": -45.0,
}
const CAMERA_YAW_DEG := 45.0 # IsometricCameraRig.ISO_YAW_DEG

## In the world the camera looks down: with the head level the upper lids hide the iris and
## everybody seems angry, so modular characters raise the face a little (radians).
const CAMERA_PITCH := 0.24
const EYES_AWAY: Array[String] = ["sleep", "swim", "swim_idle", "type", "read"]

var character_key: String = ""
var profile: Dictionary = {}
var model_root: Node3D
var anim_player: AnimationPlayer
var meshes: Array[MeshInstance3D] = []
var current_logical: String = ""
var current_clip: String = ""
var tint: Color = Color.WHITE
var turn_speed: float = 10.0

var _body: CharacterBody3D
var _target_yaw: float = deg_to_rad(CAMERA_YAW_DEG)
var _base_materials: Dictionary = {} # MeshInstance3D -> Array of materials (before x-ray)
var _xray_mat: StandardMaterial3D
var _locomotion: bool = false
## Playback follows the speed of the body against this ground/water speed of the clip.
const MAX_WALK_RATE := 2.35
const MAX_RUN_RATE := 1.75
const LEAN_MAX := 0.16
## Where the character wants to go: it turns there at once, before its speed follows.
var steer_dir: Vector3 = Vector3.ZERO
## Careful pace: long steps on the ground instead of a walk played slowly.
var slow_gait: bool = false
var _lean: float = 0.0
var _last_yaw: float = 0.0
var _blend: float = 0.2


func setup(key: String, prof: Dictionary, body: CharacterBody3D, tint_color: Color = Color.WHITE) -> bool:
	character_key = key
	profile = prof
	_body = body
	tint = tint_color
	name = "ChibiModel"
	_blend = float(Catalog.setting("blend_time", 0.2))
	model_root = _instantiate_model(prof)
	if model_root == null:
		return false
	model_root.name = "Model"
	add_child(model_root)
	anim_player = _find_anim_player(model_root)
	_collect_meshes(model_root)
	_configure_animations()
	_setup_seated_pose()
	_setup_modular()
	_apply_look()
	rotation.y = _target_yaw
	if anim_player != null and not anim_player.animation_finished.is_connected(_on_anim_finished):
		anim_player.animation_finished.connect(_on_anim_finished)
	return true


## A profile with a "look" (CharacterLook) is assembled from modules; any other one is a GLB.
func _instantiate_model(prof: Dictionary) -> Node3D:
	if prof.get("look") is CharacterLook:
		var res := CharacterAssembler.build(prof["look"])
		for issue: Dictionary in res["issues"]:
			push_warning("CharacterAssembler %s: %s %s" % [character_key, issue["id"], issue["text"]])
		return res["root"]
	var ps := Catalog.load_scene(str(prof.get("model", "")))
	return ps.instantiate() as Node3D if ps != null else null


## Face and head layers of a modular character (null on the older single-mesh models).
var face: FaceController = null
var head_layer: HeadLayer = null
var gestures: GestureLayer = null

func _setup_modular() -> void:
	face = model_root.get_node_or_null("Face") as FaceController
	if face == null:
		return
	for mod in model_root.find_children("*", "SkeletonModifier3D", true, false):
		if mod is HeadLayer:
			head_layer = mod
		elif mod is GestureLayer:
			gestures = mod
	# skirts, then hair and tail, react to the final pose: after the clip, the seat and the head
	for id in ["ClothLayer", "Springs"]:
		for layer in model_root.find_children(id, "SkeletonModifier3D", true, false):
			layer.get_parent().move_child(layer, -1)


## Plays a clip only on the arms while the body goes on (walk and wave). False on the older
## single-mesh models, which have no layers.
func gesture(logical: String, seconds: float = 0.0) -> bool:
	return gestures != null and gestures.play(Catalog.clip_for(logical), "", seconds)


func _find_anim_player(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for c in n.get_children():
		var r := _find_anim_player(c)
		if r != null:
			return r
	return null


## Seated pose (SEAT-POSE-01): legs and hips follow the measured chair, over any clip.
var seated_pose: SeatedPoseModifier = null

func _setup_seated_pose() -> void:
	var found := model_root.find_children("*", "Skeleton3D", true, false)
	if found.is_empty():
		return
	var mod := SeatedPoseModifier.new()
	if not mod.bones_ok(found[0]):
		mod.free()
		return
	mod.name = "SeatedPose"
	mod.height_m = float(profile.get("height_m", 1.25))
	mod.influence = 0.0
	mod.active = false
	found[0].add_child(mod)
	seated_pose = mod


func set_seated_weight(w: float) -> void:
	if seated_pose != null:
		seated_pose.active = w > 0.0
		seated_pose.influence = w


func _collect_meshes(n: Node) -> void:
	if n is MeshInstance3D:
		meshes.append(n)
	for c in n.get_children():
		_collect_meshes(c)


func _configure_animations() -> void:
	if anim_player == null:
		return
	for lib_name in anim_player.get_animation_library_list():
		var lib := anim_player.get_animation_library(lib_name)
		for an in lib.get_animation_list():
			var a := lib.get_animation(an)
			var clip := _bare(an)
			a.loop_mode = Animation.LOOP_LINEAR if Catalog.clip_loops(clip) else Animation.LOOP_NONE


## Godot may prefix imported names (e.g. "Armature|idle"); compare on the bare name.
static func _bare(anim_name: String) -> String:
	var n := anim_name
	var bar := n.rfind("|")
	if bar >= 0:
		n = n.substr(bar + 1)
	return n


func _anim_name_for_clip(clip: String) -> String:
	if anim_player == null:
		return ""
	if anim_player.has_animation(clip):
		return clip
	for an in anim_player.get_animation_list():
		if _bare(an) == clip:
			return an
	return ""


func has_clip(logical: String) -> bool:
	var clip := Catalog.clip_for(logical)
	return _anim_name_for_clip(clip) != "" or (Catalog.clip_fallback(clip) != "" and _anim_name_for_clip(Catalog.clip_fallback(clip)) != "")


## Plays a logical animation id. Returns false when the model has no matching clip.
func play(logical: String, force: bool = false) -> bool:
	var clip := Catalog.clip_for(logical)
	var an := _anim_name_for_clip(clip)
	if an == "":
		clip = Catalog.clip_fallback(clip) # models built before this clip existed
		an = _anim_name_for_clip(clip) if clip != "" else ""
	if an == "":
		return false
	_apply_direction_suffix(logical)
	_locomotion = clip == "walk" or clip == "run" or clip == "slow_walk"
	if _locomotion:
		an = _pick_locomotion_clip()
		if an == "":
			return false
	if not force and current_clip == an and anim_player.is_playing():
		current_logical = logical
		return true
	current_logical = logical
	current_clip = an
	if seated_pose != null:
		seated_pose.rest_hands = clip == "sit"
	if face != null:
		face.follow_clip(clip)
	if head_layer != null and _body != null:
		head_layer.look_angles.y = 0.0 if clip in EYES_AWAY else CAMERA_PITCH
	anim_player.speed_scale = 1.0
	anim_player.play(an, _blend)
	if force:
		anim_player.seek(0.0, true)
	return true


func _pick_locomotion_clip() -> String:
	var spd := _horizontal_speed()
	# Two thresholds: an NPC slowed down by somebody in the way does not flicker.
	var running := _bare(current_clip) == "run"
	var run_threshold := float(Catalog.setting("run_release", 1.9)) if running else float(Catalog.setting("run_threshold", 2.2))
	var run_an := _anim_name_for_clip("run")
	if spd >= run_threshold and run_an != "":
		return run_an
	if slow_gait:
		var slow_an := _anim_name_for_clip("slow_walk")
		if slow_an != "":
			return slow_an
	return _anim_name_for_clip("walk")


func _horizontal_speed() -> float:
	if _body == null:
		return 0.0
	return Vector2(_body.velocity.x, _body.velocity.z).length()


func _apply_direction_suffix(logical: String) -> void:
	for dir in DIR_YAW.keys():
		if logical.ends_with("_" + dir):
			face_screen_direction(dir)
			return


func _current_camera_yaw_deg() -> float:
	if is_inside_tree():
		var vp := get_viewport()
		if vp != null:
			var cam := vp.get_camera_3d()
			if cam != null:
				var rig := cam.get_parent()
				if rig != null and rig.has_method("get_target_yaw_deg"):
					return float(rig.call("get_target_yaw_deg"))
				var bz := cam.global_transform.basis.z
				if Vector2(bz.x, bz.z).length_squared() > 0.0001:
					return rad_to_deg(atan2(bz.x, bz.z))
	return CAMERA_YAW_DEG


## Sprite facing strings are screen-relative ("south" = toward the camera).
func face_screen_direction(dir: String) -> void:
	if DIR_YAW.has(dir):
		_target_yaw = deg_to_rad(_current_camera_yaw_deg() + float(DIR_YAW[dir]))


## World-space cardinal/intercardinal facing (independent of camera rotation):
## south=+Z (0°), east=+X (90°), north=-Z (180°), west=-X (-90°).
func face_world_direction(dir: String) -> void:
	if DIR_YAW.has(dir):
		_target_yaw = deg_to_rad(float(DIR_YAW[dir]))


func face_world_vector(v: Vector3) -> void:
	if Vector2(v.x, v.z).length_squared() > 0.0001:
		_target_yaw = atan2(v.x, v.z)


func get_target_yaw() -> float:
	return _target_yaw


func _process(delta: float) -> void:
	if steer_dir != Vector3.ZERO:
		face_world_vector(steer_dir)
	elif _body != null:
		var hv := Vector3(_body.velocity.x, 0.0, _body.velocity.z)
		if hv.length() > 0.2:
			face_world_vector(hv)
	rotation.y = lerp_angle(rotation.y, _target_yaw, clampf(turn_speed * delta, 0.0, 1.0))
	_update_lean(delta)
	if _locomotion and anim_player != null:
		var want := _pick_locomotion_clip()
		if want != current_clip and want != "":
			_switch_gait(want)
		var gait := _bare(current_clip)
		anim_player.speed_scale = _pace(gait + "_reference_speed", MAX_RUN_RATE if gait == "run" else MAX_WALK_RATE)
	elif _bare(current_clip) == "swim" and anim_player != null:
		anim_player.speed_scale = _pace("swim_reference_speed", 1.8)
	_update_blink(delta)


## Playback rate that keeps the feet (or strokes) matched to the real speed. The catalog
## speeds were measured on a model of reference_height_m; longer legs cover more ground.
func _pace(setting_key: String, max_rate: float) -> float:
	var spd := _horizontal_speed()
	if spd <= 0.05:
		return 0.35
	var size := float(profile.get("height_m", 1.25)) / maxf(float(Catalog.setting("reference_height_m", 1.25)), 0.1)
	return clampf(spd / maxf(float(Catalog.setting(setting_key, 1.0)) * size, 0.01), 0.35, max_rate)


## Walk <-> run keeps the same foot in front: both clips share the phase of the steps.
func _switch_gait(want: String) -> void:
	var phase := 0.0
	if anim_player.is_playing() and anim_player.current_animation_length > 0.01:
		phase = fposmod(anim_player.current_animation_position / anim_player.current_animation_length, 1.0)
	current_clip = want
	anim_player.play(want, 0.15)
	anim_player.seek(phase * anim_player.current_animation_length)


## Leans into curves, more the faster the body goes.
func _update_lean(delta: float) -> void:
	var rate := wrapf(rotation.y - _last_yaw, -PI, PI) / maxf(delta, 0.0001)
	_last_yaw = rotation.y
	var want := clampf(-rate * _horizontal_speed() * 0.012, -LEAN_MAX, LEAN_MAX) if _locomotion else 0.0
	_lean = lerpf(_lean, want, clampf(8.0 * delta, 0.0, 1.0))
	rotation.z = _lean


func _on_anim_finished(anim_name: StringName) -> void:
	if str(anim_name) == current_clip:
		clip_finished.emit(current_logical)


# ------------------------------------------------------------------ look / materials
func _apply_look() -> void:
	for mi in meshes:
		# Also on the character layer: the night fill light only reaches characters.
		mi.layers |= 1 << 1
		var mats: Array = []
		var count := mi.mesh.get_surface_count() if mi.mesh != null else 0
		for i in range(count):
			var src := mi.get_active_material(i)
			var m: Material = src
			if src is StandardMaterial3D:
				var sm := (src as StandardMaterial3D).duplicate() as StandardMaterial3D
				# Stylized, soft and matte: avoids the plastic look of AI bakes.
				sm.metallic = 0.0
				sm.metallic_texture = null
				sm.roughness = 0.82
				sm.roughness_texture = null
				sm.metallic_specular = 0.3
				sm.rim_enabled = true
				sm.rim = 0.28
				sm.rim_tint = 0.55
				sm.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
				if tint != Color.WHITE:
					sm.albedo_color = sm.albedo_color * tint
				m = sm
				mi.set_surface_override_material(i, sm)
			elif tint != Color.WHITE and src is ShaderMaterial and src.get_shader_parameter("base_color") is Color and mi.get_meta("slot", "") not in ["base", "eyes", "lashes", "brows"]:
				# made for this character by the assembler: hair and clothes take the tint, the skin does not
				src.set_shader_parameter("base_color", src.get_shader_parameter("base_color") * tint)
			mats.append(m)
		_base_materials[mi] = mats


## Takes over from another drawing of the same body in the middle of what it was doing.
func continue_from(old: ChibiModelVisual) -> void:
	slow_gait = old.slow_gait
	turn_speed = old.turn_speed
	if old.current_logical != "" and play(old.current_logical, true) and _bare(current_clip) == _bare(old.current_clip):
		anim_player.seek(minf(old.anim_player.current_animation_position if old.anim_player.is_playing() else INF, anim_player.current_animation_length), true)
	steer_dir = old.steer_dir
	_target_yaw = old._target_yaw
	_last_yaw = old._last_yaw
	rotation = old.rotation


func set_level_visible(show: bool) -> void:
	visible = show


func set_xray(enabled: bool) -> void:
	if _xray_mat == null:
		_xray_mat = StandardMaterial3D.new()
		_xray_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		_xray_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		_xray_mat.no_depth_test = true
		_xray_mat.albedo_color = Color(0.62, 0.78, 1.0, 0.55)
		_xray_mat.render_priority = 10
	for mi in meshes:
		mi.material_overlay = _xray_mat if enabled else null


# ------------------------------------------------------------------ blinking
## Eyes are painted in the baked texture, so a blink swaps in an eyes-closed albedo when
## the character folder ships one (<id>_eyes_closed.png, made by the pipeline). Without
## it the model simply does not blink (documented limitation).
var _blink_tex: Texture2D
var _open_tex: Dictionary = {} # StandardMaterial3D -> Texture2D
var _blink_timer: float = 2.5
var _blink_hold: float = 0.0
var _blink_ready: bool = false
var _blink_checked: bool = false


func _ensure_blink() -> void:
	if _blink_checked:
		return
	_blink_checked = true
	var model_path := str(profile.get("model", ""))
	var p := model_path.get_base_dir().path_join("%s_eyes_closed.png" % character_key)
	if not ResourceLoader.exists(p):
		return
	_blink_tex = load(p) as Texture2D
	if _blink_tex == null:
		return
	for mi in meshes:
		var count := mi.mesh.get_surface_count() if mi.mesh != null else 0
		for i in range(count):
			var sm := mi.get_surface_override_material(i) as StandardMaterial3D
			if sm != null and sm.albedo_texture != null:
				_open_tex[sm] = sm.albedo_texture
	_blink_ready = not _open_tex.is_empty()


func _update_blink(delta: float) -> void:
	_ensure_blink()
	if not _blink_ready:
		return
	if _blink_hold > 0.0:
		_blink_hold -= delta
		if _blink_hold <= 0.0:
			_set_eyes_closed(false)
		return
	# eyes stay closed while sleeping
	if Catalog.clip_for(current_logical) == "sleep":
		_set_eyes_closed(true)
		return
	_blink_timer -= delta
	if _blink_timer <= 0.0:
		_set_eyes_closed(true)
		_blink_hold = 0.12
		_blink_timer = randf_range(2.2, 5.5)
		if randf() < 0.15:
			_blink_timer = 0.25 # occasional double blink


func _set_eyes_closed(closed: bool) -> void:
	for sm in _open_tex.keys():
		(sm as StandardMaterial3D).albedo_texture = _blink_tex if closed else _open_tex[sm]


func is_blink_supported() -> bool:
	_ensure_blink()
	return _blink_ready
