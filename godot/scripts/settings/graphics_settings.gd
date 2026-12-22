class_name GraphicsSettings
extends RefCounted

## Independent display, rendering style, and graphics quality controller for AI MANSION (Godot 4.7).
## Keeps screen resolution, graphics quality, and rendering style ("native" vs optional "pixelated")
## decoupled, persists user preferences to JSON, and never artificially downscales 3D in native mode.

signal settings_applied(snapshot: Dictionary)

const DEFAULT_SETTINGS_PATH := "user://graphics_settings.json"

const RENDER_STYLE_NATIVE := "native"
const RENDER_STYLE_PIXELATED := "pixelated"

const DISPLAY_MODE_WINDOWED := "windowed"
const DISPLAY_MODE_BORDERLESS := "borderless"
const DISPLAY_MODE_FULLSCREEN := "fullscreen"

const QUALITY_LOW := "low"
const QUALITY_MEDIUM := "medium"
const QUALITY_HIGH := "high"
const QUALITY_ULTRA := "ultra"
const QUALITY_CUSTOM := "custom"

const VALID_RENDER_STYLES := [RENDER_STYLE_NATIVE, RENDER_STYLE_PIXELATED]
const VALID_DISPLAY_MODES := [DISPLAY_MODE_WINDOWED, DISPLAY_MODE_BORDERLESS, DISPLAY_MODE_FULLSCREEN]
const VALID_QUALITIES := [QUALITY_LOW, QUALITY_MEDIUM, QUALITY_HIGH, QUALITY_ULTRA, QUALITY_CUSTOM]

## PERF-001: frame-rate cap choices (0 = unlimited), shown in the Graphics menu.
const FPS_LIMIT_OPTIONS := [30, 60, 120, 144, 240, 0]

## VIS-EXT-01: grass density choices, shown in the Graphics menu.
const GRASS_DENSITY_OPTIONS := [0.5, 1.0, 1.5, 2.0, 3.0]

const RESOLUTION_PRESETS := [
	{"id": "native", "label": "Nativa do Monitor"},
	{"id": "1280x720", "label": "1280×720 (HD 16:9)"},
	{"id": "1366x768", "label": "1366×768 (16:9)"},
	{"id": "1600x900", "label": "1600×900 (HD+ 16:9)"},
	{"id": "1920x1080", "label": "1920×1080 (Full HD 16:9)"},
	{"id": "2560x1440", "label": "2560×1440 (QHD 16:9)"},
	{"id": "3840x2160", "label": "3840×2160 (4K UHD 16:9)"},
	{"id": "1600x1000", "label": "1600×1000 (16:10)"},
	{"id": "2560x1080", "label": "2560×1080 (Ultrawide 21:9)"},
	{"id": "1280x960", "label": "1280×960 (Clássico 4:3)"},
]

var settings_path: String = DEFAULT_SETTINGS_PATH

var render_style: String = RENDER_STYLE_NATIVE
var pixel_scale: int = 3
var display_mode: String = DISPLAY_MODE_WINDOWED
var resolution_preset: String = "native"
var quality_preset: String = QUALITY_HIGH
var msaa_override: String = "auto" # "auto" | "off" | "2x" | "4x" | "8x"
var anisotropic_level: int = 2 # Viewport.ANISOTROPY_4X
var vsync_enabled: bool = true
var render_scale: float = 1.0 # 1.0 default (native 1:1); only adjusted manually in custom/pixelated
var shadow_quality: String = "high" # "low" | "medium" | "high"
var visual_effects_enabled: bool = true
## Blades of grass on the lawns, on top of the quality preset (1.0 = 100%).
var grass_density: float = 1.0
## World look (VIS-B): wind on grass and plants. "calm" | "breeze" | "windy".
var wind_strength: String = "breeze"
## "slow" | "normal" | "fast"
var wind_speed: String = "normal"
## Time of day (VIS-D): "game" (own clock, saved) or "realtime" (computer clock).
var time_mode: String = "game"
## Game-clock speed: paused, slow, normal or fast (see WorldClock.SPEED_PRESETS).
var time_speed: String = "normal"
## Frame-rate cap (Engine.max_fps); 0 = unlimited. Independent from VSync.
var max_fps: int = 0
## Diagnostic performance overlay (off by default; never on unless the user turns it on).
var perf_overlay_enabled: bool = false

