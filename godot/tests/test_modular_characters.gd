extends SceneTree

## Modular characters: hair and clothes are swapped on one skeleton without breaking the
## rig or the animations; the assembler refuses what does not fit; expressions, gestures
## and skirts are layers over any clip; looks and presets survive a restart.
##
## Needs the module GLBs (scripts/art/modular3d/build_modules.sh) and an import.
## Run: Godot --headless --path godot -s res://tests/test_modular_characters.gd

const Library := preload("res://scripts/characters/modular/module_library.gd")
const VisualScript := preload("res://scripts/characters/chibi_model_visual.gd")
const STATES := ["Idle", "Walking", "Running", "Sitting", "Working", "Typing", "Talking", "Waving", "Thinking", "Sleeping", "Celebrating"]
const EXPRESSIONS := ["neutral", "happy", "sad", "angry", "surprised", "sleepy", "embarrassed", "confused", "wink"]

var _passes := 0
var _fails := 0
var _made: Array[Node] = []


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		print("FAIL: %s" % msg)


## One line for a whole list: what is wrong, or nothing.
func _none(problems: Array, msg: String) -> void:
	_assert(problems.is_empty(), msg if problems.is_empty() else "%s -> %s" % [msg, ", ".join(PackedStringArray(problems.slice(0, 6)))])


func _init() -> void:
	_run.call_deferred()


func _run() -> void:
	if not Library.available():
		print("FAIL: module GLBs missing; run scripts/art/modular3d/build_modules.sh and import")
		quit(1)
		return
	_test_library()
	_test_every_module()
	_test_swaps()
	_test_clips()
	_test_refusals()
	_test_look_rules()
	await _test_shapes()
	await _test_face()
	await _test_gestures()
	await _test_skirts()
	_test_store()
	await _test_master()
	await _test_maids()
	await _test_wardrobe()
	for n in _made:
		if is_instance_valid(n):
			n.free()
	print("\nRESULT: %d passed, %d failed" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)


# ------------------------------------------------------------------ helpers
func _build(look: CharacterLook) -> Dictionary:
	var res := CharacterAssembler.build(look)
	if res["root"] != null:
		root.add_child(res["root"])
		_made.append(res["root"])
	return res


func _drop(res: Dictionary) -> void:
	if res["root"] != null:
		(res["root"] as Node).free()


func _sk(n: Node) -> Skeleton3D:
	return n.find_children("*", "Skeleton3D", true, false)[0]


func _slots_drawn(n: Node) -> Dictionary:
	var out := {}
	for mi in n.find_children("*", "MeshInstance3D", true, false):
		out[str(mi.get_meta("slot", ""))] = str(mi.get_meta("module", ""))
	return out


## "" when the skeleton is still the official one: names, parents and rest positions.
func _rig_problem(sk: Skeleton3D) -> String:
	var bones: Dictionary = Library.rig()["bones"]
	for b in bones:
		if sk.find_bone(b) < 0:
			return "missing bone %s" % b
	if sk.get_bone_count() < bones.size():
		return "%d bones" % sk.get_bone_count()
	return CharacterAssembler.skeleton_problem(sk)


## Every skinned mesh must point at the shared skeleton and find each of its bones.
func _bind_problem(sk: Skeleton3D) -> String:
	for mi: MeshInstance3D in sk.find_children("*", "MeshInstance3D", true, false):
		if mi.skin == null:
			continue
		if mi.get_node_or_null(mi.skeleton) != sk:
			return "%s is on another skeleton" % mi.name
		for i in mi.skin.get_bind_count():
			var bone := str(mi.skin.get_bind_name(i))
			if bone != "" and sk.find_bone(bone) < 0:
				return "%s binds to unknown bone %s" % [mi.name, bone]
	return ""


func _codes(look: CharacterLook) -> Array:
	return CharacterAssembler.check(look).map(func(i) -> String: return i["code"])


func _visual(look: CharacterLook, clip: String = "idle") -> ChibiModelVisual:
	var v := VisualScript.new() as ChibiModelVisual
	v.setup("test", {"look": look, "height_m": look.height_m}, null)
	root.add_child(v)
	_made.append(v)
	v.play(clip, true)
	return v


