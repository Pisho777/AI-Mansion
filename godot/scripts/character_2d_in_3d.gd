class_name Character2DIn3D
extends CharacterBody3D

## Definitive 2D-in-3D Pixel-Art Character Controller (v1.0).
## Loads 960x3936 (12x41, 80x96 px/frame) spritesheets validated against <id>.json metadata,
## supports 8 distinct directions (no horizontal mirroring), Loop / One-shot / Transition rules,
## idle_taunt after prolonged inactivity, foot anchor alignment, and ALPHA_CUT_DISCARD 3D occlusion.

const EXPECTED_FRAME_W := 80
const EXPECTED_FRAME_H := 96
const EXPECTED_COLS := 12
const EXPECTED_ROWS := 41

@export var character_id: String = "character"
@export var display_name: String = "Character"
@export var metadata_path: String = "res://assets/characters/master/master.json"
@export var sprite_pixel_size: float = 0.016
@export var idle_taunt_delay: float = 14.0
## Visual identity used to pick a 3D chibi model (defaults to character_id).
## Subclasses set it when the body id differs from the character it shows (session bots).
@export var visual_character_id: String = ""
## Agent kind (session providerKind) used as a secondary lookup for the 3D model.
@export var visual_agent_kind: String = ""
## Tint used when the catalog falls back to a generic model for an unknown character.
@export var visual_fallback_tint: Color = Color(0.86, 0.9, 1.0)

const CharacterVisualCatalogScript := preload("res://scripts/characters/character_visual_catalog.gd")
const ChibiModelVisualScript := preload("res://scripts/characters/chibi_model_visual.gd")
## Global switch: `--sprites` on the command line keeps the legacy sprite sheets.
static var force_sprites: bool = OS.get_cmdline_user_args().has("--sprites") or OS.get_cmdline_args().has("--sprites")

## "chibi3d" when a 3D model draws this character, "sprite" otherwise.
var visual_mode: String = "sprite"
var chibi_visual: ChibiModelVisual = null
var visual_is_fallback: bool = false

var anim_sprite: AnimatedSprite3D
var facing: String = "south" # 8-way: north, northeast, east, southeast, south, southwest, west, northwest
var behavioral_state: String = "idle"

var character_meta: Dictionary = {}
var animations_meta: Dictionary = {}
var current_anim_id: String = "idle_south"
var current_anim_type: String = "loop" # "loop" | "one_shot" | "transition"
var _return_anim_id: String = "idle_south"
var _transition_target_state: String = "idle"
var _is_locked_transition: bool = false
var _idle_elapsed: float = 0.0

func _ready() -> void:
	_setup_visuals()
	_setup_collision()

func _setup_collision() -> void:
	if has_node("CollisionShape3D"):
		return
	var col := CollisionShape3D.new()
	col.name = "CollisionShape3D"
	var shape := CapsuleShape3D.new()
	shape.radius = 0.26
	shape.height = 1.15
	col.shape = shape
	col.position = Vector3(0.0, 0.58, 0.0)
	add_child(col)

func _setup_visuals() -> void:
	# The sprite sheet is always built: it is the compatibility path (--sprites, missing
	# models) and keeps SpriteFrames/metadata available; when the 3D chibi model draws the
	# character the sprite stays hidden and is never played.
	if not has_node("AnimatedSprite3D"):
		anim_sprite = AnimatedSprite3D.new()
		anim_sprite.name = "AnimatedSprite3D"
		add_child(anim_sprite)
	else:
		anim_sprite = $AnimatedSprite3D

	anim_sprite.pixel_size = sprite_pixel_size
	anim_sprite.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	anim_sprite.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	anim_sprite.alpha_cut = SpriteBase3D.ALPHA_CUT_DISCARD
	anim_sprite.alpha_scissor_threshold = 0.5
	anim_sprite.shaded = true
	anim_sprite.flip_h = false
	anim_sprite.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON

	if not anim_sprite.animation_finished.is_connected(_on_animation_finished):
		anim_sprite.animation_finished.connect(_on_animation_finished)

	_load_from_metadata(metadata_path)

	if _try_setup_chibi():
		anim_sprite.visible = false
		anim_sprite.stop()
		_add_shadow_disc(0.24, 0.32)
		_add_readability_light()
		return

	# Dynamic 3D ground shadow disc (never baked into sprite)
	_add_shadow_disc(0.28, 0.45)
	anim_sprite.layers |= 1 << (CHARACTER_LAYER - 1)
	_add_readability_light()


