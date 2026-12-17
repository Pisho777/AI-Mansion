// Wind for the nature models (trees, bushes, flowers) of the AI MANSION garden (VIS-E).
// Replaces the imported StandardMaterial3D of a nature model and keeps its texture,
// so the art does not change: only the motion and a soft painted shading are added.
// The whole plant leans with the shared gusts (same field as the grass), the canopy
// sways a little more and the leaves flutter. Trunks barely move at the base.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

global uniform vec2 wind_direction;
global uniform float wind_strength;
global uniform float wind_speed;
global uniform vec2 wind_scroll;
global uniform float wind_phase;
global uniform float wind_breeze_strength;
global uniform float wind_gust_strength;
global uniform float wind_strong_strength;
global uniform vec2 wind_gust_scroll;
global uniform vec2 wind_strong_scroll;
global uniform vec2 wind_gust_offset;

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

varying float v_h;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float value_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float foam_fbm2(vec2 p) {
	return value_noise(p) * 0.62 + value_noise(p * 2.15 + vec2(7.3, -4.1)) * 0.38;
}

float foam_front(vec2 p, vec2 dir, vec2 perp) {
	vec2 warp1 = vec2(foam_fbm2(p * 0.042 + vec2(11.4, -6.2)) - 0.5,
		foam_fbm2(p * 0.042 + vec2(-18.7, 9.1)) - 0.5) * 7.5;
	vec2 p2 = p + warp1;
	vec2 warp2 = vec2(value_noise(p2 * 0.14 + vec2(3.1, 8.7)) - 0.5,
		value_noise(p2 * 0.14 + vec2(-9.5, -2.4)) - 0.5) * 2.6;
	vec2 uv = vec2(dot(p2 + warp2, dir) * 0.068, dot(p2 + warp2, perp) * 0.042);
	float macro_front = foam_fbm2(uv);
	float tendril = value_noise((p2 + warp2) * 0.17);
	return smoothstep(0.36, 0.78, macro_front * 0.76 + tendril * 0.24);
}

void vertex() {
	float h = clamp(VERTEX.y / max(0.05, model_height), 0.0, 1.0);
	v_h = h;
	if (wind_strength > 0.001) {
		vec3 origin = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
		vec2 dir = normalize(wind_direction + vec2(0.0001));
		vec2 perp = vec2(-dir.y, dir.x);

		// 3-period ocean-foam wind field matching the lawn (no periodic sine wave bands).
		float gust_mask = foam_front(origin.xz - wind_gust_scroll + wind_gust_offset, dir, perp) * clamp(wind_gust_strength, 0.0, 2.5);
		float strong_mask = (0.36 + 0.64 * foam_front((origin.xz - wind_strong_scroll) * 0.80 + vec2(31.0, -17.0), dir, perp)) * clamp(wind_strong_strength, 0.0, 2.5);

		// Slow sway of the whole plant, de-phased per plant, synced with breeze, moderate gusts & strong surges.
		float phase = hash21(origin.xz) * 6.2831853;
		float w_strength = clamp(wind_strength, 0.0, 2.5);
		float breeze_w = clamp(wind_breeze_strength, 0.0, 2.5);
		float breeze_sway = (0.32 + 0.32 * sin(wind_phase * 0.72 + phase)) * breeze_w;
		float surge_lean = (gust_mask * 0.85 + strong_mask * 1.15) * (0.55 + 0.45 * w_strength);
		float curl_n = value_noise((origin.xz - wind_gust_scroll) * 0.12 + vec2(4.2, -7.1)) - 0.5;
		float cross_sway = (cos(wind_phase * 0.64 + phase * 1.2) * 0.65 + curl_n * 0.70)
			* (0.12 * breeze_w + 0.24 * (gust_mask + strong_mask));

		float world_h = h * model_height;
		float bend = pow(h, 2.0);
		vec3 off = (vec3(dir.x, 0.0, dir.y) * (breeze_sway + surge_lean) + vec3(perp.x, 0.0, perp.y) * cross_sway) * sway * world_h * bend;

		// Leaf flutter: small, fast, surging with gusts and strong winds.
		vec3 wv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
		float f1 = sin(wind_phase * 2.3 + wv.x * 2.3 + wv.z * 1.7 + phase);
		float f2 = sin(wind_phase * 3.1 + wv.y * 3.1 + wv.x * 1.1);
		float flutter_amp = 0.35 * breeze_w + 0.65 * (gust_mask + strong_mask * 1.15);
		off += vec3(f1, f2 * 0.6, f2) * flutter * leafy * h * (0.5 + 0.5 * w_strength) * flutter_amp;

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