# ------------------------------------------------------------------ data
func _test_library() -> void:
	print("\n-- library")
	var bad: Array = []
	for id in Library.section("modules"):
		var m := Library.module(id)
		if not Library.section("slots").has(m.get("slot")):
			bad.append("%s: slot" % id)
		if not Library.KINDS.has(m.get("kind")):
			bad.append("%s: kind" % id)
		if (m.get("categories", []) as Array).any(func(c) -> bool: return not Library.section("categories").has(c)):
			bad.append("%s: category" % id)
		if m["kind"] != "painted" and not ResourceLoader.exists(Library.model_of(m)):
			bad.append("%s: file" % id)
		for r in (m.get("hides", []) as Array) + ((m.get("paint", {}) as Dictionary).get("regions", []) as Array):
			if not (Library.rig()["body_regions"] as Array).has(r):
				bad.append("%s: region %s" % [id, r])
	_none(bad, "all %d modules are well described and have their file" % Library.section("modules").size())
	bad = []
	for cat in ["maid", "office"]:
		if Library.presets_in(cat).size() < 3:
			bad.append(cat)
	_none(bad, "maid and office have at least 3 presets each")
	bad = []
	for id in Library.section("presets"):
		for i in CharacterAssembler.check(CharacterLook.preset(id)):
			bad.append("%s: %s %s" % [id, i["id"], i["code"]])
	_none(bad, "all %d presets are valid" % Library.section("presets").size())
	var states: Array = Library.section("clips").values().map(func(c) -> String: return c["state"])
	_none(STATES.filter(func(s) -> bool: return not states.has(s)), "the 11 states have a clip")
	_none(EXPRESSIONS.filter(func(e) -> bool: return not Library.section("expressions").has(e)), "the 9 expressions exist")


func _test_every_module() -> void:
	print("\n-- each module on the base body")
	var bad: Array = []
	for id in Library.section("modules"):
		var look := CharacterLook.new()
		look.equip(id)
		var res := _build(look)
		if not (res["issues"] as Array).is_empty():
			bad.append("%s: %s" % [id, res["issues"][0]["text"]])
		else:
			var sk := _sk(res["root"])
			var p := _rig_problem(sk)
			if p == "":
				p = _bind_problem(sk)
			var slot := str(Library.module(id)["slot"])
			if p == "" and Library.module(id)["kind"] != "painted" and _slots_drawn(res["root"]).get(slot) != id:
				p = "not drawn"
			for spring in Library.module(id).get("springs", []):
				if p == "" and (sk.find_bone(spring["root"]) < 0 or sk.find_bone(spring["end"]) < 0):
					p = "spring bones"
			if p != "":
				bad.append("%s: %s" % [id, p])
		_drop(res)
	_none(bad, "every module binds to the official skeleton and is drawn")


func _test_swaps() -> void:
	print("\n-- swapping hair and clothes")
	var bad: Array = []
	var tried := 0
	var hairs := Library.modules_in("hair")
	var tops := Library.modules_in("top")
	for i in tops.size():
		for j in 3:
			var look := CharacterLook.new()
			look.equip(hairs[(i + j * 3) % hairs.size()])
			look.equip(tops[i])
			if not look.is_taken("bottom"):
				var bottoms := Library.modules_in("bottom")
				look.equip(bottoms[(i + j) % bottoms.size()])
			var res := _build(look)
			tried += 1
			var p := "" if (res["issues"] as Array).is_empty() else str(res["issues"][0]["text"])
			if p == "":
				p = _rig_problem(_sk(res["root"]))
			if p == "":
				p = _bind_problem(_sk(res["root"]))
			if p != "":
				bad.append("%s + %s: %s" % [look.module_in("hair"), tops[i], p])
			_drop(res)
	_none(bad, "%d combinations of hair and clothes keep the rig" % tried)
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	bad = []
	for i in 60:
		var cat: String = ["", "maid", "office", "casual", "winter", "pool"][i % 6]
		var look := CharacterLook.random(cat, rng)
		var codes := _codes(look)
		if not codes.is_empty() or not (look.modules.has("top") and (look.modules.has("bottom") or look.is_taken("bottom"))):
			bad.append("%s %s" % [cat, codes])
	_none(bad, "60 random looks are dressed and valid")


