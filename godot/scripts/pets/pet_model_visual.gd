class_name PetModelVisual
extends Node3D

## Draws one pet from its species GLB (godot/assets/pets3d/<species>/<species>.glb):
## plays the clips, blinks, and applies a CharacterAppearance. Presentation only; the
## behaviour stays in MansionPet, which asks for clips by name.

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const Applier := preload("res://scripts/appearance/appearance_applier.gd")

var base_id: String = ""
var model_root: Node3D
var anim_player: AnimationPlayer
var meshes: Dictionary = {}
var current_clip: String = ""
var blink_enabled: bool = true

var _eyes_closed: bool = false
var _blink_timer: float = 3.0
var _blink_left: float = 0.0
var _rng := RandomNumberGenerator.new()


func setup(p_base: String) -> bool:
	base_id = p_base
	name = "PetModel"
	_rng.randomize()
	if not Catalog.model_available(base_id):
		return false
	var ps := load(Catalog.model_path(base_id)) as PackedScene
	if ps == null:
		return false
	model_root = ps.instantiate() as Node3D
	if model_root == null:
		return false
	model_root.name = "Model"
	add_child(model_root)
	anim_player = _find_anim_player(model_root)
	meshes = Applier.find_meshes(model_root)
	for mi in meshes.values():
		(mi as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	if anim_player != null:
		for an in anim_player.get_animation_list():
			var a := anim_player.get_animation(an)
			a.loop_mode = Animation.LOOP_LINEAR if Catalog.clip_loops(_bare(an)) else Animation.LOOP_NONE
	set_eyes_closed(false)
	play("idle")
	return true


static func _bare(anim_name: String) -> String:
	var bar := anim_name.rfind("|")
	return anim_name.substr(bar + 1) if bar >= 0 else anim_name


func _find_anim_player(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for c in n.get_children():
		var r := _find_anim_player(c)
		if r != null:
			return r
	return null


func has_clip(clip: String) -> bool:
	return _anim_name(clip) != ""


func _anim_name(clip: String) -> String:
	if anim_player == null:
		return ""
	if anim_player.has_animation(clip):
		return clip
	for an in anim_player.get_animation_list():
		if _bare(an) == clip:
			return an
	return ""


func play(clip: String, speed: float = 1.0, blend: float = 0.22) -> bool:
	var an := _anim_name(clip)
	if an == "":
		return false
	anim_player.speed_scale = speed
	if current_clip != clip or not anim_player.is_playing():
		current_clip = clip
		anim_player.play(an, blend)
	if clip == "sleep":
		set_eyes_closed(true)
	elif _eyes_closed and _blink_left <= 0.0:
		set_eyes_closed(false)
	return true


func apply_appearance(app: CharacterAppearance) -> void:
	Applier.apply(model_root, app, meshes)


func set_eyes_closed(closed: bool) -> void:
	_eyes_closed = closed
	var open_m: MeshInstance3D = meshes.get("EyesOpen")
	var shut_m: MeshInstance3D = meshes.get("EyesClosed")
	if open_m != null:
		open_m.visible = not closed
	if shut_m != null:
		shut_m.visible = closed


func eyes_closed() -> bool:
	return _eyes_closed


func _process(delta: float) -> void:
	if not blink_enabled or current_clip == "sleep":
		return
	if _blink_left > 0.0:
		_blink_left -= delta
		if _blink_left <= 0.0:
			set_eyes_closed(false)
		return
	_blink_timer -= delta
	if _blink_timer <= 0.0:
		_blink_timer = _rng.randf_range(2.2, 5.5)
		_blink_left = 0.12
		set_eyes_closed(true)