## Soft contact shadow (VIS-UI-04): a flat quad with a radial falloff instead of the
## hard-edged dark cylinder, so the feet sit in the grass at noon and at night.
func _add_shadow_disc(radius: float, alpha: float) -> void:
	if has_node("ShadowDisc"):
		return
	var shadow := MeshInstance3D.new()
	shadow.name = "ShadowDisc"
	var quad := QuadMesh.new()
	quad.orientation = PlaneMesh.FACE_Y
	quad.size = Vector2(radius, radius) * 2.0 * CONTACT_SHADOW_SPREAD
	shadow.mesh = quad
	shadow.material_override = _contact_shadow_material(alpha)
	shadow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	shadow.position = Vector3(0.0, 0.02, 0.0)
	add_child(shadow)


const CONTACT_SHADOW_SPREAD := 1.7
static var _shadow_materials: Dictionary = {}

static func _contact_shadow_material(alpha: float) -> ShaderMaterial:
	var key := snappedf(alpha, 0.01)
	if _shadow_materials.has(key):
		return _shadow_materials[key] as ShaderMaterial
	var mat := ShaderMaterial.new()
	mat.shader = preload("res://shaders/contact_shadow.gdshader")
	# The quad is wider than the old disc, so the core is darker and the rim fades out.
	mat.set_shader_parameter("strength", clampf(alpha * 1.55, 0.0, 0.85))
	_shadow_materials[key] = mat
	return mat


# ------------------------------------------------------------------ night readability
## 0 (day) .. 1 (night), set by main from the world clock. Drives a small fill light
## that only touches characters (visual layer 2), so they do not vanish into the dark
## lawn at night (VIS-UI-04). Off on the Low preset.
static var night_readability: float = 0.0
static var readability_lights_enabled: bool = true
const CHARACTER_LAYER := 2
const READABILITY_ENERGY := 1.15
var _readability_light: OmniLight3D = null
var _readability_applied := -1.0


func _add_readability_light() -> void:
	if _readability_light != null:
		return
	_readability_light = OmniLight3D.new()
	_readability_light.name = "ReadabilityLight"
	# In front of the character on the camera side (the iso camera looks from +X+Y+Z).
	_readability_light.position = Vector3(0.75, 1.55, 0.75)
	_readability_light.omni_range = 2.6
	_readability_light.omni_attenuation = 0.8
	_readability_light.light_color = Color(0.86, 0.88, 1.0)
	_readability_light.light_specular = 0.15
	_readability_light.shadow_enabled = false
	_readability_light.light_cull_mask = 1 << (CHARACTER_LAYER - 1)
	_readability_light.visible = false
	add_child(_readability_light)


func _update_readability_light() -> void:
	if _readability_light == null:
		return
	var n := night_readability if readability_lights_enabled and is_level_visible else 0.0
	if absf(n - _readability_applied) < 0.01:
		return
	_readability_applied = n
	_readability_light.visible = n > 0.02
	_readability_light.light_energy = READABILITY_ENERGY * n


## 3D chibi representation (catalog godot/assets/characters3d/catalog.json).
## Returns false to keep the sprite sheet: catalog missing, model missing or --sprites.
func _try_setup_chibi() -> bool:
	if force_sprites:
		return false
	var vis := _make_chibi()
	if vis == null:
		return false
	add_child(vis)
	chibi_visual = vis
	visual_mode = "chibi3d"
	play_named_animation("idle_south", true)
	return true


func _resolve_visual() -> Dictionary:
	var key := visual_character_id if visual_character_id != "" else character_id
	return CharacterVisualCatalogScript.resolve(key, visual_agent_kind, true, look_key())