func _test_clips() -> void:
	print("\n-- shared animations")
	var bones: Dictionary = Library.rig()["bones"]
	var a := _build(CharacterLook.preset("maid_classica"))
	var b := _build(CharacterLook.preset("inverno"))
	var pa: AnimationPlayer = a["root"].find_children("*", "AnimationPlayer", true, false)[0]
	var pb: AnimationPlayer = b["root"].find_children("*", "AnimationPlayer", true, false)[0]
	var bad: Array = []
	for clip in Library.section("clips"):
		if not pa.has_animation(clip):
			bad.append("%s missing" % clip)
			continue
		if pa.get_animation(clip) != pb.get_animation(clip):
			bad.append("%s is not shared" % clip)
		var anim := pa.get_animation(clip)
		for t in anim.get_track_count():
			var bone := str(anim.track_get_path(t).get_concatenated_subnames())
			if bone != "" and not bones.has(bone):
				bad.append("%s moves %s" % [clip, bone])
	_none(bad, "all clips are shared by every outfit and only move official bones")
	bad = []
	for clip in Library.section("clips"):
		var poses: Array = []
		for r in [a["root"], b["root"]]:
			var p: AnimationPlayer = r.find_children("*", "AnimationPlayer", true, false)[0]
			p.play(clip)
			p.seek(0.4, true)
			poses.append(_sk(r).get_bone_global_pose(_sk(r).find_bone("hand.L")))
		if not (poses[0] as Transform3D).is_equal_approx(poses[1]):
			bad.append(clip)
	_none(bad, "a maid and a winter outfit reach the same pose in every clip")
	_drop(a)
	_drop(b)


# ------------------------------------------------------------------ rules
func _test_refusals() -> void:
	print("\n-- what the assembler refuses")
	var look := CharacterLook.from_dict({"modules": {"hair": {"id": "hair_from_the_future"}, "top": {"id": "hoodie"}}})
	_assert(_codes(look) == ["missing_module"], "an unknown module is reported")
	var res := _build(look)
	_assert(res["root"] != null and _slots_drawn(res["root"]).get("top") == "hoodie" and not _slots_drawn(res["root"]).has("hair"), "the rest of the character is still drawn")
	_assert(look.to_dict()["modules"]["hair"]["id"] == "hair_from_the_future", "the look keeps the unknown module for later")
	_drop(res)
	look = CharacterLook.from_dict({"modules": {"hair": {"id": "hoodie"}}})
	_assert(_codes(look).has("wrong_slot"), "a module in the wrong slot is refused")
	look = CharacterLook.from_dict({"modules": {"top": {"id": "maid_classic"}, "bottom": {"id": "jeans"}}})
	_assert(_codes(look).has("slot_occupied"), "trousers under a dress are refused")
	look = CharacterLook.from_dict({"modules": {"top": {"id": "maid_classic"}, "outer": {"id": "duffle_coat"}}})
	_assert(_codes(look).has("incompatible"), "a coat over a wide skirt is refused")
	look = CharacterLook.from_dict({"modules": {"top": {"id": "tee", "version": "0.4"}}})
	_assert(_codes(look) == ["module_version"], "a look saved with an older major version gets a warning")
	look = CharacterLook.from_dict({"base": "nobody"})
	_assert(_codes(look).has("unknown_base") and CharacterAssembler.build(look)["root"] == null, "an unknown body is refused")
	# the library as an unreviewed or newer module would leave it
	look = CharacterLook.new()
	look.equip("tee")
	var def: Dictionary = Library.library()["modules"]["tee"]
	for change: Array in [["status", "draft", "not_approved"], ["rig_min", "1.9", "rig_version"], ["rig_min", "2.0", "rig_version"], ["model", "res://nope.glb", "missing_file"], ["kind", "magic", "unknown_kind"]]:
		var before = def[change[0]]
		def[change[0]] = change[1]
		_assert(_codes(look).has(change[2]), "%s = %s is refused (%s)" % [change[0], change[1], change[2]])
		if change[0] == "status":
			_assert(not Library.modules_in("top").has("tee"), "a draft does not show up in the library")
		def[change[0]] = before
	# a skeleton that somebody changed
	var sk: Skeleton3D = _sk(Library.scene(Library.model_of(Library.module("tee"))).instantiate())
	_assert(CharacterAssembler.skeleton_problem(sk) == "", "the skeleton of a module matches the contract")
	var arm := sk.find_bone("upper_arm.L")
	var rest := sk.get_bone_rest(arm)
	sk.set_bone_rest(arm, rest.translated(Vector3(0, 0.01, 0)))
	_assert(CharacterAssembler.skeleton_problem(sk) != "", "a bone moved by 1 cm is refused")
	sk.set_bone_rest(arm, rest)
	sk.add_bone("wing.L")
	_assert(CharacterAssembler.skeleton_problem(sk) != "", "a bone outside the contract is refused")
	var top: Node = sk
	while top.get_parent() != null:
		top = top.get_parent()
	top.free()


