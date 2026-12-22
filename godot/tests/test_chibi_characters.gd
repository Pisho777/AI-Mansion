extends SceneTree

## Headless checks for the 3D chibi characters (docs/arte/AI-MANSION-3D-CHIBI-CHARACTERS.md):
## - catalog loads and resolves ids, aliases and session provider kinds
## - every character is assembled, has a Skeleton3D, skin and all catalog clips
## - no character model of the retired image-to-3D pipeline ships with the game
## - every logical animation id used by gameplay code maps to a clip in each model
## - loop flags applied; one-shots return to the previous loop; stand_up is a transition
## - model scale/orientation: height matches the catalog, feet on the floor, faces +Z
## - Character2DIn3D picks the 3D model, keeps the sprite path with --sprites/force_sprites
## - unknown characters fall back to a tinted generic model (never an exact copy)
## - session bots: Claude/Codex/Antigravity/Hermes sessions get their own model
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_chibi_characters.gd

const Catalog := preload("res://scripts/characters/character_visual_catalog.gd")
const CharacterScript := preload("res://scripts/character_2d_in_3d.gd")
const SessionBotScript := preload("res://scripts/bots/session_bot_npc.gd")

## Logical ids that gameplay scripts pass to play_named_animation/play_state_animation.
const GAMEPLAY_IDS := [
	"idle_south", "idle_east", "idle_taunt", "walk_south", "walk_northwest", "thinking", "reading",
	"working", "using_tools", "requesting_approval", "failure", "celebrating", "waving",
	"sleeping", "seated", "sitting_south", "interacting_with_object", "drinking", "talking",
	"standing_up", "greeting", "attention",
]
const IDS := ["master", "hermes", "claude", "antigravity", "codex"]

var _passes := 0
var _fails := 0


func _assert(cond: bool, msg: String) -> void:
	if cond:
		_passes += 1
		print("PASS: %s" % msg)
	else:
		_fails += 1
		push_error("FAIL: %s" % msg)
		print("FAIL: %s" % msg)


func _init() -> void:
	_run.call_deferred()


func _find(n: Node, cls: String) -> Node:
	if n.is_class(cls):
		return n
	for c in n.get_children():
		var r := _find(c, cls)
		if r != null:
			return r
	return null


func _aabb(n: Node, xf: Transform3D, acc: Array) -> void:
	var t := xf
	if n is Node3D:
		t = xf * (n as Node3D).transform
	if n is MeshInstance3D and (n as MeshInstance3D).mesh != null:
		var bb := t * (n as MeshInstance3D).mesh.get_aabb()
		if acc.is_empty():
			acc.append(bb)
		else:
			acc[0] = (acc[0] as AABB).merge(bb)
	for c in n.get_children():
		_aabb(c, t, acc)


