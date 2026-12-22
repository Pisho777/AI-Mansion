// Planted soil (VIS-EXT-01): dark, soft earth with crumbs, moss creeping in and an edge
// that dissolves into the lawn instead of stopping in a straight line.
shader_type spatial;
render_mode diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

uniform vec4 rect = vec4(0.0, 0.0, 1.0, 1.0); // centre xz, half size xz
uniform float fade = 0.0; // metres of lawn that creep over the edge (0 = none)
uniform vec3 earth_dark : source_color = vec3(0.21, 0.14, 0.10);
uniform vec3 earth : source_color = vec3(0.33, 0.23, 0.16);
uniform vec3 earth_light : source_color = vec3(0.45, 0.33, 0.22);
uniform vec3 moss : source_color = vec3(0.30, 0.42, 0.17);

varying vec3 v_world;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

float clods(vec2 p) {
	return pl_noise(p * 9.0) * 0.55 + pl_noise(p * 21.0 + 5.0) * 0.45;
}

void fragment() {
	vec2 p = v_world.xz;
	float broad = pl_fbm(p * 0.9);
	float crumb = clods(p);
	vec3 col = mix(earth_dark, earth, smoothstep(0.25, 0.70, broad * 0.5 + crumb * 0.5));
	col = mix(col, earth_light, smoothstep(0.62, 0.86, crumb) * 0.55);
	col = mix(col, moss, smoothstep(0.52, 0.74, pl_fbm(p * 1.7 + vec2(31.0, 8.0))) * 0.45);
	if (fade > 0.0) {
		vec2 q = rect.zw - abs(p - rect.xy);
		float d = min(q.x, q.y) + (pl_fbm(p * 3.2) - 0.5) * fade * 1.6;
		float sunny;
		col = mix(pl_lawn_color(p, sunny) * 0.80, col, smoothstep(fade * 0.15, fade, d));
	}
	// Soft relief from the clods.
	float e = 0.03;
	vec2 g = vec2(clods(p + vec2(e, 0.0)) - crumb, clods(p + vec2(0.0, e)) - crumb) / e;
	vec3 n_w = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz + vec3(-g.x, 0.0, -g.y) * 0.035);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_w, 0.0)).xyz);
	ALBEDO = col;
	ROUGHNESS = 0.97;
}

void light() {
	float cloud = LIGHT_IS_DIRECTIONAL ? pl_cloud(v_world.xz) : 0.0;
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, cloud, 0.0, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