func _test_look_rules() -> void:
	print("\n-- wearing and taking off")
	var look := CharacterLook.new()
	look.equip("tee")
	look.equip("jeans")
	look.equip("maid_classic")
	_assert(look.module_in("top") == "maid_classic" and look.module_in("bottom") == "", "a dress takes the top and the bottom")
	look.equip("jeans")
	_assert(look.module_in("bottom") == "jeans" and look.module_in("top") == "", "trousers take the dress off")
	look.equip("duffle_coat")
	look.equip("pleated_skirt")
	_assert(look.module_in("outer") == "", "a wide skirt takes the coat off")
	_assert(not look.equip("does_not_exist"), "an unknown module cannot be worn")
	look.set_color("bottom", "primary", Color("123456"))
	look.set_pattern("bottom", "dots")
	look.set_pattern("bottom", "zebra")
	var again := CharacterLook.from_dict(JSON.parse_string(JSON.stringify(look.to_dict())))
	_assert(again.equals(look) and again.color_of("bottom", "primary").to_html(false) == "123456" and again.modules["bottom"]["pattern"] == "dots", "colours and pattern survive JSON; an unknown pattern is ignored")
	_none([42, "x", [], null, {"id": 3}].filter(func(v) -> bool: return CharacterLook.from_dict({"modules": v, "skin": v}) == null), "damaged data never breaks a look")
	var res := _build(CharacterLook.from_dict({}))
	_assert(_slots_drawn(res["root"]).get("eyes") == "eyes_round", "a character without eyes gets the default ones")
	_drop(res)


# ------------------------------------------------------------------ layers
func _shape(n: Node, slot: String, shape: String) -> float:
	for mi: MeshInstance3D in n.find_children("*", "MeshInstance3D", true, false):
		var i := mi.find_blend_shape_by_name(shape) if str(mi.get_meta("slot", "")) == slot else -1
		if i >= 0:
			return mi.get_blend_shape_value(i)
	return -1.0


func _test_shapes() -> void:
	print("\n-- pieces that make room")
	var bad: Array = []
	for id in Library.modules_in("hair"):
		for hat in ["", "beanie"]:
			var look := CharacterLook.new()
			look.equip(id)
			if hat != "":
				look.equip(hat)
			var res := _build(look)
			if _shape(res["root"], "hair", "hat") != (1.0 if hat != "" else 0.0):
				bad.append("%s %s" % [id, hat])
			_drop(res)
	_none(bad, "every hair lies flat under a hat and only then")
	for shoes in ["sneakers", "boots"]:
		var look := CharacterLook.new()
		look.equip("jeans")
		look.equip(shoes)
		var res := _build(look)
		_assert(_shape(res["root"], "bottom", "boots") == (1.0 if shoes == "boots" else 0.0), "jeans with %s" % shoes)
		_drop(res)
	for bottom in ["jeans", "shorts"]:
		var look := CharacterLook.new()
		look.equip(bottom)
		look.equip("stockings")
		var res := _build(look)
		_assert(_slots_drawn(res["root"]).has("legwear") == (bottom == "shorts"), "the lace of the stockings with %s" % bottom)
		_drop(res)
	await process_frame


