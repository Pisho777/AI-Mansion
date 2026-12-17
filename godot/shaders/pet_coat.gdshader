shader_type spatial;
render_mode cull_back, diffuse_burley, specular_schlick_ggx;

// Customisable pet coat (character creator). The pet GLBs carry, per vertex:
//   COLOR.r accent mask (muzzle, chest, belly, paws, tail tip)
//   COLOR.g colour-point mask (ears, face, paws, tail)
//   COLOR.b inner ear
//   UV / UV2 the rest position (x + 0.5, y + 0.5 with V flipped; z), so patterns stay put
//   on the body while the skeleton moves. See scripts/art/pets3d/build_pet.py.

uniform vec3 coat_color : source_color = vec3(0.79, 0.58, 0.35);
uniform vec3 accent_color : source_color = vec3(0.96, 0.92, 0.85);
uniform vec3 pattern_color : source_color = vec3(0.35, 0.23, 0.14);
uniform vec3 inner_ear_color : source_color = vec3(0.93, 0.66, 0.68);
uniform int pattern_type = 1; // 0 solid, 1 bicolor, 2 tabby, 3 spots, 4 points
uniform float pattern_scale = 1.0;
uniform float fur_roughness = 0.86;
uniform float rim_strength = 0.28;
uniform vec3 tint : source_color = vec3(1.0);

varying vec3 rest_pos;
varying vec4 masks;

void vertex() {
	rest_pos = vec3(UV.x - 0.5, 0.5 - UV.y, UV2.x);
	masks = COLOR;
}

float hash3(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float vnoise(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
		f.z);
}

void fragment() {
	vec3 col = coat_color;
	float accent = clamp(masks.r, 0.0, 1.0);
	float points = clamp(masks.g, 0.0, 1.0);
	float inner = clamp(masks.b, 0.0, 1.0);
	float s = max(pattern_scale, 0.05);

	if (pattern_type == 1 || pattern_type == 2 || pattern_type == 3) {
		col = mix(col, accent_color, smoothstep(0.25, 0.75, accent));
	}
	if (pattern_type == 2) {
		// tabby: wavy bands across the body, broken by noise, off the light parts
		float n = vnoise(rest_pos * 22.0 * s);
		float band = sin((rest_pos.y + rest_pos.z * 0.45 + abs(rest_pos.x) * 0.25) * 78.0 * s + n * 4.0);
		float m = smoothstep(0.25, 0.6, band) * (1.0 - smoothstep(0.15, 0.6, accent));
		col = mix(col, pattern_color, m * 0.92);
	} else if (pattern_type == 3) {
		float n = vnoise(rest_pos * 26.0 / s) * 0.7 + vnoise(rest_pos * 61.0 / s) * 0.3;
		float m = smoothstep(0.6, 0.64, n);
		col = mix(col, pattern_color, m);
	} else if (pattern_type == 4) {
		col = mix(col, pattern_color, smoothstep(0.15, 0.85, points));
	}
	col = mix(col, inner_ear_color, smoothstep(0.1, 0.7, inner));

	ALBEDO = col * tint;
	ROUGHNESS = fur_roughness;
	SPECULAR = 0.28;
	RIM = rim_strength;
	RIM_TINT = 0.55;
}
