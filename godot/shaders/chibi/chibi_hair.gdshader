shader_type spatial;
// COLOR.r root..tip, COLOR.g tone of the lock, COLOR.b highlight band.
render_mode cull_back, diffuse_lambert, specular_disabled;
#include "res://shaders/chibi/chibi_cel.gdshaderinc"

uniform vec3 base_color : source_color = vec3(0.45, 0.30, 0.24);
uniform vec3 tip_color : source_color = vec3(0.55, 0.38, 0.30);
uniform float shine : hint_range(0.0, 1.0) = 0.35;

void fragment() {
	vec3 col = mix(base_color, tip_color, smoothstep(0.35, 1.0, COLOR.r));
	col *= 0.93 + 0.14 * COLOR.g;
	float facing = pow(clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.0);
	float band = smoothstep(0.35, 0.75, COLOR.b * facing);
	ALBEDO = mix(col, mix(col, vec3(1.0), 0.55), band * shine);
	ROUGHNESS = 0.8;
}