func _init(p_settings_path: String = DEFAULT_SETTINGS_PATH) -> void:
	settings_path = p_settings_path

func load_from_disk() -> bool:
	if not FileAccess.file_exists(settings_path):
		return false
	var f := FileAccess.open(settings_path, FileAccess.READ)
	if f == null:
		return false
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		return false
	var d := parsed as Dictionary
	var rs := str(d.get("render_style", RENDER_STYLE_NATIVE))
	render_style = rs if rs in VALID_RENDER_STYLES else RENDER_STYLE_NATIVE
	pixel_scale = clampi(int(d.get("pixel_scale", 3)), 2, 4)
	var dm := str(d.get("display_mode", DISPLAY_MODE_WINDOWED))
	display_mode = dm if dm in VALID_DISPLAY_MODES else DISPLAY_MODE_WINDOWED
	resolution_preset = _normalize_resolution_preset(str(d.get("resolution_preset", "native")))
	var qp := str(d.get("quality_preset", QUALITY_HIGH))
	quality_preset = qp if qp in VALID_QUALITIES else QUALITY_HIGH
	msaa_override = str(d.get("msaa_override", "auto"))
	if not (msaa_override in ["auto", "off", "2x", "4x", "8x"]):
		msaa_override = "auto"
	anisotropic_level = clampi(int(d.get("anisotropic_level", 2)), 0, 4)
	vsync_enabled = bool(d.get("vsync_enabled", true))
	render_scale = clampf(float(d.get("render_scale", 1.0)), 0.5, 1.0)
	var sq := str(d.get("shadow_quality", "high"))
	shadow_quality = sq if sq in ["low", "medium", "high"] else "high"
	visual_effects_enabled = bool(d.get("visual_effects_enabled", true))
	grass_density = normalize_grass_density(float(d.get("grass_density", 1.0)))
	var ws := str(d.get("wind_strength", "breeze"))
	wind_strength = ws if WorldWind.STRENGTH_PRESETS.has(ws) else "breeze"
	var wv := str(d.get("wind_speed", "normal"))
	wind_speed = wv if WorldWind.SPEED_PRESETS.has(wv) else "normal"
	var tm := str(d.get("time_mode", "game"))
	time_mode = tm if WorldClock.MODES.has(tm) else "game"
	var tsp := str(d.get("time_speed", "normal"))
	time_speed = tsp if WorldClock.SPEED_PRESETS.has(tsp) else "normal"
	max_fps = normalize_max_fps(int(d.get("max_fps", 0)))
	perf_overlay_enabled = bool(d.get("perf_overlay_enabled", false))
	return true

func save_to_disk() -> bool:
	var f := FileAccess.open(settings_path, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify(to_dict(), "\t"))
	f.close()
	return true

func to_dict() -> Dictionary:
	return {
		"version": 2,
		"render_style": render_style,
		"pixel_scale": pixel_scale,
		"display_mode": display_mode,
		"resolution_preset": resolution_preset,
		"quality_preset": quality_preset,
		"msaa_override": msaa_override,
		"anisotropic_level": anisotropic_level,
		"vsync_enabled": vsync_enabled,
		"render_scale": render_scale,
		"shadow_quality": shadow_quality,
		"visual_effects_enabled": visual_effects_enabled,
		"grass_density": grass_density,
		"wind_strength": wind_strength,
		"wind_speed": wind_speed,
		"time_mode": time_mode,
		"time_speed": time_speed,
		"max_fps": max_fps,
		"perf_overlay_enabled": perf_overlay_enabled,
	}

