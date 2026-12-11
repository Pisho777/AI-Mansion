// Stylized grass tufts for the AI MANSION lawn (VIS-B).
// One MultiMesh per 12 x 12 m block draws thousands of tufts in a single draw call.
// Wind is computed here (no per-tuft nodes or animations): a slow world-space gust
// field makes neighbouring tufts move together and a small flutter adds life.
// Painted look: base-to-tip gradient, soft patches of colour, light translucency.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

global uniform vec2 wind_direction;
global uniform float wind_strength;
global uniform float wind_speed;

uniform vec3 base_color : source_color = vec3(0.30, 0.50, 0.20);
uniform vec3 mid_color : source_color = vec3(0.44, 0.66, 0.27);
uniform vec3 tip_color : source_color = vec3(0.72, 0.85, 0.42);
uniform vec3 dry_color : source_color = vec3(0.78, 0.74, 0.40);
uniform vec3 cool_color : source_color = vec3(0.24, 0.52, 0.40);
uniform float bend_amount = 0.22;
uniform float patch_scale = 0.055;
uniform float translucency = 0.35;

varying float v_height;
varying vec3 v_world;
varying float v_variation;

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

void vertex() {
	// COLOR.r: 0 at the root, 1 at the blade tip (set by GrassTuftMesh).
	float h = COLOR.r;
	v_height = h;
	v_variation = INSTANCE_CUSTOM.r;
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_world = world;

	vec2 dir = normalize(wind_direction + vec2(0.0001));
	float t = TIME * wind_speed;
	// Large gusts travel along the wind direction; neighbours share them.
	float gust = value_noise(world.xz * 0.06 - dir * t * 0.45);
	gust = smoothstep(0.15, 0.95, gust);
	// Small, fast flutter, de-phased per tuft.
	float flutter = sin(t * 2.1 + INSTANCE_CUSTOM.b * 6.2831 + world.x * 0.8 + world.z * 0.6) * 0.5 + 0.5;
	float bend = wind_strength * (0.18 + 0.82 * gust) + wind_strength * flutter * 0.18;
	float k = bend_amount * h * h * INSTANCE_CUSTOM.g;
	vec3 offset_world = vec3(dir.x, 0.0, dir.y) * bend * k;
	offset_world.y = -bend * bend * k * 0.35;
	// MultiMesh instances only rotate around Y and scale uniformly: M^-1 v = M^T v / s^2.
	float s2 = max(0.0001, dot(MODEL_MATRIX[0].xyz, MODEL_MATRIX[0].xyz));
	VERTEX += (vec4(offset_world, 0.0) * MODEL_MATRIX).xyz / s2;
	// Soft, ground-like lighting: normals lean up so blades never turn black.
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.65));
}

void fragment() {
	float patch = value_noise(v_world.xz * patch_scale);
	float fine = value_noise(v_world.xz * 0.9);
	vec3 col = mix(base_color, mid_color, smoothstep(0.0, 0.55, v_height));
	col = mix(col, tip_color, smoothstep(0.45, 1.0, v_height));
	// Patches: a few sun-dried and a few cool, lush areas.
	col = mix(col, dry_color * mix(0.85, 1.0, v_height), smoothstep(0.62, 0.92, patch) * 0.45);
	col = mix(col, cool_color * mix(0.8, 1.05, v_height), smoothstep(0.38, 0.08, patch) * 0.35);
	// Per-tuft hue and value shift, very subtle.
	col *= mix(0.88, 1.08, v_variation) * mix(0.96, 1.03, fine);
	ALBEDO = col;
	ROUGHNESS = 0.82;
	SPECULAR = 0.25;
	BACKLIGHT = vec3(translucency) * col * v_height;
	// Darker roots fake contact occlusion with the soil.
	AO = mix(0.72, 1.0, smoothstep(0.0, 0.35, v_height));
	AO_LIGHT_AFFECT = 0.6;
}
