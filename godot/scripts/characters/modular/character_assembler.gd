class_name CharacterAssembler
extends RefCounted

## Builds a character from a CharacterLook: universal skeleton + shared animations, base
## body, and one module per slot bound to that same skeleton.
##   skinned  -> its mesh moves to the shared skeleton (Skin binds by bone name)
##   attached -> hangs from a socket of the contract (BoneAttachment3D)
##   physics  -> skinned plus its own extra bones and a SpringBoneSimulator3D
##   painted  -> no mesh: colours regions of the body (tights)
## The result has the same shape as a chibi GLB (AnimationPlayer + Skeleton3D), so
## ChibiModelVisual, the locomotion and the seated pose drive it without knowing.

const Library := preload("res://scripts/characters/modular/module_library.gd")
const SHADERS := {
	"skin": preload("res://shaders/chibi/chibi_skin.gdshader"),
	"cloth": preload("res://shaders/chibi/chibi_cloth.gdshader"),
	"hair": preload("res://shaders/chibi/chibi_hair.gdshader"),
	"flat": preload("res://shaders/chibi/chibi_flat.gdshader"),
	"iris": preload("res://shaders/chibi/chibi_iris.gdshader"),
	"eye_shade": preload("res://shaders/chibi/chibi_eye_shade.gdshader"),
	"mouth": preload("res://shaders/chibi/chibi_mouth.gdshader"),
	"outline": preload("res://shaders/chibi/chibi_outline.gdshader"),
}
const REST_TOLERANCE := 0.002
## Fabric patterns, in the order of the cloth shader.
const PATTERNS := ["none", "stripes", "plaid", "dots", "pinstripe", "knit", "denim", "straw"]


## Problems of a look before building it: [{"slot", "id", "level": "error"|"warning", "code", "text"}].
## Errors leave the module out; the character is still drawn.
static func check(look: CharacterLook) -> Array:
	var out: Array = []
	var add := func(slot: String, id: String, level: String, code: String, text: String) -> void:
		out.append({"slot": slot, "id": id, "level": level, "code": code, "text": text})
	var rig_version := str(Library.rig().get("version", "0"))
	if Library.entry("bases", look.base_id).is_empty():
		add.call("", look.base_id, "error", "unknown_base", "corpo-base desconhecido")
	for slot in look.modules:
		var id := str(look.modules[slot]["id"])
		var def := Library.module(id)
		if def.is_empty():
			add.call(slot, id, "error", "missing_module", "o módulo não está na biblioteca")
			continue
		if str(def.get("slot", "")) != slot:
			add.call(slot, id, "error", "wrong_slot", "o módulo é da categoria %s" % def.get("slot", "?"))
		if not Library.KINDS.has(def.get("kind", "")):
			add.call(slot, id, "error", "unknown_kind", "tipo de módulo desconhecido")
		if str(def.get("status", "")) != "approved":
			add.call(slot, id, "error", "not_approved", "o módulo ainda não foi aprovado")
		var need := str(def.get("rig_min", "1.0"))
		if need.get_slice(".", 0) != rig_version.get_slice(".", 0) or Library.compare_versions(need, rig_version) > 0:
			add.call(slot, id, "error", "rig_version", "pede esqueleto %s; o atual é %s" % [need, rig_version])
		if def.get("kind") != "painted" and not ResourceLoader.exists(Library.model_of(def)):
			add.call(slot, id, "error", "missing_file", "arquivo do módulo ausente")
		if def.get("kind") == "attached" and not (Library.rig().get("sockets", {}) as Dictionary).has(def.get("socket", "")):
			add.call(slot, id, "error", "unknown_socket", "ponto de encaixe desconhecido")
		var saved := str(look.modules[slot]["version"])
		if saved.get_slice(".", 0) != str(def.get("version", "1.0")).get_slice(".", 0):
			add.call(slot, id, "warning", "module_version", "salvo na versão %s; a atual é %s" % [saved, def.get("version")])
		for other in look.modules:
			if other != slot and Library.clash(def, Library.module(str(look.modules[other]["id"]))) and not (def.get("rejects", []) as Array).is_empty():
				add.call(slot, id, "error", "incompatible", "não pode ser usado com %s" % look.modules[other]["id"])
		for other in def.get("occupies", []):
			if look.modules.has(other):
				add.call(other, str(look.modules[other]["id"]), "error", "slot_occupied", "a peça %s já ocupa esta categoria" % id)
	return out