func _make_chibi() -> ChibiModelVisual:
	var res := _resolve_visual()
	if res.is_empty():
		return null
	var vis := ChibiModelVisualScript.new() as ChibiModelVisual
	var fallback := bool(res.get("fallback", false))
	if not vis.setup(str(res["id"]), res["profile"], self, visual_fallback_tint if fallback else Color.WHITE):
		vis.free()
		return null
	visual_is_fallback = fallback
	_dressed_as = look_key()
	vis.clip_finished.connect(func(_logical: String) -> void: _on_animation_finished())
	return vis


# ------------------------------------------------------------------ wardrobe
var _dressed_as: String = ""


## Key of this character's own look in LookStore. Subclasses that share a model override it.
func look_key() -> String:
	return character_id.strip_edges().to_lower()


## What the character wears now, as an editable copy.
func current_look() -> CharacterLook:
	var l = (_resolve_visual().get("profile", {}) as Dictionary).get("look")
	return CharacterLook.from_dict((l as CharacterLook).to_dict()) if l is CharacterLook else CharacterLook.preset("maid_classica")


func look_height() -> float:
	return float(chibi_visual.profile.get("height_m", 1.25)) if chibi_visual != null else 1.25


## Draws the character again after its look changed, in the middle of whatever it is doing:
## same clip and moment, direction, seat, level and x-ray.
func refresh_look() -> void:
	if chibi_visual == null:
		return
	var vis := _make_chibi()
	if vis == null:
		return
	var old := chibi_visual
	remove_child(old)
	add_child(vis)
	chibi_visual = vis
	vis.continue_from(old)
	old.queue_free()
	if _seat_weight > 0.0 and vis.seated_pose != null:
		var place := vis.seated_pose.fit(_seat)
		_seat_model_pos = (_seat["origin"] as Vector3) + (_seat["facing"] as Vector3) * place.x + Vector3.UP * place.y
		vis.set_seated_weight(_seat_blend())
	_place_visual()
	vis.set_level_visible(is_level_visible)
	if is_xray:
		vis.set_xray(true)


## The identity of a session bot can arrive after the bot: dress it when its key changes.
func refresh_look_if_renamed() -> void:
	if chibi_visual != null and _dressed_as != look_key():
		var own := LookStore.look_for(look_key()) != null or LookStore.look_for(_dressed_as) != null
		_dressed_as = look_key()
		if own:
			refresh_look()


## HUD nameplate data (WorldNameplates, VIS-UI-02). Only nodes in the
## "nameplate_actors" group get a plate; subclasses override this with their state.
func get_nameplate_info() -> Dictionary:
	return {
		"name": display_name,
		"kind": "agent",
		"accent": AgentStatusText.accent_for(visual_character_id if visual_character_id != "" else character_id),
		"height": visual_top_height() + 0.05,
	}


## Height of the top of the drawn character (metres above the feet): nameplates and
## floating labels sit just above it. Sprites keep the historical 1.62 m.
func visual_top_height() -> float:
	if chibi_visual != null:
		return float(chibi_visual.profile.get("height_m", 1.25)) + _seat_offset().y
	return 1.62


## True when the current representation can play this logical animation.
func has_visual_animation(anim_id: String) -> bool:
	if chibi_visual != null:
		return chibi_visual.has_clip(anim_id)
	return anim_sprite != null and anim_sprite.sprite_frames != null and anim_sprite.sprite_frames.has_animation(anim_id)

## Motor clips that keep their last pose until the body itself is done (LOCO-01).
const HELD_ANIMS: Array[String] = ["jumping", "landing", "climbing_out"]
const SLIDE_RATE := 9.0
const SLIDE_MAX := 1.3
var _visual_lift: float = 0.0
var _visual_slide: Vector3 = Vector3.ZERO

## Draws the character `lift` metres above its body, only while CharacterMotor eases a step.
func set_visual_lift(lift: float) -> void:
	if is_equal_approx(lift, _visual_lift):
		return
	_visual_lift = lift
	_place_visual()


