extends Node

## Main controller for AI MANSION (Godot 4.7 — 3D Isometric Pixel Art).
## Manages the expanded multi-room MansionGroundFloor and GardenCourtyard,
## MasterPlayer, Hermes AIAgentNPC, Clara [Simulação] AmbientSimNPC,
## furniture anchors, day/night cycle, ambient/SFX audio, and crisp HUD labels.

const BackendClientScript := preload("res://scripts/backend_client.gd")
const ConversationPanelScript := preload("res://scripts/conversation_panel.gd")
const CommandCenterOverlayScript := preload("res://scripts/command_center_overlay.gd")
const EnvironmentContextScript := preload("res://scripts/builder/environment_context.gd")
const AudioSettingsScript := preload("res://scripts/settings/audio_settings.gd")
const GraphicsSettingsScript := preload("res://scripts/settings/graphics_settings.gd")
const GraphicsSettingsPanelScript := preload("res://scripts/settings/graphics_settings_panel.gd")
const InputSettingsScript := preload("res://scripts/settings/input_settings.gd")
const PauseMenuPanelScript := preload("res://scripts/settings/pause_menu_panel.gd")
const LocalizationScript := preload("res://scripts/i18n/localization_manager.gd")
const FloorSelectorHUDScript := preload("res://scripts/world/floor_selector_hud.gd")
const ElevatorHUDScript := preload("res://scripts/world/elevator_hud.gd")
const ElevatorSystemScript := preload("res://scripts/world/elevator_system.gd")
const FootstepControllerScript := preload("res://scripts/audio/footstep_controller.gd")
const PerformanceOverlayScript := preload("res://scripts/ui/performance_overlay.gd")
const OfficeDisplaysScript := preload("res://scripts/world/office_displays.gd")
const WorkstationDirectorScript := preload("res://scripts/workstations/workstation_director.gd")
const WorkstationPanelScript := preload("res://scripts/workstations/workstation_panel.gd")

const STATE_PATH := "user://godot_state.json"
const PetManagerScript := preload("res://scripts/pets/pet_manager.gd")
const PetCustomizerPanelScript := preload("res://scripts/ui/pet_customizer_panel.gd")
const WardrobePanelScript := preload("res://scripts/ui/wardrobe_panel.gd")
const ControlsHelpCardScript := preload("res://scripts/ui/controls_help_card.gd")
const HudMenuScript := preload("res://scripts/ui/hud_menu.gd")
const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")
## First-start flags for the small "F1 Ajuda" hint (CTRL-01).
const UI_HINTS_PATH := "user://ui_hints.json"
const HELP_HINT_SECONDS := 6.0

@onready var native_display: TextureRect = get_node_or_null("NativeViewportDisplay") as TextureRect
@onready var sub_vc: SubViewportContainer = $SubViewportContainer
@onready var sub_viewport: SubViewport = $SubViewportContainer/SubViewport
@onready var world_env: WorldEnvironment = $SubViewportContainer/SubViewport/World3D/WorldEnvironment
@onready var env_root: Node3D = $SubViewportContainer/SubViewport/World3D/EnvironmentRoot
@onready var cam_rig: IsometricCameraRig = $SubViewportContainer/SubViewport/World3D/IsometricCameraRig
@onready var master: MasterPlayer = $SubViewportContainer/SubViewport/World3D/MasterPlayer
@onready var hermes: AIAgentNPC = $SubViewportContainer/SubViewport/World3D/HermesAgent
@onready var clara_sim: AmbientSimNPC = $SubViewportContainer/SubViewport/World3D/ClaraSimAgent
var pet_manager: PetManager = null
var pet_panel: PetCustomizerPanel = null
var wardrobe_panel: WardrobePanel = null
## One world bot per active backend conversation (contrato-sessoes-workflows.md).
## Hermes keeps its fixed AIAgentNPC node and is adopted as the bot of its first session.
var bot_manager: BotNPCManager = null
var office_displays: OfficeDisplaysScript = null
var workstation_director: WorkstationDirector = null
var workstation_panel: WorkstationPanel = null
@onready var sun_light: DirectionalLight3D = $SubViewportContainer/SubViewport/World3D/DirectionalLight3D

@onready var world_labels_layer: Control = $HUD/WorldLabels
@onready var env_label: Label = $HUD/TopBar/EnvLabel
@onready var hermes_badge: Label = $HUD/TopBar/HermesBadge
@onready var cam_button: Button = $HUD/BottomBar/CameraModeBtn
@onready var time_button: Button = $HUD/BottomBar/TimeBtn
@onready var audio_button: Button = $HUD/BottomBar/AudioBtn
@onready var prompt_label: Label = $HUD/PromptLabel
@onready var inspector_panel: PanelContainer = $HUD/InspectorPanel
@onready var inspector_title: Label = $HUD/InspectorPanel/VBox/Title
@onready var inspector_body: Label = $HUD/InspectorPanel/VBox/Body
@onready var demo_btn: Button = $HUD/InspectorPanel/VBox/Buttons/DemoBtn

var active_env_id: String = "continuous_estate"
var _active_env_node: Node3D = null
var smart_walls: SmartWallSystem
var wall_button: Button
var _persist_timer: float = 0.0
var time_of_day_hours: float = 21.5
## Logical time of day (VIS-D); time_of_day_hours mirrors it for the visuals.
var world_clock := WorldClock.new()
var _interior_bias: float = 0.0
var _last_light_apply_ms: int = -100000
## PERF-001: the day/night grade (environment, ~40 lamps, night glow on every material)
## was re-applied every rendered frame (240x/s). The clock still ticks every frame; the
## grade follows at LIGHT_APPLY_INTERVAL_MS, far below what the eye can see at any clock
## speed (fast = 1 game hour per 15 s, i.e. 0.002 h per update), and at once on jumps.
const LIGHT_APPLY_INTERVAL_MS := 33
const LIGHT_APPLY_JUMP_HOURS := 0.05
var _last_light_apply_hours: float = -100.0
## Last state written to disk, so the 1.5 s autosave only touches the disk on change.
var _last_saved_state_json: String = ""
var day_night_cycle_enabled: bool = true
var audio_enabled: bool = true

## HUD nameplates for agents, the Master, lot signs and portal markers (VIS-UI-01/02).
var nameplates: WorldNameplates
var _prompt_keycap: Label
## Controls help card (F1 / H) and the first-start "F1 Ajuda" hint (CTRL-01).
var controls_help_card: ControlsHelpCardScript
var hud_menu: HudMenuScript
var ui_hints_path: String = UI_HINTS_PATH
var _help_hint_active: bool = false
var _help_hint_tween: Tween

var _ambient_bed: AmbientBed
var interior_dof: InteriorDof
var _sfx_player: AudioStreamPlayer
var backend_client: BackendClientScript
var conversation_panel: ConversationPanelScript
var command_center_overlay: CommandCenterOverlayScript
var chat_button: Button
var localization: LocalizationScript
var input_settings: InputSettingsScript
var audio_settings: AudioSettingsScript
var pause_menu: PauseMenuPanelScript
var graphics_settings: GraphicsSettingsScript
var graphics_panel: GraphicsSettingsPanelScript
var graphics_button: Button
var _persist_graphics_enabled: bool = true
var _persist_state_enabled: bool = true

var floor_manager: FloorManager
var builder_world: BuilderWorld
var builder_ui: BuilderUI
var builder_controller: BuilderController
var environment_context: Node
var lot_map: EstateLotMap
var lot_world: EstateLotWorld
var world_map: WorldMap
var crowd_lod: CrowdLod
var grass_field: GrassField
var garden_ambience: GardenAmbience
var interaction_ring: InteractionRing
var floor_selector_hud: FloorSelectorHUDScript
var elevator_hud: ElevatorHUDScript
var footstep_controller: FootstepControllerScript
## PERF-001: diagnostic overlay (FPS, frame time, render CPU/GPU) — off unless enabled.
var perf_overlay: PerformanceOverlayScript
## Monitor the frame cap was resolved for (moving the window to another screen re-applies it).
var _frame_limit_screen: int = -1
var _frame_limit_hz: float = -1.0

func _ready() -> void:
	cam_rig.target_node = master
	cam_rig.camera_mode_changed.connect(_on_camera_mode_changed)
	cam_rig.camera_rotated.connect(_on_camera_rotated)
	master.interact_requested.connect(_on_master_interact)
	master.nearby_prompt_changed.connect(_on_prompt_changed)
	master.footstep_triggered.connect(_on_master_footstep)
	hermes.agent_interacted.connect(_on_hermes_interacted)

	inspector_panel.visible = false
	prompt_label.visible = false
	prompt_label.text = ""
	get_tree().set_auto_accept_quit(false)
	smart_walls = SmartWallSystem.new()
	smart_walls.name = "SmartWallSystem"
	add_child(smart_walls)
	smart_walls.bind_camera(cam_rig)
	smart_walls.bind_focus_actor(master)
	smart_walls.register_actor(hermes)
	smart_walls.register_actor(clara_sim)
	smart_walls.active_level_changed.connect(func(_id: String, _s: int) -> void:
		_update_room_indicator()
		_sync_floor_selector_hud()
	)
	smart_walls.floor_mode_changed.connect(_on_floor_mode_changed)
	smart_walls.visibility_mode_changed.connect(func(_m: String) -> void:
		_refresh_hud()
		_update_smart_walls(true)
	)
	_setup_localization_and_inputs()
	_setup_audio()
	_setup_crisp_world_labels()
	_setup_graphics_system()
	_setup_backend_and_chat_ui()
	_setup_pause_and_central_ui()
	_setup_workstations()
	_setup_wall_button()
	_setup_builder_system()
	_setup_floor_selector_hud()
	_setup_elevator_hud()
	_setup_controls_help()
	_apply_fantasy_hud_style()
	_sync_master_input_state()

	_load_state()
	_setup_lot_map()
	load_environment(active_env_id, master.position, false)
	_setup_pets()
	_setup_wardrobe()
	if _persist_state_enabled and FileAccess.file_exists(BuilderPersistence.DEFAULT_SAVE_PATH):
		builder_controller.load_construction(BuilderPersistence.DEFAULT_SAVE_PATH)
	cam_rig.snap_to_target()
	_refresh_hud()
	_apply_day_night_lighting()
	_update_smart_walls(true)
	_sync_floor_selector_hud()

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--render-style="):
			graphics_settings.render_style = arg.trim_prefix("--render-style=")
			apply_graphics_settings(false, false)
		elif arg.begins_with("--quality="):
			graphics_settings.quality_preset = arg.trim_prefix("--quality=")
			apply_graphics_settings(false, false)
		elif arg.begins_with("--resolution="):
			graphics_settings.resolution_preset = arg.trim_prefix("--resolution=")
			apply_graphics_settings(true, false)

	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot"):
			_persist_state_enabled = false
			if pet_manager != null:
				pet_manager.persist_enabled = false
		if arg.begins_with("--screenshot="):
			_run_screenshot_tour(arg.trim_prefix("--screenshot="))
			break
		elif arg.begins_with("--screenshot-builder="):
			_run_builder_screenshot_tour(arg.trim_prefix("--screenshot-builder="))
			break
		elif arg.begins_with("--screenshot-surface="):
			_run_surface_screenshot_tour(arg.trim_prefix("--screenshot-surface="))
			break
		elif arg.begins_with("--screenshot-grass="):
			_run_grass_screenshot_tour(arg.trim_prefix("--screenshot-grass="))
			break
		elif arg.begins_with("--screenshot-graphics="):
			_run_graphics_screenshot_tour(arg.trim_prefix("--screenshot-graphics="))
			break
		elif arg.begins_with("--screenshot-ui="):
			_run_ui_screenshot_tour(arg.trim_prefix("--screenshot-ui="))
			break
		elif arg.begins_with("--screenshot-levels="):
			_run_levels_screenshot_tour(arg.trim_prefix("--screenshot-levels="))
			break
		elif arg.begins_with("--screenshot-vn="):
			_run_vn_screenshot_tour(arg.trim_prefix("--screenshot-vn="))
			break
		elif arg.begins_with("--screenshot-lots="):
			_run_lots_screenshot_tour(arg.trim_prefix("--screenshot-lots="))
			break
		elif arg.begins_with("--screenshot-vegetation="):
			_run_vegetation_screenshot_tour(arg.trim_prefix("--screenshot-vegetation="))
			break
		elif arg.begins_with("--screenshot-ambient="):
			_run_ambient_screenshot_tour(arg.trim_prefix("--screenshot-ambient="))
		elif arg.begins_with("--screenshot-atmosphere="):
			_run_atmosphere_screenshot_tour(arg.trim_prefix("--screenshot-atmosphere="))
			break

func _process(delta: float) -> void:
	_persist_timer += delta
	if _persist_timer >= 1.5:
		_persist_timer = 0.0
		_save_state()
		_check_frame_limit_monitor()

	var is_world_paused := (pause_menu != null and pause_menu.visible) or (command_center_overlay != null and command_center_overlay.visible)
	if day_night_cycle_enabled and not is_world_paused:
		# Code that sets time_of_day_hours directly (tours, tests) moves the clock too.
		if absf(time_of_day_hours - world_clock.hours) > 0.001:
			world_clock.set_hours(time_of_day_hours)
		time_of_day_hours = world_clock.tick(delta)
		if Time.get_ticks_msec() - _last_light_apply_ms >= LIGHT_APPLY_INTERVAL_MS \
				or absf(wrapf(time_of_day_hours - _last_light_apply_hours, -12.0, 12.0)) >= LIGHT_APPLY_JUMP_HOURS:
			_apply_day_night_lighting()

	# WorldWind 3: new gust/strong fronts are born upwind of what the camera looks at.
	if cam_rig != null:
		var cam_focus := cam_rig.global_position
		WorldWind.focus = Vector2(cam_focus.x, cam_focus.z)

	if world_map != null and not is_world_paused:
		world_map.watch(master, delta)
	_refresh_hermes_badge()
	_update_room_indicator()
	_update_smart_walls(false)
	if interior_dof != null:
		interior_dof.update(delta, builder_controller != null and builder_controller.is_active)
	if interaction_ring != null:
		var t := master.get_nearby_target() as Node3D
		var builder_on := builder_controller != null and builder_controller.is_active
		interaction_ring.set_target(null if (builder_on or not master.input_enabled) else t)

func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST:
		if pause_menu != null and not get_cmdline_tour_active():
			pause_menu.open_menu("quit")
			_sync_master_input_state()
		else:
			_perform_safe_quit()

func get_cmdline_tour_active() -> bool:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--screenshot"):
			return true
	return false

func _perform_safe_quit() -> void:
	_save_state()
	if pet_manager != null:
		pet_manager.save()
	if builder_controller != null and builder_controller.is_active:
		builder_controller.save_construction(BuilderPersistence.DEFAULT_SAVE_PATH)
	if backend_client != null:
		backend_client.disconnect_from_backend()
	get_tree().quit(0)

func _exit_tree() -> void:
	_save_state()

func _setup_localization_and_inputs() -> void:
	localization = LocalizationScript.new()
	localization.locale_changed.connect(func(_loc: String) -> void:
		_refresh_hud()
	)
	input_settings = InputSettingsScript.new()
	input_settings.load_from_disk()

func _setup_audio() -> void:
	audio_settings = AudioSettingsScript.new()
	audio_settings.load_from_disk()
	audio_settings.ensure_buses()
	audio_enabled = audio_settings.enabled

	_ambient_bed = AmbientBed.new()
	_ambient_bed.name = "AmbientBed"
	add_child(_ambient_bed)

	_sfx_player = AudioStreamPlayer.new()
	_sfx_player.bus = "SFX"
	_sfx_player.volume_db = -12.0
	add_child(_sfx_player)

	footstep_controller = FootstepControllerScript.new()
	footstep_controller.name = "FootstepController"
	footstep_controller.enabled = audio_enabled
	add_child(footstep_controller)
	audio_settings.apply()

func _play_sfx(path: String) -> void:
	if not audio_enabled or not ResourceLoader.exists(path):
		return
	var stream := load(path) as AudioStream
	if stream != null:
		_sfx_player.stream = stream
		_sfx_player.play()