## Returns {"root": Node3D, "issues": Array} ({"root": null} when the base cannot be built).
static func build(look: CharacterLook) -> Dictionary:
	var issues := check(look)
	var base := Library.entry("bases", look.base_id)
	var anim_scene := Library.scene(str(Library.library().get("animations", "")))
	var base_scene := Library.scene(Library.model_of(base))
	if anim_scene == null or base_scene == null:
		issues.append({"slot": "", "id": look.base_id, "level": "error", "code": "missing_file", "text": "corpo-base ou animações ausentes"})
		return {"root": null, "issues": issues}
	var root := anim_scene.instantiate() as Node3D
	var sk := _skeleton(root)
	for m in sk.find_children("*", "MeshInstance3D", true, false):
		m.free() # the proxy that carries the bones through glTF

	var skipped := {}
	for i in issues:
		if i["level"] == "error":
			skipped[i["slot"]] = true
	var worn := {}
	for slot in Library.slot_ids():
		if look.modules.has(slot) and not skipped.has(slot):
			worn[slot] = look.modules[slot]
		elif Library.entry("slots", slot).has("required"):
			var tmp := CharacterLook.new()
			tmp.equip(str(Library.entry("slots", slot)["required"]))
			worn[slot] = tmp.modules[slot]

	var hide := 0
	var paint: Array = []
	paint.resize(16)
	paint.fill(Color(0, 0, 0, 0))
	_paint(paint, base.get("underlayer", {}))
	for slot in worn:
		var def := Library.module(worn[slot]["id"])
		hide |= Library.region_mask(def.get("hides", []))
		_paint(paint, def.get("paint", {}), worn[slot]["colors"])

	var hair: Dictionary = worn.get("hair", {})
	var hair_color: Color = (hair.get("colors", {}) as Dictionary).get("primary", Color("6b4a3a"))
	var brow_color := hair_color.darkened(0.45).lerp(Color("4a3040"), 0.35)
	# "replaces": meshes of the base or of the eyes that a module stands in for (short lashes)
	var replaced: Array = []
	for slot in worn:
		replaced.append_array(Library.module(worn[slot]["id"]).get("replaces", []))
	var ctx := {"replaced": replaced, "skin": look.skin, "hide": hide, "paint": paint, "brow": brow_color, "colors": {}, "slot": "base", "def": {}, "pattern": ""}
	_adopt_skinned(base_scene, sk, ctx, issues)
	for slot in worn:
		var def := Library.module(worn[slot]["id"])
		ctx["slot"] = slot
		ctx["colors"] = worn[slot]["colors"]
		ctx["def"] = def
		ctx["pattern"] = worn[slot].get("pattern", "")
		if def["kind"] == "painted" or _is_covered(slot, worn):
			continue
		var ps := Library.scene(Library.model_of(def))
		if ps == null:
			continue
		if def["kind"] == "attached":
			_attach(ps, sk, str(def["socket"]), ctx, str(worn[slot]["id"]))
		else:
			_adopt_skinned(ps, sk, ctx, issues, str(worn[slot]["id"]))
	_add_springs(sk, worn)
	_fit_shapes(sk, worn)

	var gesture := GestureLayer.new()
	gesture.name = "GestureLayer"
	sk.add_child(gesture)
	gesture.setup(root)
	var head := HeadLayer.new()
	head.name = "HeadLayer"
	sk.add_child(head)
	var cloth := ClothLayer.new()
	cloth.name = "ClothLayer"
	if cloth.setup(sk):
		sk.add_child(cloth)
	else:
		cloth.free()
	var face := FaceController.new()
	face.name = "Face"
	root.add_child(face)
	face.setup(sk)
	root.scale = Vector3.ONE * (look.height_m / float(Library.rig().get("height_m", 1.25)))
	return {"root": root, "issues": issues}


## The trim of stockings and socks ("under": body region) is not drawn below trousers or in boots.
static func _is_covered(slot: String, worn: Dictionary) -> bool:
	var region := str(Library.module(worn[slot]["id"]).get("under", ""))
	return region != "" and worn.keys().any(func(other) -> bool:
		var def := Library.module(worn[other]["id"])
		return other != slot and ((def.get("hides", []) as Array).has(region) or (region == "shin" and bool(def.get("covers_shin", false)))))


static func _skeleton(n: Node) -> Skeleton3D:
	var f := n.find_children("*", "Skeleton3D", true, false)
	return f[0] if not f.is_empty() else null


## Pieces that make room for another one: hair lies flat under a hat (shape key "hat", a
## module with "covers_hair") and trousers go into high boots ("boots", "covers_shin").
static func _fit_shapes(sk: Skeleton3D, worn: Dictionary) -> void:
	for fit: Array in [["hat", "covers_hair"], ["boots", "covers_shin"]]:
		var on := worn.values().any(func(m) -> bool: return bool(Library.module(m["id"]).get(fit[1], false)))
		for mi: MeshInstance3D in sk.find_children("*", "MeshInstance3D", true, false):
			var i := mi.find_blend_shape_by_name(fit[0]) if str(mi.get_meta("slot", "")) != "base" else -1
			if i >= 0:
				mi.set_blend_shape_value(i, 1.0 if on else 0.0)