## Puts the body on a seat (or beside it) while the drawn character moves there.
func settle_at(world_pos: Vector3) -> void:
	var from := global_position + _visual_slide
	global_position = world_pos
	var off := from - world_pos
	_visual_slide = off if off.length() <= SLIDE_MAX else Vector3.ZERO
	_place_visual()


# ------------------------------------------------------------------ sitting (SEAT-POSE-01)
const SEAT_BLEND_SEC := 0.35
## The body was carried away (portal, teleport) without standing up first.
const SEAT_LOST_DIST := 1.4
const ON_FEET_CLIPS: Array[String] = ["walk", "slow_walk", "run", "jump", "fall", "land", "swim", "swim_idle", "climb_out", "sleep"]
var is_seated_pose: bool = false
var _seat: Dictionary = {} # SeatFit.resolve() result while seated or standing up
var _seat_model_pos: Vector3 = Vector3.ZERO # world position of the model on that seat
var _seat_weight: float = 0.0


## Draws the character sitting on `seat` (null: a chair of ordinary size at `at_world`).
## The body stays where the caller put it; only the drawing fits the furniture.
func sit_on(seat: Node3D, at_world: Vector3, facing_world: Vector3) -> void:
	if chibi_visual == null or chibi_visual.seated_pose == null:
		return
	_seat = SeatFit.resolve(seat, at_world, facing_world)
	var place := chibi_visual.seated_pose.fit(_seat)
	var front: Vector3 = _seat["facing"]
	_seat_model_pos = (_seat["origin"] as Vector3) + front * place.x + Vector3.UP * place.y
	is_seated_pose = true
	chibi_visual.steer_dir = Vector3.ZERO
	chibi_visual.face_world_vector(front)


func stand_from_seat() -> void:
	is_seated_pose = false


func _seat_blend() -> float:
	return smoothstep(0.0, 1.0, _seat_weight)


func _seat_offset() -> Vector3:
	if _seat_weight <= 0.0:
		return Vector3.ZERO
	return (_seat_model_pos - global_position) * _seat_blend()


func _update_seat(delta: float) -> void:
	if not is_seated_pose and _seat_weight <= 0.0:
		return
	if is_seated_pose and global_position.distance_to(_seat["origin"]) > SEAT_LOST_DIST:
		is_seated_pose = false
		_seat_weight = 0.0
	_seat_weight = move_toward(_seat_weight, 1.0 if is_seated_pose else 0.0, delta / SEAT_BLEND_SEC)
	chibi_visual.set_seated_weight(_seat_blend())
	_place_visual()


func _update_visual_slide(delta: float) -> void:
	_update_seat(delta)
	if _visual_slide == Vector3.ZERO:
		return
	_visual_slide *= exp(-SLIDE_RATE * delta)
	if _visual_slide.length_squared() < 0.00002:
		_visual_slide = Vector3.ZERO
	_place_visual()


func _place_visual() -> void:
	var off := global_basis.inverse() * (_visual_slide * (1.0 - _seat_blend()) + _seat_offset()) + Vector3(0.0, _visual_lift, 0.0)
	if chibi_visual != null:
		chibi_visual.position = off
	if anim_sprite != null:
		anim_sprite.position = off
	var sd := get_node_or_null("ShadowDisc") as Node3D
	if sd != null:
		# Under a chair the shadow belongs on the floor, not at the height of the shoes.
		var on_floor := ((_seat["origin"] as Vector3).y - global_position.y) if _seat_weight > 0.0 else 0.0
		sd.position = Vector3(off.x, lerpf(off.y, on_floor, _seat_blend()) + 0.02, off.z)


## Level visibility (SmartWallSystem): hides only the visuals, never the body,
## so simulation, navigation and collisions keep running on hidden levels.
var is_level_visible: bool = true
var is_xray: bool = false

func set_level_visible(show: bool) -> void:
	if show == is_level_visible:
		return
	is_level_visible = show
	if chibi_visual != null:
		chibi_visual.set_level_visible(show)
	if anim_sprite != null:
		anim_sprite.visible = show and chibi_visual == null
	var sd := get_node_or_null("ShadowDisc") as Node3D
	if sd != null:
		sd.visible = show