func _test_face() -> void:
	print("\n-- face")
	var v := _visual(CharacterLook.preset("maid_classica"))
	v.face.auto_blink = false
	var seen := {}
	var bad: Array = []
	for id in EXPRESSIONS:
		v.face.set_expression(id, true)
		var key := ""
		for wire: Array in v.face._wires:
			var w: float = wire[0].get_blend_shape_value(wire[1])
			if absf(w) > 0.05:
				key += "%s.%s=%.1f " % [wire[0].name, wire[0].mesh.get_blend_shape_name(wire[1]), w]
		if seen.has(key):
			bad.append("%s looks like %s" % [id, seen[key]])
		seen[key] = id
	_none(bad, "the 9 expressions are all different")
	bad = []
	for eyes in Library.modules_in("eyes"):
		var look := CharacterLook.new()
		look.equip(eyes)
		var res := _build(look)
		if _shape(res["root"], "eyes", "blink_L") < 0.0 and _shape(res["root"], "base", "blink_L") < 0.0:
			bad.append(eyes)
		_drop(res)
	_none(bad, "every pair of eyes can blink")
	var mixed := FaceController.blend({"happy": 0.5, "embarrassed": 1.0})
	var total: float = (mixed["mouth"] as Dictionary).values().reduce(func(x, y) -> float: return x + y, 0.0)
	_assert(is_equal_approx(mixed["blush"], 1.0) and total <= 1.001 and mixed["eyes"].has("smile") and mixed["eyes"].has("sad"), "expressions combine and stay in range")
	_assert(not v.face.set_expression("nope") and not v.face.react("nope"), "an unknown expression is refused")
	v.face.set_expression("neutral", true)
	v.face.react("surprised", 0.15)
	_assert(v.face.expression == "surprised", "a reaction shows at once")
	await create_timer(0.4).timeout
	_assert(v.face.expression == "neutral", "and the face goes back")
	v.play("talk", true)
	_assert(v.face.talking, "talking moves the mouth")
	v.play("celebrate", true)
	_assert(v.face.expression == "happy" and not v.face.talking, "a celebration comes with a happy face")
	v.queue_free()


func _test_gestures() -> void:
	print("\n-- gesture layer")
	var plain := _visual(CharacterLook.preset("casual_moletom"), "walk")
	var v := _visual(CharacterLook.preset("casual_moletom"), "walk")
	_assert(v.gesture("wave", 0.6), "a gesture starts over a walk")
	await create_timer(0.35).timeout
	for x in [plain, v]:
		x.anim_player.seek(0.3, true)
	await v.gestures.modification_processed
	var sk := _sk(v)
	var other := _sk(plain)
	var hand := sk.get_bone_global_pose(sk.find_bone("hand.R")).origin
	var quiet := other.get_bone_global_pose(other.find_bone("hand.R")).origin
	_assert(hand.distance_to(quiet) > 0.1, "the right arm waves (%.2f m away)" % hand.distance_to(quiet))
	var leg := sk.get_bone_pose_rotation(sk.find_bone("thigh.L")).angle_to(other.get_bone_pose_rotation(other.find_bone("thigh.L")))
	_assert(leg < 0.25, "the legs go on walking (%.2f rad)" % leg)
	_assert(v.current_clip == "walk", "the body clip is still the walk")
	await create_timer(0.7).timeout
	_assert(not v.gestures.is_playing(), "the gesture ends by itself")
	_assert(not v.gesture("sleep"), "a clip of the whole body is not a gesture")
	v.queue_free()
	plain.queue_free()


func _test_skirts() -> void:
	print("\n-- skirts")
	for id in ["maid_classica", "maid_governanta", "inverno"]:
		var v := _visual(CharacterLook.preset(id), "idle")
		var slot := "outer" if id == "inverno" else "top"
		await create_timer(0.15).timeout
		var standing := maxf(_shape(v, slot, "seat_L"), _shape(v, slot, "seat_R"))
		v.play("sit", true)
		await create_timer(0.5).timeout
		var seated := minf(_shape(v, slot, "seat_L"), _shape(v, slot, "seat_R"))
		_assert(standing >= 0.0 and standing < 0.05 and seated > 0.9, "%s: the skirt settles on the lap (%.2f -> %.2f)" % [id, standing, seated])
		v.queue_free()
	var res := _build(CharacterLook.preset("pijama"))
	_assert(res["root"].find_children("ClothLayer", "", true, false).is_empty(), "trousers do not carry the skirt layer")
	_drop(res)


# ------------------------------------------------------------------ saving
func _write(text: String) -> void:
	var f := FileAccess.open(LookStore.path, FileAccess.WRITE)
	f.store_string(text)
	f.close()


