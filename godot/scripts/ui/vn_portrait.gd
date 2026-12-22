extends Control

## Visual Novel portrait of the agent on screen.
##
## Order: the character's 2D portrait (res://assets/characters/<id>/<id>_portrait.png);
## else its 3D chibi model (CharacterVisualCatalog, the same resolver the world NPCs use)
## rendered in an own-world SubViewport with a transparent background, playing the clip
## of the REAL display state; else a large initial-letter badge.
## The SubViewport only renders while the portrait is active (panel open).

const Catalog := preload("res://scripts/characters/character_visual_catalog.gd")
const Noir := preload("res://scripts/ui/mansion_noir_theme.gd")
const ActivityState := preload("res://scripts/ui/vn_activity_state.gd")

## "2d" | "3d" | "badge"
var mode: String = "badge"
var character_key: String = ""
var display_state: String = "idle"
var current_clip: String = ""

var texture_rect: TextureRect
var badge_label: Label
var viewport_container: SubViewportContainer
var viewport: SubViewport
var _model_holder: Node3D
var _model: Node3D
var _anim: AnimationPlayer
var _camera: Camera3D
var _active: bool = false
var _time: float = 0.0
var _resolved_for: String = ""


func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = false
	_build()
	set_process(false)


func _build() -> void:
	if texture_rect != null:
		return
	texture_rect = TextureRect.new()
	texture_rect.name = "Portrait2D"
	texture_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	texture_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	texture_rect.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	texture_rect.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	texture_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	texture_rect.visible = false
	add_child(texture_rect)

	viewport_container = SubViewportContainer.new()
	viewport_container.name = "Portrait3D"
	viewport_container.stretch = true
	viewport_container.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	viewport_container.mouse_filter = Control.MOUSE_FILTER_IGNORE
	viewport_container.visible = false
	add_child(viewport_container)

	viewport = SubViewport.new()
	viewport.name = "PortraitViewport"
	viewport.own_world_3d = true
	viewport.transparent_bg = true
	viewport.msaa_3d = Viewport.MSAA_4X
	viewport.render_target_update_mode = SubViewport.UPDATE_DISABLED
	viewport.size = Vector2i(360, 540)
	viewport_container.add_child(viewport)

	var env := Environment.new()
	env.background_mode = Environment.BG_CLEAR_COLOR
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.78, 0.76, 0.82)
	env.ambient_light_energy = 0.55
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	var we := WorldEnvironment.new()
	we.environment = env
	viewport.add_child(we)

	var key := DirectionalLight3D.new()
	key.name = "KeyLight"
	key.light_color = Color(1.0, 0.95, 0.86)
	key.light_energy = 1.25
	key.rotation_degrees = Vector3(-28.0, 32.0, 0.0)
	viewport.add_child(key)
	var rim := DirectionalLight3D.new()
	rim.name = "RimLight"
	rim.light_color = Noir.COLOR_ACCENT_HOVER
	rim.light_energy = 0.55
	rim.rotation_degrees = Vector3(-12.0, 200.0, 0.0)
	viewport.add_child(rim)

	_camera = Camera3D.new()
	_camera.fov = 26.0
	_camera.current = true
	viewport.add_child(_camera)

	_model_holder = Node3D.new()
	_model_holder.name = "ModelHolder"
	viewport.add_child(_model_holder)

	badge_label = Label.new()
	badge_label.name = "PortraitBadge"
	badge_label.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	badge_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	badge_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	badge_label.add_theme_font_size_override("font_size", 96)
	badge_label.add_theme_color_override("font_color", Color(Noir.COLOR_ACCENT_PRIMARY, 0.85))
	badge_label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	badge_label.visible = false
	add_child(badge_label)


## character_id: backend character id (hermes, claude…); agent_kind: providerKind for the
## catalog fallback by agent kind; display_name for the badge letter.
## look_key: who is talking in LookStore, when it dresses apart from its character.
func set_character(character_id: String, agent_kind: String, display_name: String, look_key: String = "") -> void:
	_build()
	var key := "%s|%s|%s|%d" % [character_id, agent_kind, look_key, LookStore.revision]
	badge_label.text = display_name.strip_edges().left(1).to_upper() if display_name.strip_edges() != "" else "?"
	if key == _resolved_for:
		return
	_resolved_for = key
	_clear_model()
	var res: Dictionary = Catalog.resolve(character_id, agent_kind, false, look_key)
	# The drawn portrait shows the older model: it gives way to what the character wears.
	var dressed := (res.get("profile", {}) as Dictionary).has("look")
	var portrait_path := "res://assets/characters/%s/%s_portrait.png" % [character_id, character_id]
	if not dressed and character_id != "" and ResourceLoader.exists(portrait_path):
		var tex := load(portrait_path) as Texture2D
		if tex != null:
			texture_rect.texture = tex
			_set_mode("2d")
			character_key = character_id
			return
	if not res.is_empty() and _load_model(res):
		character_key = str(res.get("id", ""))
		_set_mode("3d")
		_play_state_clip(true)
		return
	character_key = ""
	_set_mode("badge")


