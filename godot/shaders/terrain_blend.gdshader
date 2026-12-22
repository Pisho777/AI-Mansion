// Ground made of one continuous surface: painted lawn with procedural paths (PATH-PROC-01).
// The lawn is the same as lawn_ground.gdshader; the paths come from terrain_paths.gdshaderinc.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

#include "res://shaders/painted_lawn.gdshaderinc"
#include "res://shaders/terrain_paths.gdshaderinc"

varying vec3 v_world;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 xz = v_world.xz;
	float sunny;
	vec3 col = pl_lawn_color(xz, sunny);
	col = mix(col * 0.82, paint_cool * 0.6, 0.12) * (0.86 + pl_streaks(xz * 2.4) * 0.30);
	vec2 tilt = vec2(0.0);
	float rough = 0.95;
	float paved = tp_paths(xz, col, tilt, rough);
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = 0.25 * paved;
	NORMAL = normalize(NORMAL - (VIEW_MATRIX * vec4(tilt.x, 0.0, tilt.y, 0.0)).xyz);
}

void light() {
	float cloud = LIGHT_IS_DIRECTIONAL ? pl_cloud(v_world.xz) : 0.0;
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, cloud, 0.0, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