func _switch_ambient_audio(_env_id: String) -> void:
	_ambient_bed.update(master.global_position, audio_enabled)

func _on_master_step() -> void:
	_on_master_footstep(master.global_position, false)

func _on_master_footstep(world_pos: Vector3, is_running: bool) -> void:
	if footstep_controller == null:
		return
	footstep_controller.enabled = audio_enabled
	var mask: GroundCoverMask = grass_field.mask if grass_field != null and is_instance_valid(grass_field) else null
	footstep_controller.play_step(world_pos, "master", is_running, mask)

func load_environment(env_id: String, spawn_pos: Vector3, save_after: bool = true) -> void:
	if _active_env_node != null:
		if _active_env_node.get_parent() == env_root:
			env_root.remove_child(_active_env_node)
		_active_env_node.queue_free()
		_active_env_node = null

	if smart_walls != null:
		smart_walls.clear()

	master.exit_furniture_anchor()
	active_env_id = "continuous_estate" if env_id == "" else env_id

	_active_env_node = MansionEnvironmentBuilder.build_continuous_estate(smart_walls)
	_attach_world_map()

	hermes.visible = true
	hermes.process_mode = Node.PROCESS_MODE_INHERIT
	# Hermes starts beside her command desk (Biblioteca & Gabinete, 1º andar).
	hermes.position = Vector3(-12.5, WorldLevels.storey_elevation(0), -6.5)
	clara_sim.visible = true
	clara_sim.process_mode = Node.PROCESS_MODE_INHERIT
	clara_sim.position = Vector3(-2.5, WorldLevels.storey_elevation(0), 2.0)

	env_root.add_child(_active_env_node)
	_attach_builder_world_to_estate()
	_attach_lot_world()
	_attach_grass_field()
	_attach_garden_ambience()
	_connect_world_interactables(_active_env_node)
	_connect_elevators(_active_env_node)
	if office_displays != null and office_displays.has_method("bind_world_displays"):
		office_displays.bind_world_displays()
	if environment_context != null:
		environment_context.bind_systems(
			_active_env_node,
			builder_world,
			floor_manager,
			backend_client,
			{
				"master": {"node": master, "kind": "master"},
				"hermes": {"node": hermes, "kind": "agent"},
				"clara_sim": {"node": clara_sim, "kind": "ambient"},
			},
			active_env_id
		)
	master.position = WorldLevels.repair_legacy_height(spawn_pos)
	master.velocity = Vector3.ZERO
	cam_rig.snap_to_target()
	_apply_day_night_lighting()
	_switch_ambient_audio(active_env_id)
	_update_room_indicator()
	_update_smart_walls(true)
	if save_after:
		_save_state()

## Mansion pets (I-ANT-004): local simulation persisted in user://pets.json.
func _setup_pets() -> void:
	pet_manager = PetManagerScript.new()
	pet_manager.name = "PetManager"
	add_child(pet_manager)
	pet_manager.setup(hermes.get_parent() as Node3D, master)
	for pet in pet_manager.pets:
		smart_walls.register_actor(pet)
	pet_manager.pets_changed.connect(func() -> void:
		for p in pet_manager.pets:
			if is_instance_valid(p):
				smart_walls.register_actor(p)
	)
	pet_panel = PetCustomizerPanelScript.new()
	$HUD.add_child(pet_panel)
	pet_panel.bind(pet_manager)
	pet_panel.panel_visibility_changed.connect(func(_is_open: bool) -> void:
		_sync_master_input_state()
	)


## Opens the pet look editor on the pet closest to the Master ([P]).
func open_pet_customizer() -> void:
	if pet_panel == null or pet_manager == null or pet_manager.pets.is_empty():
		return
	inspector_panel.visible = false
	if graphics_panel != null and graphics_panel.visible:
		graphics_panel.close_panel()
	if conversation_panel != null and conversation_panel.visible:
		conversation_panel.close_panel()
	pet_panel.open_panel(pet_manager.nearest_pet(master.global_position))

func _setup_wardrobe() -> void:
	wardrobe_panel = WardrobePanelScript.new()
	$HUD.add_child(wardrobe_panel)
	wardrobe_panel.panel_visibility_changed.connect(func(_is_open: bool) -> void: _sync_master_input_state())


## Opens the wardrobe ([L]) on the character in front of the Master, or on the Master.
func open_wardrobe() -> void:
	if wardrobe_panel == null:
		return
	inspector_panel.visible = false
	if graphics_panel != null and graphics_panel.visible:
		graphics_panel.close_panel()
	if conversation_panel != null and conversation_panel.visible:
		conversation_panel.close_panel()
	var people := wardrobe_people()
	var near := master.get_nearby_target()
	var is_person := people.any(func(p: Dictionary) -> bool: return p["node"] == near)
	wardrobe_panel.input_settings = input_settings
	wardrobe_panel.open_panel(people, near as Character2DIn3D if is_person else master)


## Everybody who can be dressed: the Master, the fixed NPCs, then the agents by name.
func wardrobe_people() -> Array[Dictionary]:
	var out: Array[Dictionary] = [{"node": master, "label": "Master"}]
	for npc: Character2DIn3D in [hermes, clara_sim]:
		if npc != null:
			out.append({"node": npc, "label": str(npc.get_nameplate_info()["name"])})
	var agents: Array[Dictionary] = []
	if bot_manager != null:
		for bot in bot_manager.bots.values():
			if is_instance_valid(bot):
				agents.append({"node": bot, "label": str(bot.get_nameplate_info()["name"])})
	agents.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return str(a["label"]).naturalnocasecmp_to(str(b["label"])) < 0)
	out.append_array(agents)
	return out

func _connect_world_interactables(node: Node) -> void:
	for child in node.get_children():
		if child is WorldInteractable:
			var wi := child as WorldInteractable
			if not wi.anchor_activated.is_connected(_on_anchor_activated):
				wi.anchor_activated.connect(_on_anchor_activated)
			if not wi.portal_triggered.is_connected(_on_portal_triggered):
				wi.portal_triggered.connect(_on_portal_triggered)
			if not wi.object_inspected.is_connected(_on_object_inspected):
				wi.object_inspected.connect(_on_object_inspected)
		_connect_world_interactables(child)

func _update_room_indicator() -> void:
	env_label.text = MansionEnvironmentBuilder.get_room_label_for_position(master.position)
	_switch_ambient_audio(active_env_id)

func _update_smart_walls(force: bool) -> void:
	if smart_walls == null:
		return
	var focus_pos: Vector3 = master.global_position if cam_rig.mode == IsometricCameraRig.Mode.FOLLOW else cam_rig.global_position
	var room_id := MansionEnvironmentBuilder.get_room_id_for_position(focus_pos)
	var floor_idx := MansionEnvironmentBuilder.get_floor_index_for_position(focus_pos)
	if cam_rig.mode == IsometricCameraRig.Mode.FREE:
		focus_pos = _free_camera_focus(focus_pos)
	smart_walls.update_visibility(focus_pos, room_id, floor_idx, cam_rig.ortho_size, force)

## Free camera (fix VIS-LVL-01): the pivot only moves in XZ and keeps whatever height
## it had when the mode was switched, so using its Y picked the basement as soon as
## a pivot left at garden height entered the house. The storey now comes from the
## Master (the floor the player is on); when the Master is outside and the pivot is
## over the house, the first floor is shown.
func _free_camera_focus(pivot: Vector3) -> Vector3:
	if not WorldLevels.is_inside_building(pivot):
		return Vector3(pivot.x, WorldLevels.GROUND_ELEVATION, pivot.z)
	var master_storey := WorldLevels.storey_for_position(master.global_position)
	if master_storey == WorldLevels.GROUND_STOREY:
		master_storey = 0
	return Vector3(pivot.x, WorldLevels.storey_elevation(master_storey) + 0.05, pivot.z)

func _apply_day_night_lighting() -> void:
	var h := time_of_day_hours
	_last_light_apply_hours = h
	var is_night := StylizedAtmosphere.is_night(h)
	var is_dusk := StylizedAtmosphere.is_dusk(h)
	# Continuous 0 (day) .. 1 (night): lamps, windows and interiors fade with it (VIS-D).
	var night := StylizedAtmosphere.night_factor(h)

	# Quality toggles first (GraphicsSettings owns on/off), then the painterly grade
	# tunes the active effects (VIS-AFK-01).
	if graphics_settings != null and world_env != null and world_env.environment != null:
		var fx_on := false
		if graphics_settings.quality_preset == GraphicsSettingsScript.QUALITY_HIGH or graphics_settings.quality_preset == GraphicsSettingsScript.QUALITY_ULTRA:
			fx_on = true
		elif graphics_settings.quality_preset == GraphicsSettingsScript.QUALITY_CUSTOM:
			fx_on = graphics_settings.visual_effects_enabled
		world_env.environment.ssao_enabled = fx_on
		world_env.environment.glow_enabled = fx_on
	# Indoors the sun is a little dimmer; eased over ~1.5 s instead of a step when
	# going in or out (a long gap, as in tours, snaps).
	var bias_target := 0.0 if active_env_id == "garden_courtyard" else 0.4
	var now_ms := Time.get_ticks_msec()
	var dt := float(now_ms - _last_light_apply_ms) / 1000.0
	_last_light_apply_ms = now_ms
	_interior_bias = bias_target if dt > 1.0 else move_toward(_interior_bias, bias_target, dt * 0.27)
	StylizedAtmosphere.apply(world_env.environment if world_env != null else null, sun_light, h, _interior_bias)

	for light in get_tree().get_nodes_in_group("dynamic_lights"):
		if light is OmniLight3D:
			var ol := light as OmniLight3D
			var base_e := float(ol.get_meta("base_energy", 1.5))
			var night_only := bool(ol.get_meta("night_lamp", false))
			if night_only:
				ol.light_energy = base_e * night
				ol.visible = night > 0.02
			else:
				ol.light_energy = base_e * lerpf(0.9, 1.25, night)
	MansionMaterials.apply_night_glow(night)
	Character2DIn3D.night_readability = night
	if garden_ambience != null and is_instance_valid(garden_ambience):
		garden_ambience.set_night(night)

	if time_button != null:
		var icon := "Noite" if is_night else ("Entardecer" if is_dusk else "Dia")
		if world_clock.mode == WorldClock.MODE_REALTIME:
			time_button.text = "%s %02d:%02d" % [icon, int(h), int(fmod(h, 1.0) * 60.0)]
			return
		time_button.text = "%s (%02dh)" % [icon, int(h)]

func _on_portal_triggered(target_env: String, spawn_pos: Vector3) -> void:
	_play_sfx("res://assets/audio/sfx/door.wav")
	load_environment(target_env, spawn_pos, true)

func _on_master_interact(target: Node) -> void:
	_play_sfx("res://assets/audio/sfx/click.wav")
	if target.has_method("interact"):
		target.call("interact", master)

func _on_anchor_activated(anchor_pos: Vector3, facing_dir: String, anim_name: String, _title: String) -> void:
	master.enter_furniture_anchor(anchor_pos, facing_dir, anim_name)

func _on_prompt_changed(text: String) -> void:
	var parts := split_prompt(text)
	prompt_label.text = str(parts["text"])
	if _prompt_keycap != null:
		_prompt_keycap.text = str(parts["key"])
		_prompt_keycap.visible = _prompt_keycap.text != ""
	_layout_prompt()
	_refresh_prompt_visibility()

## Pill hugs the current text (it never keeps the width of a longer earlier prompt) and
## leaves room on the left for the keycap when there is one.
func _layout_prompt() -> void:
	if prompt_label == null:
		return
	var with_key := _prompt_keycap != null and _prompt_keycap.visible
	# Left-aligned: centered text ignores the asymmetric left padding and slides under the keycap.
	prompt_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	prompt_label.add_theme_stylebox_override("normal", MansionUIStyle.prompt(48 if with_key else 16))
	var w := prompt_label.get_minimum_size().x
	prompt_label.offset_left = -w * 0.5
	prompt_label.offset_right = w * 0.5

## "[F] Falar com Hermes" -> {key: "F", text: "Falar com Hermes"} (VIS-UI-03): the key is
## drawn as a keycap. "[F] / WASD: Levantar" keeps its tail as text.
static func split_prompt(text: String) -> Dictionary:
	var t := text.strip_edges()
	if t.begins_with("["):
		var close := t.find("]")
		if close > 1 and close <= 8:
			var rest := t.substr(close + 1).strip_edges()
			if rest.begins_with("/"):
				rest = rest.trim_prefix("/").strip_edges()
				var colon := rest.find(":")
				if colon > 0:
					rest = "%s (ou %s)" % [rest.substr(colon + 1).strip_edges(), rest.substr(0, colon).strip_edges()]
			return {"key": t.substr(1, close - 1), "text": rest}
	return {"key": "", "text": t}

func _refresh_prompt_visibility() -> void:
	if prompt_label == null:
		return
	var builder_active := builder_controller != null and builder_controller.is_active
	var modal_open := (
		(graphics_panel != null and graphics_panel.visible)
		or (conversation_panel != null and conversation_panel.visible)
		or (pause_menu != null and pause_menu.visible)
		or (command_center_overlay != null and command_center_overlay.visible)
		or (pet_panel != null and pet_panel.visible)
		or (wardrobe_panel != null and wardrobe_panel.visible)
		or (workstation_panel != null and workstation_panel.visible)
	)
	prompt_label.visible = (prompt_label.text != "") and (not builder_active) and (not modal_open)

## --- Controls help (CTRL-01) ---------------------------------------------------

func _setup_controls_help() -> void:
	var hud := get_node_or_null("HUD") as CanvasLayer
	if hud == null:
		return
	controls_help_card = ControlsHelpCardScript.new()
	hud.add_child(controls_help_card)
	controls_help_card.set_anchors_and_offsets_preset(Control.PRESET_TOP_LEFT)
	controls_help_card.position = Vector2(18, 64)
	controls_help_card.setup(input_settings, localization)
	# "⋮" menu in the top-right corner (HUD-MENU-01): Construir, Central, Pets, Gráficos,
	# all shortcuts and Pausa in one popup, instead of a permanent button.
	hud_menu = HudMenuScript.new()
	hud.add_child(hud_menu)
	hud_menu.setup(input_settings, localization)
	hud_menu.action_chosen.connect(_on_hud_menu_action)
	if input_settings != null and not input_settings.bindings_updated.is_connected(_on_bindings_updated):
		input_settings.bindings_updated.connect(_on_bindings_updated)
	_start_help_hint()

func _on_bindings_updated(_bindings: Dictionary) -> void:
	_refresh_hud()
	if floor_selector_hud != null and floor_selector_hud.has_method("refresh_key_hints"):
		floor_selector_hud.refresh_key_hints()

func _on_hud_menu_action(action_id: String) -> void:
	match action_id:
		"toggle_builder":
			if builder_controller != null:
				builder_controller.toggle_builder()
		"master_central":
			if command_center_overlay != null:
				command_center_overlay.toggle_central()
		"open_pets":
			open_pet_customizer()
		"open_wardrobe":
			open_wardrobe()
		"graphics":
			_on_toggle_graphics_pressed()
		"controls_help":
			toggle_controls_help()
		"pause_menu":
			if pause_menu != null:
				pause_menu.open_menu("main")
	_sync_master_input_state()

## F1 (remappable "controls_help"); H too, while no action is bound to H.
func is_help_key(key: InputEventKey) -> bool:
	if key == null or key.ctrl_pressed or key.alt_pressed or key.meta_pressed:
		return false
	if _matches_action_key("controls_help", key, KEY_F1):
		return true
	var kc := key.keycode if key.keycode != KEY_NONE else key.physical_keycode
	return kc == KEY_H and (input_settings == null or input_settings.find_conflict("", KEY_H) == "")

func _matches_action_key(action_id: String, key: InputEventKey, fallback: int) -> bool:
	if input_settings != null:
		return input_settings.matches_key(action_id, key)
	return key.keycode == fallback