func _exists(suffix: String) -> bool:
	return FileAccess.file_exists(LookStore.path + suffix)


func _test_store() -> void:
	print("\n-- saving")
	LookStore.path = "user://test_character_looks.json" # never the looks of the user
	for s in ["", ".corrupt", ".v99", ".tmp"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(LookStore.path + s))
	LookStore.refresh()
	var look := CharacterLook.preset("neko_maid")
	look.label = "Minha gatinha"
	look.set_color("hair", "primary", Color("66ccff"))
	_assert(LookStore.save_preset("minha", look) and LookStore.assign("claude", look), "a preset and a character are saved")
	LookStore.refresh()
	_assert(LookStore.user_preset("minha").equals(look) and LookStore.user_preset_ids() == ["minha"], "the preset is the same after a restart")
	var got := CharacterVisualCatalog.resolve("claude")
	_assert(got["profile"].get("look") is CharacterLook, "the character wears the saved look")
	_assert((CharacterVisualCatalog.resolve("hermes")["profile"]["look"] as CharacterLook).module_in("ears") == "", "nobody else changes")
	LookStore.assign("claude", null)
	LookStore.refresh()
	_assert((CharacterVisualCatalog.resolve("claude")["profile"]["look"] as CharacterLook).equals(_default_of("claude")), "removing the look brings the default one back")
	_assert(LookStore.assign("agent:p1", look), "an agent has a look of its own")
	_assert((CharacterVisualCatalog.resolve("claude", "claude", true, "agent:p1")["profile"]["look"] as CharacterLook).module_in("ears") == "cat_ears" and (CharacterVisualCatalog.resolve("claude", "claude", true, "agent:p2")["profile"]["look"] as CharacterLook).module_in("ears") == "", "two agents of one provider dress differently")
	LookStore.assign("agent:p1", null)
	_assert(not LookStore.save_preset("  ", look), "a preset needs a name")
	LookStore.save_preset("minha", null)
	_assert(LookStore.user_preset_ids().is_empty(), "a preset can be deleted")
	_assert(LookStore.import_text(LookStore.export_text(look)).equals(look), "a look survives export and import")
	_none(["", "[]", "{}", "{\"format\": 99, \"modules\": {}}", "{\"format\": 1}"].filter(func(t) -> bool: return LookStore.import_text(t) != null), "text that is not a look is refused")
	_write("{ broken")
	LookStore.refresh()
	_assert(LookStore.user_preset_ids().is_empty() and _exists(".corrupt"), "a damaged file is kept aside and does not stop the app")
	_write(JSON.stringify({"version": 99, "presets": {"x": look.to_dict()}, "characters": {}}))
	LookStore.refresh()
	_assert(_exists(".v99") and LookStore.user_preset("x") != null, "a file of a newer version is copied before anything is saved")
	for s in ["", ".corrupt", ".v99", ".tmp"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(LookStore.path + s))
	LookStore.path = LookStore.DEFAULT_PATH
	LookStore.refresh()


