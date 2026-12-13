extends SceneTree

## Headless checks for the pet character creator: catalog, CharacterAppearance,
## the dog and cat GLBs (skeleton, clips, wardrobe meshes), AppearanceApplier,
## PetModelVisual, MansionPet behaviour clips, persistence and the customizer panel.
## Run: Godot_v4.7.2-stable_win64_console.exe --headless --path godot -s res://tests/test_pet_appearance.gd
## (set APPDATA to a temp folder so user:// does not touch real data)

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const Applier := preload("res://scripts/appearance/appearance_applier.gd")
const PanelScript := preload("res://scripts/ui/pet_customizer_panel.gd")
const CLIPS := ["idle", "walk", "run", "sit", "sleep", "happy"]
const BONES := ["root", "hips", "spine", "chest", "neck", "head", "ear.L", "ear.R", "tail.1", "tail.2", "tail.3",
	"f_upper.L", "f_lower.L", "f_paw.L", "h_upper.L", "h_lower.L", "h_paw.L",
	"f_upper.R", "f_lower.R", "f_paw.R", "h_upper.R", "h_lower.R", "h_paw.R"]

var _failures: Array[String] = []
var _passes: int = 0


func _assert(cond: bool, msg: String) -> void:
	if not cond:
		_failures.append(msg)
		push_error("FAIL: " + msg)
	else:
		_passes += 1
		print("PASS: " + msg)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var save_path := "user://pets.json"
	var backup := FileAccess.get_file_as_string(save_path) if FileAccess.file_exists(save_path) else ""

	_test_catalog()
	_test_appearance_data()
	await _test_models()
	await _test_pet_behaviour()
	await _test_persistence_and_adoption()
	await _test_panel()

	if backup != "":
		var w := FileAccess.open(save_path, FileAccess.WRITE)
		w.store_string(backup)
		w.close()
	elif FileAccess.file_exists(save_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(save_path))
	print("RESULT: %d passed, %d failed" % [_passes, _failures.size()])
	if _failures.is_empty():
		print("ALL PET APPEARANCE TESTS PASSED")
		quit(0)
	else:
		quit(1)


func _test_catalog() -> void:
	_assert(Catalog.base_ids().has("dog") and Catalog.base_ids().has("cat"), "catalog has dog and cat bases")
	for b in ["dog", "cat"]:
		_assert(Catalog.model_available(b), "%s model is in the project" % b)
		_assert(not Catalog.presets(b).is_empty(), "%s has presets" % b)
		for slot in Catalog.slot_ids():
			_assert(not Catalog.items_for(b, slot).is_empty(), "%s has items for slot %s" % [b, slot])
	_assert(Catalog.slot_ids()[0] == "body", "slots come in display order")
	for pid in Catalog.pattern_ids():
		_assert(Catalog.pattern_shader_id(pid) >= 0 and Catalog.pattern_shader_id(pid) <= 4, "pattern %s maps to a shader id" % pid)
	for iid in Catalog.all_item_ids():
		var it := Catalog.item(iid)
		_assert(Catalog.slot_ids().has(str(it.get("slot", ""))), "item %s uses a known slot" % iid)
		_assert(str(it.get("mesh", "")).begins_with("Item_"), "item %s names its mesh" % iid)
	for pal in ["fur", "eyes", "fabric"]:
		for e in Catalog.palette(pal):
			_assert(str(e["color"]).is_valid_hex_number() and str(e["color"]).length() == 6, "palette %s colour %s is hex" % [pal, e["id"]])


func _test_appearance_data() -> void:
	var a := CharacterAppearance.default_for("cat")
	_assert(a.base_id == "cat" and a.pattern == "tabby", "cat defaults from the catalog")
	_assert(a.equip("collar", "112233"), "equip collar")
	_assert(a.item_in("neck") == "collar" and (a.items["neck"]["color"] as Color).to_html(false) == "112233", "collar worn with its colour")
	_assert(a.equip("bandana"), "second neck item replaces the first")
	_assert(a.item_in("neck") == "bandana", "one item per slot")
	_assert(not a.equip("jetpack"), "unknown item refused")
	a.equip("crown")
	var d := a.to_dict()
	var b := CharacterAppearance.from_dict(d)
	_assert(b.equals(a), "to_dict / from_dict round trip")
	var junk := CharacterAppearance.from_dict({"base": "dragon", "coat": "zzz", "pattern": "plaid", "pattern_scale": 99,
		"items": {"neck": {"id": "nope"}, "head": "party_hat", "face": 42}}, "dog")
	_assert(junk.base_id == "dog", "unknown base falls back")
	_assert(junk.pattern == "bicolor", "unknown pattern ignored (dog default kept)")
	_assert(junk.pattern_scale <= 3.0, "pattern scale clamped")
	_assert(junk.items.size() == 1 and junk.item_in("head") == "party_hat", "only valid items kept (string form accepted)")
	_assert(junk.get_color("coat").to_html(false) == "c9935a", "invalid colour keeps the default")
	var c := CharacterAppearance.default_for("dog")
	c.apply_preset(Catalog.presets("dog")[1])
	_assert(c.pattern == "spots", "preset applies pattern")
	c.set_base("cat")
	_assert(c.base_id == "cat", "species can change")
	var rng := RandomNumberGenerator.new()
	rng.seed = 7
	for i in range(20):
		var r := CharacterAppearance.default_for("dog" if i % 2 == 0 else "cat")
		r.randomize_look(rng)
		var ok := Catalog.has_pattern(r.pattern)
		for slot in r.items.keys():
			ok = ok and Catalog.item_fits(r.item_in(slot), r.base_id)
		_assert(ok, "random look %d is valid" % i)


