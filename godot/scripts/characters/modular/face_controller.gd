class_name FaceController
extends Node

## Face layer: expressions are sets of parameters from library.json, blended over any body
## clip. Blinking, talking and gaze run on top. Works with every eye module because all of
## them export the same blendshapes.

const Library := preload("res://scripts/characters/modular/module_library.gd")
const EYE := ["blink", "smile", "wide", "angry", "sad"]
const MOUTH := ["smile", "open", "frown", "round", "wavy"]
const BROW := ["up", "angry", "sad"]
const BASE_BLUSH := 0.30

var expression: String = "neutral"
var talking: bool = false
var auto_blink: bool = true
var blend_speed: float = 9.0
## Extra gaze in face metres (x to its left, y up), added to the one of the expression.
var gaze: Vector2 = Vector2.ZERO

var _parts: Array[MeshInstance3D] = []
var _mouth_mats: Array[ShaderMaterial] = []
var _skin_mats: Array[ShaderMaterial] = []
var _target: Dictionary = {}
var _now: Dictionary = {}
var _time: float = randf() * 10.0
var _blink_in: float = randf_range(1.0, 4.0)
var _blink: float = 0.0
var _react_left: float = 0.0
var _under: String = "neutral"
var _dart: Vector2 = Vector2.ZERO # small eye movements while awake
var _dart_in: float = 1.5


func setup(sk: Skeleton3D) -> void:
	for mi: MeshInstance3D in sk.find_children("*", "MeshInstance3D", true, false):
		if mi.mesh.get_blend_shape_count() > 0 and str(mi.get_meta("slot", "")) in ["base", "eyes", "lashes", "brows"]:
			_parts.append(mi)
		for i in range(mi.mesh.get_surface_count()):
			var m := mi.get_active_material(i) as ShaderMaterial
			if m == null:
				continue
			if m.shader == CharacterAssembler.SHADERS["mouth"]:
				_mouth_mats.append(m)
			elif m.shader == CharacterAssembler.SHADERS["skin"]:
				_skin_mats.append(m)
	set_expression("neutral", true)


func set_expression(id: String, instant: bool = false) -> bool:
	return apply(Library.entry("expressions", id), id, instant) if Library.section("expressions").has(id) else false


## Several expressions at once, each with its weight: {"happy": 0.6, "embarrassed": 1.0}.
## Weights add up per parameter and saturate, so a half happy, very shy face just works.
func mix(weights: Dictionary, instant: bool = false) -> bool:
	return apply(blend(weights), "mix", instant)


static func blend(weights: Dictionary) -> Dictionary:
	var out := {"blush": BASE_BLUSH, "pupil": 1.0, "gaze": [0.0, 0.0]}
	for id in weights:
		var w := clampf(float(weights[id]), 0.0, 1.0)
		var def := Library.entry("expressions", str(id))
		out["blush"] = maxf(out["blush"], lerpf(BASE_BLUSH, float(def.get("blush", BASE_BLUSH)), w))
		out["pupil"] += (float(def.get("pupil", 1.0)) - 1.0) * w
		var g: Array = def.get("gaze", [0.0, 0.0])
		out["gaze"] = [out["gaze"][0] + float(g[0]) * w, out["gaze"][1] + float(g[1]) * w]
		for part in ["eyes", "eyes_l", "eyes_r", "brows", "brows_l", "brows_r", "mouth"]:
			for shape in def.get(part, {}):
				if not out.has(part):
					out[part] = {}
				out[part][shape] = minf(1.0, float(out[part].get(shape, 0.0)) + float(def[part][shape]) * w)
	# a mouth has one shape: what does not fit in 1.0 is shared
	var total := 0.0
	for shape in out.get("mouth", {}):
		total += out["mouth"][shape]
	if total > 1.0:
		for shape in out["mouth"]:
			out["mouth"][shape] /= total
	return out


## Shows an expression for a moment and returns to the one underneath.
func react(id: String, seconds: float = 1.6) -> bool:
	if not Library.section("expressions").has(id):
		return false
	if _react_left <= 0.0:
		_under = expression if expression != "mix" and expression != "custom" else "neutral"
	set_expression(id)
	_react_left = seconds
	return true


## Any mix of parameters, e.g. an expression made by the caller.
func apply(def: Dictionary, id: String = "custom", instant: bool = false) -> bool:
	expression = id
	_target = {"blush": float(def.get("blush", BASE_BLUSH)), "pupil": float(def.get("pupil", 1.0))}
	var g: Array = def.get("gaze", [0.0, 0.0])
	_target["gaze_x"] = float(g[0])
	_target["gaze_y"] = float(g[1])
	for side in ["L", "R"]:
		_take("eye", EYE, side, [def.get("eyes", {}), def.get("eyes_" + side.to_lower(), {})])
		_take("brow", BROW, side, [def.get("brows", {}), def.get("brows_" + side.to_lower(), {})])
	_take("mouth", MOUTH, "", [def.get("mouth", {})])
	if instant:
		_now = _target.duplicate()
		_write()
	return true


