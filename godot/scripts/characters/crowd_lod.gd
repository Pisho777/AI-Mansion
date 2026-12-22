class_name CrowdLod
extends Node

## Many characters at once (PERF-MAP-01): each one costs what its size on the screen is worth.
##
## Close ones animate every frame, as always. Small ones move their bones a few times per
## second, spread over the frames, and off the screen they stop. They still walk normally:
## only bones, face and cloth wait. Size is in pixels per metre, like ScatterField.

const CLOSE := 60.0
const SMALL := 20.0
const SHADOW := 11.0
const UNSEEN := 0.25 # seconds between steps of the clip of somebody off the screen
const FIND_EVERY := 0.7
const RATES := [0.0, 1.0 / 20.0, 1.0 / 8.0] # seconds between poses; the first is every frame

class Actor:
	var visual: ChibiModelVisual
	var anim: AnimationPlayer
	var bones: Skeleton3D
	var face: Node
	var tier := -2
	var shadow := true
	var wait := 0.0

var actors: Array[Actor] = []
var _find := 0.0


func watch(visual: ChibiModelVisual) -> void:
	var a := Actor.new()
	a.visual = visual
	a.anim = visual.anim_player
	a.face = visual.face
	var found := visual.find_children("*", "Skeleton3D", true, false)
	if a.anim == null or found.is_empty():
		return
	a.bones = found[0]
	a.wait = randf() * 0.12
	actors.append(a)


static func pixels_per_metre(cam: Camera3D, tall: float) -> Callable:
	if cam.projection == Camera3D.PROJECTION_ORTHOGONAL:
		return func(_p: Vector3) -> float: return tall / cam.size
	var per := tall / (2.0 * tan(deg_to_rad(cam.fov) * 0.5))
	return func(p: Vector3) -> float: return per / maxf(0.5, cam.global_position.distance_to(p))


func _process(delta: float) -> void:
	_find -= delta
	if _find <= 0.0:
		_find = FIND_EVERY
		for v in get_tree().get_nodes_in_group(ChibiModelVisual.GROUP):
			if not v.has_meta(&"crowd_lod"):
				v.set_meta(&"crowd_lod", true)
				watch(v)
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var size := pixels_per_metre(cam, get_viewport().get_visible_rect().size.y)
	var planes := cam.get_frustum()
	for i in range(actors.size() - 1, -1, -1):
		var a := actors[i]
		if not is_instance_valid(a.visual):
			actors.remove_at(i)
			continue
		var p := a.visual.global_position + Vector3(0, 0.6, 0)
		var seen := a.visual.is_visible_in_tree()
		for plane in planes:
			if plane.distance_to(p) > 1.2:
				seen = false
		var ppm: float = size.call(p)
		_set_tier(a, -1 if not seen else (0 if ppm >= CLOSE else (1 if ppm >= SMALL else 2)))
		if a.shadow != (ppm >= SHADOW):
			a.shadow = ppm >= SHADOW
			for m: MeshInstance3D in a.visual.meshes:
				m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if a.shadow else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if a.tier != 0:
			a.wait += delta
			if a.wait >= (RATES[a.tier] if a.tier > 0 else UNSEEN):
				a.anim.advance(a.wait)
				if a.tier > 0:
					a.bones.advance(a.wait)
				a.wait = 0.0


func _set_tier(a: Actor, tier: int) -> void:
	if tier == a.tier:
		return
	a.tier = tier
	var free := tier == 0
	a.anim.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_IDLE if free else AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	a.bones.modifier_callback_mode_process = Skeleton3D.MODIFIER_CALLBACK_MODE_PROCESS_IDLE if free else Skeleton3D.MODIFIER_CALLBACK_MODE_PROCESS_MANUAL
	if a.face != null:
		a.face.set_process(free)