func _test_models() -> void:
	var world := Node3D.new()
	root.add_child(world)
	for b in ["dog", "cat"]:
		var mv := PetModelVisual.new()
		world.add_child(mv)
		_assert(mv.setup(b), "%s model instantiates" % b)
		var skel := _find(mv, "Skeleton3D") as Skeleton3D
		_assert(skel != null, "%s has a skeleton" % b)
		if skel != null:
			var missing: Array = []
			for bn in BONES:
				if skel.find_bone(bn) < 0:
					missing.append(bn)
			_assert(missing.is_empty(), "%s skeleton has every bone (missing %s)" % [b, missing])
		for clip in CLIPS:
			_assert(mv.has_clip(clip), "%s has clip %s" % [b, clip])
		var tris := 0
		for mname in ["Coat", "EyesOpen", "EyesClosed", "Face"]:
			var mi: MeshInstance3D = mv.meshes.get(mname)
			_assert(mi != null and mi.skin != null, "%s mesh %s is skinned" % [b, mname])
		var coat: MeshInstance3D = mv.meshes.get("Coat")
		var arr := coat.mesh.surface_get_arrays(0)
		_assert(arr[Mesh.ARRAY_COLOR] != null and (arr[Mesh.ARRAY_COLOR] as PackedColorArray).size() > 0, "%s coat has mask colours" % b)
		_assert(arr[Mesh.ARRAY_TEX_UV2] != null and (arr[Mesh.ARRAY_TEX_UV2] as PackedVector2Array).size() > 0, "%s coat has rest-height UV2" % b)
		var aabb := coat.get_aabb()
		_assert(aabb.position.y > -0.03 and aabb.position.y < 0.03, "%s feet on the ground (min y %.3f)" % [b, aabb.position.y])
		_assert(aabb.size.y > 0.4 and aabb.size.y < 0.75, "%s height is pet sized (%.2f m)" % [b, aabb.size.y])
		_assert(aabb.get_center().z > -0.1 and aabb.get_center().z < 0.1, "%s centred on its origin" % b)
		for mi in mv.meshes.values():
			for i in range((mi as MeshInstance3D).mesh.get_surface_count()):
				tris += (mi as MeshInstance3D).mesh.surface_get_array_index_len(i) / 3
		_assert(tris < 30000, "%s triangle budget (%d)" % [b, tris])
		for iid in Catalog.all_item_ids():
			if Catalog.item_fits(iid, b):
				_assert(mv.meshes.has(str(Catalog.item(iid)["mesh"])), "%s model has mesh for %s" % [b, iid])
		# applier: visibility, tint, coat shader
		var app := CharacterAppearance.default_for(b)
		app.equip("sweater", "00ff00")
		app.equip("glasses")
		app.pattern = "spots"
		mv.apply_appearance(app)
		_assert(mv.meshes["Item_sweater"].visible and mv.meshes["Item_glasses"].visible, "%s worn items visible" % b)
		_assert(not mv.meshes["Item_crown"].visible and not mv.meshes["Item_cape"].visible, "%s other items hidden" % b)
		var sw: MeshInstance3D = mv.meshes["Item_sweater"]
		var sm := sw.get_surface_override_material(0) as StandardMaterial3D
		_assert(sm != null and sm.albedo_color.is_equal_approx(Color.html("00ff00")), "%s sweater tinted" % b)
		var cm := coat.material_override as ShaderMaterial
		_assert(cm != null and int(cm.get_shader_parameter("pattern_type")) == 3, "%s coat shader gets the pattern" % b)
		app.set_color("coat", Color.html("123456"))
		mv.apply_appearance(app)
		_assert((cm.get_shader_parameter("coat_color") as Color).is_equal_approx(Color.html("123456")), "%s coat colour updates in place" % b)
		_assert(coat.material_override == cm, "%s coat material reused" % b)
		var glasses: MeshInstance3D = mv.meshes["Item_glasses"]
		var fixed_kept := false
		for i in range(glasses.mesh.get_surface_count()):
			if glasses.mesh.surface_get_material(i).resource_name.begins_with("Fixed") and glasses.get_surface_override_material(i) == null:
				fixed_kept = true
		_assert(fixed_kept, "%s fixed materials (lenses) not tinted" % b)
		# clips and eyes
		_assert(mv.play("sleep") and mv.eyes_closed(), "%s sleeping closes the eyes" % b)
		_assert(mv.play("walk") and not mv.eyes_closed(), "%s eyes open again when awake" % b)
		_assert(mv.anim_player.get_animation(mv._anim_name("walk")).loop_mode == Animation.LOOP_LINEAR, "%s walk loops" % b)
		await process_frame
		mv.queue_free()
	world.queue_free()