## X-ray silhouette when architecture hides the character from the camera: the sprite
## is drawn on top with a cool tint instead of opening walls or roofs.
func set_xray(enabled: bool) -> void:
	if chibi_visual != null:
		if enabled != is_xray:
			is_xray = enabled
			chibi_visual.set_xray(enabled)
		return
	if enabled == is_xray or anim_sprite == null:
		return
	is_xray = enabled
	anim_sprite.no_depth_test = enabled
	anim_sprite.render_priority = 10 if enabled else 0
	anim_sprite.alpha_cut = SpriteBase3D.ALPHA_CUT_DISABLED if enabled else SpriteBase3D.ALPHA_CUT_DISCARD
	anim_sprite.modulate = Color(0.62, 0.78, 1.0, 0.72) if enabled else Color.WHITE

func _load_from_metadata(json_path: String) -> void:
	if not FileAccess.file_exists(json_path):
		push_error("Character metadata not found: %s" % json_path)
		return

	var f := FileAccess.open(json_path, FileAccess.READ)
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("Invalid character metadata JSON: %s" % json_path)
		return

	character_meta = parsed as Dictionary
	var fw := int(character_meta.get("frame_width", 0))
	var fh := int(character_meta.get("frame_height", 0))
	var cols := int(character_meta.get("columns", 0))
	var rows := int(character_meta.get("rows", 0))
	if fw != EXPECTED_FRAME_W or fh != EXPECTED_FRAME_H or cols != EXPECTED_COLS or rows != EXPECTED_ROWS:
		push_error("Invalid spritesheet spec in %s: expected 80x96 (12x41)" % json_path)
		return

	var sheet_file := str(character_meta.get("spritesheet", ""))
	var sheet_path := json_path.get_base_dir().path_join(sheet_file)
	var tex := load(sheet_path) as Texture2D
	if tex == null:
		push_error("Failed to load spritesheet: %s" % sheet_path)
		return

	if tex.get_width() != EXPECTED_FRAME_W * EXPECTED_COLS or tex.get_height() != EXPECTED_FRAME_H * EXPECTED_ROWS:
		push_error("Spritesheet %s must be 960x3936, got %dx%d" % [sheet_path, tex.get_width(), tex.get_height()])
		return

	var anchor: Dictionary = character_meta.get("anchor", {"x": 40, "y": 88})
	var anchor_y := float(anchor.get("y", 88))
	anim_sprite.offset = Vector2(0.0, float(fh) * 0.5 - (float(fh) - anchor_y))

	animations_meta = character_meta.get("animations", {})
	var sf := SpriteFrames.new()
	if sf.has_animation("default"):
		sf.remove_animation("default")

	for anim_id in animations_meta.keys():
		var spec: Dictionary = animations_meta[anim_id]
		var row := int(spec.get("row", 0))
		var frame_count := int(spec.get("frame_count", 1))
		var fps := float(spec.get("fps", 5.0))
		var is_loop := bool(spec.get("loop", true))
		var explicit_frames: Array = spec.get("frames", [])

		sf.add_animation(anim_id)
		sf.set_animation_speed(anim_id, fps)
		sf.set_animation_loop(anim_id, is_loop)

		if explicit_frames.size() > 0:
			for col_idx in explicit_frames:
				var atlas := AtlasTexture.new()
				atlas.atlas = tex
				atlas.region = Rect2(int(col_idx) * fw, row * fh, fw, fh)
				sf.add_frame(anim_id, atlas)
		else:
			for c in range(frame_count):
				var atlas := AtlasTexture.new()
				atlas.atlas = tex
				atlas.region = Rect2(c * fw, row * fh, fw, fh)
				sf.add_frame(anim_id, atlas)

	anim_sprite.sprite_frames = sf
	play_named_animation("idle_south")