# ------------------------------------------------------------------ the Master
## The user's character is modular by default, on the same body as everybody else.
func _test_master() -> void:
	print("\n-- master")
	LookStore.path = "user://test_character_looks.json"
	LookStore.refresh()
	for id in ["master", "master_player"]:
		var prof: Dictionary = CharacterVisualCatalog.resolve(id)["profile"]
		_assert(prof.get("look") is CharacterLook and is_equal_approx((prof["look"] as CharacterLook).height_m, 1.33), "%s is drawn from modules at its own height" % id)
	var saved := CharacterLook.preset("maid_classica")
	LookStore.assign("master", saved)
	_assert((CharacterVisualCatalog.resolve("master")["profile"]["look"] as CharacterLook).module_in("top") == saved.module_in("top"), "a look saved by the user wins over the default one")
	LookStore.assign("master", null)
	LookStore.path = LookStore.DEFAULT_PATH
	LookStore.refresh()

	var v := _visual(CharacterLook.preset("master"))
	v.face.auto_blink = false
	var lashes := v.find_children("*", "MeshInstance3D", true, false).filter(func(m) -> bool: return str(m.name).begins_with("Lash"))
	_assert(lashes.size() == 2 and lashes.all(func(m) -> bool: return m.get_meta("slot") == "lashes"), "short lashes stand in for the full ones")
	v.face.set_expression("happy", true)
	_assert(_shape(v, "lashes", "smile_L") > 0.5 or _shape(v, "lashes", "blink_L") > 0.5, "and they follow the eyelids")
	v.face.set_expression("angry", true)
	_assert(_shape(v, "brows", "angry_L") > 0.5, "thick brows frown")
	var missing: Array = []
	var clips: Dictionary = CharacterVisualCatalog.data()["clips"]
	for clip in clips:
		if not v.anim_player.has_animation(clip) and not v.anim_player.has_animation(str(clips[clip].get("fallback", ""))):
			missing.append(clip)
	_none(missing, "every clip the game asks for exists on the modular body")

	# no piece belongs to a gender: the Master in every hair and garment of the library
	var bad: Array = []
	for slot in ["hair", "top", "bottom", "outer", "shoes", "head"]:
		for id in Library.modules_in(slot):
			var look := CharacterLook.preset("master")
			look.equip(id)
			var res := _build(look)
			if look.module_in(slot) != id or res["root"] == null or not _slots_drawn(res["root"]).has(slot):
				bad.append(id)
			_drop(res)
	_none(bad, "the Master can wear every hair and garment, feminine ones included")

	var portrait: Control = load("res://scripts/ui/vn_portrait.gd").new()
	root.add_child(portrait)
	portrait.set_character("master", "", "Master")
	_assert(portrait.mode == "3d" and portrait._model.get_node_or_null("Face") != null, "the conversation portrait shows the modular Master")
	portrait.queue_free()
	await process_frame


# ------------------------------------------------------------------ the maids and the wardrobe
func _default_of(id: String) -> CharacterLook:
	var prof: Dictionary = CharacterVisualCatalog.data()["characters"][id]
	var l := CharacterLook.preset(str(prof["look_preset"]))
	l.height_m = float(prof["height_m"])
	return l


func _test_maids() -> void:
	print("\n-- maids")
	var hair := {}
	for id in ["hermes", "claude", "antigravity", "codex", "clara_sim"]:
		var res := CharacterVisualCatalog.resolve(id)
		var look := res["profile"].get("look") as CharacterLook
		_assert(look != null and str(res["id"]) == id and not res["fallback"], "%s is drawn from modules" % id)
		_none(CharacterAssembler.check(look), "%s wears only pieces that go together" % id)
		hair[look.color_of("hair", "primary").to_html()] = true
	_assert(hair.size() == 5, "each one keeps her own hair colour")
	for kind in ["hermes", "claude-code", "codex", "antigravity", "somebody"]:
		_assert(CharacterVisualCatalog.resolve("char_x", kind)["profile"].has("look"), "an agent of %s is modular too" % kind)


func _person(id: String) -> Character2DIn3D:
	var ch := Character2DIn3D.new()
	ch.character_id = id
	ch.metadata_path = "res://assets/characters/hermes/hermes.json"
	root.add_child(ch)
	return ch


func _agent(profile: String) -> SessionBotNPC:
	var bot := SessionBotNPC.new()
	bot.setup({"profileId": profile, "characterId": "hermes", "providerKind": "hermes", "characterName": profile, "operationalStatus": "idle", "connected": true, "updatedAt": 1})
	bot.autonomous_life_enabled = false
	root.add_child(bot)
	return bot