func reset_defaults() -> void:
	render_style = RENDER_STYLE_NATIVE
	pixel_scale = 3
	display_mode = DISPLAY_MODE_WINDOWED
	resolution_preset = "native"
	quality_preset = QUALITY_HIGH
	msaa_override = "auto"
	anisotropic_level = 2
	vsync_enabled = true
	render_scale = 1.0
	shadow_quality = "high"
	visual_effects_enabled = true
	grass_density = 1.0
	wind_strength = "breeze"
	wind_speed = "normal"
	time_mode = "game"
	time_speed = "normal"
	max_fps = 0
	perf_overlay_enabled = false

## Any stored value becomes the nearest choice of the menu.
static func normalize_grass_density(v: float) -> float:
	var best: float = GRASS_DENSITY_OPTIONS[0]
	for o: float in GRASS_DENSITY_OPTIONS:
		if absf(o - v) < absf(best - v):
			best = o
	return best

## Any stored value outside the menu's choices falls back to unlimited.
static func normalize_max_fps(v: int) -> int:
	return v if v in FPS_LIMIT_OPTIONS else 0

## Refresh rate of the monitor the window is on, or -1 when the OS does not tell.
func get_monitor_refresh_rate() -> float:
	if DisplayServer.get_name() == "headless":
		return -1.0
	return DisplayServer.screen_get_refresh_rate(DisplayServer.window_get_current_screen())

## Value for Engine.max_fps. The limiter and VSync are separate settings, but they must
## not fight: with VSync on, a cap at or above the monitor refresh rate would only add a
## second, competing wait (uneven pacing), so VSync alone paces the frames there; a cap
## below the refresh rate is applied by the limiter. Physics (fixed 60 Hz ticks) and
## animations (delta-based) never depend on this value.
func resolve_engine_max_fps(refresh_hz: float = -2.0) -> int:
	var cap := normalize_max_fps(max_fps)
	if cap <= 0:
		return 0
	var hz := get_monitor_refresh_rate() if refresh_hz == -2.0 else refresh_hz
	if vsync_enabled and hz > 0.0 and float(cap) >= hz - 0.5:
		return 0
	return cap

## Applies the frame-rate cap immediately (no restart, no window changes).
func apply_frame_limit() -> void:
	Engine.max_fps = resolve_engine_max_fps()

## Short text for the menus: what actually limits the frame rate now.
func describe_frame_limit() -> String:
	var hz := get_monitor_refresh_rate()
	var hz_txt := "%d Hz" % int(round(hz)) if hz > 0.0 else "frequência desconhecida"
	var cap := normalize_max_fps(max_fps)
	var cap_txt := "Ilimitado" if cap <= 0 else "%d FPS" % cap
	if vsync_enabled:
		if cap <= 0 or (hz > 0.0 and float(cap) >= hz - 0.5):
			return "Limite: %s · VSync ligado: teto pelo monitor (%s)" % [cap_txt, hz_txt]
		return "Limite: %s · VSync ligado (%s)" % [cap_txt, hz_txt]
	return "Limite: %s · VSync desligado · monitor %s" % [cap_txt, hz_txt]

static func fps_option_label(v: int) -> String:
	return "Ilimitado" if v <= 0 else "%d FPS" % v

func get_monitor_native_size() -> Vector2i:
	if DisplayServer.get_name() == "headless":
		return Vector2i(1920, 1080)
	var screen_idx := DisplayServer.window_get_current_screen()
	var scr_size := DisplayServer.screen_get_size(screen_idx)
	if scr_size.x <= 0 or scr_size.y <= 0:
		return Vector2i(1920, 1080)
	return scr_size