func toggle_controls_help() -> void:
	if controls_help_card == null:
		return
	controls_help_card.toggle()
	if controls_help_card.visible:
		_hide_help_hint(false)

func help_hint_text() -> String:
	var key_lbl := input_settings.get_key_label("controls_help") if input_settings != null else "F1"
	if localization != null:
		return localization.t("hud.hints_minimal", {"help": key_lbl})
	return "%s Ajuda" % key_lbl

## Tiny "F1 Ajuda" note at the first start only; it fades out after a few seconds.
func _start_help_hint() -> void:
	_help_hint_active = not _help_hint_seen()
	var hint_lbl := get_node_or_null("HUD/BottomBar/ControlsHint") as Label
	if hint_lbl == null:
		return
	hint_lbl.text = help_hint_text()
	hint_lbl.visible = _help_hint_active
	hint_lbl.modulate.a = 1.0
	if not _help_hint_active:
		return
	get_tree().create_timer(HELP_HINT_SECONDS).timeout.connect(func() -> void: _hide_help_hint(true))

func _hide_help_hint(fade: bool) -> void:
	if not _help_hint_active:
		return
	_help_hint_active = false
	_mark_help_hint_seen()
	var hint_lbl := get_node_or_null("HUD/BottomBar/ControlsHint") as Label
	if hint_lbl == null:
		return
	if not fade or not hint_lbl.is_inside_tree():
		hint_lbl.visible = false
		return
	if _help_hint_tween != null and _help_hint_tween.is_valid():
		_help_hint_tween.kill()
	_help_hint_tween = hint_lbl.create_tween()
	_help_hint_tween.tween_property(hint_lbl, "modulate:a", 0.0, 0.8)
	_help_hint_tween.tween_callback(func() -> void:
		hint_lbl.visible = false
		hint_lbl.modulate.a = 1.0
	)

func is_help_hint_showing() -> bool:
	return _help_hint_active

func _help_hint_seen() -> bool:
	if not FileAccess.file_exists(ui_hints_path):
		return false
	var f := FileAccess.open(ui_hints_path, FileAccess.READ)
	if f == null:
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	return parsed is Dictionary and bool((parsed as Dictionary).get("help_hint_seen", false))

func _mark_help_hint_seen() -> void:
	if not _persist_state_enabled:
		return
	var f := FileAccess.open(ui_hints_path, FileAccess.WRITE)
	if f != null:
		f.store_string(JSON.stringify({"help_hint_seen": true}))
		f.close()

func _on_object_inspected(title: String, detail: String) -> void:
	inspector_title.text = title
	inspector_body.text = detail
	demo_btn.visible = false
	inspector_panel.visible = true
	_sync_master_input_state()

func _on_hermes_interacted(agent: AIAgentNPC) -> void:
	inspector_panel.visible = false
	if conversation_panel != null:
		var bound_sid := bot_manager.session_for_fixed(agent.character_id) if bot_manager != null else ""
		if bound_sid != "":
			conversation_panel.open_for_session(bound_sid, agent.character_id)
		else:
			conversation_panel.open_for_character(agent.character_id)
		return
	inspector_title.text = "Agente IA: %s" % agent.display_name
	var demo_note := "\nModo: Demonstração visual (não é execução real)" if agent.is_demo_mode else ""
	inspector_body.text = "Estado operacional: %s\nFonte: %s\nEndpoint: %s%s" % [
		agent.operational_status,
		agent.status_source,
		agent.endpoint_url,
		demo_note,
	]
	demo_btn.visible = true
	demo_btn.text = "Encerrar Demo" if agent.is_demo_mode else "Demo Work [Visual]"
	inspector_panel.visible = true

func _on_camera_mode_changed(_mode_name: String) -> void:
	_refresh_hud()
	_save_state()

func _refresh_hud() -> void:
	cam_button.text = "Câmera: %s [Y]" % ("Vinculada" if cam_rig.get_mode_name() == "follow" else "Livre")
	audio_button.text = "Som: ON" if audio_enabled else "Som: OFF"
	if wall_button != null and smart_walls != null:
		wall_button.text = "%s [V]" % smart_walls.get_mode_label()
	var hint_lbl := get_node_or_null("HUD/BottomBar/ControlsHint") as Label
	if hint_lbl != null:
		hint_lbl.text = help_hint_text()
		hint_lbl.visible = _help_hint_active
	if controls_help_card != null:
		controls_help_card.refresh()
	var builder_active := builder_controller != null and builder_controller.is_active
	var top_bar := $HUD/TopBar as Control
	var bottom_bar := $HUD/BottomBar as Control
	if top_bar != null:
		top_bar.visible = not builder_active
	if bottom_bar != null:
		bottom_bar.visible = not builder_active
	_sync_floor_selector_hud()

func _setup_graphics_system() -> void:
	if native_display == null:
		native_display = TextureRect.new()
		native_display.name = "NativeViewportDisplay"
		native_display.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		native_display.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		native_display.stretch_mode = TextureRect.STRETCH_SCALE
		native_display.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
		native_display.mouse_filter = Control.MOUSE_FILTER_IGNORE
		add_child(native_display)
		move_child(native_display, 0)

	var cfg_path := GraphicsSettingsScript.DEFAULT_SETTINGS_PATH
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--graphics-config="):
			cfg_path = arg.trim_prefix("--graphics-config=")
		elif arg.begins_with("--screenshot"):
			_persist_graphics_enabled = false

	graphics_settings = GraphicsSettingsScript.new(cfg_path)
	graphics_settings.load_from_disk()

	graphics_panel = GraphicsSettingsPanelScript.new()
	$HUD.add_child(graphics_panel)
	graphics_panel.bind_settings(graphics_settings)
	graphics_panel.apply_requested.connect(func() -> void:
		apply_graphics_settings(true, _persist_graphics_enabled)
	)
	graphics_panel.reset_requested.connect(func() -> void:
		graphics_settings.reset_defaults()
		apply_graphics_settings(true, _persist_graphics_enabled)
		graphics_panel.sync_from_settings()
	)
	graphics_panel.panel_visibility_changed.connect(func(_is_open: bool) -> void:
		_sync_master_input_state()
	)
	graphics_panel.frame_settings_changed.connect(_on_frame_settings_changed)

	perf_overlay = PerformanceOverlayScript.new()
	perf_overlay.measured_viewport = sub_viewport
	$HUD.add_child(perf_overlay)

	var bottom_bar := $HUD/BottomBar
	if bottom_bar != null:
		graphics_button = Button.new()
		graphics_button.name = "GraphicsBtn"
		graphics_button.visible = false
		graphics_button.text = "Gráficos [G]"
		graphics_button.pressed.connect(_on_toggle_graphics_pressed)
		bottom_bar.add_child(graphics_button)
		var hint := bottom_bar.get_node_or_null("ControlsHint")
		if hint != null:
			bottom_bar.move_child(hint, bottom_bar.get_child_count() - 1)

	var root_win := get_tree().root
	if root_win != null and not root_win.size_changed.is_connected(_on_root_viewport_resized):
		root_win.size_changed.connect(_on_root_viewport_resized)

	apply_graphics_settings(true, false)

func apply_graphics_settings(apply_window_geometry: bool = true, persist: bool = true) -> void:
	if graphics_settings == null:
		return
	var root_win := get_tree().root
	graphics_settings.apply_all(
		root_win,
		sub_vc,
		sub_viewport,
		native_display,
		world_env,
		sun_light,
		apply_window_geometry
	)
	WorldWind.apply(WorldWind.strength_for(graphics_settings.wind_strength), WorldWind.speed_for(graphics_settings.wind_speed))
	world_clock.set_mode(graphics_settings.time_mode, graphics_settings.time_speed)
	time_of_day_hours = world_clock.hours
	_apply_day_night_lighting()
	if grass_field != null and is_instance_valid(grass_field):
		grass_field.set_quality(graphics_settings.quality_preset, graphics_settings.grass_density)
	# Water (ENV-WIND-WATER): lite shader on "low", refraction + caustics otherwise.
	WaterBody.set_quality(graphics_settings.quality_preset)
	if world_map != null:
		world_map.land.set_quality(graphics_settings.quality_preset)
	if garden_ambience != null and is_instance_valid(garden_ambience):
		garden_ambience.set_quality(graphics_settings.quality_preset)
	Character2DIn3D.readability_lights_enabled = graphics_settings.quality_preset != GraphicsSettingsScript.QUALITY_LOW
	if cam_rig != null:
		cam_rig.set_tilt_shift_strength(GraphicsSettingsScript.tilt_shift_for(graphics_settings.quality_preset, graphics_settings.visual_effects_enabled))
		if interior_dof == null and cam_rig.camera != null:
			interior_dof = InteriorDof.new()
			interior_dof.name = "InteriorDof"
			add_child(interior_dof)
			interior_dof.setup(cam_rig, master)
		if interior_dof != null:
			interior_dof.set_quality(
				GraphicsSettingsScript.interior_dof_for(graphics_settings.quality_preset, graphics_settings.visual_effects_enabled),
				GraphicsSettingsScript.interior_dof_samples_for(graphics_settings.quality_preset))
	_refresh_frame_limit_state()
	if persist:
		graphics_settings.save_to_disk()
	if graphics_panel != null:
		graphics_panel.update_runtime_summary(
			graphics_settings.get_runtime_summary(root_win, sub_viewport)
		)
	if pause_menu != null:
		pause_menu.update_graphics_summary(
			graphics_settings.get_runtime_summary(root_win, sub_viewport)
		)
		pause_menu.sync_all_from_settings()

## Frame-rate cap / performance overlay changed in a menu: applied immediately (no window
## re-layout, no restart) and saved.
func _on_frame_settings_changed() -> void:
	if graphics_settings == null:
		return
	graphics_settings.apply_frame_limit()
	_refresh_frame_limit_state()
	if _persist_graphics_enabled:
		graphics_settings.save_to_disk()
	if pause_menu != null:
		pause_menu.sync_frame_limit_controls()
	if graphics_panel != null:
		graphics_panel.sync_frame_limit_controls()

func _refresh_frame_limit_state() -> void:
	if graphics_settings == null:
		return
	_frame_limit_screen = DisplayServer.window_get_current_screen() if DisplayServer.get_name() != "headless" else -1
	_frame_limit_hz = graphics_settings.get_monitor_refresh_rate()
	if perf_overlay != null:
		perf_overlay.set_enabled(graphics_settings.perf_overlay_enabled)
		perf_overlay.frame_limit_text = "%s · Engine.max_fps=%d" % [graphics_settings.describe_frame_limit(), Engine.max_fps]

## The cap depends on the monitor's refresh rate when VSync is on; re-resolve it when the
## window lands on a screen with another frequency.
func _check_frame_limit_monitor() -> void:
	if graphics_settings == null or DisplayServer.get_name() == "headless":
		return
	var scr := DisplayServer.window_get_current_screen()
	if scr == _frame_limit_screen and is_equal_approx(DisplayServer.screen_get_refresh_rate(scr), _frame_limit_hz):
		return
	graphics_settings.apply_frame_limit()
	_refresh_frame_limit_state()
	if pause_menu != null:
		pause_menu.sync_frame_limit_controls()
	if graphics_panel != null:
		graphics_panel.sync_frame_limit_controls()

func _on_root_viewport_resized() -> void:
	if graphics_settings == null:
		return
	var root_win := get_tree().root
	graphics_settings.sync_native_viewport_size(root_win, sub_vc, sub_viewport)
	if graphics_panel != null:
		graphics_panel.update_runtime_summary(
			graphics_settings.get_runtime_summary(root_win, sub_viewport)
		)
	if pause_menu != null:
		pause_menu.update_graphics_summary(
			graphics_settings.get_runtime_summary(root_win, sub_viewport)
		)
		pause_menu.sync_all_from_settings()

func _on_toggle_graphics_pressed() -> void:
	if graphics_panel == null:
		return
	if graphics_panel.visible:
		graphics_panel.close_panel()
	else:
		inspector_panel.visible = false
		if conversation_panel != null and conversation_panel.visible:
			conversation_panel.close_panel()
		graphics_panel.open_panel()

func _sync_master_input_state() -> void:
	var chat_blocking := conversation_panel != null and conversation_panel.visible
	var builder_blocking := builder_controller != null and builder_controller.is_active
	var graphics_blocking := graphics_panel != null and graphics_panel.visible
	var pause_blocking := pause_menu != null and pause_menu.visible
	var central_blocking := (command_center_overlay != null and command_center_overlay.visible) or (pet_panel != null and pet_panel.visible) or (wardrobe_panel != null and wardrobe_panel.visible) or (workstation_panel != null and workstation_panel.visible)
	var inspector_blocking := inspector_panel != null and inspector_panel.visible
	var free_world := (
		not chat_blocking
		and not builder_blocking
		and not graphics_blocking
		and not pause_blocking
		and not central_blocking
	)
	master.input_enabled = free_world and (not inspector_blocking)
	if cam_rig != null:
		cam_rig.input_enabled = not chat_blocking and not graphics_blocking and not pause_blocking and not central_blocking
	if hermes != null:
		hermes.click_enabled = free_world and not inspector_blocking
	if builder_controller != null:
		builder_controller.modal_input_blocked = pause_blocking or central_blocking or chat_blocking or graphics_blocking
	_sync_world_agents_pause_and_chat()
	_sync_floor_selector_hud()
	_refresh_prompt_visibility()

func _setup_pause_and_central_ui() -> void:
	pause_menu = PauseMenuPanelScript.new()
	$HUD.add_child(pause_menu)
	pause_menu.bind_systems(localization, input_settings, graphics_settings, audio_settings)
	pause_menu.panel_visibility_changed.connect(func(is_open: bool) -> void:
		_sync_master_input_state()
		if clara_sim != null:
			var builder_active := builder_controller != null and builder_controller.is_active
			clara_sim.process_mode = Node.PROCESS_MODE_DISABLED if (is_open or builder_active) else Node.PROCESS_MODE_INHERIT
			if pet_manager != null:
				pet_manager.set_active(not (is_open or builder_active))
	)
	pause_menu.resume_requested.connect(func() -> void:
		_sync_master_input_state()
	)
	pause_menu.graphics_apply_requested.connect(func() -> void:
		apply_graphics_settings(true, _persist_graphics_enabled)
		if graphics_panel != null:
			graphics_panel.sync_from_settings()
	)
	pause_menu.graphics_frame_settings_changed.connect(_on_frame_settings_changed)
	pause_menu.graphics_reset_requested.connect(func() -> void:
		graphics_settings.reset_defaults()
		apply_graphics_settings(true, _persist_graphics_enabled)
		pause_menu.sync_all_from_settings()
		if graphics_panel != null:
			graphics_panel.sync_from_settings()
	)
	pause_menu.preferences_sync_requested.connect(_sync_preferences_to_backend)
	pause_menu.shutdown_check_requested.connect(func() -> void:
		if backend_client != null and backend_client.is_backend_connected:
			backend_client.fetch_shutdown_status()
		else:
			pause_menu.update_shutdown_status({"safeToQuit": true, "activeTurnsCount": 0, "runningTasksCount": 0, "pendingApprovalsCount": 0})
	)
	pause_menu.quit_confirmed.connect(_perform_safe_quit)

	command_center_overlay = CommandCenterOverlayScript.new()
	$HUD.add_child(command_center_overlay)
	command_center_overlay.bind_systems(backend_client, localization)
	command_center_overlay.overlay_visibility_changed.connect(func(_is_open: bool) -> void:
		_sync_master_input_state()
	)
	command_center_overlay.open_chat_requested.connect(func(cid: String) -> void:
		if conversation_panel != null:
			conversation_panel.open_for_character(cid)
	)

	if backend_client != null:
		# Supervisor (Electron) shutdown or update: save state and exit without prompting.
		backend_client.shutdown_requested.connect(func(_reason: String) -> void:
			_perform_safe_quit()
		)
		backend_client.shutdown_status_received.connect(func(st: Dictionary) -> void:
			if pause_menu != null:
				pause_menu.update_shutdown_status(st)
		)
		backend_client.preferences_loaded.connect(_on_backend_preferences_loaded)
		backend_client.approval_requested.connect(func(ap: Dictionary) -> void:
			_play_sfx("res://assets/audio/sfx/chime.wav")
			_show_approval_notice(ap)
		)
		backend_client.backend_connection_changed.connect(func(connected: bool, _reason: String) -> void:
			if connected:
				backend_client.fetch_preferences()
				backend_client.fetch_store_snapshot()
		)