func _test_wardrobe() -> void:
	print("\n-- wardrobe in the game")
	LookStore.path = "user://test_character_looks.json"
	DirAccess.remove_absolute(ProjectSettings.globalize_path(LookStore.path))
	LookStore.refresh()
	var master := _person("master")
	var one := _agent("p1")
	var two := _agent("p2")
	var panel := WardrobePanel.new()
	root.add_child(panel)
	var opened := [0, 0]
	panel.panel_visibility_changed.connect(func(on: bool) -> void: opened[0 if on else 1] += 1)
	var people: Array[Dictionary] = [{"node": master, "label": "Master"}, {"node": one, "label": "Um"}, {"node": two, "label": "Dois"}]
	panel.open_panel(people, one)
	await process_frame
	_assert(panel.visible and panel.target == one and panel._who.selected == 1 and panel._who.item_count == 3, "it opens on the character asked for and lists everybody")
	panel.apply_now()
	_assert(LookStore.look_for("agent:p1") == null, "looking at somebody saves nothing")

	one.play_named_animation("working", true)
	one.chibi_visual.anim_player.advance(0.7)
	one.set_xray(true)
	one.set_level_visible(false)
	var at := one.chibi_visual.anim_player.current_animation_position
	var before := one.chibi_visual
	panel.wear("ears", "cat_ears")
	panel.apply_now()
	_assert(one.chibi_visual != before and _slots_drawn(one.chibi_visual).has("ears"), "the change shows on the character in the world")
	_assert(not _slots_drawn(two.chibi_visual).has("ears") and not _slots_drawn(master.chibi_visual).has("ears"), "and only on that one")
	_assert(ChibiModelVisual._bare(one.chibi_visual.current_clip) == "work" and absf(one.chibi_visual.anim_player.current_animation_position - at) < 0.05, "in the middle of the same clip")
	_assert(one.chibi_visual.meshes[0].material_overlay != null and not one.chibi_visual.visible, "still behind the wall and on the hidden floor")
	LookStore.refresh()
	_assert(LookStore.look_for("agent:p1").module_in("ears") == "cat_ears", "the look is on disk")

	one.play_named_animation("waving", true)
	panel.paint("hair", "primary", Color("66ccff"))
	panel.apply_now()
	_assert(LookStore.look_for("agent:p1").color_of("hair", "primary").is_equal_approx(Color("66ccff")), "a colour reaches the character too")
	one.chibi_visual.anim_player.advance(6.0)
	await process_frame
	_assert(one.current_anim_id == "working", "a gesture that was playing still ends (%s)" % one.current_anim_id)

	panel.dress(master)
	panel.use_look(CharacterLook.preset("neko_maid"))
	panel.apply_now()
	_assert(is_equal_approx(master.look_height(), 1.33) and _slots_drawn(master.chibi_visual).has("tail"), "the Master wears a maid set and keeps his height")
	panel.restore_default()
	_assert(LookStore.look_for("master") == null and master.current_look().equals(_default_of("master")), "back to the default look")
	panel.undo()
	panel.apply_now()
	_assert(master.current_look().module_in("tail") != "", "which can be undone")

	var chair := StaticBody3D.new()
	root.add_child(chair)
	two.sit_on(null, two.global_position, Vector3.BACK)
	for i in 30:
		two._update_seat(0.05)
	var seat_y := two.chibi_visual.position.y
	panel.dress(two)
	panel.wear("hair", "hair_bob")
	panel.apply_now()
	_assert(two.is_seated_pose and two.chibi_visual.seated_pose.influence > 0.99 and absf(two.chibi_visual.position.y - seat_y) < 0.01, "somebody sitting stays on the chair")
	chair.free()

	# the profile of an agent may arrive after its bot
	var late := _agent("")
	late.profile_id = "p1"
	late.refresh_look_if_renamed()
	_assert(_slots_drawn(late.chibi_visual).has("ears"), "a bot that learns who it is puts on its own look")

	var portrait: Control = load("res://scripts/ui/vn_portrait.gd").new()
	root.add_child(portrait)
	portrait.set_character("hermes", "hermes", "Um", "agent:p1")
	_assert(portrait.mode == "3d" and _slots_drawn(portrait._model).has("ears"), "the portrait of the conversation wears the same")
	panel.dress(one)
	panel.restore_default()
	portrait.set_character("hermes", "hermes", "Um", "agent:p1")
	_assert(not _slots_drawn(portrait._model).has("ears"), "and follows the next change")

	two.free() # an agent leaves while the panel is open
	panel._who.item_selected.emit(2)
	_assert(panel.target == master, "somebody who left cannot be dressed")
	var esc := InputEventKey.new()
	esc.keycode = KEY_ESCAPE
	esc.pressed = true
	panel._unhandled_input(esc)
	_assert(not panel.visible and opened == [1, 1], "Esc closes it")
	for n in [panel, portrait, master, one, late]:
		n.queue_free()
	await process_frame
	DirAccess.remove_absolute(ProjectSettings.globalize_path(LookStore.path))
	LookStore.path = LookStore.DEFAULT_PATH
	LookStore.refresh()