func resolve_target_window_size() -> Vector2i:
	var monitor_sz := get_monitor_native_size()
	if resolution_preset == "native":
		if display_mode == DISPLAY_MODE_WINDOWED and DisplayServer.get_name() != "headless":
			# Em janela no preset "Nativa", usa área útil máxima ou resolução nativa confortável sem overflow
			var usable := DisplayServer.screen_get_usable_rect(DisplayServer.window_get_current_screen()).size
			if usable.x > 0 and usable.y > 0:
				return Vector2i(mini(monitor_sz.x, usable.x), mini(monitor_sz.y, usable.y))
		return monitor_sz
	var parsed := _parse_resolution(resolution_preset)
	if parsed.x >= 640 and parsed.y >= 360:
		return parsed
	return monitor_sz

func apply_display_mode(root_window: Window) -> void:
	if root_window == null:
		return
	var target_size := resolve_target_window_size()
	if DisplayServer.get_name() == "headless":
		root_window.size = target_size
		return

	var screen_idx := DisplayServer.window_get_current_screen()
	var screen_pos := DisplayServer.screen_get_position(screen_idx)
	var screen_sz := get_monitor_native_size()

	match display_mode:
		DISPLAY_MODE_FULLSCREEN:
			DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, false)
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_EXCLUSIVE_FULLSCREEN)
			if resolution_preset != "native":
				root_window.size = target_size
		DISPLAY_MODE_BORDERLESS:
			DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
			DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, true)
			var bw_size := screen_sz if resolution_preset == "native" else target_size
			DisplayServer.window_set_size(bw_size)
			var centered := screen_pos + Vector2i(maxi(0, (screen_sz.x - bw_size.x) / 2), maxi(0, (screen_sz.y - bw_size.y) / 2))
			DisplayServer.window_set_position(centered)
		_:
			DisplayServer.window_set_flag(DisplayServer.WINDOW_FLAG_BORDERLESS, false)
			if resolution_preset == "native":
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_MAXIMIZED)
			else:
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED)
				DisplayServer.window_set_size(target_size)
				var usable := DisplayServer.screen_get_usable_rect(screen_idx)
				var win_pos := usable.position + Vector2i(maxi(0, (usable.size.x - target_size.x) / 2), maxi(0, (usable.size.y - target_size.y) / 2))
				DisplayServer.window_set_position(win_pos)

func apply_all(
	root_window: Window,
	sub_vc: SubViewportContainer,
	sub_viewport: SubViewport,
	native_display: TextureRect,
	world_env: WorldEnvironment,
	sun_light: DirectionalLight3D,
	apply_window_geometry: bool = true
) -> void:
	# Desativa stretch antes de redimensionar a janela para evitar warning no resize síncrono do Root
	if sub_vc != null and render_style == RENDER_STYLE_NATIVE:
		sub_vc.stretch = false
		sub_vc.stretch_shrink = 1

	if apply_window_geometry and root_window != null:
		apply_display_mode(root_window)

	apply_render_style(root_window, sub_vc, sub_viewport, native_display)
	apply_quality_settings(root_window, sub_viewport, world_env, sun_light)
	settings_applied.emit(get_runtime_summary(root_window, sub_viewport))