## Discreet notice: only irreversible actions get here (the CEO decides the rest). It never takes
## the screen or the keyboard; the decision is made in the Central.
func _show_approval_notice(ap: Dictionary) -> void:
	var old := $HUD.get_node_or_null("ApprovalNotice")
	if old != null:
		old.name = "ApprovalNoticeOld"
		old.queue_free()
	var notice := Label.new()
	notice.name = "ApprovalNotice"
	notice.text = "⚠ Ação irreversível aguardando você: %s. Veja em Central > Alertas e Aprovações." % str(ap.get("resource", "ferramenta"))
	notice.mouse_filter = Control.MOUSE_FILTER_IGNORE
	notice.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	notice.add_theme_font_size_override("font_size", 15)
	notice.add_theme_color_override("font_color", Color(1.0, 0.86, 0.42))
	notice.add_theme_color_override("font_outline_color", Color(0.05, 0.04, 0.08))
	notice.add_theme_constant_override("outline_size", 6)
	$HUD.add_child(notice)
	notice.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	notice.offset_top = 64.0
	get_tree().create_timer(15.0).timeout.connect(func() -> void:
		if is_instance_valid(notice):
			notice.queue_free()
	)

func _sync_preferences_to_backend() -> void:
	if backend_client == null or not backend_client.is_backend_connected:
		return
	var controls_patch: Dictionary = {}
	for def in InputSettingsScript.ACTION_DEFINITIONS:
		var aid := str(def["id"])
		var kc := input_settings.get_keycode(aid)
		if kc <= 0:
			continue # unbound after a migration: nothing to mirror
		var label := OS.get_keycode_string(kc)
		controls_patch[aid] = {
			"action": aid,
			"category": "interface" if aid in ["pause_menu", "master_central", "open_pets", "open_wardrobe", "controls_help"] else ("builder" if aid in ["toggle_builder", "builder_rotate"] else ("camera" if aid in ["toggle_camera", "smart_walls", "camera_rotate_left", "camera_rotate_right"] else ("interaction" if aid == "interact" else "movement"))),
			"labelKey": str(def["label_key"]),
			"keyLabel": label,
			"physicalCode": "Key%s" % label if label.length() == 1 else label,
			"godotKeycode": kc,
		}
	backend_client.update_preferences({
		"language": localization.current_locale if localization != null else "pt-BR",
		"audio": {
			"enabled": audio_settings.enabled if audio_settings != null else true,
			"masterVolume": audio_settings.master_volume if audio_settings != null else 0.85,
			"ambientVolume": audio_settings.ambient_volume if audio_settings != null else 0.75,
			"sfxVolume": audio_settings.sfx_volume if audio_settings != null else 0.85,
		},
		"graphics": {
			"renderStyle": graphics_settings.render_style,
			"pixelScale": graphics_settings.pixel_scale,
			"displayMode": graphics_settings.display_mode,
			"resolutionPreset": graphics_settings.resolution_preset,
			"qualityPreset": graphics_settings.quality_preset,
			"msaaOverride": graphics_settings.msaa_override,
			"vsync": graphics_settings.vsync_enabled,
			"maxFps": graphics_settings.max_fps,
			"renderScale": graphics_settings.render_scale,
			"shadowQuality": graphics_settings.shadow_quality,
		},
		"worldTime": {
			"mode": graphics_settings.time_mode,
			"speed": graphics_settings.time_speed,
		},
		"controls": controls_patch,
	})

func _on_backend_preferences_loaded(prefs: Dictionary) -> void:
	if localization != null and prefs.has("language"):
		var lang := str(prefs["language"])
		if lang != localization.current_locale:
			localization.set_locale(lang, true)
	if audio_settings != null and prefs.get("audio") is Dictionary:
		var aud := prefs["audio"] as Dictionary
		audio_settings.enabled = bool(aud.get("enabled", audio_settings.enabled))
		audio_settings.master_volume = clampf(float(aud.get("masterVolume", audio_settings.master_volume)), 0.0, 1.0)
		audio_settings.ambient_volume = clampf(float(aud.get("ambientVolume", audio_settings.ambient_volume)), 0.0, 1.0)
		audio_settings.sfx_volume = clampf(float(aud.get("sfxVolume", audio_settings.sfx_volume)), 0.0, 1.0)
		audio_enabled = audio_settings.enabled
		if footstep_controller != null:
			footstep_controller.enabled = audio_enabled
		audio_settings.apply()
		audio_settings.save_to_disk()
	if graphics_settings != null and prefs.get("worldTime") is Dictionary:
		var wt := prefs["worldTime"] as Dictionary
		var next_mode := str(wt.get("mode", graphics_settings.time_mode))
		var next_speed := str(wt.get("speed", graphics_settings.time_speed))
		var wt_changed := false
		if WorldClock.MODES.has(next_mode) and next_mode != graphics_settings.time_mode:
			graphics_settings.time_mode = next_mode
			wt_changed = true
		if WorldClock.SPEED_PRESETS.has(next_speed) and next_speed != graphics_settings.time_speed:
			graphics_settings.time_speed = next_speed
			wt_changed = true
		if wt_changed:
			world_clock.set_mode(graphics_settings.time_mode, graphics_settings.time_speed)
			time_of_day_hours = world_clock.hours
			_apply_day_night_lighting()
			if _persist_graphics_enabled:
				graphics_settings.save_to_disk()
			if graphics_panel != null:
				graphics_panel.sync_from_settings()
	if prefs.get("worldSimulation") is Dictionary and bot_manager != null and bot_manager.has_method("apply_world_simulation_prefs"):
		bot_manager.call("apply_world_simulation_prefs", prefs["worldSimulation"] as Dictionary)
	if prefs.get("officeSpace") is Dictionary and environment_context != null:
		if environment_context.has_method("apply_office_space_config"):
			environment_context.call("apply_office_space_config", prefs["officeSpace"] as Dictionary)
		elif environment_context.has_method("apply_office_space_prefs"):
			environment_context.call("apply_office_space_prefs", prefs["officeSpace"] as Dictionary)
	if pause_menu != null:
		pause_menu.sync_all_from_settings()

func _setup_wall_button() -> void:
	var bottom_bar := $HUD/BottomBar
	if bottom_bar == null:
		return
	wall_button = Button.new()
	wall_button.name = "WallModeBtn"
	wall_button.visible = false
	wall_button.text = "Paredes Inteligentes [V]"
	wall_button.pressed.connect(func() -> void:
		if smart_walls != null:
			smart_walls.cycle_mode()
	)
	bottom_bar.add_child(wall_button)
	var hint := bottom_bar.get_node_or_null("ControlsHint")
	if hint != null:
		bottom_bar.move_child(hint, bottom_bar.get_child_count() - 1)

func _refresh_hermes_badge() -> void:
	var demo_tag := " [Demo]" if hermes.is_demo_mode else ""
	if hermes.is_demo_mode:
		hermes_badge.text = "Hermes: %s%s" % [AgentStatusText.label(hermes.operational_status), demo_tag]
		return
	if backend_client == null or not backend_client.is_backend_connected:
		hermes_badge.text = "Hermes: desconectado (backend offline)"
		return
	if not hermes.is_agent_connected:
		hermes_badge.text = "Hermes: desconectado"
		return
	if hermes.is_paused:
		hermes_badge.text = "Hermes: pausada pelo Master"
		return
	var tool_suffix := " (%s)" % hermes.active_tool if hermes.active_tool != "" else ""
	hermes_badge.text = "Hermes: %s%s" % [AgentStatusText.label(hermes.operational_status), tool_suffix]

func _setup_backend_and_chat_ui() -> void:
	backend_client = BackendClientScript.new()
	backend_client.name = "MansionBackendClient"
	add_child(backend_client)
	hermes.bind_backend_client(backend_client)

	conversation_panel = ConversationPanelScript.new()
	$HUD.add_child(conversation_panel)
	conversation_panel.bind_backend_client(backend_client)
	conversation_panel.panel_visibility_changed.connect(func(_is_open: bool) -> void:
		_sync_master_input_state()
	)
	conversation_panel.open_character_settings_requested.connect(func(cid: String) -> void:
		conversation_panel.close_panel()
		if command_center_overlay != null:
			command_center_overlay.open_overlay("ai_settings", cid)
	)
	conversation_panel.locate_agent_requested.connect(_on_locate_agent_requested)
	if backend_client != null and backend_client.has_signal("agent_locate_requested"):
		backend_client.agent_locate_requested.connect(_on_locate_agent_requested)
	_setup_session_bots()

	var bottom_bar := $HUD/BottomBar
	if bottom_bar != null:
		chat_button = Button.new()
		chat_button.name = "ChatHermesBtn"
		chat_button.visible = false
		chat_button.text = "Chat [C]"
		chat_button.pressed.connect(_on_open_chat_pressed)
		bottom_bar.add_child(chat_button)
		var hint := bottom_bar.get_node_or_null("ControlsHint")
		if hint != null:
			bottom_bar.move_child(hint, bottom_bar.get_child_count() - 1)

## Monitors, agent screens and the station panel (WS-SYS-01).
func _setup_workstations() -> void:
	workstation_director = WorkstationDirectorScript.new()
	add_child(workstation_director)
	workstation_director.bind(backend_client, master)
	workstation_panel = WorkstationPanelScript.new()
	$HUD.add_child(workstation_panel)
	workstation_director.bind_panel(workstation_panel)
	workstation_panel.panel_visibility_changed.connect(func(_is_open: bool) -> void:
		_sync_master_input_state()
	)

func _setup_session_bots() -> void:
	office_displays = OfficeDisplaysScript.new()
	office_displays.name = "OfficeDisplays"
	var world_root: Node = hermes.get_parent() if hermes != null and hermes.get_parent() != null else self
	world_root.add_child(office_displays)

	bot_manager = BotNPCManager.new()
	bot_manager.name = "BotNPCManager"
	add_child(bot_manager)
	bot_manager.setup(hermes.get_parent() as Node3D, _collect_workstations_for_bots)
	bot_manager.adopt_fixed_npc(hermes.character_id, hermes)
	bot_manager.bind_conversation_panel(conversation_panel)
	if bot_manager.has_method("bind_office_displays"):
		bot_manager.call("bind_office_displays", office_displays)
	bot_manager.bot_spawned.connect(func(bot: SessionBotNPC) -> void:
		if smart_walls != null:
			smart_walls.register_actor(bot)
	)
	bot_manager.bot_removed.connect(func(_sid: String, bot: SessionBotNPC) -> void:
		if smart_walls != null:
			smart_walls.unregister_actor(bot)
	)
	bot_manager.bot_interacted.connect(func(_sid: String, _cid: String) -> void:
		inspector_panel.visible = false
		_sync_master_input_state()
	)
	bot_manager.bind_backend_client(backend_client)
	if backend_client != null:
		if backend_client.has_signal("snapshot_received"):
			backend_client.snapshot_received.connect(func(snap: Dictionary) -> void:
				if office_displays != null and office_displays.has_method("apply_presence_payload"):
					office_displays.apply_presence_payload(snap)
			)
		if backend_client.has_signal("office_presence_updated"):
			backend_client.office_presence_updated.connect(func(payload: Dictionary) -> void:
				if office_displays != null and office_displays.has_method("apply_presence_payload"):
					office_displays.apply_presence_payload(payload)
			)
		if not backend_client.last_snapshot.is_empty():
			office_displays.apply_presence_payload(backend_client.last_snapshot)

## Workstations the environment exposes (estate anchors + builder desks).
func _collect_workstations_for_bots() -> Array:
	if environment_context == null or not environment_context.has_method("build_snapshot"):
		return []
	var snap: Dictionary = environment_context.call("build_snapshot")
	var list: Variant = snap.get("workstations", [])
	return list if list is Array else []

func _on_open_chat_pressed() -> void:
	if conversation_panel == null:
		return
	if conversation_panel.visible:
		conversation_panel.close_panel()
	else:
		inspector_panel.visible = false
		conversation_panel.open_for_character(hermes.character_id)

func _setup_builder_system() -> void:
	floor_manager = FloorManager.new()
	floor_manager.name = "FloorManager"
	add_child(floor_manager)

	builder_world = BuilderWorld.new()
	builder_world.name = "BuilderWorld"
	# Pools are Builder structures (ENV-POOL): the Builder seeds the mansion pool.
	MansionArchitecture.pools_from_builder = true

	builder_ui = BuilderUI.new()
	$HUD.add_child(builder_ui)

	builder_controller = BuilderController.new()
	builder_controller.name = "BuilderController"
	add_child(builder_controller)

	environment_context = EnvironmentContextScript.new()
	environment_context.name = "MansionEnvironmentContext"
	add_child(environment_context)
	hermes.bind_environment_context(environment_context)

	floor_manager.bind_systems(cam_rig, smart_walls, builder_world)
	if interior_dof != null:
		interior_dof.bind_builder_world(builder_world)
	builder_controller.setup(builder_world, floor_manager, builder_ui, cam_rig, sub_vc, sub_viewport)
	builder_controller.bind_input_settings(input_settings)
	builder_controller.builder_mode_changed.connect(_on_builder_mode_changed)
	builder_controller.store_installs_changed.connect(func(counts: Dictionary) -> void:
		if backend_client != null and backend_client.is_backend_connected:
			backend_client.sync_store_installed(counts)
	)
	if backend_client != null:
		backend_client.store_snapshot_received.connect(func(st: Dictionary) -> void:
			builder_controller.bind_store_snapshot(st)
		)

func _attach_builder_world_to_estate() -> void:
	if builder_world == null or _active_env_node == null:
		return
	var nav_reg := _active_env_node.get_node_or_null("NavigationRegion3D")
	var target_parent: Node = nav_reg if nav_reg != null else _active_env_node
	if builder_world.get_parent() != null:
		builder_world.get_parent().remove_child(builder_world)
	target_parent.add_child(builder_world)
	builder_world.seed_default_pools(MansionArchitecture.default_pools())

	if floor_manager != null:
		floor_manager.clear_registered_nodes()
		var uf := _active_env_node.get_node_or_null("NavigationRegion3D/Architecture/UpperFloorSlabs") as Node3D
		if uf != null:
			floor_manager.register_floor_node(uf, 1)

## Unlockable lots of the main map (GODOT-LOTS-A). The map state lives here so it
## survives environment reloads; EstateLotWorld is rebuilt with the estate.
func _setup_lot_map() -> void:
	lot_map = EstateLotMap.new()
	lot_map.setup_default()
	var res := lot_map.load_from(EstateLotMap.DEFAULT_SAVE_PATH)
	if not bool(res.get("ok", false)) and str(res.get("error", "")) != "missing":
		push_warning("[Lots] %s" % str(res.get("error", "")))

## The main map (WORLD-MAP-01): river, hills, wood and paths. Built once, kept on reloads.
func _attach_world_map() -> void:
	if world_map == null:
		world_map = WorldMap.new()
		env_root.add_child(world_map)
		crowd_lod = CrowdLod.new()
		crowd_lod.name = "CrowdLod"
		env_root.add_child(crowd_lod)
		world_map.build(MansionMaterials.new())
		if graphics_settings != null:
			world_map.land.set_quality(graphics_settings.quality_preset)
	if lot_map != null:
		lot_map.build_area = WorldMapLayout.yards()
		lot_map.reachable_check = world_map.is_reachable
	# The map lies askew in the world: the rectangle holds it, the check follows its sides.
	var area := Rect2(WorldMapLayout.from_picture(WorldMapLayout.PLAY.position), Vector2.ZERO)
	for c: Vector2 in [Vector2(1, 0), Vector2(0, 1), Vector2(1, 1)]:
		area = area.expand(WorldMapLayout.from_picture(WorldMapLayout.PLAY.position + WorldMapLayout.PLAY.size * c))
	cam_rig.bounds_min = area.position
	cam_rig.bounds_max = area.end
	cam_rig.clamp_point = WorldMapLayout.clamp_point
	cam_rig.ground_height = func(p: Vector3) -> float: return NAN if WorldLevels.is_inside_building(p, 2.5) else world_map.height(Vector2(p.x, p.z))

