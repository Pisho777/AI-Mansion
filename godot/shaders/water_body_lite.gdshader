// Water body, low quality (ENV-WIND-WATER). Same waves, wind response and caustics
// as water_body.gdshader, but no screen or depth copies: the depth comes from the
// per-instance `water_depth` (pool: rim to floor), transparency is plain alpha.
shader_type spatial;
render_mode blend_mix, cull_back, depth_draw_opaque;

#include "res://shaders/water_common.gdshaderinc"

// Metres from the surface to the floor under this water mesh.
instance uniform float water_depth = 1.4;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec2 wdir;
	vec4 wind = wb_wind_at(v_world.xz, wdir);
	v_wind = wind;
	v_wdir = wdir;
	VERTEX.y += wb_swell(v_world.xz, wind, wdir, wb_time()).x;
}

void fragment() {
	float t = wb_time();
	vec3 n_w = wb_normal(v_world.xz, v_wind, v_wdir, t);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_w, 0.0)).xyz);
	vec3 up_v = normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	float cos_v = max(abs(dot(VIEW, up_v)), 0.25);
	float thickness = water_depth / cos_v;
	vec3 trans = exp(-absorption * thickness / clarity);
	float trans_avg = (trans.r + trans.g + trans.b) / 3.0;
	ALBEDO = mix(scatter_color, shallow_tint, trans_avg * 0.6);
	ALPHA = clamp(1.0 - trans_avg * 0.82, 0.35, 0.95);
	ROUGHNESS = 0.05;
	METALLIC = 0.0;
	SPECULAR = 0.5;
	v_caustic = wb_caustics(v_world.xz, water_depth, n_w, t, v_wind) * trans_avg;
	v_caustic_tint = shallow_tint;
}

void light() {
	float sun_height = dot(LIGHT, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
	float ndl = clamp((dot(NORMAL, LIGHT) + 0.3) / 1.3, 0.0, 1.0);
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * ndl / PI;
	SPECULAR_LIGHT += wb_light(NORMAL, LIGHT, VIEW, LIGHT_COLOR, ATTENUATION, LIGHT_IS_DIRECTIONAL, sun_height, v_caustic, v_caustic_tint);
}