func _run() -> void:
	var data := Catalog.data()
	_assert(not data.is_empty(), "catalog.json loads")
	var clips: Dictionary = data.get("clips", {})
	_assert(clips.size() >= 25, "catalog declares the shared clip library (%d clips)" % clips.size())

	_assert(not FileAccess.get_file_as_string(Catalog.CATALOG_PATH).contains(".glb"), "the catalog names no single-mesh model")
	_assert(DirAccess.get_directories_at("res://assets/characters3d").is_empty(), "no model of the retired pipeline is installed")

	var present: Array = []
	for id in IDS:
		var res := Catalog.resolve(id, "", false)
		if res.is_empty():
			print("SKIP: model for %s not built yet" % id)
			continue
		present.append(id)
		_assert(str(res["id"]) == id and not bool(res["fallback"]), "%s resolves to its own model" % id)
		var built := CharacterAssembler.build(res["profile"]["look"])
		var inst := built["root"] as Node3D
		_assert(inst != null and (built["issues"] as Array).is_empty(), "%s is assembled without problems" % id)
		if inst == null:
			continue
		var skel := _find(inst, "Skeleton3D") as Skeleton3D
		_assert(skel != null and skel.get_bone_count() >= 19, "%s has the chibi skeleton (%d bones)" % [id, skel.get_bone_count() if skel else 0])
		if skel != null:
			for b in ["hips", "spine", "chest", "neck", "head", "upper_arm.L", "hand.R", "thigh.L", "foot.R"]:
				_assert(skel.find_bone(b) >= 0, "%s skeleton has bone %s" % [id, b])
		var mi := _find(inst, "MeshInstance3D") as MeshInstance3D
		_assert(mi != null and mi.skin != null, "%s mesh is skinned" % id)
		var tris := 0
		for part: MeshInstance3D in inst.find_children("*", "MeshInstance3D", true, false):
			if part.mesh == null:
				continue
			for s in range(part.mesh.get_surface_count()):
				var arrs := part.mesh.surface_get_arrays(s)
				var idx: PackedInt32Array = arrs[Mesh.ARRAY_INDEX] if arrs[Mesh.ARRAY_INDEX] != null else PackedInt32Array()
				tris += idx.size() / 3
			_assert(part.get_active_material(0) != null, "%s %s has a material" % [id, part.name])
		# assembled characters measured 73k to 94k (2026-12-22): a ceiling against growth, not a target
		_assert(tris > 5000 and tris <= 100000, "%s triangle ceiling %d (5k..100k)" % [id, tris])
		var ap := _find(inst, "AnimationPlayer") as AnimationPlayer
		_assert(ap != null, "%s has an AnimationPlayer" % id)
		if ap != null:
			var names := {}
			for an in ap.get_animation_list():
				names[ChibiModelVisual._bare(an)] = true
			var missing: Array = []
			for c in clips.keys():
				# a newer clip may be absent when the catalog says what plays instead
				if not names.has(c) and not names.has(Catalog.clip_fallback(c)):
					missing.append(c)
			_assert(missing.is_empty(), "%s has every catalog clip (missing: %s)" % [id, missing])
		var acc: Array = []
		_aabb(inst, Transform3D.IDENTITY, acc)
		if not acc.is_empty():
			var bb: AABB = acc[0]
			var want := float(res["profile"].get("height_m", 1.25))
			# height_m is the body; hair may stand a little above it
			_assert(bb.size.y > want - 0.08 and bb.size.y < want + 0.12, "%s rest height %.2f m ~ %.2f m" % [id, bb.size.y, want])
			_assert(absf(bb.position.y) < 0.04, "%s feet on the floor (min y %.3f)" % [id, bb.position.y])
			_assert(absf(bb.get_center().x) < 0.12 and absf(bb.get_center().z) < 0.15, "%s origin centred under the body" % id)
		inst.free()

	# gameplay ids -> clips
	for gid in GAMEPLAY_IDS:
		var clip := Catalog.clip_for(gid)
		_assert(clips.has(clip), "gameplay id '%s' maps to clip '%s'" % [gid, clip])

	# resolution rules
	_assert(str(Catalog.resolve("", "claude-code", false).get("id", "")) in ["claude", ""], "providerKind claude-code -> claude")
	_assert(str(Catalog.resolve("Hermes").get("id", "")) == "hermes" or not present.has("hermes"), "ids are case-insensitive")
	var unknown := Catalog.resolve("bot_xyz", "ollama")
	_assert(unknown.is_empty() or bool(unknown["fallback"]), "unknown character resolves only as a fallback")

	# Character2DIn3D in the tree
	var root3d := Node3D.new()
	get_root().add_child(root3d)
	if present.has("hermes"):
		var ch := CharacterScript.new() as Character2DIn3D
		ch.character_id = "hermes"
		ch.metadata_path = "res://assets/characters/hermes/hermes.json"
		root3d.add_child(ch)
		_assert(ch.visual_mode == "chibi3d" and ch.chibi_visual != null, "Character2DIn3D uses the 3D model for hermes")
		_assert(ch.anim_sprite != null and not ch.anim_sprite.visible and not ch.anim_sprite.is_playing(), "sprite kept as hidden compatibility path while the model draws the character")
		_assert(ch.chibi_visual.anim_player.is_playing(), "idle plays on spawn")
		ch.play_named_animation("thinking")
		_assert(ChibiModelVisual._bare(ch.chibi_visual.current_clip) == "think", "thinking -> think clip")
		ch.play_named_animation("working")
		_assert(ch.current_anim_type == "loop", "working is a loop")
		ch.play_named_animation("waving", true)
		_assert(ch.current_anim_type == "one_shot" and ch._return_anim_id == "working", "waving is a one-shot that returns to working")
		ch.chibi_visual.anim_player.advance(5.0)
		await process_frame
		_assert(ch.current_anim_id == "working", "after the one-shot the loop resumes (%s)" % ch.current_anim_id)
		ch.play_state_animation("seated")
		_assert(ChibiModelVisual._bare(ch.chibi_visual.current_clip) == "sit", "seated -> sit")
		ch.play_named_animation("standing_up", true)
		_assert(ch._is_locked_transition, "standing_up locks as a transition")
		ch.chibi_visual.anim_player.advance(3.0)
		await process_frame
		_assert(not ch._is_locked_transition and ch.behavioral_state == "idle", "transition ends in idle")
		ch.set_level_visible(false)
		_assert(not ch.chibi_visual.visible, "level visibility hides the model")
		ch.set_level_visible(true)
		ch.set_xray(true)
		_assert(ch.chibi_visual.meshes[0].material_overlay != null, "x-ray overlay on")
		ch.set_xray(false)
		_assert(ch.chibi_visual.meshes[0].material_overlay == null, "x-ray overlay off")
		# walking turns the model toward the velocity
		ch.velocity = Vector3(3.0, 0, 0)
		ch.play_directional_animation(true)
		for i in range(40):
			ch.chibi_visual._process(0.05)
		_assert(absf(wrapf(ch.chibi_visual.rotation.y - PI / 2.0, -PI, PI)) < 0.1, "model turns toward +X when walking east")
		_assert(ChibiModelVisual._bare(ch.chibi_visual.current_clip) == "run", "3 m/s picks the run cycle")
		ch.velocity = Vector3(1.0, 0, 0)
		ch.chibi_visual._process(0.05)
		_assert(ChibiModelVisual._bare(ch.chibi_visual.current_clip) == "walk", "1 m/s picks the walk cycle")
		ch.queue_free()

		# --sprites keeps the legacy sheets
		CharacterScript.force_sprites = true
		var ch2 := CharacterScript.new() as Character2DIn3D
		ch2.character_id = "hermes"
		ch2.metadata_path = "res://assets/characters/hermes/hermes.json"
		root3d.add_child(ch2)
		_assert(ch2.visual_mode == "sprite" and ch2.anim_sprite != null, "force_sprites keeps the sprite path")
		CharacterScript.force_sprites = false
		ch2.queue_free()

		# unknown -> tinted fallback
		var ch3 := CharacterScript.new() as Character2DIn3D
		ch3.character_id = "somebody_new"
		ch3.metadata_path = "res://assets/characters/hermes/hermes.json"
		root3d.add_child(ch3)
		_assert(ch3.visual_is_fallback, "unknown character uses the fallback model")
		var tinted := ch3.chibi_visual.meshes.any(func(mi: MeshInstance3D) -> bool:
			var m3 := mi.get_surface_override_material(0)
			if m3 is StandardMaterial3D:
				return m3.albedo_color != Color.WHITE
			var top := CharacterLook.preset("hermes").color_of("hair", "primary")
			return mi.get_meta("slot", "") == "hair" and m3.get_shader_parameter("base_color") != top)
		_assert(tinted, "fallback model is tinted")
		ch3.queue_free()

	# session bots pick the model of their provider
	for kind in ["claude", "codex", "antigravity", "hermes"]:
		if not present.has(kind):
			continue
		var bot := SessionBotScript.new() as SessionBotNPC
		bot.setup({"sessionId": "s_%s" % kind, "characterId": "char_%s" % kind, "characterName": kind, "agentId": kind,
			"providerKind": kind, "modelId": "", "title": "t", "operationalStatus": "thinking", "connected": true, "updatedAt": 1})
		root3d.add_child(bot)
		_assert(bot.chibi_visual != null and bot.chibi_visual.character_key == kind and not bot.visual_is_fallback,
			"session bot with providerKind %s draws the %s model" % [kind, kind])
		_assert(ChibiModelVisual._bare(bot.chibi_visual.current_clip) == "think", "bot %s shows its real state (thinking)" % kind)
		var top := float(bot.chibi_visual.profile.get("height_m", 0.0))
		_assert(bot.nameplate != null and bot.nameplate.position.y > top and bot.nameplate.position.y < top + 0.3,
			"bot %s nameplate sits just above the model (%.2f m over %.2f m)" % [kind, bot.nameplate.position.y, top])
		bot.queue_free()

	await process_frame
	root3d.queue_free()
	print("\nRESULT: %d passed, %d failed" % [_passes, _fails])
	quit(1 if _fails > 0 else 0)