func _attach_lot_world() -> void:
	if lot_map == null or _active_env_node == null:
		return
	lot_world = EstateLotWorld.new()
	lot_world.yards = WorldMapLayout.yards()
	world_map.attach(_active_env_node.get_node_or_null("NavigationRegion3D") as NavigationRegion3D, lot_world)
	lot_world.lot_unlock_finished.connect(_on_lot_unlock_finished)
	_active_env_node.add_child(lot_world)
	# Before setup(): the ground is built there and must know the pools, or it runs through
	# them as a lid until the first Builder edit (POOL-SWIM-01).
	if builder_world != null:
		lot_world.set_obstacle_source(builder_world)
	lot_world.setup(lot_map, _active_env_node, _active_env_node.get_node_or_null("NavigationRegion3D") as NavigationRegion3D)

## 3D lawn (VIS-B): built from GroundCoverMask after the estate, lots and Builder
## are in the tree, and refreshed when surfaces, Builder objects or lots change.
func _attach_grass_field() -> void:
	if _active_env_node == null:
		return
	grass_field = GrassField.new()
	_active_env_node.add_child(grass_field)
	var layer: SurfaceLayer = builder_world.surface_layer if builder_world != null else null
	grass_field.setup(_active_env_node, layer)
	if graphics_settings != null:
		grass_field.set_quality(graphics_settings.quality_preset, graphics_settings.grass_density)
	if lot_world != null:
		lot_world.unlocked_area_changed.connect(func(_b: Rect2) -> void: grass_field.queue_rebuild())
	if layer != null and not layer.surfaces_changed.is_connected(_on_ground_changed):
		layer.surfaces_changed.connect(_on_ground_changed)
	if builder_world != null and not builder_world.geometry_changed.is_connected(_on_ground_changed):
		builder_world.geometry_changed.connect(_on_ground_changed)
	grass_field.queue_rebuild()

## Leaves, pollen and fireflies over the garden (VIS-E).
func _attach_garden_ambience() -> void:
	if _active_env_node == null:
		return
	garden_ambience = GardenAmbience.new()
	_active_env_node.add_child(garden_ambience)
	garden_ambience.setup(_active_env_node, OfficeHQPlan.CAMPUS_BOUNDS)
	if graphics_settings != null:
		garden_ambience.set_quality(graphics_settings.quality_preset)
	garden_ambience.set_night(StylizedAtmosphere.night_factor(time_of_day_hours))

func _on_ground_changed() -> void:
	if grass_field != null and is_instance_valid(grass_field):
		grass_field.queue_rebuild()

func _on_lot_unlock_finished(_lot_id: String, ok: bool, message: String) -> void:
	if ok:
		_play_sfx("res://assets/audio/sfx/click.wav")
	print("[Lots] ", message)

func _on_builder_mode_changed(active: bool) -> void:
	if hud_menu != null:
		hud_menu.set_builder_active(active)
	_sync_master_input_state()
	_refresh_hud()
	if floor_manager != null:
		if active:
			floor_manager.set_floor_view_mode(floor_manager.view_mode)
		else:
			floor_manager.release_view()
	if active:
		clara_sim.process_mode = Node.PROCESS_MODE_DISABLED
		if pet_manager != null:
			pet_manager.set_active(false)
	else:
		var pause_open := pause_menu != null and pause_menu.visible
		clara_sim.process_mode = Node.PROCESS_MODE_DISABLED if pause_open else Node.PROCESS_MODE_INHERIT
		if pet_manager != null:
			pet_manager.set_active(not pause_open)
		if environment_context != null:
			environment_context.schedule_rebake_only()
		elif _active_env_node != null:
			var nav_reg := _active_env_node.get_node_or_null("NavigationRegion3D")
			if nav_reg != null and nav_reg.is_inside_tree():
				nav_reg.call_deferred("bake_navigation_mesh", true)

func _unhandled_input(event: InputEvent) -> void:
	if pause_menu != null and pause_menu.is_capturing_key():
		return

	if event is InputEventKey:
		var key := event as InputEventKey
		if key.pressed and not key.echo:
			var is_esc := key.keycode == KEY_ESCAPE or (input_settings != null and input_settings.matches_key("pause_menu", key))
			if pause_menu != null and pause_menu.visible:
				if is_esc:
					pause_menu.handle_escape_key()
					get_viewport().set_input_as_handled()
				return

			var is_tab := key.keycode == KEY_TAB or (input_settings != null and input_settings.matches_key("master_central", key))
			if is_tab and (builder_controller == null or not builder_controller.is_active):
				if inspector_panel != null:
					inspector_panel.visible = false
				if graphics_panel != null and graphics_panel.visible:
					graphics_panel.close_panel()
				if conversation_panel != null and conversation_panel.visible:
					conversation_panel.close_panel()
				if pet_panel != null and pet_panel.visible:
					pet_panel.close_panel()
				if wardrobe_panel != null and wardrobe_panel.visible:
					wardrobe_panel.close_panel()
				if command_center_overlay != null:
					command_center_overlay.toggle_central()
				get_viewport().set_input_as_handled()
				return

	if command_center_overlay != null and command_center_overlay.visible:
		if event is InputEventKey:
			var key_c := event as InputEventKey
			if key_c.pressed and not key_c.echo and (key_c.keycode == KEY_ESCAPE or key_c.keycode == KEY_TAB):
				command_center_overlay.close_overlay(true)
				get_viewport().set_input_as_handled()
		return

	if builder_controller != null and builder_controller.handle_input_event(event):
		get_viewport().set_input_as_handled()
		return

	if event is InputEventKey:
		var key := event as InputEventKey
		if key.pressed and not key.echo:
			var is_esc := key.keycode == KEY_ESCAPE or (input_settings != null and input_settings.matches_key("pause_menu", key))
			if is_esc and controls_help_card != null and controls_help_card.visible:
				controls_help_card.close()
				get_viewport().set_input_as_handled()
			elif is_help_key(key):
				toggle_controls_help()
				get_viewport().set_input_as_handled()
			elif is_esc:
				if inspector_panel != null and inspector_panel.visible:
					inspector_panel.visible = false
				elif graphics_panel != null and graphics_panel.visible:
					graphics_panel.close_panel()
				elif conversation_panel != null and conversation_panel.visible:
					conversation_panel.close_panel()
				elif pause_menu != null:
					pause_menu.open_menu("main")
				_sync_master_input_state()
				get_viewport().set_input_as_handled()
			elif key.keycode == KEY_G and master.input_enabled:
				_on_toggle_graphics_pressed()
				get_viewport().set_input_as_handled()
			elif _matches_action_key("open_pets", key, KEY_P) and master.input_enabled and pet_panel != null:
				open_pet_customizer()
				get_viewport().set_input_as_handled()
			elif _matches_action_key("open_wardrobe", key, KEY_L) and master.input_enabled:
				open_wardrobe()
				get_viewport().set_input_as_handled()
			elif key.keycode == KEY_C and master.input_enabled and conversation_panel != null:
				_on_open_chat_pressed()
				get_viewport().set_input_as_handled()
			elif ((input_settings != null and input_settings.matches_key("smart_walls", key)) or key.keycode == KEY_V) and master.input_enabled and smart_walls != null:
				smart_walls.cycle_mode()
				get_viewport().set_input_as_handled()

func _on_camera_btn_pressed() -> void:
	cam_rig.toggle_mode()

func _on_switch_env_btn_pressed() -> void:
	_play_sfx("res://assets/audio/sfx/door.wav")
	master.exit_furniture_anchor()
	if not WorldLevels.is_inside_building(master.position):
		master.position = SPAWN_GRAND_HALL
	elif master.position.y < WorldLevels.storey_elevation(1) - 1.0:
		master.position = Vector3(0.0, WorldLevels.storey_elevation(1), -4.5)
	else:
		master.position = Vector3(0.0, 0.0, 18.6)
	master.velocity = Vector3.ZERO
	cam_rig.snap_to_target()
	_update_room_indicator()
	_update_smart_walls(true)
	_save_state()

## Moves the game clock forward to the next period (morning, afternoon, golden hour,
## night) with an eased 2.5 s transition. In real-time mode the clock follows the
## computer and the button only shows the time.
func _on_time_btn_pressed() -> void:
	if world_clock.mode == WorldClock.MODE_REALTIME:
		return
	world_clock.set_hours(time_of_day_hours)
	world_clock.travel_to(world_clock.next_period())
	if not day_night_cycle_enabled:
		world_clock.set_hours(world_clock.next_period())
		time_of_day_hours = world_clock.hours
		_apply_day_night_lighting()

func _on_audio_btn_pressed() -> void:
	audio_enabled = not audio_enabled
	if footstep_controller != null:
		footstep_controller.enabled = audio_enabled
	if audio_settings != null:
		audio_settings.enabled = audio_enabled
		audio_settings.apply()
		audio_settings.save_to_disk()
	_refresh_hud()
	_switch_ambient_audio(active_env_id)
	_save_state()

func _on_zoom_in_pressed() -> void:
	cam_rig.set_ortho_size(cam_rig.ortho_size - 0.8)
	_save_state()

func _on_zoom_out_pressed() -> void:
	cam_rig.set_ortho_size(cam_rig.ortho_size + 0.8)
	_save_state()

func _on_close_inspector_pressed() -> void:
	inspector_panel.visible = false
	_sync_master_input_state()

func _on_demo_btn_pressed() -> void:
	hermes.toggle_demo_work()
	_on_hermes_interacted(hermes)

# --- Crisp Native-Resolution World Labels ---

## Storybook HUD skin (VIS-AFK-04): parchment location banner, gilded buttons,
## controls ribbon, interaction prompt pill and a soft painted vignette.
func _apply_fantasy_hud_style() -> void:
	if interaction_ring == null:
		interaction_ring = InteractionRing.new()
		interaction_ring.name = "InteractionRing"
		master.get_parent().add_child(interaction_ring)
	var hud := $HUD as CanvasLayer
	if hud != null and hud.get_node_or_null("Vignette") == null:
		var vignette := MansionUIStyle.make_vignette()
		hud.add_child(vignette)
		hud.move_child(vignette, 0)
	if env_label != null:
		env_label.add_theme_stylebox_override("normal", MansionUIStyle.banner())
		env_label.add_theme_color_override("font_color", Color("#D8D2C5"))
		env_label.add_theme_constant_override("outline_size", 0)
		env_label.add_theme_font_size_override("font_size", 17)
	var hint_lbl := get_node_or_null("HUD/BottomBar/ControlsHint") as Label
	if hint_lbl != null:
		# Small, quiet "F1 Ajuda" note (CTRL-01): no permanent controls ribbon.
		hint_lbl.add_theme_stylebox_override("normal", MansionUIStyle.ribbon())
		hint_lbl.add_theme_color_override("font_color", MansionNoirTheme.COLOR_TEXT_SECONDARY)
		hint_lbl.add_theme_constant_override("outline_size", 0)
		hint_lbl.add_theme_font_size_override("font_size", 12)
	if prompt_label != null:
		prompt_label.add_theme_stylebox_override("normal", MansionUIStyle.prompt(48 if (_prompt_keycap != null and _prompt_keycap.visible) else 16))
		prompt_label.add_theme_color_override("font_color", Color(1.0, 0.94, 0.80))
		prompt_label.add_theme_constant_override("outline_size", 0)
		prompt_label.add_theme_font_size_override("font_size", 17)
		# Hug the text: the pill grows from the center for longer prompts.
		_layout_prompt.call_deferred()
		if _prompt_keycap == null:
			_prompt_keycap = Label.new()
			_prompt_keycap.name = "Keycap"
			_prompt_keycap.mouse_filter = Control.MOUSE_FILTER_IGNORE
			_prompt_keycap.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			_prompt_keycap.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			# Champagne keycap (Mansion Noir #C5AA72) with ink text: the key stands out.
			var cap_style := MansionUIStyle.keycap()
			cap_style.bg_color = MansionUIStyle.GOLD
			_prompt_keycap.add_theme_stylebox_override("normal", cap_style)
			_prompt_keycap.add_theme_color_override("font_color", MansionUIStyle.INK)
			_prompt_keycap.add_theme_font_size_override("font_size", 14)
			_prompt_keycap.custom_minimum_size = Vector2(26, 24)
			_prompt_keycap.set_anchors_preset(Control.PRESET_CENTER_LEFT)
			_prompt_keycap.position = Vector2(12, 0)
			_prompt_keycap.visible = false
			prompt_label.add_child(_prompt_keycap)
			prompt_label.resized.connect(func() -> void:
				if _prompt_keycap != null:
					_prompt_keycap.position = Vector2(12.0, (prompt_label.size.y - _prompt_keycap.size.y) * 0.5)
			)
	for b in [cam_button, time_button, audio_button, wall_button, chat_button, graphics_button]:
		if b != null:
			MansionUIStyle.apply_gold_button(b as Button)

func _setup_crisp_world_labels() -> void:
	nameplates = WorldNameplates.new()
	world_labels_layer.add_child(nameplates)
	nameplates.setup(cam_rig, sub_viewport, world_display_rect, _actor_seen)
	call_deferred("_register_nameplate_keepouts")

func _register_nameplate_keepouts() -> void:
	if nameplates == null:
		return
	var candidates: Array = [env_label, floor_selector_hud]
	if builder_ui != null:
		candidates.append(builder_ui.get("_toggle_btn"))
	for c in candidates:
		if c is Control and not nameplates.hud_keepouts.has(c):
			nameplates.hud_keepouts.append(c)

## Rectangle (HUD canvas) where the 3D world image is drawn: the full-resolution
## TextureRect in the native style, the stretched container in the pixelated one.
func world_display_rect() -> Rect2:
	if native_display != null and native_display.visible:
		return native_display.get_global_rect()
	var xf := sub_vc.get_global_transform_with_canvas()
	return Rect2(xf.origin, sub_vc.size * xf.get_scale())

func _project_to_hud(world_pos: Vector3) -> Vector2:
	if nameplates == null:
		return Vector2(-9999, -9999)
	var p: Variant = nameplates.project(world_pos)
	return p as Vector2 if p != null else Vector2(-9999, -9999)

## Name tags only for agents the camera can see: an agent inside the house no longer
## shows its tag floating over the roof when viewed from the garden (VIS-AFK-03).
func _actor_seen(actor: Node3D) -> bool:
	return smart_walls == null or smart_walls.is_actor_seen(actor)

## Places the nameplates now (they also update themselves every frame, after every
## other _process, so the camera of the frame being drawn is used).
func _update_crisp_world_labels() -> void:
	if nameplates != null:
		nameplates.refresh()

# --- Persistence ---

func _save_state() -> void:
	if not _persist_state_enabled:
		return
	var data := {
		"env_id": active_env_id,
		"master_x": master.position.x,
		"master_y": master.position.y,
		"master_z": master.position.z,
		"camera_mode": cam_rig.get_mode_name(),
		"cam_yaw_step": cam_rig.get_yaw_step(),
		"ortho_size": cam_rig.ortho_size,
		"audio_enabled": audio_enabled,
		"time_hours": world_clock._saved_game_hours if world_clock.mode == WorldClock.MODE_REALTIME else world_clock.hours,
		"world_plan": WORLD_PLAN_ID,
	}
	var json := JSON.stringify(data)
	# The autosave runs every 1.5 s; an unchanged state is not rewritten (disk I/O on
	# the main thread showed up as a periodic ~0.4 ms bump in the frame time).
	if json == _last_saved_state_json and FileAccess.file_exists(STATE_PATH):
		return
	var f := FileAccess.open(STATE_PATH, FileAccess.WRITE)
	if f != null:
		f.store_string(json)
		f.close()
		_last_saved_state_json = json