func _set_mode(m: String) -> void:
	mode = m
	texture_rect.visible = m == "2d"
	viewport_container.visible = m == "3d"
	badge_label.visible = m == "badge"
	_apply_active()


func _clear_model() -> void:
	if _model != null:
		_model.queue_free()
	_model = null
	_anim = null
	current_clip = ""


func _load_model(res: Dictionary) -> bool:
	var prof: Dictionary = res.get("profile", {})
	var inst: Node3D = null
	if prof.get("look") is CharacterLook:
		inst = CharacterAssembler.build(prof["look"])["root"]
	else:
		var ps := Catalog.load_scene(str(prof.get("model", "")))
		if ps != null:
			inst = ps.instantiate() as Node3D
	if inst == null:
		return false
	_model = inst
	_model_holder.add_child(inst)
	# The flat colours of the modular characters burn out under the light the baked ones need.
	(viewport.get_node("KeyLight") as DirectionalLight3D).light_energy = 0.5 if prof.has("look") else 1.25
	# Three-quarter view toward the camera (models face +Z).
	_model_holder.rotation_degrees = Vector3(0.0, 18.0, 0.0)
	_anim = _find_anim(inst)
	if _anim != null:
		for lib_name in _anim.get_animation_library_list():
			var lib := _anim.get_animation_library(lib_name)
			for an in lib.get_animation_list():
				var clip := _bare(an)
				lib.get_animation(an).loop_mode = Animation.LOOP_LINEAR if Catalog.clip_loops(clip) else Animation.LOOP_NONE
		if not _anim.animation_finished.is_connected(_on_anim_finished):
			_anim.animation_finished.connect(_on_anim_finished)
	var h := float(prof.get("height_m", 1.25))
	# Full body, framed a little above the head so the name plate never covers the face.
	_camera.position = Vector3(0.0, h * 0.56, h * 3.05)
	_camera.look_at(Vector3(0.0, h * 0.52, 0.0), Vector3.UP)
	return true


static func _find_anim(n: Node) -> AnimationPlayer:
	if n is AnimationPlayer:
		return n
	for c in n.get_children():
		var r := _find_anim(c)
		if r != null:
			return r
	return null


static func _bare(anim_name: String) -> String:
	var bar := anim_name.rfind("|")
	return anim_name.substr(bar + 1) if bar >= 0 else anim_name


func _anim_name(clip: String) -> String:
	if _anim == null:
		return ""
	if _anim.has_animation(clip):
		return clip
	for an in _anim.get_animation_list():
		if _bare(an) == clip:
			return an
	return ""


## Real display state (VNActivityState.display_state) -> clip / 2D expression.
func set_display_state(state: String) -> void:
	if state == display_state and current_clip != "":
		return
	display_state = state
	_play_state_clip(false)


func _play_state_clip(force: bool) -> void:
	var clip := ActivityState.state_clip(display_state)
	if mode != "3d" or _anim == null:
		current_clip = clip
		return
	var an := _anim_name(clip)
	if an == "":
		an = _anim_name("idle")
		clip = "idle"
	if an == "":
		return
	if not force and current_clip == clip and _anim.is_playing():
		return
	current_clip = clip
	_anim.play(an, 0.25)


func _on_anim_finished(_anim_name_done: StringName) -> void:
	# One-shot clips (celebrate, failure, request_approval) settle into a calm loop.
	if mode != "3d" or _anim == null:
		return
	var hold := "think" if display_state == "waiting_approval" else "idle"
	var an := _anim_name(hold)
	if an != "":
		_anim.play(an, 0.3)


## Rendering on only while the conversation is open.
func set_active(on: bool) -> void:
	_active = on
	_apply_active()


func is_rendering() -> bool:
	return viewport != null and viewport.render_target_update_mode != SubViewport.UPDATE_DISABLED


func _apply_active() -> void:
	if viewport == null:
		return
	var render := _active and mode == "3d"
	viewport.render_target_update_mode = SubViewport.UPDATE_WHEN_VISIBLE if render else SubViewport.UPDATE_DISABLED
	if _anim != null:
		if render:
			_anim.play()
		else:
			_anim.pause()
	set_process(_active and mode != "badge")


func _process(delta: float) -> void:
	_time += delta
	# Subtle "breathing" + state accent on the 2D sprite; the 3D model animates itself.
	if mode == "2d" and texture_rect != null:
		var amp := 0.006
		var speed := 1.6
		match display_state:
			"responding":
				amp = 0.010
				speed = 4.2
			"thinking", "executing_task", "using_tool":
				speed = 1.1
		var s := 1.0 + sin(_time * speed) * amp
		texture_rect.pivot_offset = Vector2(texture_rect.size.x * 0.5, texture_rect.size.y)
		texture_rect.scale = Vector2(1.0, s)
	var tint := Color.WHITE
	match display_state:
		"error":
			tint = Color(1.0, 0.86, 0.86)
		"offline":
			tint = Color(0.62, 0.62, 0.66)
		"thinking", "waiting_approval":
			tint = Color(0.94, 0.93, 0.96)
	modulate = modulate.lerp(tint, clampf(delta * 4.0, 0.0, 1.0))
