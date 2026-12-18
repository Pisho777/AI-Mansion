// Wind for the nature models (trees, bushes, flowers) of the AI MANSION garden (VIS-E).
// Replaces the imported StandardMaterial3D of a nature model and keeps its texture,
// so the art does not change: only the motion and a soft painted shading are added.
// The whole plant leans with the shared WorldWind fronts (same field as the grass and
// the water), with inertia and recoil, the canopy swings slowly and the leaves rustle.
// Trunks barely move at the base.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

#include "res://shaders/wind_field.gdshaderinc"

uniform sampler2D albedo_texture : source_color, filter_linear_mipmap, repeat_enable;
uniform vec4 albedo_color : source_color = vec4(1.0);
uniform float alpha_scissor = 0.5;
// Model-space height of the plant (top of the mesh AABB), so 0 = ground, 1 = top.
uniform float model_height = 4.0;
// How far the top leans in a full gust, in metres per metre of height.
uniform float sway = 0.05;
// Leaf flutter amplitude in metres (0 for bark).
uniform float flutter = 0.03;
// 0 = bark (opaque, no translucency), 1 = leaves / petals.
uniform float leafy = 1.0;
uniform float translucency = 0.3;
// Painted shading: the lower canopy is a little darker and cooler.
uniform vec3 shade_tint : source_color = vec3(0.78, 0.86, 0.84);
// Inertia (s): heavier plants answer a passing front later (tree 0.55, bush 0.3).
uniform float inertia = 0.45;
// Natural sway frequency in wind_phase units (tree canopies swing slowly).
uniform float natural_freq = 0.80;

varying float v_h;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

void vertex() {
	float h = clamp(VERTEX.y / max(0.05, model_height), 0.0, 1.0);
	v_h = h;
	if (wind_strength > 0.001) {
		vec3 origin = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
		// Same WorldWind 3 fronts as the lawn (pl_wind_field / wind_strong_strength),
		// sampled with this plant's inertia. A second, later sample gives the recoil:
		// when the front arrives the crown overshoots a little, when it leaves the crown
		// swings back past rest and settles.
		float g_now = wf_gust_front(origin.xz, inertia) * clamp(wind_gust_strength, 0.0, 2.5);
		float s_now = wf_strong_front(origin.xz, inertia) * clamp(wind_strong_strength, 0.0, 2.5);
		float push = g_now * 0.85 + s_now * 1.15;
		// (Both front functions return 0 at once while their period is idle.)
		float g_late = wf_gust_front(origin.xz, inertia + 0.9) * clamp(wind_gust_strength, 0.0, 2.5);
		float s_late = wf_strong_front(origin.xz, inertia + 0.9) * clamp(wind_strong_strength, 0.0, 2.5);
		float recoil = push - (g_late * 0.85 + s_late * 1.15);
		vec2 dir = wf_lean_dir(g_now, s_now);
		vec2 perp = vec2(-dir.y, dir.x);
		float w_strength = clamp(wind_strength, 0.0, 2.5);
		float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5) * wf_breeze_patch(origin.xz);

		// Coherent, damped swing: one natural frequency per kind, phase from the shared
		// spatial field plus a small per-plant offset (neighbours sway nearly together).
		float phase = wf_phase(origin.xz) + (hash21(origin.xz) - 0.5) * 1.2;
		float t = wind_phase * natural_freq;
		float lean = 0.35 * breeze_w + push * (0.55 + 0.45 * w_strength) + recoil * 0.55;
		float amp = 0.30 * breeze_w + 0.30 * g_now + 0.45 * s_now;
		float swing = sin(t + phase);
		float cross_swing = sin(t * 0.81 + phase * 1.3 + 1.1);

		float world_h = h * model_height;
		float bend = pow(h, 2.0);
		vec3 off = (vec3(dir.x, 0.0, dir.y) * (lean + amp * swing) + vec3(perp.x, 0.0, perp.y) * (amp * 0.45 * cross_swing)) * sway * world_h * bend;

		// Leaf flutter: slow and broad (leaves within half a metre move together), so the
		// crown rustles instead of vibrating; it grows with the fronts, not with time.
		vec3 wv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
		float f1 = sin(wind_phase * 2.4 + dot(wv, vec3(0.55, 0.35, 0.45)) + phase);
		float f2 = sin(wind_phase * 1.9 + dot(wv, vec3(-0.40, 0.60, 0.50)) + phase * 0.7);
		float flutter_amp = 0.30 * breeze_w + 0.75 * g_now + 0.95 * s_now;
		off += vec3(f1, f2 * 0.5, f2) * flutter * leafy * h * flutter_amp;

		VERTEX += inverse(mat3(MODEL_MATRIX)) * off;
	}
}

void fragment() {
	vec4 tex = texture(albedo_texture, UV) * albedo_color;
	if (tex.a < alpha_scissor) {
		discard;
	}
	vec3 col = tex.rgb * COLOR.rgb;
	// Lower canopy in soft shade, upper canopy catching the light.
	col *= mix(shade_tint, vec3(1.04), smoothstep(0.1, 0.85, v_h) * leafy + (1.0 - leafy));
	ALBEDO = col;
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
	BACKLIGHT = vec3(translucency * leafy) * col;
}