func _test_pet_behaviour() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var pet := MansionPet.from_dict({"id": "t", "name": "Teste", "species": "dog", "x": 0.0, "y": 0.0, "z": 0.0,
		"appearance": {"base": "dog", "items": {"head": {"id": "crown"}}}})
	world.add_child(pet)
	await process_frame
	_assert(pet.model_visual != null, "pet uses the 3D model")
	_assert(pet.model_visual.meshes["Item_crown"].visible, "saved item shown on the pet")
	var col := pet.get_node("CollisionShape3D") as CollisionShape3D
	_assert(is_equal_approx((col.shape as CapsuleShape3D).radius, float(Catalog.base("dog")["collision"]["radius"])), "dog collision from the catalog")
	for pair in [["sleeping", "sleep"], ["sitting", "sit"], ["greeting", "happy"], ["idle", "idle"]]:
		pet._set_mood(pair[0])
		pet._play_for_mood()
		_assert(pet.model_visual.current_clip == pair[1], "mood %s plays %s" % pair)
	pet.velocity = Vector3(pet.walk_speed, 0, 0)
	pet._set_mood("wandering")
	var cat := CharacterAppearance.default_for("cat")
	cat.equip("bow")
	var old_visual := pet.model_visual
	pet.set_appearance(cat)
	_assert(pet.species == "cat" and pet.model_visual != null and pet.model_visual != old_visual, "species change rebuilds the model")
	_assert(pet.model_visual.base_id == "cat" and pet.model_visual.meshes["Item_bow"].visible, "new species shows its items")
	_assert(is_equal_approx((col.shape as CapsuleShape3D).radius, float(Catalog.base("cat")["collision"]["radius"])), "collision follows the species")
	var d := pet.to_dict()
	_assert(str(d["appearance"]["base"]) == "cat" and str(d["species"]) == "cat", "to_dict carries the appearance")
	pet.set_pet_name("  Nome muito muito muito muito longo  ")
	_assert(pet.pet_name.length() <= 24, "names are limited")
	# legacy save without appearance
	var legacy := MansionPet.from_dict({"id": "x", "species": "cat", "color": "336699"})
	_assert(legacy.appearance.base_id == "cat" and legacy.appearance.get_color("coat").to_html(false) == "336699", "legacy colour migrates into the appearance")
	legacy.free()
	world.queue_free()
	await process_frame


