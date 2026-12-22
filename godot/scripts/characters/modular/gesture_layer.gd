class_name GestureLayer
extends SkeletonModifier3D

## Gesture layer: one clip of the shared library played only on some bones (library.json,
## gesture_masks) over whatever the body does, e.g. waving while walking or typing while
## seated. Runs before the head, face and physics layers.

const Library := preload("res://scripts/characters/modular/module_library.gd")

signal gesture_finished(clip: String)

var clip: String = ""
var fade: float = 0.18

var _player: AnimationPlayer
var _anim: Animation
var _tracks: Dictionary = {} # bone name -> rotation track
var _time: float = 0.0
var _weight: float = 0.0
var _left: float = 0.0 # seconds to go, INF for a loop


func setup(root: Node) -> void:
	for p in root.find_children("*", "AnimationPlayer", true, false):
		_player = p
	active = false


## mask "" uses the one of the clip in library.json. seconds 0 plays a clip once, or a
## looping clip until stop().
func play(clip_id: String, mask: String = "", seconds: float = 0.0) -> bool:
	var def := Library.entry("clips", clip_id)
	var bones: Array = Library.section("gesture_masks").get(mask if mask != "" else str(def.get("gesture", "")), [])
	if _player == null or bones.is_empty() or not _player.has_animation(clip_id):
		return false
	_anim = _player.get_animation(clip_id)
	_tracks.clear()
	for t in range(_anim.get_track_count()):
		var bone := str(_anim.track_get_path(t).get_concatenated_subnames())
		if _anim.track_get_type(t) == Animation.TYPE_ROTATION_3D and bones.has(bone):
			_tracks[bone] = t
	clip = clip_id
	_time = 0.0
	_left = seconds if seconds > 0.0 else (INF if _anim.loop_mode != Animation.LOOP_NONE else _anim.length)
	active = true
	return not _tracks.is_empty()


func stop() -> void:
	_left = minf(_left, fade)


func is_playing() -> bool:
	return active and _left > 0.0


func _process_modification_with_delta(delta: float) -> void:
	var sk := get_skeleton()
	if sk == null or _anim == null:
		return
	_time += delta
	_left -= delta
	_weight = move_toward(_weight, 1.0 if _left > fade else 0.0, delta / fade)
	if _left <= 0.0 and _weight <= 0.0:
		active = false
		var done := clip
		clip = ""
		gesture_finished.emit.call_deferred(done)
		return
	var t := fposmod(_time, _anim.length) if _anim.loop_mode != Animation.LOOP_NONE else minf(_time, _anim.length)
	var w := smoothstep(0.0, 1.0, _weight)
	for bone in _tracks:
		var b := sk.find_bone(bone)
		if b >= 0:
			sk.set_bone_pose_rotation(b, sk.get_bone_pose_rotation(b).slerp(_anim.rotation_track_interpolate(_tracks[bone], t), w))