func _take(part: String, names: Array, side: String, sources: Array) -> void:
	for n in names:
		var v := 0.0
		for s: Dictionary in sources:
			v = maxf(v, float(s.get(n, 0.0)))
		_target["%s_%s_%s" % [part, n, side]] = v


## Expression and mouth that go with a body clip (library.json, clip_expressions).
func follow_clip(clip: String) -> void:
	talking = clip == "talk"
	var id := str(Library.section("clip_expressions").get(clip, "neutral"))
	if _react_left > 0.0:
		_under = id
	elif id != expression:
		set_expression(id)


func _process(delta: float) -> void:
	_time += delta
	var k := clampf(blend_speed * delta, 0.0, 1.0)
	for key in _target:
		_now[key] = lerpf(float(_now.get(key, 0.0)), _target[key], k)
	if _react_left > 0.0:
		_react_left -= delta
		if _react_left <= 0.0:
			set_expression(_under)
	_dart_in -= delta
	if _dart_in <= 0.0:
		_dart_in = randf_range(0.8, 3.0)
		_dart = Vector2(randf_range(-0.0022, 0.0022), randf_range(-0.0014, 0.0014)) if auto_blink and randf() < 0.7 else Vector2.ZERO
	_blink_in -= delta
	if auto_blink and _blink_in <= 0.0:
		_blink = 1.0
		_blink_in = 0.28 if randf() < 0.15 else randf_range(2.2, 5.5)
	_blink = maxf(0.0, _blink - delta / 0.16)
	_write()


func _v(part: String, shape: String, side: String) -> float:
	return float(_now.get("%s_%s_%s" % [part, shape, side], 0.0))


func _eye_weights(side: String) -> Array:
	var closed := _v("eye", "smile", side)
	# a triangle wave: the lid goes down and up once per blink
	var lid := maxf(_v("eye", "blink", side), sin(_blink * PI) * 1.0) * (1.0 - closed)
	var open := 1.0 - maxf(lid, closed)
	return [lid, closed, _v("eye", "wide", side) * open, _v("eye", "angry", side) * open, _v("eye", "sad", side) * open]


func _mouth_weights() -> Array:
	var w: Array = MOUTH.map(func(n) -> float: return _v("mouth", n, ""))
	if talking:
		var s := absf(sin(_time * 9.0) * 0.7 + sin(_time * 14.3) * 0.3)
		var o := 0.35 + 0.35 * sin(_time * 3.1)
		w = [0.0, s * o, 0.0, s * (1.0 - o), 0.0]
	return w


## The iris is a disc inside the socket: it looks around, shrinks, and steps back behind
## the lids when they meet.
func _iris_weight(shape: String, eye: Array, look: Vector2) -> float:
	match shape:
		"look_x":
			return clampf(look.x / 0.01, -1.2, 1.2)
		"look_y":
			return clampf(look.y / 0.01, -1.2, 1.2)
		"small":
			return (1.0 - float(_now["pupil"])) * 1.6
		"tuck":
			return smoothstep(0.7, 1.0, maxf(eye[0], eye[1]))
	return 0.0


func _write() -> void:
	var left := _eye_weights("L")
	var right := _eye_weights("R")
	var mouth := _mouth_weights()
	var look := Vector2(_now["gaze_x"], _now["gaze_y"]) + gaze.limit_length(0.014) + _dart
	for mi in _parts:
		for i in range(mi.mesh.get_blend_shape_count()):
			var n := str(mi.mesh.get_blend_shape_name(i))
			var side := n.right(1) if n.ends_with("_L") or n.ends_with("_R") else ""
			var shape := n.left(-2) if side != "" else n
			var w := 0.0
			if mi.name.begins_with("Iris"):
				w = _iris_weight(shape, left if side == "L" else right, look)
			elif side == "":
				w = mouth[MOUTH.find(shape)]
			elif mi.name.begins_with("Brows"):
				w = _v("brow", shape, side)
			else:
				w = (left if side == "L" else right)[EYE.find(shape)]
			mi.set_blend_shape_value(i, w)
	for m in _mouth_mats:
		m.set_shader_parameter("shapes", Vector4(mouth[0], mouth[1], mouth[2], mouth[3]))
		m.set_shader_parameter("shape_wavy", mouth[4])
	for m in _skin_mats:
		m.set_shader_parameter("blush", _now["blush"])
		m.set_shader_parameter("lids", Vector4(left[1], right[1], left[0], right[0]))