static func _paint(paint: Array, def: Dictionary, colors: Dictionary = {}) -> void:
	var regions: Array = Library.rig().get("body_regions", [])
	for r in def.get("regions", []):
		var i := regions.find(r)
		if i >= 0:
			var c := str(def.get("color", "ffffff"))
			paint[i] = colors[c] if colors.has(c) else Color(c)


## Moves the skinned meshes of a module to the shared skeleton. Refuses a module whose
## universal bones are not where the contract says, or that brings bones it may not have.
static func _adopt_skinned(ps: PackedScene, sk: Skeleton3D, ctx: Dictionary, issues: Array, id: String = "") -> void:
	var inst := ps.instantiate()
	var own := _skeleton(inst)
	var problem := "o arquivo não tem esqueleto" if own == null else skeleton_problem(own)
	if problem != "":
		issues.append({"slot": ctx["slot"], "id": id, "level": "error", "code": "incompatible_rig", "text": problem})
		inst.free()
		return
	for i in range(own.get_bone_count()):
		var bone := own.get_bone_name(i)
		if sk.find_bone(bone) >= 0:
			continue
		var b := sk.add_bone(bone)
		sk.set_bone_parent(b, sk.find_bone(own.get_bone_name(own.get_bone_parent(i))))
		sk.set_bone_rest(b, own.get_bone_rest(i))
		sk.reset_bone_pose(b)
	for mi: MeshInstance3D in own.find_children("*", "MeshInstance3D", true, false):
		mi.owner = null
		mi.get_parent().remove_child(mi)
		if ctx["slot"] in ["base", "eyes"] and (ctx["replaced"] as Array).any(func(part) -> bool: return str(mi.name).begins_with(part)):
			mi.free()
			continue
		sk.add_child(mi)
		mi.skeleton = NodePath("..")
		mi.set_meta("module", id)
		mi.set_meta("slot", ctx["slot"])
		_dress(mi, ctx)
	inst.free()


## "" when a module skeleton respects the contract.
static func skeleton_problem(own: Skeleton3D) -> String:
	var bones: Dictionary = Library.rig().get("bones", {})
	for i in range(own.get_bone_count()):
		var n := own.get_bone_name(i)
		if bones.has(n):
			var h: Array = bones[n]["head"]
			var d := own.get_bone_global_rest(i).origin.distance_to(Vector3(h[0], h[1], h[2]))
			if d > REST_TOLERANCE:
				return "o bone %s está a %.1f mm da posição oficial" % [n, d * 1000.0]
			var p := own.get_bone_parent(i)
			if (own.get_bone_name(p) if p >= 0 else "") != str(bones[n]["parent"]):
				return "o bone %s tem outro pai" % n
		elif not Library.is_extra_bone_name(n):
			return "o bone %s não existe no esqueleto oficial" % n
	return ""


static func _attach(ps: PackedScene, sk: Skeleton3D, socket: String, ctx: Dictionary, id: String) -> void:
	var s: Dictionary = Library.rig()["sockets"][socket]
	var at := BoneAttachment3D.new()
	at.name = "Socket_%s_%s" % [socket.replace(".", "_"), id]
	sk.add_child(at)
	at.bone_name = str(s["bone"])
	var inst := ps.instantiate() as Node3D
	at.add_child(inst)
	var p: Array = s["position"]
	inst.transform = sk.get_bone_global_rest(sk.find_bone(str(s["bone"]))).affine_inverse() * Transform3D(Basis(), Vector3(p[0], p[1], p[2]))
	for mi: MeshInstance3D in at.find_children("*", "MeshInstance3D", true, false):
		mi.set_meta("module", id)
		mi.set_meta("slot", ctx["slot"])
		_dress(mi, ctx)