## Spawn of a new game: the Salão Principal, between the twin flights (VIS-C plan).
const SPAWN_GRAND_HALL := Vector3(0.0, 0.5, 1.8)
## Layout id written with the save. A position saved with another layout (the old
## 28 x 18 m house) could now be inside a wall, so it is not restored.
const WORLD_PLAN_ID := "mundo-v1"
## Before the river map: the mansion and its garden are where they were, nothing else is.
const OLD_PLAN_ID := "mansion-v2"

func _load_state() -> void:
	if not _persist_state_enabled or not FileAccess.file_exists(STATE_PATH):
		master.position = SPAWN_GRAND_HALL
		return
	var f := FileAccess.open(STATE_PATH, FileAccess.READ)
	if f == null:
		return
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return
	var d := parsed as Dictionary
	var loaded_env := str(d.get("env_id", "ground_floor"))
	if loaded_env == "study_room":
		loaded_env = "ground_floor"
	active_env_id = loaded_env
	var plan := str(d.get("world_plan", ""))
	var saved_at := Vector2(float(d.get("master_x", 0.0)), float(d.get("master_z", 0.0)))
	if plan == WORLD_PLAN_ID or (plan == OLD_PLAN_ID and MansionPlan.ESTATE_BOUNDS.grow(-1.0).has_point(saved_at)):
		master.position = Vector3(
			float(d.get("master_x", SPAWN_GRAND_HALL.x)),
			float(d.get("master_y", SPAWN_GRAND_HALL.y)),
			float(d.get("master_z", SPAWN_GRAND_HALL.z))
		)
	else:
		master.position = SPAWN_GRAND_HALL
	cam_rig.set_mode_by_name(str(d.get("camera_mode", "follow")), false)
	cam_rig.set_yaw_step(int(d.get("cam_yaw_step", 0)), true)
	cam_rig.set_ortho_size(float(d.get("ortho_size", 8.5)))
	audio_enabled = bool(d.get("audio_enabled", true))
	if footstep_controller != null:
		footstep_controller.enabled = audio_enabled
	# The game clock resumes where it was left (real-time mode ignores it).
	if d.has("time_hours"):
		var saved_h := float(d.get("time_hours", 14.0))
		world_clock._saved_game_hours = fposmod(saved_h, 24.0)
		if world_clock.mode == WorldClock.MODE_GAME:
			world_clock.set_hours(saved_h)
			time_of_day_hours = world_clock.hours

# --- Automated Screenshot Tour ---

func _run_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 21.5
	load_environment("continuous_estate", SPAWN_GRAND_HALL, false)
	_apply_day_night_lighting()

	# 1. Estate overview (distant zoom showing 2-floor mansion + integrated garden)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(2.0, 1.4, 5.0), 34.0)
	smart_walls.set_mode_by_name("full")
	_update_smart_walls(true)
	await get_tree().create_timer(1.0).timeout
	_capture_png(out_dir.path_join("recon-01-estate-overview.png"))

	# 2. Intermediate architectural zoom (Grand Hall, Imperial Staircase & Wings)
	smart_walls.set_mode_by_name("smart")
	cam_rig.focus_world_point(Vector3(0.0, 1.2, 0.5), 15.0)
	_update_smart_walls(true)
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("recon-02-architectural-mid.png"))

	# 3. Close room inspection with smart walls cutting away front occluders
	cam_rig.set_mode_by_name("follow", false)
	master.position = Vector3(-15.0, 0.5, -1.0)
	cam_rig.set_ortho_size(6.2)
	cam_rig.snap_to_target()
	_update_smart_walls(true)
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("recon-03-room-smart-walls.png"))

	# 4. Upper floor & Imperial Staircase connection (Tech Study + Hermes + Gallery)
	master.position = Vector3(0.0, WorldLevels.storey_elevation(1), -4.5)
	cam_rig.set_ortho_size(10.5)
	cam_rig.snap_to_target()
	_update_smart_walls(true)
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("recon-04-staircase-and-upper.png"))

	# 5. Integrated Moonlit Garden Courtyard (Fountain, Gazebo, Mansion Facade)
	master.position = Vector3(1.5, 0.0, 19.0)
	cam_rig.set_ortho_size(11.5)
	cam_rig.snap_to_target()
	_update_smart_walls(true)
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("recon-05-garden-courtyard.png"))

	# 6. Mansion pets (I-ANT-004) walking on the navigation mesh
	if pet_manager != null and not pet_manager.pets.is_empty():
		var pet := pet_manager.pets[0]
		master.position = pet.global_position + Vector3(1.6, 0.0, 1.2)
		cam_rig.set_ortho_size(5.5)
		cam_rig.snap_to_target()
		_update_smart_walls(true)
		await get_tree().create_timer(1.2).timeout
		_capture_png(out_dir.path_join("recon-06-pets.png"))

	get_tree().quit(0)

func _run_builder_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(0.0, 0.0, 8.0), false)
	_apply_day_night_lighting()
	builder_world.clear_all()
	builder_controller.set_builder_active(true)
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(0.0, 0.0, 10.0), 10.5)
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("builder-01-mode-and-catalog.png"))

	# Build modular walls with door & window, snapped table + decor, and stair
	var w1 := builder_controller.command_stack.execute_command(
		BuilderCommandStack.AddWallCommand.new(0, Vector3(-4.0, 0.0, 8.0), Vector3(2.0, 0.0, 8.0)), builder_world
	)
	var walls0 := builder_world.get_all_walls(0)
	if not walls0.is_empty():
		var wid := str(walls0[0]["id"])
		builder_controller.command_stack.execute_command(
			BuilderCommandStack.AddOpeningCommand.new(wid, {"kind": "door", "asset_id": "door_frame_classic", "offset": 2.0, "width": 1.2, "height": 2.2, "sill_y": 0.0}),
			builder_world
		)
		builder_controller.command_stack.execute_command(
			BuilderCommandStack.AddOpeningCommand.new(wid, {"kind": "window", "asset_id": "window_frame_classic", "offset": 4.4, "width": 1.3, "height": 1.3, "sill_y": 1.0}),
			builder_world
		)

	# Place table & snapped tabletop globe + lateral bookshelves
	var tbl_cmd := BuilderCommandStack.PlaceObjectCommand.new({"asset_id": "table_round", "floor": 0, "position": [-2.0, 0.0, 11.0], "rotation_deg": 0.0})
	builder_controller.command_stack.execute_command(tbl_cmd, builder_world)
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceObjectCommand.new({"asset_id": "globe_stand", "floor": 0, "position": [-2.0, 0.78, 11.0], "rotation_deg": 0.0, "parent_instance_id": tbl_cmd.object_id}),
		builder_world
	)
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceObjectCommand.new({"asset_id": "bookshelf_tall", "floor": 0, "position": [0.5, 0.0, 9.0], "rotation_deg": 0.0}),
		builder_world
	)
	builder_controller.select_asset("globe_stand")
	builder_controller._update_preview_at(Vector3(-2.0, 0.0, 11.0))
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("builder-02-walls-doors-snap.png"))

	# Build 2-floor stair (Y=0.0 -> Y=4.5) and switch to 2nd Floor view
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.AddStairCommand.new({"from_floor": 0, "to_floor": 1, "start": [3.5, 0.0, 13.0], "direction": [0.0, 0.0, -1.0], "length": 6.0, "width": 1.8}),
		builder_world
	)
	floor_manager.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_1_ONLY)
	builder_ui.set_floor_view_mode(BuilderConstants.FloorViewMode.FLOOR_1_ONLY)
	cam_rig.focus_world_point(Vector3(3.5, 4.5, 10.0), 11.5)
	await get_tree().create_timer(0.6).timeout
	_capture_png(out_dir.path_join("builder-03-stair-and-floor2.png"))

	get_tree().quit(0)

func _run_surface_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(0.0, 0.0, 8.0), false)
	_apply_day_night_lighting()
	builder_world.clear_all()
	builder_controller.set_builder_active(true)
	builder_controller.select_tool(BuilderConstants.ToolMode.SURFACE)
	builder_controller.select_surface_family("stone")
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(-5.0, 0.0, 15.0), 8.5)

	# Build a continuous L-shaped stone plaza + wood + grass + 2x2m marble showcase
	for gx in range(-14, -6, 2):
		for gz in range(28, 34, 2):
			builder_controller.command_stack.execute_command(
				BuilderCommandStack.PlaceSurfaceTileCommand.new("stone", 0, Vector2i(gx, gz)), builder_world
			)
	# Extend a narrow stone path & add grass border + 2x2m marble tile
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceSurfaceTileCommand.new("stone", 0, Vector2i(-6, 30)), builder_world
	)
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceSurfaceTileCommand.new("grass", 0, Vector2i(-14, 26)), builder_world
	)
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceSurfaceTileCommand.new("grass", 0, Vector2i(-12, 26)), builder_world
	)
	builder_controller.command_stack.execute_command(
		BuilderCommandStack.PlaceSurfaceTileCommand.new("marble", 0, Vector2i(-12, 34)), builder_world
	)
	# Show live green preview next to the plaza
	builder_controller._update_preview_at(Vector3(-2.0, 0.0, 15.0))
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("surface-01-autotile-plaza.png"))

	# Show occupied red preview over an existing stone tile
	builder_controller._update_preview_at(Vector3(-5.0, 0.0, 15.0))
	await get_tree().create_timer(0.4).timeout
	_capture_png(out_dir.path_join("surface-02-occupied-preview.png"))

	get_tree().quit(0)

func _run_grass_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(-6.0, 0.0, 15.0), false)
	_apply_day_night_lighting()
	builder_world.clear_all()
	builder_controller.set_builder_active(false)
	cam_rig.set_mode_by_name("free", false)

	# Build a 4x4 patch of 1x1m grass1.png tiles right next to the existing grass.png lawn
	for gx in range(-16, -8, 2):
		for gz in range(28, 36, 2):
			builder_controller.command_stack.execute_command(
				BuilderCommandStack.PlaceSurfaceTileCommand.new("grass", 0, Vector2i(gx, gz)), builder_world
			)

	cam_rig.focus_world_point(Vector3(-6.0, 0.0, 15.5), 5.0)
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("grass1-01-close.png"))

	cam_rig.focus_world_point(Vector3(-6.0, 0.0, 15.5), 9.5)
	await get_tree().create_timer(0.4).timeout
	_capture_png(out_dir.path_join("grass1-02-mid.png"))

	cam_rig.focus_world_point(Vector3(-4.0, 0.0, 13.0), 17.0)
	await get_tree().create_timer(0.4).timeout
	_capture_png(out_dir.path_join("grass1-03-far.png"))

	get_tree().quit(0)

func _run_graphics_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(0.0, 0.0, -0.5), false)
	_apply_day_night_lighting()
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(7.8)
	master.position = Vector3(-9.2, 0.0, 0.4)
	cam_rig.snap_to_target()
	smart_walls.set_mode_by_name("smart")
	_update_smart_walls(true)

	# 1. Nativo 1920x1080 Alta (padrão)
	graphics_settings.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
	graphics_settings.display_mode = GraphicsSettingsScript.DISPLAY_MODE_WINDOWED
	graphics_settings.resolution_preset = "1920x1080"
	graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_HIGH
	apply_graphics_settings(true, false)
	await get_tree().create_timer(0.6).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("gfx-01-native-1080p-high.png"))

	# 2. Nativo Ultrawide/Alternativo 1280x960 (4:3) + UI/Builder visível
	graphics_settings.resolution_preset = "1280x960"
	graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_HIGH
	apply_graphics_settings(true, false)
	builder_controller.set_builder_active(true)
	await get_tree().create_timer(0.5).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("gfx-02-native-4_3-builder-ui.png"))
	builder_controller.set_builder_active(false)

	# 3. Nativo 1920x1080 com Painel de Configurações aberto
	graphics_settings.resolution_preset = "1920x1080"
	graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_LOW
	apply_graphics_settings(true, false)
	graphics_panel.open_panel()
	await get_tree().create_timer(0.5).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("gfx-03-native-low-settings-ui.png"))
	graphics_panel.close_panel()

	# 4. Modo Pixelado 3x opcional em 1280x720
	graphics_settings.render_style = GraphicsSettingsScript.RENDER_STYLE_PIXELATED
	graphics_settings.pixel_scale = 3
	graphics_settings.resolution_preset = "1280x720"
	graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_HIGH
	apply_graphics_settings(true, false)
	await get_tree().create_timer(0.6).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("gfx-04-pixelated-3x-720p.png"))

	# 5. Volta ao Nativo 1920x1080 no jardim ao anoitecer (2D sprites + iluminação)
	graphics_settings.render_style = GraphicsSettingsScript.RENDER_STYLE_NATIVE
	graphics_settings.resolution_preset = "1920x1080"
	graphics_settings.quality_preset = GraphicsSettingsScript.QUALITY_ULTRA
	apply_graphics_settings(true, false)
	time_of_day_hours = 21.5
	master.position = Vector3(1.0, 0.0, 11.2)
	cam_rig.set_ortho_size(9.5)
	cam_rig.snap_to_target()
	_apply_day_night_lighting()
	_update_smart_walls(true)
	await get_tree().create_timer(0.6).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("gfx-05-native-ultra-garden-night.png"))

	get_tree().quit(0)

func _run_ui_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(-9.2, 0.0, 0.4), false)
	_apply_day_night_lighting()
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(7.8)
	cam_rig.snap_to_target()
	smart_walls.set_mode_by_name("smart")
	_update_smart_walls(true)

	await get_tree().create_timer(0.5).timeout
	await RenderingServer.frame_post_draw
	_capture_png(out_dir.path_join("ui-01-clean-world.png"))

	if pause_menu != null:
		pause_menu.open_menu("main")
		await get_tree().create_timer(0.35).timeout
		await RenderingServer.frame_post_draw
		_capture_png(out_dir.path_join("ui-02-pause-menu.png"))

		pause_menu.open_menu("settings", 0)
		await get_tree().create_timer(0.35).timeout
		await RenderingServer.frame_post_draw
		_capture_png(out_dir.path_join("ui-03-pause-controls.png"))
		pause_menu.close_menu()

	if builder_controller != null:
		builder_controller.set_builder_active(true)
		await get_tree().create_timer(0.35).timeout
		await RenderingServer.frame_post_draw
		_capture_png(out_dir.path_join("ui-04-builder-ui.png"))
		builder_controller.set_builder_active(false)

	get_tree().quit(0)

func _run_vn_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	time_of_day_hours = 14.0
	load_environment("continuous_estate", Vector3(-8.5, 0.0, -3.5), false)
	_apply_day_night_lighting()
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(7.8)
	cam_rig.snap_to_target()
	smart_walls.set_mode_by_name("smart")
	_update_smart_walls(true)

	if conversation_panel != null:
		conversation_panel.characters = [
			{"id": "hermes", "displayName": "Hermes", "role": "Maid-Chefe & Orquestradora", "agentId": "hermes", "providerId": "hermes", "modelId": "nvidia/nemotron-3-nano", "room": "Escritório Tecnológico", "connected": true, "operationalStatus": "idle"},
		]
		conversation_panel._rebuild_character_selector()
		conversation_panel.current_character_id = "hermes"
		conversation_panel.current_session_id = "demo_vn_session"
		conversation_panel.sessions_by_character["hermes"] = [
			{"id": "demo_vn_session", "characterId": "hermes", "title": "Planejamento da Mansão", "messageCount": 3},
		]
		conversation_panel.messages_by_session["demo_vn_session"] = [
			{"id": "m1", "role": "user", "content": "Hermes, como está o andamento das tarefas da equipe hoje?", "status": "completed"},
			{"id": "m2", "role": "assistant", "content": "Bom dia, Master! Todas as estações estão operacionais. A pesquisa arquitetônica foi concluída e o relatório já está pronto para sua revisão.", "status": "completed"},
			{"id": "m3", "role": "user", "content": "Excelente. Pode manter o fluxo em andamento e me avisar se precisar de aprovação?", "status": "completed"},
			{"id": "m4", "role": "assistant", "content": "Com certeza, Master. Monitorarei os entregáveis em tempo real e solicitarei sua autorização antes de qualquer ação crítica.", "status": "completed"},
		]
		conversation_panel.open_for_character("hermes")

	var presets := [
		["vn-01-1270x655.png", Vector2i(1270, 655)],
		["vn-02-1366x768.png", Vector2i(1366, 768)],
		["vn-03-1600x900.png", Vector2i(1600, 900)],
		["vn-04-1920x1080.png", Vector2i(1920, 1080)],
		["vn-05-900x540-compact.png", Vector2i(900, 540)],
	]
	for item in presets:
		var fname: String = str(item[0])
		var sz: Vector2i = item[1]
		get_window().mode = Window.MODE_WINDOWED
		get_window().size = sz
		await get_tree().process_frame
		await get_tree().process_frame
		if conversation_panel != null:
			conversation_panel.call("_layout_responsive_stage")
		await get_tree().create_timer(0.25).timeout
		await RenderingServer.frame_post_draw
		_capture_png(out_dir.path_join(fname))

	get_tree().quit(0)

