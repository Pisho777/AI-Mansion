// Painted grass tufts for the AI MANSION lawn (VIS-B, repainted in VIS-GRASS).
// One MultiMesh per 12 x 12 m block draws thousands of tufts in a single draw call.
//
// Look: every tuft takes its colour from the painted lawn field at its root (the same
// field the ground under it uses), so tufts melt into the soil like brush strokes; the
// blade only adds a lighter, warmer tip. Light wraps softly and shadows turn cool.
// Motion: travelling wind waves (the whole lawn ripples in bands), per-tuft flutter,
// and tufts part around nearby characters.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

uniform float bend_amount = 0.26;
uniform float tip_lift : hint_range(0.0, 1.0) = 0.45;
// Wild lots: drier, more ochre tips.
uniform float wildness : hint_range(0.0, 1.0) = 0.0;
uniform float fleck_rate : hint_range(0.0, 0.2) = 0.045;
uniform float actor_bend = 0.55;

varying float v_height;
varying vec3 v_root;
varying float v_variation;
varying float v_cloud;
varying float v_wave;
varying float v_fleck;
varying vec3 v_ground;
varying float v_sunny;

void vertex() {
	// COLOR.r: 0 at the root, 1 at the blade tip; COLOR.g: blade id 0..1 (GrassTuftMesh).
	float h = COLOR.r;
	v_height = h;
	v_variation = INSTANCE_CUSTOM.r;
	vec3 root = MODEL_MATRIX[3].xyz;
	v_root = root;
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;

	vec2 dir = pl_wind_dir();
	vec2 perp = vec2(-dir.y, dir.x);
	float t = TIME * wind_speed;
	float phase = INSTANCE_CUSTOM.b * 6.2831853 + pl_noise(root.xz * 0.31) * 4.5;
	// Big travelling waves: bands perpendicular to the wind sweep across the lawn.
	float along = dot(root.xz, dir);
	float wave = sin(along * 0.42 - t * 1.6 + pl_noise(root.xz * 0.08) * 3.0 + phase * 0.25) * 0.5 + 0.5;
	float gust = smoothstep(0.15, 0.95, pl_noise(root.xz * 0.05 - dir * t * 0.5));
	wave = wave * (0.35 + 0.65 * gust);
	v_wave = wave;
	// Small, fast flutter + secondary cross-wind sway, de-phased per tuft and blade.
	float flutter = sin(t * 2.4 + phase + COLOR.g * 9.0 + world.x * 0.9 + world.z * 0.7);
	float cross_sway = sin(t * 1.75 + phase * 1.37 + dot(root.xz, perp) * 0.38) * (0.28 + 0.42 * wave);
	float bend = wind_strength * (0.20 + 0.85 * wave) + wind_strength * flutter * 0.10;
	float k = bend_amount * h * h * INSTANCE_CUSTOM.g;
	vec3 offset_world = (vec3(dir.x, 0.0, dir.y) * bend + vec3(perp.x, 0.0, perp.y) * (wind_strength * cross_sway * 0.32)) * k;
	offset_world.y = -bend * bend * k * 0.30;

	// Characters part the grass: push outward and press down.
	vec3 push = pl_actors_push(root);
	float press = clamp(push.z, 0.0, 1.0);
	offset_world.xz += push.xy * actor_bend * h * INSTANCE_CUSTOM.g;
	offset_world.y -= press * 0.55 * h * h * INSTANCE_CUSTOM.g * 0.35;

	// Exact inverse linear transform so per-tuft tilt and non-uniform scale deform accurately.
	VERTEX += inverse(mat3(MODEL_MATRIX)) * offset_world;
	// Normals lean up a lot: the lawn is lit like one painted surface, with a little
	// per-blade facing left for texture.
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.86));
	v_cloud = pl_cloud(root.xz, TIME * wind_speed);
	// The painted field is evaluated once per vertex (constant per tuft): cheap and coherent.
	float sunny;
	v_ground = pl_lawn_color(root.xz, sunny);
	v_sunny = sunny;
	// A few blades carry a tiny yellow fleck at the tip (fallen petals, seed heads).
	v_fleck = step(1.0 - fleck_rate, fract(INSTANCE_CUSTOM.b * 37.0 + COLOR.g * 11.0));
}

void fragment() {
	vec3 ground = v_ground;
	float sunny = v_sunny;
	float h = v_height;
	// Root: darker and cooler, like the shade inside the tuft. Tip: lifted, warmer.
	vec3 root_col = mix(ground * 0.70, paint_cool * 0.62, 0.20);
	vec3 tip_col = mix(ground, mix(paint_light, paint_sun, 0.35 + sunny * 0.5), tip_lift);
	tip_col = mix(tip_col, paint_dry, wildness * 0.45);
	vec3 col = mix(root_col, ground, smoothstep(0.0, 0.45, h));
	col = mix(col, tip_col, smoothstep(0.40, 1.0, h));
	// Wind waves catch the light: the bending band is brighter (sheen on the lawn).
	col *= 1.0 + v_wave * h * 0.14 * wind_strength;
	// Per-tuft value shift, subtle.
	col *= mix(0.94, 1.05, v_variation);
	col = mix(col, vec3(0.98, 0.86, 0.30), v_fleck * smoothstep(0.85, 1.0, h) * 0.85);
	ALBEDO = col;
	// Both faces keep the up-leaning normal (Godot flips it on back faces, which
	// turned the far side of each blade dark).
	NORMAL = FRONT_FACING ? NORMAL : -NORMAL;
	ROUGHNESS = 0.9;
	BACKLIGHT = col * 0.30 * h;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, v_height, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