func apply_render_style(
	root_window: Window,
	sub_vc: SubViewportContainer,
	sub_viewport: SubViewport,
	native_display: TextureRect
) -> void:
	if sub_vc == null or sub_viewport == null:
		return

	sub_viewport.render_target_update_mode = SubViewport.UPDATE_ALWAYS

	if render_style == RENDER_STYLE_PIXELATED:
		if native_display != null:
			native_display.visible = false
		sub_vc.self_modulate = Color(1.0, 1.0, 1.0, 1.0)
		sub_vc.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		sub_vc.stretch = true
		sub_vc.stretch_shrink = clampi(pixel_scale, 2, 4)
		sub_vc.scale = Vector2.ONE
		sub_vc.grow_horizontal = Control.GROW_DIRECTION_BOTH
		sub_vc.grow_vertical = Control.GROW_DIRECTION_BOTH
		sub_vc.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		# Mantém escala limpa sem sobrescrever pixels abaixo do fator escolhido
		sub_viewport.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
		sub_viewport.scaling_3d_scale = 1.0
	else:
		# Modo Nativo: SubViewport sempre renderiza 1:1 no tamanho físico real do Window,
		# sem redução artificial de resolução e com filtro linear limpo quando exibido em TextureRect.
		sub_vc.stretch = false
		sub_vc.stretch_shrink = 1
		sub_vc.self_modulate = Color(1.0, 1.0, 1.0, 0.0)
		sub_vc.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
		var phys_size := get_effective_native_viewport_size(root_window, sub_vc)
		if sub_viewport.size != phys_size:
			sub_viewport.size = phys_size
		fit_native_container(sub_vc, sub_viewport)
		sub_viewport.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
		sub_viewport.scaling_3d_scale = render_scale if quality_preset == QUALITY_CUSTOM else 1.0
		if native_display != null:
			native_display.texture = sub_viewport.get_texture()
			native_display.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR
			native_display.visible = true

func sync_native_viewport_size(root_window: Window, sub_vc: SubViewportContainer, sub_viewport: SubViewport) -> void:
	if render_style != RENDER_STYLE_NATIVE or sub_viewport == null or (sub_vc != null and sub_vc.stretch):
		return
	var phys_size := get_effective_native_viewport_size(root_window, sub_vc)
	if sub_viewport.size != phys_size:
		sub_viewport.size = phys_size
	fit_native_container(sub_vc, sub_viewport)

## Native style (VIS-UI-01): the SubViewport renders at physical pixels, so a container
## with stretch off grows to that size (1600x900 inside a 1280x720 canvas) and used to
## overflow the screen around its centre. Input forwarding (clicks on Hermes), the
## builder cursor and the floating labels all mapped through that oversized rectangle
## and missed by window/canvas away from the screen centre. Scaling the container down
## to the canvas makes its transform the true screen <-> SubViewport mapping.
static func fit_native_container(sub_vc: SubViewportContainer, sub_viewport: SubViewport) -> void:
	if sub_vc == null or sub_viewport == null or sub_vc.stretch:
		return
	var canvas := sub_vc.get_parent_area_size()
	var vs := Vector2(sub_viewport.size)
	if canvas.x <= 0.0 or canvas.y <= 0.0 or vs.x <= 0.0 or vs.y <= 0.0:
		return
	sub_vc.grow_horizontal = Control.GROW_DIRECTION_END
	sub_vc.grow_vertical = Control.GROW_DIRECTION_END
	sub_vc.set_anchors_preset(Control.PRESET_TOP_LEFT)
	sub_vc.position = Vector2.ZERO
	sub_vc.size = vs
	sub_vc.scale = Vector2(canvas.x / vs.x, canvas.y / vs.y)

func get_effective_native_viewport_size(root_window: Window, sub_vc: SubViewportContainer) -> Vector2i:
	if root_window != null and root_window.size.x >= 320 and root_window.size.y >= 180:
		return root_window.size
	if sub_vc != null and sub_vc.size.x >= 320.0 and sub_vc.size.y >= 180.0:
		return Vector2i(int(round(sub_vc.size.x)), int(round(sub_vc.size.y)))
	return resolve_target_window_size()