func _process(delta: float) -> void:
	_update_readability_light()
	_update_visual_slide(delta)
	if current_anim_id.begins_with("idle_") and current_anim_id != "idle_taunt" and not _is_locked_transition:
		_idle_elapsed += delta
		if _idle_elapsed >= idle_taunt_delay and (animations_meta.has("idle_taunt") or (chibi_visual != null and chibi_visual.has_clip("idle_taunt"))):
			_idle_elapsed = 0.0
			play_named_animation("idle_taunt")
	else:
		_idle_elapsed = 0.0

func play_directional_animation(moving: bool) -> void:
	var candidate := "%s_%s" % ["walk" if moving else "idle", facing]
	if moving or current_anim_id != "idle_taunt":
		play_named_animation(candidate)

func play_named_animation(anim_id: String, force: bool = false) -> void:
	if chibi_visual != null:
		_play_chibi(anim_id, force)
		return
	if anim_sprite == null or anim_sprite.sprite_frames == null:
		return
	if _is_locked_transition and not force:
		return
	if not anim_sprite.sprite_frames.has_animation(anim_id):
		return
	if anim_sprite.animation == anim_id and anim_sprite.is_playing() and not force:
		return

	var spec: Dictionary = animations_meta.get(anim_id, {})
	var atype := str(spec.get("type", "loop"))
	if atype == "one_shot" and current_anim_type == "loop":
		_return_anim_id = current_anim_id
	elif atype == "transition":
		_is_locked_transition = true
		_transition_target_state = str(spec.get("target_state", "idle"))

	current_anim_id = anim_id
	current_anim_type = atype
	anim_sprite.flip_h = false # Never mirror horizontally per spec!
	anim_sprite.play(anim_id)

func _play_chibi(anim_id: String, force: bool) -> void:
	if _is_locked_transition and not force:
		return
	if not chibi_visual.has_clip(anim_id):
		return
	if not force and current_anim_id == anim_id:
		return
	var clip := CharacterVisualCatalogScript.clip_for(anim_id)
	var atype := "loop" if CharacterVisualCatalogScript.clip_loops(clip) else "one_shot"
	if clip == "stand_up":
		atype = "transition"
	if atype == "one_shot" and current_anim_type == "loop":
		_return_anim_id = current_anim_id
	elif atype == "transition":
		_is_locked_transition = true
		_transition_target_state = "idle"
	current_anim_id = anim_id
	current_anim_type = atype
	if is_seated_pose and ON_FEET_CLIPS.has(clip):
		stand_from_seat()
	chibi_visual.play(anim_id, force)


func play_state_animation(state_name: String) -> void:
	behavioral_state = state_name
	if state_name == "idle":
		play_named_animation("idle_%s" % facing)
	elif chibi_visual != null and chibi_visual.has_clip(state_name):
		play_named_animation(state_name)
	elif animations_meta.has(state_name):
		play_named_animation(state_name)
	else:
		play_named_animation("idle_south")

func _on_animation_finished() -> void:
	if current_anim_type == "transition":
		_is_locked_transition = false
		current_anim_type = "loop"
		play_state_animation(_transition_target_state)
	elif HELD_ANIMS.has(current_anim_id):
		return # the motor says when it ends; until then the last pose stays
	elif current_anim_type == "one_shot":
		current_anim_type = "loop"
		play_named_animation(_return_anim_id if _return_anim_id != "" else "idle_%s" % facing, true)


## Real-input reactions (3D only): the Master walked up to this character or pressed [F].
## They never replace an operational animation: a busy agent only turns its head/body.
func on_master_approached(master: Node3D) -> void:
	if chibi_visual == null or master == null:
		return
	chibi_visual.face_world_vector(master.global_position - global_position)
	if _is_locked_transition or not current_anim_id.begins_with("idle"):
		return
	play_named_animation("attention", true)


func greet_master(master: Node3D) -> void:
	if chibi_visual == null or master == null:
		return
	chibi_visual.face_world_vector(master.global_position - global_position)
	if _is_locked_transition or not current_anim_id.begins_with("idle"):
		return
	play_named_animation("greeting", true)
