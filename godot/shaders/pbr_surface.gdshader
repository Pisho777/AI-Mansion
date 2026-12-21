// Textured floors (BK-ASSETS): colour, normal and roughness maps drawn in world space
// with the same projection as stylized_surface.gdshader, so slabs of any size keep the
// scale and neighbouring rooms line up. One projection (dominant axis), three samples.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

uniform sampler2D color_map : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_map : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rough_map : hint_roughness_r, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tile = 1.0; // metres covered by one repeat
uniform vec3 tint = vec3(1.0);
uniform float bump = 1.0;
uniform float roughness_scale = 1.0;
uniform float specular_amount = 0.4;

varying vec3 v_world;
varying vec3 v_wnormal;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_wnormal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 n = abs(v_wnormal);
	vec2 p;
	vec3 right;
	vec3 up;
	if (n.y >= n.x && n.y >= n.z) {
		p = v_world.xz;
		right = vec3(1.0, 0.0, 0.0);
		up = vec3(0.0, 0.0, -1.0);
	} else if (n.x >= n.z) {
		p = vec2(v_world.z, -v_world.y);
		right = vec3(0.0, 0.0, 1.0);
		up = vec3(0.0, 1.0, 0.0);
	} else {
		p = vec2(v_world.x, -v_world.y);
		right = vec3(1.0, 0.0, 0.0);
		up = vec3(0.0, 1.0, 0.0);
	}
	vec2 uv = p / tile;
	// Soft, wide changes of tone hide the repetition across a large room.
	float wide = vnoise(p * 0.55) * 0.6 + vnoise(p * 1.7 + 11.0) * 0.4;
	ALBEDO = texture(color_map, uv).rgb * tint * mix(0.90, 1.08, wide);

	vec2 d = (texture(normal_map, uv).xy * 2.0 - 1.0) * bump;
	vec3 r = (VIEW_MATRIX * vec4(right, 0.0)).xyz;
	vec3 u = (VIEW_MATRIX * vec4(up, 0.0)).xyz;
	NORMAL = normalize(NORMAL + r * d.x + u * d.y);
	ROUGHNESS = clamp(texture(rough_map, uv).r * roughness_scale, 0.05, 1.0);
	SPECULAR = specular_amount;
}