func apply_quality_settings(
	root_window: Window,
	sub_viewport: SubViewport,
	world_env: WorldEnvironment,
	sun_light: DirectionalLight3D
) -> void:
	if sub_viewport == null:
		return

	# Nunca reduzir artificialmente scaling_3d_scale abaixo de 1.0 nos presets padrão;
	# escala customizada aplica-se apenas quando usuário escolhe perfil Personalizado ("custom").
	sub_viewport.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	sub_viewport.scaling_3d_scale = render_scale if (quality_preset == QUALITY_CUSTOM and render_style == RENDER_STYLE_NATIVE) else 1.0
	sub_viewport.use_taa = false

	if DisplayServer.get_name() != "headless":
		DisplayServer.window_set_vsync_mode(
			DisplayServer.VSYNC_ENABLED if vsync_enabled else DisplayServer.VSYNC_DISABLED
		)
	apply_frame_limit()

	var resolved_msaa: Viewport.MSAA = Viewport.MSAA_4X
	var ssaa: Viewport.ScreenSpaceAA = Viewport.SCREEN_SPACE_AA_FXAA
	var pos_shadow_size: int = 4096
	var dir_shadow_size: int = 4096
	var dir_shadow_mode := DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	var lod_threshold: float = 1.0
	var ssao_on: bool = true
	var glow_on: bool = true
	var anisotropy := Viewport.ANISOTROPY_4X

	match quality_preset:
		QUALITY_LOW:
			resolved_msaa = Viewport.MSAA_DISABLED
			ssaa = Viewport.SCREEN_SPACE_AA_DISABLED
			pos_shadow_size = 1024
			dir_shadow_size = 1024
			dir_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
			lod_threshold = 2.0
			ssao_on = false
			glow_on = false
			anisotropy = Viewport.ANISOTROPY_DISABLED
		QUALITY_MEDIUM:
			resolved_msaa = Viewport.MSAA_2X
			ssaa = Viewport.SCREEN_SPACE_AA_FXAA
			pos_shadow_size = 2048
			dir_shadow_size = 2048
			dir_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
			lod_threshold = 1.25
			ssao_on = false
			glow_on = false
			anisotropy = Viewport.ANISOTROPY_2X
		QUALITY_HIGH:
			resolved_msaa = Viewport.MSAA_4X
			ssaa = Viewport.SCREEN_SPACE_AA_FXAA
			pos_shadow_size = 4096
			dir_shadow_size = 4096
			dir_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
			lod_threshold = 1.0
			ssao_on = true
			glow_on = true
			anisotropy = Viewport.ANISOTROPY_4X
		QUALITY_ULTRA:
			resolved_msaa = Viewport.MSAA_8X
			ssaa = Viewport.SCREEN_SPACE_AA_FXAA
			pos_shadow_size = 4096
			dir_shadow_size = 8192
			dir_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
			lod_threshold = 0.5
			ssao_on = true
			glow_on = true
			anisotropy = Viewport.ANISOTROPY_8X
		QUALITY_CUSTOM:
			resolved_msaa = Viewport.MSAA_4X
			ssaa = Viewport.SCREEN_SPACE_AA_FXAA if visual_effects_enabled else Viewport.SCREEN_SPACE_AA_DISABLED
			ssao_on = visual_effects_enabled
			glow_on = visual_effects_enabled
			match shadow_quality:
				"low":
					pos_shadow_size = 1024
					dir_shadow_size = 1024
					dir_shadow_mode = DirectionalLight3D.SHADOW_ORTHOGONAL
				"medium":
					pos_shadow_size = 2048
					dir_shadow_size = 2048
					dir_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS
				_:
					pos_shadow_size = 4096
					dir_shadow_size = 4096
					dir_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS

	match msaa_override:
		"off":
			resolved_msaa = Viewport.MSAA_DISABLED
		"2x":
			resolved_msaa = Viewport.MSAA_2X
		"4x":
			resolved_msaa = Viewport.MSAA_4X
		"8x":
			resolved_msaa = Viewport.MSAA_8X

	# Tilt-shift blur (VIS-UI-05) quality: cheap on High, a little smoother on Ultra.
	RenderingServer.camera_attributes_set_dof_blur_quality(
		RenderingServer.DOF_BLUR_QUALITY_MEDIUM if quality_preset == QUALITY_ULTRA else RenderingServer.DOF_BLUR_QUALITY_LOW,
		false
	)
	RenderingServer.camera_attributes_set_dof_blur_bokeh_shape(RenderingServer.DOF_BOKEH_CIRCLE)

	sub_viewport.msaa_3d = resolved_msaa
	sub_viewport.screen_space_aa = ssaa
	sub_viewport.positional_shadow_atlas_size = pos_shadow_size
	sub_viewport.mesh_lod_threshold = lod_threshold
	sub_viewport.anisotropic_filtering_level = anisotropy

	RenderingServer.directional_shadow_atlas_set_size(dir_shadow_size, true)
	if root_window != null:
		root_window.anisotropic_filtering_level = anisotropy

	if sun_light != null:
		sun_light.directional_shadow_mode = dir_shadow_mode
		sun_light.directional_shadow_blend_splits = (
			quality_preset != QUALITY_LOW and not (quality_preset == QUALITY_CUSTOM and shadow_quality == "low")
		)

	if world_env != null and world_env.environment != null:
		var env := world_env.environment
		env.ssao_enabled = ssao_on
		if ssao_on:
			env.ssao_radius = 0.85
			env.ssao_intensity = 1.15
		env.glow_enabled = glow_on
		if glow_on:
			env.glow_intensity = 0.25
			env.glow_strength = 0.65
			env.glow_bloom = 0.08