static func _add_springs(sk: Skeleton3D, worn: Dictionary) -> void:
	var chains: Array = []
	for slot in worn:
		chains.append_array(Library.module(worn[slot]["id"]).get("springs", []))
	if chains.is_empty():
		return
	var sim := SpringBoneSimulator3D.new()
	sim.name = "Springs"
	sk.add_child(sim)
	sim.setting_count = chains.size()
	for i in range(chains.size()):
		var c: Dictionary = chains[i]
		sim.set_root_bone_name(i, str(c["root"]))
		sim.set_end_bone_name(i, str(c["end"]))
		sim.set_extend_end_bone(i, true)
		sim.set_end_bone_length(i, 0.1)
		sim.set_stiffness(i, float(c.get("stiffness", 1.5)))
		sim.set_drag(i, float(c.get("drag", 0.4)))
		sim.set_gravity(i, float(c.get("gravity", 0.0)))
		sim.set_radius(i, float(c.get("radius", 0.02)))
	# hair and tail stay out of the head and the torso
	for col in [["head", 0.215, Vector3(0, 0.23, -0.01)], ["chest", 0.085, Vector3(0, 0.04, 0)], ["hips", 0.105, Vector3(0, 0.0, 0)]]:
		var sp := SpringBoneCollisionSphere3D.new()
		sim.add_child(sp)
		sp.bone_name = col[0]
		sp.radius = col[1]
		sp.position_offset = col[2]


# ------------------------------------------------------------------ materials
static func _mat(kind: String, params: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = SHADERS[kind]
	for k in params:
		m.set_shader_parameter(k, params[k])
	return m


static func _line(m: ShaderMaterial, color: Color, extra: Dictionary = {}) -> ShaderMaterial:
	var p := {"line_color": color.darkened(0.62).lerp(Color("3a2030"), 0.35)}
	p.merge(extra)
	m.next_pass = _mat("outline", p)
	return m


## Drawn on the face or inside it: their shadow falls on the head that already casts one.
const NO_SHADOW := ["eyes", "lashes", "brows", "face", "earrings", "neck"]

static func _dress(mi: MeshInstance3D, ctx: Dictionary) -> void:
	if ctx["slot"] in NO_SHADOW or (ctx["slot"] == "base" and not str(mi.name) in ["Body", "Head"]):
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var colors: Dictionary = ctx["colors"]
	for i in range(mi.mesh.get_surface_count()):
		var src := mi.mesh.surface_get_material(i)
		mi.set_surface_override_material(i, _material_for(src, str(src.resource_name) if src != null else "", colors, ctx))


static func _material_for(src: Material, n: String, colors: Dictionary, ctx: Dictionary) -> Material:
	match n:
		"Skin":
			var skin: Color = ctx["skin"]
			return _line(_mat("skin", {"skin_color": skin, "hide_mask": ctx["hide"], "region_paint": ctx["paint"],
				"blush_color": skin.lerp(Color("ee5a5f"), 0.62), "shade_tint": Color("ecc0c4")}), skin,
				{"is_skin": true, "hide_mask": ctx["hide"]})
		"EyeWhite":
			return _mat("flat", {"base_color": Color("f4f1fb")})
		"EyeShade":
			return _mat("eye_shade", {})
		"Iris":
			var tex: Texture2D = (src as BaseMaterial3D).albedo_texture if src is BaseMaterial3D else null
			var other := str((ctx["def"].get("textures", {}) as Dictionary).get("Iris", ""))
			if other != "" and ResourceLoader.exists(other):
				tex = load(other)
			var tint: Color = colors.get("primary", Color("2fae9f"))
			return _mat("iris", {"art": tex, "tint": tint, "tint_right": colors.get("secondary", tint)})
		"Lash":
			return _mat("flat", {"base_color": colors.get("accent", Color("2b1b2e"))})
		"LidFold":
			return _mat("flat", {"base_color": (ctx["skin"] as Color).lerp(Color("a05a55"), 0.55)})
		"Brow":
			return _mat("flat", {"base_color": ctx["brow"]})
		"LipLine":
			return _mat("flat", {"base_color": Color("7a3a3e")})
		"MouthInside":
			return _mat("mouth", {})
	var c := (src as BaseMaterial3D).albedo_color if src is BaseMaterial3D else Color.WHITE
	if n.begins_with("Tint_"):
		c = colors.get(n.trim_prefix("Tint_"), c)
	if ctx["slot"] == "hair" and n == "Tint_primary":
		return _line(_mat("hair", {"base_color": c, "tip_color": colors.get("secondary", c.lightened(0.12)), "shade_tint": Color("b49ac0")}), c)
	var params := {"base_color": c, "metallic_look": 1.0 if n == "Fixed_Metal" else 0.0, "shade_tint": Color("b8aad0")}
	var own: Dictionary = ctx["def"].get("pattern", {})
	if n == "Tint_" + str(own.get("on", "primary")):
		var p := str(ctx["pattern"]) if str(ctx["pattern"]) != "" else str(own.get("kind", "none"))
		params["pattern"] = maxi(0, PATTERNS.find(p))
		params["pattern_color"] = c.lightened(0.55) if c.get_luminance() < 0.5 else c.darkened(0.22)
	return _line(_mat("cloth", params), c)