## Trabalho B: the five mandatory camera/level scenarios (B5) in a real graphical run.
func _run_levels_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 15.0
	load_environment("continuous_estate", Vector3(0.0, 0.0, 19.0), false)
	_apply_day_night_lighting()
	smart_walls.set_mode_by_name("smart")
	cam_rig.set_mode_by_name("follow", false)
	var e0 := WorldLevels.storey_elevation(0)
	var e1 := WorldLevels.storey_elevation(1)
	var shots := [
		["b5-1-jardim-solo.png", Vector3(6.0, 0.0, 20.0), 13.0],
		["b5-1b-jardim-atras-da-casa.png", Vector3(-6.0, 0.0, -12.5), 11.0],
		["b5-2-primeiro-andar.png", Vector3(-16.5, e0, -1.5), 9.0],
		["b5-2b-primeiro-andar-salao.png", Vector3(0.0, e0, 1.8), 11.0],
		["b5-2c-primeiro-andar-ala-leste.png", Vector3(16.0, e0, 2.2), 11.0],
		["b5-3-segundo-andar.png", Vector3(-15.5, e1, -1.0), 9.0],
		["b5-3b-segundo-andar-galeria.png", Vector3(0.0, e1, -4.5), 10.0],
		["b5-4-escritorio-tecnologico.png", Vector3(-16.0, e0, 9.0), 8.0],
		["b5-5-subterraneo.png", Vector3(-14.0, WorldLevels.storey_elevation(-1), -1.5), 9.0],
		["b5-6-ala-de-servico.png", Vector3(18.0, e0, 12.5), 9.0],
	]
	for shot in shots:
		master.position = shot[1]
		master.velocity = Vector3.ZERO
		cam_rig.set_ortho_size(shot[2])
		cam_rig.snap_to_target()
		await get_tree().physics_frame
		_update_smart_walls(true)
		await get_tree().create_timer(0.9).timeout
		_update_smart_walls(true)
		await get_tree().create_timer(0.3).timeout
		_capture_png(out_dir.path_join(shot[0]))
		print("LEVEL_TOUR %s level=%s cut=%d occluded=%s" % [shot[0], smart_walls.get_active_level_id(), smart_walls.get_cut_wall_names().size(), str(smart_walls.is_focus_occluded())])
	# Exterior overview (house closed, roofs on).
	# Follow mode keeps the Master (in the garden, level Solo) as the visibility
	# reference; a wide zoom frames the whole mansion.
	master.position = Vector3(2.0, 0.0, 19.0)
	master.velocity = Vector3.ZERO
	cam_rig.max_ortho_size = maxf(cam_rig.max_ortho_size, 36.0)
	cam_rig.set_ortho_size(34.0)
	cam_rig.snap_to_target()
	await get_tree().physics_frame
	_update_smart_walls(true)
	await get_tree().create_timer(1.0).timeout
	print("LEVEL_TOUR b5-0-visao-geral-externa.png level=%s cut=%d" % [smart_walls.get_active_level_id(), smart_walls.get_cut_wall_names().size()])
	_capture_png(out_dir.path_join("b5-0-visao-geral-externa.png"))
	get_tree().quit(0)

## GODOT-LOTS-A visual evidence: overview before/after unlocking lots in three
## directions, unlock feedback, the player walking into a new lot and a Builder
## object placed on it. Uses a throw-away lot state; the real save is untouched.
func _run_lots_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 15.0
	lot_map.setup_default()
	load_environment("continuous_estate", Vector3(0.0, 0.0, 14.0), false)
	lot_world.persist_enabled = false
	_apply_day_night_lighting()
	cam_rig.max_ortho_size = 60.0
	cam_rig.set_mode_by_name("free", false)
	smart_walls.set_mode_by_name("full")
	_update_smart_walls(true)

	cam_rig.focus_world_point(Vector3(6.0, 0.0, 6.0), 64.0)
	await get_tree().create_timer(1.2).timeout
	_capture_png(out_dir.path_join("lots-01-overview-before.png"))

	# Sign of the east lot, seen from inside the property.
	cam_rig.focus_world_point(Vector3(28.0, 0.0, 9.0), 12.0)
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("lots-02-available-sign.png"))

	lot_world.request_unlock(EstateLot.make_id(Vector2i(4, 2)))
	await get_tree().create_timer(0.35).timeout
	cam_rig.focus_world_point(Vector3(36.0, 0.0, 12.0), 18.0)
	await get_tree().create_timer(0.25).timeout
	_capture_png(out_dir.path_join("lots-03-unlock-feedback.png"))

	for c in [Vector2i(4, 3), Vector2i(1, 4), Vector2i(1, 5), Vector2i(-2, 1), Vector2i(1, -1)]:
		lot_world.request_unlock(EstateLot.make_id(c))
	await get_tree().create_timer(3.0).timeout
	cam_rig.focus_world_point(Vector3(6.0, 0.0, 8.0), 72.0)
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("lots-04-overview-after.png"))

	# The player walks (real input + physics) from the garden through the opened
	# border into the new east lot, and stops at the next border (collision).
	cam_rig.set_mode_by_name("follow", false)
	cam_rig.set_ortho_size(11.0)
	master.position = Vector3(28.0, 0.0, 9.0)
	master.velocity = Vector3.ZERO
	cam_rig.snap_to_target()
	await get_tree().create_timer(0.3).timeout
	var cam_x := cam_rig.camera.global_transform.basis.x
	var cam_z := cam_rig.camera.global_transform.basis.z
	var press: Array[String] = []
	press.append("move_right" if cam_x.x >= 0.0 else "move_left")
	press.append("move_down" if cam_z.x >= 0.0 else "move_up")
	for a in press:
		Input.action_press(a)
	await get_tree().create_timer(5.0).timeout
	for a in press:
		Input.action_release(a)
	await get_tree().create_timer(0.3).timeout
	print("[Lots] walk east: start x=28.0 -> end x=", master.global_position.x, " (old border x=30, next border x=42)")
	var nav_map := (_active_env_node.get_node("NavigationRegion3D") as NavigationRegion3D).get_navigation_map()
	var path := NavigationServer3D.map_get_path(nav_map, Vector3(8.0, 0.0, 17.0), Vector3(36.0, 0.0, 14.0), true)
	print("[Lots] master at ", master.global_position, " lot=", lot_map.get_lot_at(master.global_position.x, master.global_position.z).id, " nav_path_points=", path.size(), " path_end=", path[path.size() - 1] if path.size() > 0 else Vector3.INF)
	_capture_png(out_dir.path_join("lots-05-player-in-new-lot.png"))

	# Builder on the new lot vs. a still-locked lot.
	var meta: Dictionary = builder_world.catalog.call("get_item", "statue_pedestal") if builder_world.catalog != null else {}
	var ok_ev := SnapAndValidator.evaluate_object_placement(meta, Vector3(37.0, 0.0, 16.0), 0.0, 0, builder_world)
	var bad_ev := SnapAndValidator.evaluate_object_placement(meta, Vector3(37.0, 0.0, -4.0), 0.0, 0, builder_world)
	print("[Lots] builder new lot valid=", ok_ev.get("valid"), " | locked lot valid=", bad_ev.get("valid"), " reason=", bad_ev.get("reason"))
	if bool(ok_ev.get("valid", false)):
		builder_world.place_object_data({
			"id": "lots_tour_statue",
			"asset_id": "statue_pedestal",
			"floor": 0,
			"position": [ok_ev["position"].x, ok_ev["position"].y, ok_ev["position"].z],
			"rotation_deg": 0.0,
		})
	cam_rig.set_mode_by_name("free", false)
	cam_rig.focus_world_point(Vector3(37.0, 0.0, 15.0), 10.0)
	await get_tree().create_timer(0.8).timeout
	_capture_png(out_dir.path_join("lots-06-builder-on-new-lot.png"))
	get_tree().quit(0)

## VIS-AFK evidence: the garden at four times of day, a level change caught in the
## middle of its fade and the name tag rule (agent inside the house, Master outside).
func _run_atmosphere_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	load_environment("continuous_estate", Vector3(-2.0, 0.0, 17.0), false)
	smart_walls.set_mode_by_name("smart")
	cam_rig.set_mode_by_name("follow", false)
	master.position = Vector3(-2.0, 0.0, 17.0)
	master.velocity = Vector3.ZERO
	cam_rig.set_ortho_size(20.0)
	cam_rig.snap_to_target()
	for hour in [7.0, 9.5, 12.0, 15.0, 17.5, 18.6, 19.4, 21.5]:
		time_of_day_hours = hour
		_apply_day_night_lighting()
		await get_tree().physics_frame
		_update_smart_walls(true)
		await get_tree().create_timer(0.8).timeout
		_capture_png(out_dir.path_join("atm-%04.1fh.png" % hour))
		print("ATM_TOUR hour=%.1f sun_energy=%.2f clara_tag=%s" % [hour, sun_light.light_energy, str(nameplates.get_plate(clara_sim) != null and nameplates.get_plate(clara_sim).visible)])
	# Performance sample with the garden, lots and vegetation in view.
	await get_tree().create_timer(2.0).timeout
	print("ATM_TOUR perf fps=%d draw_calls=%d objects=%d primitives=%d" % [
		Engine.get_frames_per_second(),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])
	# Level fade: walk from the garden onto the first floor and capture mid-fade.
	time_of_day_hours = 15.0
	_apply_day_night_lighting()
	master.position = Vector3(0.0, 0.0, 15.0)
	cam_rig.set_ortho_size(10.0)
	cam_rig.snap_to_target()
	await get_tree().physics_frame
	_update_smart_walls(true)
	await get_tree().create_timer(0.8).timeout
	master.position = Vector3(0.0, WorldLevels.storey_elevation(0), 7.5)
	cam_rig.snap_to_target()
	await get_tree().physics_frame
	_update_smart_walls(true)
	await get_tree().create_timer(BuildingLevel.FADE_TIME * 0.45).timeout
	var roof := smart_walls.get_levels().get(WorldLevels.LEVEL_ROOF) as BuildingLevel
	print("ATM_TOUR fade level=%s roof_shown=%s roof_fading=%s roof_node_visible=%s" % [smart_walls.get_active_level_id(), str(roof.is_shown()), str(roof.is_fading()), str(roof.visible)])
	_capture_png(out_dir.path_join("atm-fade-meio.png"))
	await get_tree().create_timer(BuildingLevel.FADE_TIME + 0.3).timeout
	print("ATM_TOUR fade done roof_fading=%s roof_node_visible=%s" % [str(roof.is_fading()), str(roof.visible)])
	_capture_png(out_dir.path_join("atm-fade-fim.png"))
	get_tree().quit(0)

## VIS-E: fountains, swaying trees, leaves, pollen and fireflies, plus the frame cost
## of the ambience (same view with the particles on and off).
func _run_ambient_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	load_environment("continuous_estate", Vector3(2.0, 0.0, 19.0), false)
	smart_walls.set_mode_by_name("smart")
	cam_rig.set_mode_by_name("follow", false)
	var shots := [
		[Vector3(2.0, 0.0, 19.5), 6.5, 11.0, "amb-01-fonte-grande"],
		[Vector3(1.5, 0.0, -12.5), 6.0, 10.5, "amb-02-fonte-dos-fundos"],
		[Vector3(-16.0, 0.0, 19.5), 8.0, 16.0, "amb-03-arvores-vento"],
		[Vector3(-16.0, 0.0, 19.5), 8.0, 18.4, "amb-04-entardecer-folhas"],
		[Vector3(2.0, 0.0, 20.0), 14.0, 22.5, "amb-05-noite-vaga-lumes"],
	]
	for sh in shots:
		master.position = sh[0]
		master.velocity = Vector3.ZERO
		cam_rig.set_ortho_size(float(sh[1]))
		cam_rig.snap_to_target()
		time_of_day_hours = float(sh[2])
		_apply_day_night_lighting()
		await get_tree().physics_frame
		_update_smart_walls(true)
		await get_tree().create_timer(1.5).timeout
		_capture_png(out_dir.path_join("%s.png" % str(sh[3])))
		print("AMB_TOUR %s hour=%.1f" % [str(sh[3]), float(sh[2])])
	# Frame cost of the particles: same garden view, on and off.
	time_of_day_hours = 21.5
	_apply_day_night_lighting()
	master.position = Vector3(0.0, 0.0, 19.0)
	cam_rig.set_ortho_size(20.0)
	cam_rig.snap_to_target()
	for q in ["high", "low", "high"]:
		garden_ambience.set_quality(q)
		await get_tree().create_timer(2.5).timeout
		print("AMB_TOUR perf particles=%s fps=%d draw_calls=%d primitives=%d" % [q, Engine.get_frames_per_second(),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])
	get_tree().quit(0)

## VIS-B: 3D lawn close/mid/far, then a stone path placed and removed with the
## Builder to show the grass following the surfaces, plus counts and frame stats.
func _run_vegetation_screenshot_tour(out_dir: String) -> void:
	DirAccess.make_dir_recursive_absolute(out_dir)
	day_night_cycle_enabled = false
	time_of_day_hours = 15.0
	load_environment("continuous_estate", Vector3(-6.0, 0.0, 15.0), false)
	_apply_day_night_lighting()
	builder_world.clear_all()
	builder_controller.set_builder_active(false)
	cam_rig.set_mode_by_name("free", false)
	await get_tree().create_timer(0.6).timeout
	print("VEG_TOUR tufts=%d flowers=%d blocks=%d rebuild_ms=%.1f" % [grass_field.get_tuft_count(), grass_field.get_flower_count(), grass_field.get_block_count(), grass_field.last_rebuild_ms])
	for shot in [[Vector3(-7.0, 0.0, 15.0), 4.0, "veg-01-perto"], [Vector3(-6.0, 0.0, 13.0), 9.0, "veg-02-medio"], [Vector3(-2.0, 0.0, 10.0), 18.0, "veg-03-longe"]]:
		cam_rig.focus_world_point(shot[0], shot[1])
		await get_tree().create_timer(0.6).timeout
		_capture_png(out_dir.path_join("%s.png" % shot[2]))
	# Frame cost with and without the lawn (VSync off while measuring).
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	cam_rig.focus_world_point(Vector3(-2.0, 0.0, 10.0), 14.0)
	for on in [true, false]:
		grass_field.visible = on
		await get_tree().create_timer(0.8).timeout
		var t0 := Time.get_ticks_usec()
		var frames := 0
		while Time.get_ticks_usec() - t0 < 2000000:
			await get_tree().process_frame
			frames += 1
		print("VEG_TOUR bench grass=%s avg_fps=%.1f" % [str(on), float(frames) / (float(Time.get_ticks_usec() - t0) / 1000000.0)])
	grass_field.visible = true
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_ENABLED)
	await get_tree().create_timer(1.0).timeout
	print("VEG_TOUR perf fps=%d draw_calls=%d objects=%d primitives=%d" % [
		Engine.get_frames_per_second(),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_OBJECTS_IN_FRAME),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME)])
	# Place a stone path on the lawn west of the fountain and watch the grass react.
	cam_rig.focus_world_point(Vector3(-13.5, 0.0, 17.5), 6.0)
	await get_tree().create_timer(0.5).timeout
	_capture_png(out_dir.path_join("veg-04-antes-do-caminho.png"))
	for gz in range(30, 42, 2):
		builder_controller.command_stack.execute_command(BuilderCommandStack.PlaceSurfaceTileCommand.new("stone", 0, Vector2i(-30, gz)), builder_world)
		builder_controller.command_stack.execute_command(BuilderCommandStack.PlaceSurfaceTileCommand.new("stone", 0, Vector2i(-28, gz)), builder_world)
	await get_tree().create_timer(0.6).timeout
	print("VEG_TOUR path placed grass_on_path=%s rebuilt_blocks=%d" % [str(grass_field.mask.allows_grass(-14.5, 18.0)), grass_field.last_rebuilt_blocks])
	_capture_png(out_dir.path_join("veg-05-caminho-colocado.png"))
	builder_world.clear_all()
	await get_tree().create_timer(0.6).timeout
	print("VEG_TOUR path removed grass_back=%s" % str(grass_field.mask.allows_grass(-14.5, 18.0)))
	_capture_png(out_dir.path_join("veg-06-caminho-removido.png"))
	get_tree().quit(0)