## Tilt-shift strength on wide views (VIS-UI-05): off on Low/Medium, subtle on High,
## a little more on Ultra; Custom follows "visual effects".
static func tilt_shift_for(preset: String, effects_enabled: bool = true) -> float:
	match preset:
		QUALITY_HIGH:
			return 1.0
		QUALITY_ULTRA:
			return 1.4
		QUALITY_CUSTOM:
			return 1.0 if effects_enabled else 0.0
	return 0.0

## Indoor depth of field (VIS-DOF-01): on from Medium up, off on Low; Custom follows
## "visual effects".
static func interior_dof_for(preset: String, effects_enabled: bool = true) -> float:
	match preset:
		QUALITY_LOW:
			return 0.0
		QUALITY_CUSTOM:
			return 1.0 if effects_enabled else 0.0
	return 1.0

static func interior_dof_samples_for(preset: String) -> int:
	match preset:
		QUALITY_MEDIUM:
			return 24
		QUALITY_ULTRA:
			return 48
	return 32

func get_runtime_summary(root_window: Window, sub_viewport: SubViewport) -> Dictionary:
	return {
		"render_style": render_style,
		"pixel_scale": pixel_scale,
		"display_mode": display_mode,
		"resolution_preset": resolution_preset,
		"quality_preset": quality_preset,
		"vsync_enabled": vsync_enabled,
		"max_fps": max_fps,
		"engine_max_fps": Engine.max_fps,
		"monitor_refresh_hz": get_monitor_refresh_rate(),
		"shadow_quality": shadow_quality,
		"render_scale": sub_viewport.scaling_3d_scale if sub_viewport != null else render_scale,
		"monitor_native": get_monitor_native_size(),
		"window_size": root_window.size if root_window != null else Vector2i.ZERO,
		"subviewport_size": sub_viewport.size if sub_viewport != null else Vector2i.ZERO,
		"msaa_3d": sub_viewport.msaa_3d if sub_viewport != null else 0,
		"screen_space_aa": sub_viewport.screen_space_aa if sub_viewport != null else 0,
		"scaling_3d_scale": sub_viewport.scaling_3d_scale if sub_viewport != null else 1.0,
	}

func _normalize_resolution_preset(raw: String) -> String:
	for p in RESOLUTION_PRESETS:
		if str(p["id"]) == raw:
			return raw
	return "native"

func _parse_resolution(raw: String) -> Vector2i:
	var parts := raw.split("x")
	if parts.size() != 2:
		return Vector2i.ZERO
	return Vector2i(int(parts[0]), int(parts[1]))