func _test_persistence_and_adoption() -> void:
	var save_path := "user://pets.json"
	# legacy file: default pets without appearance get their designed look
	var f := FileAccess.open(save_path, FileAccess.WRITE)
	f.store_string(JSON.stringify({"version": 1, "world_plan": PetManager.WORLD_PLAN_ID, "pets": [
		{"id": "biscoito", "name": "Biscoito", "species": "cat", "color": "e89e52", "x": 1, "y": 0.5, "z": 1},
		{"id": "pipoca", "name": "Pipoca", "species": "dog", "color": "c9b28a", "x": 2, "y": 0.5, "z": 2}]}))
	f.close()
	var world := Node3D.new()
	root.add_child(world)
	var m := PetManager.new()
	root.add_child(m)
	m.setup(world, null)
	await process_frame
	_assert(m.pets.size() == 2, "legacy save loads")
	_assert(m.find_pet("biscoito").appearance.item_in("neck") == "collar", "legacy Biscoito gets its collar")
	_assert(m.find_pet("pipoca").appearance.get_color("coat").to_html(false) == "c9935a", "legacy Pipoca gets its designed coat")
	var dog := m.find_pet("pipoca")
	var app := dog.appearance.duplicate_appearance()
	app.equip("beanie", "ff0000")
	app.pattern = "spots"
	dog.set_appearance(app)
	var np := m.adopt("cat", Vector3(0, 0.5, 0))
	_assert(np != null and np.species == "cat" and m.pets.size() == 3, "adopt a cat")
	_assert(np.pet_name != "Biscoito" and np.pet_name != "Pipoca", "adopted pet gets a free name")
	while m.can_adopt():
		m.adopt("dog")
	_assert(m.pets.size() == PetManager.MAX_PETS and m.adopt("dog") == null, "adoption limit")
	_assert(m.remove_pet(np) and m.pets.size() == PetManager.MAX_PETS - 1, "remove a pet")
	m.save()
	var m2 := PetManager.new()
	var world2 := Node3D.new()
	root.add_child(world2)
	root.add_child(m2)
	m2.setup(world2, null)
	await process_frame
	_assert(m2.pets.size() == PetManager.MAX_PETS - 1, "pet count persisted")
	var dog2 := m2.find_pet("pipoca")
	_assert(dog2 != null and dog2.appearance.item_in("head") == "beanie" and dog2.appearance.pattern == "spots", "appearance persisted")
	_assert(dog2.model_visual != null and dog2.model_visual.meshes["Item_beanie"].visible, "persisted look drawn after reload")
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(save_path))
	_assert(int(parsed["version"]) == 2, "save format version 2")
	for mgr in [m, m2]:
		mgr.persist_enabled = false
	m.queue_free()
	m2.queue_free()
	world.queue_free()
	world2.queue_free()
	DirAccess.remove_absolute(ProjectSettings.globalize_path(save_path))
	await process_frame


func _test_panel() -> void:
	var world := Node3D.new()
	root.add_child(world)
	var m := PetManager.new()
	root.add_child(m)
	m.setup(world, null)
	var panel: PetCustomizerPanel = PanelScript.new()
	root.add_child(panel)
	panel.bind(m)
	await process_frame
	var opened := [false]
	panel.panel_visibility_changed.connect(func(o: bool) -> void: opened[0] = o)
	var cat := m.find_pet("biscoito")
	panel.open_panel(cat)
	await process_frame
	_assert(panel.visible and opened[0], "panel opens")
	_assert(panel.pet == cat and panel._preview_model != null, "panel edits the chosen pet with a preview")
	_assert(panel._pet_list.get_child_count() == m.pets.size(), "pet list shows every pet")
	panel.set_slot_item("head", "party_hat")
	panel.set_slot_color("head", Color.html("00aaff"))
	panel.set_channel_color("coat", Color.html("2a2526"))
	panel.set_pattern("points")
	await process_frame
	_assert(cat.appearance.item_in("head") == "party_hat", "item applied to the world pet live")
	_assert((cat.appearance.items["head"]["color"] as Color).is_equal_approx(Color.html("00aaff")), "item colour applied")
	_assert(panel._preview_model.meshes["Item_party_hat"].visible, "preview shows the item")
	_assert(cat.model_visual.meshes["Item_party_hat"].visible, "world pet shows the item")
	_assert(panel._editor.get_child_count() > 10, "editor lists sections")
	panel.set_species("dog")
	await process_frame
	_assert(cat.species == "dog" and panel._preview_model.base_id == "dog", "species switch updates pet and preview")
	_assert(cat.appearance.item_in("head") == "party_hat", "fitting items kept across species")
	panel.undo_changes()
	await process_frame
	_assert(cat.species == "cat" and cat.appearance.item_in("head") == "" and cat.appearance.pattern == "tabby", "undo restores the look")
	panel._name_edit.text = "Mingau"
	panel._commit_name()
	_assert(cat.pet_name == "Mingau", "rename from the panel")
	panel._adopt("dog")
	await process_frame
	_assert(m.pets.size() == 3 and panel.pet == m.pets[2], "adopt from the panel selects the new pet")
	panel._remove_current()
	_assert(m.pets.size() == 3, "remove asks for confirmation first")
	panel._remove_current()
	await process_frame
	_assert(m.pets.size() == 2, "remove after confirmation")
	panel.randomize_current()
	_assert(Catalog.has_pattern(panel.pet.appearance.pattern), "random look applied")
	panel.close_panel()
	_assert(not panel.visible and not opened[0], "panel closes")
	_assert(FileAccess.file_exists("user://pets.json"), "closing saves")
	m.persist_enabled = false
	panel.queue_free()
	m.queue_free()
	world.queue_free()
	await process_frame


func _find(n: Node, cls: String) -> Node:
	if n.get_class() == cls:
		return n
	for c in n.get_children():
		var r := _find(c, cls)
		if r != null:
			return r
	return null
