// Water body (ENV-WIND-WATER): pools now, any flat water later (lakes, reflecting
// pools, fountain basins). Full quality: sees the real floor through the water.
//   - transparency from the real water thickness (depth buffer), so steps are clear,
//     the deep end turquoise, and grazing views get deeper;
//   - light refraction of what is under the surface, never of what is above it;
//   - caustics projected on the real submerged geometry (steps get the brightest);
//   - waves and ripples driven by WorldWind (see water_common.gdshaderinc).
// Cost: one screen/depth copy for the viewport, ~25 noise taps per water pixel.
shader_type spatial;
render_mode cull_back, depth_draw_opaque;

#include "res://shaders/water_common.gdshaderinc"

uniform sampler2D screen_tex : hint_screen_texture, filter_linear_mipmap, repeat_disable;
uniform sampler2D depth_tex : hint_depth_texture, filter_nearest, repeat_disable;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec2 wdir;
	vec4 wind = wb_wind_at(v_world.xz, wdir);
	v_wind = wind;
	v_wdir = wdir;
	VERTEX.y += wb_swell(v_world.xz, wind, wdir, wb_time()).x;
}

vec3 view_from_depth(vec2 uv, float raw, mat4 inv_proj) {
	vec4 v = inv_proj * vec4(uv * 2.0 - 1.0, raw, 1.0);
	return v.xyz / v.w;
}

void fragment() {
	float t = wb_time();
	vec3 n_w = wb_normal(v_world.xz, v_wind, v_wdir, t);
	NORMAL = normalize((VIEW_MATRIX * vec4(n_w, 0.0)).xyz);

	// What is behind the surface, bent by the waves (but never something above water).
	float quality = clamp(water_quality, 0.0, 1.0);
	vec3 v_floor = view_from_depth(SCREEN_UV, textureLod(depth_tex, SCREEN_UV, 0.0).r, INV_PROJECTION_MATRIX);
	float thick0 = max(VERTEX.z - v_floor.z, 0.0);
	vec2 ruv = SCREEN_UV + NORMAL.xy * refraction_strength * clamp(thick0, 0.0, 1.5) * (0.4 + 0.6 * quality);
	vec3 v_ref = view_from_depth(ruv, textureLod(depth_tex, ruv, 0.0).r, INV_PROJECTION_MATRIX);
	if (v_ref.z > VERTEX.z - 0.01) {
		ruv = SCREEN_UV;
		v_ref = v_floor;
	}
	float thickness = max(VERTEX.z - v_ref.z, 0.0);
	vec3 floor_w = (INV_VIEW_MATRIX * vec4(v_ref, 1.0)).xyz;
	float below = max(v_world.y - floor_w.y, 0.0);
	vec3 refr = textureLod(screen_tex, ruv, 0.0).rgb;

	// Beer-Lambert along the view path: transparency follows the real depth.
	vec3 trans = exp(-absorption * thickness / clarity);
	float trans_avg = (trans.r + trans.g + trans.b) / 3.0;
	float nv = clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);

	// In-scattered colour is lit by the scene lights (ALBEDO); the floor seen through
	// the water is already lit (EMISSION), so it only loses what the water absorbs.
	ALBEDO = scatter_color * (1.0 - trans_avg);
	vec3 seen = refr * trans * mix(vec3(1.0), shallow_tint, 0.18);
	// Thin waterline where the surface meets walls and the top step.
	float contact = (1.0 - smoothstep(0.0, 0.05, below)) * 0.18;
	EMISSION = (seen + vec3(contact)) * (1.0 - fres);
	ROUGHNESS = 0.04;
	METALLIC = 0.0;
	SPECULAR = 0.5;

	v_caustic = wb_caustics(floor_w.xz, below, n_w, t, v_wind) * step(0.002, below);
	v_caustic_tint = trans * shallow_tint;
}

void light() {
	float sun_height = dot(LIGHT, normalize((VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
	// Soft wrapped diffuse for the scattered colour.
	float ndl = clamp((dot(NORMAL, LIGHT) + 0.3) / 1.3, 0.0, 1.0);
	DIFFUSE_LIGHT += LIGHT_COLOR * ATTENUATION * ndl / PI;
	SPECULAR_LIGHT += wb_light(NORMAL, LIGHT, VIEW, LIGHT_COLOR, ATTENUATION, LIGHT_IS_DIRECTIONAL, sun_height, v_caustic, v_caustic_tint);
}