func _capture_png(path: String) -> void:
	var img := get_viewport().get_texture().get_image()
	if img != null:
		img.save_png(path)
		print("Saved screenshot: ", path)


# --- Camera Rotation, Floor Selector & Agent Autonomy/Locate Integration ---

func _setup_floor_selector_hud() -> void:
	var hud := get_node_or_null("HUD")
	if hud == null:
		return
	floor_selector_hud = FloorSelectorHUDScript.new()
	hud.add_child(floor_selector_hud)
	floor_selector_hud.floor_step_requested.connect(func(delta_step: int) -> void:
		if smart_walls == null:
			return
		smart_walls.step_manual_storey(delta_step)
		_sync_camera_focus_y_for_floor_mode()
		_sync_floor_selector_hud()
	)
	floor_selector_hud.auto_mode_toggled.connect(func(enabled: bool) -> void:
		if smart_walls == null:
			return
		smart_walls.set_floor_auto_mode(enabled)
		_sync_camera_focus_y_for_floor_mode()
		_sync_floor_selector_hud()
	)
	floor_selector_hud.rotate_camera_requested.connect(func(delta_step: int) -> void:
		if cam_rig == null:
			return
		if delta_step >= 0:
			cam_rig.rotate_cw()
		else:
			cam_rig.rotate_ccw()
	)
	_sync_floor_selector_hud()


func _setup_elevator_hud() -> void:
	var hud := get_node_or_null("HUD")
	if hud == null:
		return
	elevator_hud = ElevatorHUDScript.new()
	hud.add_child(elevator_hud)


func _connect_elevators(node: Node) -> void:
	if node == null:
		return
	var first_elev: ElevatorSystemScript = null
	for child in node.get_children():
		if child is ElevatorSystemScript:
			var elev := child as ElevatorSystemScript
			if first_elev == null:
				first_elev = elev
			if not elev.cabin_occupancy_changed.is_connected(_on_elevator_occupancy_changed):
				elev.cabin_occupancy_changed.connect(_on_elevator_occupancy_changed)
			if not elev.cabin_moved.is_connected(_on_elevator_cabin_moved):
				elev.cabin_moved.connect(_on_elevator_cabin_moved)
	if elevator_hud != null and first_elev != null:
		elevator_hud.bind_elevator(first_elev)


func _on_elevator_occupancy_changed(inside: bool, elev: ElevatorSystemScript) -> void:
	if elevator_hud == null:
		return
	if inside and elev != null:
		elevator_hud.bind_elevator(elev)
	else:
		elevator_hud.visible = false
	_refresh_prompt_visibility()


func _on_elevator_cabin_moved(_world_y: float, player_inside: bool) -> void:
	if not player_inside:
		return
	_update_room_indicator()
	_update_smart_walls(true)
	_sync_camera_focus_y_for_floor_mode()
	_sync_floor_selector_hud()


func _on_camera_rotated(_yaw_step: int, _target_yaw_deg: float) -> void:
	_update_smart_walls(true)
	_sync_floor_selector_hud()
	_save_state()


func _on_floor_mode_changed(_auto_mode: bool, _displayed_storey: int) -> void:
	_sync_camera_focus_y_for_floor_mode()
	_sync_floor_selector_hud()


func _sync_camera_focus_y_for_floor_mode() -> void:
	if cam_rig == null or smart_walls == null:
		return
	if smart_walls.is_floor_auto_mode():
		cam_rig.focus_y_override = NAN
		return
	var displayed := smart_walls.get_displayed_storey()
	var master_storey := WorldLevels.storey_for_position(master.global_position) if master != null else WorldLevels.GROUND_STOREY
	if displayed == WorldLevels.GROUND_STOREY or displayed == master_storey:
		cam_rig.focus_y_override = NAN
	else:
		cam_rig.focus_y_override = WorldLevels.storey_elevation(displayed)


func _sync_floor_selector_hud() -> void:
	if floor_selector_hud == null:
		return
	var hide_dock := (
		(builder_controller != null and builder_controller.is_active)
		or (graphics_panel != null and graphics_panel.visible)
		or (conversation_panel != null and conversation_panel.visible)
		or (pause_menu != null and pause_menu.visible)
		or (command_center_overlay != null and command_center_overlay.visible)
		or (pet_panel != null and pet_panel.visible)
		or (wardrobe_panel != null and wardrobe_panel.visible)
	)
	var auto_on := smart_walls.is_floor_auto_mode() if smart_walls != null else true
	var storey := smart_walls.get_displayed_storey() if smart_walls != null else WorldLevels.GROUND_STOREY
	var yaw := cam_rig.get_yaw_step() if cam_rig != null else 0
	floor_selector_hud.sync_state(auto_on, storey, yaw, not hide_dock)


func _sync_world_agents_pause_and_chat() -> void:
	var builder_blocking := builder_controller != null and builder_controller.is_active
	var pause_blocking := pause_menu != null and pause_menu.visible
	var paused := pause_blocking or builder_blocking
	var chat_open := conversation_panel != null and conversation_panel.visible
	var active_cid := conversation_panel.current_character_id if chat_open else ""
	var active_sid := conversation_panel.current_session_id if chat_open else ""

	if hermes != null:
		hermes.autonomous_life_enabled = not paused
		var hermes_bound_sid: String = bot_manager.session_for_fixed(hermes.character_id) if bot_manager != null else ""
		var hermes_talking: bool = chat_open and (
			active_cid == hermes.character_id
			or (active_sid != "" and active_sid == hermes_bound_sid)
		)
		hermes.set_user_interacting(hermes_talking)
		if hermes.autonomous_life != null:
			hermes.autonomous_life.enforce_priority()

	if bot_manager != null:
		bot_manager.set_autonomous_life_paused(paused)
		for sid in bot_manager.bots.keys():
			var bot := bot_manager.bots[sid] as SessionBotNPC
			if is_instance_valid(bot):
				var talking: bool = chat_open and (
					(active_sid != "" and sid == active_sid)
					or (active_sid == "" and bot.visual_character_id == active_cid)
				)
				bot.set_user_interacting(talking)


func _on_locate_agent_requested(payload: Dictionary) -> void:
	locate_agent_in_world(payload)


func locate_agent_in_world(payload: Dictionary) -> Dictionary:
	var mode := str(payload.get("mode", "focus")).strip_edges().to_lower()
	if mode != "teleport":
		mode = "focus"

	var target := _resolve_world_actor_for_locate(payload)
	if target == null or not is_instance_valid(target) or not target.is_inside_tree() or not target.visible:
		var reason := "Personagem indisponível ou fora do ambiente da mansão."
		if conversation_panel != null and conversation_panel.visible:
			conversation_panel.show_locate_feedback(false, reason)
		return {"ok": false, "mode": mode, "reason": reason}

	if target.autonomous_life != null if "autonomous_life" in target and target.get("autonomous_life") != null else false:
		target.get("autonomous_life").enforce_priority()

	var target_pos := target.global_position
	var target_storey := WorldLevels.storey_for_position(target_pos)

	if mode == "focus":
		if target_storey != WorldLevels.GROUND_STOREY and smart_walls != null:
			smart_walls.set_manual_storey(target_storey)
			_sync_camera_focus_y_for_floor_mode()
		elif smart_walls != null:
			smart_walls.set_floor_auto_mode(true)
			_sync_camera_focus_y_for_floor_mode()
		cam_rig.set_mode_by_name("free")
		cam_rig.focus_world_point(target_pos + Vector3(0.0, 0.7, 0.0))
		_update_smart_walls(true)
		if conversation_panel != null and conversation_panel.visible:
			conversation_panel.close_panel()
		_sync_floor_selector_hud()
		return {"ok": true, "mode": "focus", "target_name": target.name, "position": target_pos}

	# Mode == "teleport": move Master safely beside the real resolved character.
	var safe_res := find_safe_teleport_position(target)
	if not bool(safe_res.get("ok", false)):
		var fail_reason := str(safe_res.get("reason", "Sem posição segura próxima à personagem."))
		if conversation_panel != null and conversation_panel.visible:
			conversation_panel.show_locate_feedback(false, fail_reason)
		return {"ok": false, "mode": "teleport", "reason": fail_reason}

	var safe_pos: Vector3 = safe_res["position"]
	master.exit_furniture_anchor()
	master.global_position = safe_pos
	master.velocity = Vector3.ZERO
	var to_target := Vector3(target_pos.x - safe_pos.x, 0.0, target_pos.z - safe_pos.z)
	if to_target.length_squared() > 0.001:
		if master.chibi_visual != null:
			master.chibi_visual.face_world_vector(to_target.normalized())
		if target is Character2DIn3D and (target as Character2DIn3D).chibi_visual != null:
			(target as Character2DIn3D).chibi_visual.face_world_vector((-to_target).normalized())

	if smart_walls != null:
		smart_walls.set_floor_auto_mode(true)
	cam_rig.focus_y_override = NAN
	cam_rig.set_mode_by_name("follow")
	cam_rig.snap_to_target()
	_update_room_indicator()
	_update_smart_walls(true)
	if conversation_panel != null and conversation_panel.visible:
		conversation_panel.close_panel()
	_sync_floor_selector_hud()
	_play_sfx("res://assets/audio/sfx/click.wav")
	return {"ok": true, "mode": "teleport", "target_name": target.name, "position": safe_pos}


## Resolves the world actor strictly by real identity (`sessionId` -> `agentId` ->
## fixed `characterId` fallback only when no sessionId/agentId was supplied).
func _resolve_world_actor_for_locate(payload: Dictionary) -> Node3D:
	var sid := str(payload.get("sessionId", "")).strip_edges()
	var aid := str(payload.get("agentId", "")).strip_edges()
	var cid := str(payload.get("characterId", "")).strip_edges()

	if sid != "" and bot_manager != null:
		var bot := bot_manager.get_bot(sid)
		if is_instance_valid(bot):
			return bot
		for fcid in bot_manager.fixed_bindings.keys():
			var binding := bot_manager.fixed_bindings[fcid] as Dictionary
			if str(binding.get("sessionId", "")) == sid:
				var fixed := bot_manager.fixed_npcs.get(fcid, null) as Node3D
				if is_instance_valid(fixed):
					return fixed
		return null

	if aid != "":
		if bot_manager != null:
			for bsid in bot_manager.bots.keys():
				var bot := bot_manager.bots[bsid] as SessionBotNPC
				if is_instance_valid(bot):
					var s := bot.session
					if str(s.get("agentProfileId", "")) == aid or str(s.get("agentId", "")) == aid:
						return bot
			for fcid in bot_manager.fixed_bindings.keys():
				var binding := bot_manager.fixed_bindings[fcid] as Dictionary
				if str(binding.get("agentProfileId", "")) == aid or str(binding.get("agentId", "")) == aid:
					var fixed := bot_manager.fixed_npcs.get(fcid, null) as Node3D
					if is_instance_valid(fixed):
						return fixed
		if hermes != null and is_instance_valid(hermes) and (hermes.agent_id == aid or hermes.character_id == aid):
			return hermes

	if cid != "":
		if bot_manager != null and bot_manager.fixed_npcs.has(cid):
			var fixed := bot_manager.fixed_npcs[cid] as Node3D
			if is_instance_valid(fixed):
				return fixed
		if hermes != null and is_instance_valid(hermes) and hermes.character_id == cid:
			return hermes
		# Only match a dynamic bot by characterId when neither sessionId nor agentId was given.
		if sid == "" and aid == "" and bot_manager != null:
			for bsid in bot_manager.bots.keys():
				var bot := bot_manager.bots[bsid] as SessionBotNPC
				if is_instance_valid(bot) and (bot.visual_character_id == cid or BackendClientScript.safe_str(bot.session, "characterId") == cid):
					return bot

	return null


func find_safe_teleport_position(target_node: Node3D) -> Dictionary:
	if target_node == null or not is_instance_valid(target_node) or not target_node.is_inside_tree():
		return {"ok": false, "reason": "Personagem não está no cenário."}

	var target_pos := target_node.global_position
	var world_3d := target_node.get_world_3d()
	if world_3d == null:
		return {"ok": false, "reason": "Cenário 3D indisponível."}
	var space := world_3d.direct_space_state
	var nav_reg: NavigationRegion3D = _active_env_node.get_node_or_null("NavigationRegion3D") as NavigationRegion3D if _active_env_node != null else null
	var nav_map := nav_reg.get_navigation_map() if nav_reg != null else world_3d.navigation_map
	var nav_ready := nav_map.is_valid() and NavigationServer3D.map_get_iteration_id(nav_map) > 0

	var shape := CapsuleShape3D.new()
	shape.radius = 0.28
	shape.height = 1.15
	var exclude_rids: Array[RID] = []
	if master is CollisionObject3D:
		exclude_rids.append((master as CollisionObject3D).get_rid())

	var actors: Array[Node3D] = []
	var tree := get_tree()
	if tree != null:
		for g in ["ai_agents", "session_bots", "ambient_npcs", "mansion_pets"]:
			for n in tree.get_nodes_in_group(g):
				if n is Node3D and is_instance_valid(n) and (n as Node3D).visible:
					actors.append(n as Node3D)

	for dist in [1.15, 1.55, 2.0, 2.55]:
		for i in range(12):
			var ang := TAU * float(i) / 12.0
			var cand := target_pos + Vector3(cos(ang) * dist, 0.0, sin(ang) * dist)
			if nav_ready:
				var snapped := NavigationServer3D.map_get_closest_point(nav_map, cand)
				if absf(snapped.y - target_pos.y) <= 0.85:
					cand = snapped

			if not EstateLotMap.is_point_buildable(cand.x, cand.z):
				continue

			# Downward floor check to stand firmly on the same level.
			var ray_q := PhysicsRayQueryParameters3D.create(cand + Vector3(0.0, 0.9, 0.0), cand - Vector3(0.0, 1.4, 0.0))
			ray_q.exclude = exclude_rids
			var hit := space.intersect_ray(ray_q)
			if hit.is_empty():
				continue
			var ground_y := (hit["position"] as Vector3).y
			if absf(ground_y - target_pos.y) > 0.85:
				continue
			var stand := Vector3(cand.x, ground_y + 0.02, cand.z)

			# Must not overlap another actor's footprint.
			var crowded := false
			for a in actors:
				var ap := a.global_position
				if absf(ap.y - stand.y) < 1.2 and Vector2(ap.x - stand.x, ap.z - stand.z).length() < 0.72:
					crowded = true
					break
			if crowded:
				continue

			# Capsule clearance check slightly above floor.
			var shp_q := PhysicsShapeQueryParameters3D.new()
			shp_q.shape = shape
			shp_q.transform = Transform3D(Basis.IDENTITY, stand + Vector3(0.0, 0.72, 0.0))
			shp_q.exclude = exclude_rids
			if space.intersect_shape(shp_q, 2).is_empty():
				return {"ok": true, "position": stand}

	return {"ok": false, "reason": "Não foi possível encontrar um espaço livre seguro perto da personagem."}
