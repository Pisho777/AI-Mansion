// Painted box hedge (VIS-UI-06): the parterre and lot-border hedges were flat green
// boxes. Same palette and light model as the painted lawn (painted_lawn.gdshaderinc),
// plus leaf clumps, small light dabs and dark gaps between leaves, a sunlit top with
// a soft bevel on its edges and a darker, cooler base where the hedge meets the soil.
// Pure shading: the box geometry, collisions and draw calls stay the same.
shader_type spatial;
render_mode diffuse_burley, specular_disabled;

#include "res://shaders/painted_lawn.gdshaderinc"

// Half extents of the box in local space, set per mesh (set_instance_shader_parameter).
instance uniform vec3 half_size = vec3(0.5, 0.5, 0.5);

uniform float clump_scale = 2.4;
uniform float leaf_scale = 9.0;
uniform float base_dark : hint_range(0.0, 1.0) = 0.42;
uniform float top_light : hint_range(0.0, 1.0) = 0.22;
uniform float value : hint_range(0.3, 1.2) = 0.46; // the shaded inside, seen between leaves
uniform float bevel_width = 0.09;
uniform float bump_strength : hint_range(0.0, 1.0) = 0.45;

varying vec3 v_world;
varying vec3 v_local;
varying float v_cloud;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_local = VERTEX;
	v_cloud = pl_cloud(v_world.xz, TIME * wind_speed);
}

// World-space 2D coordinates on the face the fragment belongs to (triplanar by face).
vec2 face_uv(vec3 wn, vec3 wp) {
	vec3 a = abs(wn);
	if (a.y >= a.x && a.y >= a.z) {
		return wp.xz;
	}
	if (a.x >= a.z) {
		return wp.zy;
	}
	return wp.xy;
}

float leaves(vec2 p) {
	return pl_fbm(p * clump_scale) * 0.65 + pl_noise(p * leaf_scale) * 0.35;
}

void fragment() {
	vec3 wn = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec2 p = face_uv(wn, v_world);
	float top_face = smoothstep(0.6, 0.9, wn.y);

	// 0 at the foot of the hedge, 1 at its top.
	float hf = clamp(v_local.y / max(half_size.y, 0.01) * 0.5 + 0.5, 0.0, 1.0);

	float clumps = pl_fbm(p * clump_scale + vec2(11.0, -4.0));
	float fine = pl_noise(p * leaf_scale);

	// Palette shared with the lawn: deep green in the hollows, mid and light greens on
	// the clumps that catch the light.
	float sunny;
	vec3 field = pl_lawn_color(v_world.xz * 0.6, sunny);
	// Hedges read darker and denser than the lawn around them (clipped box foliage).
	vec3 col = mix(paint_deep * 0.80, mix(paint_deep, paint_mid, 0.65), smoothstep(0.30, 0.72, clumps));
	col = mix(col, field * 0.8, 0.15);
	col = mix(col, paint_mid, smoothstep(0.64, 0.88, clumps) * 0.35);

	// Dark gaps between leaves and small light dabs on leaf tips.
	float gap = smoothstep(0.70, 0.92, pl_noise(p * leaf_scale * 0.8 + vec2(33.0, 7.0)));
	col *= 1.0 - gap * 0.35;
	float dab = smoothstep(0.80, 0.95, fine);
	col = mix(col, mix(paint_light, paint_sun, 0.3 + sunny * 0.3), dab * 0.28);

	// Sunlit top and its bevel: the clipped top of a hedge reads lighter and warmer.
	col = mix(col, mix(paint_mid, paint_light, 0.6), top_face * top_light);
	vec2 edge_xz = half_size.xz - abs(v_local.xz);
	float top_edge = top_face * (1.0 - smoothstep(0.0, bevel_width, min(edge_xz.x, edge_xz.y)));
	float side_top = (1.0 - top_face) * smoothstep(1.0 - bevel_width / max(half_size.y * 2.0, 0.05), 1.0, hf);
	col = mix(col, paint_light, (top_edge + side_top) * 0.30);

	// Base in shade: darker and cooler where it meets the soil.
	float base = 1.0 - smoothstep(0.0, 0.55, hf);
	col = mix(col, paint_cool * 0.55, base * base_dark * 0.6);
	col *= 1.0 - base * base_dark * 0.5;

	// Leafy relief: bend the normal along the gradient of the leaf field.
	vec2 e = vec2(0.035, 0.0);
	float h0 = leaves(p);
	vec2 grad = vec2(leaves(p + e.xy) - h0, leaves(p + e.yx) - h0) / e.x;
	vec3 t1;
	vec3 t2;
	vec3 a = abs(wn);
	if (a.y >= a.x && a.y >= a.z) {
		t1 = vec3(1.0, 0.0, 0.0);
		t2 = vec3(0.0, 0.0, 1.0);
	} else if (a.x >= a.z) {
		t1 = vec3(0.0, 0.0, 1.0);
		t2 = vec3(0.0, 1.0, 0.0);
	} else {
		t1 = vec3(1.0, 0.0, 0.0);
		t2 = vec3(0.0, 1.0, 0.0);
	}
	vec3 bent = normalize(wn - (t1 * grad.x + t2 * grad.y) * bump_strength * 0.08);
	NORMAL = normalize((VIEW_MATRIX * vec4(bent, 0.0)).xyz);

	ALBEDO = col * value;
	ROUGHNESS = 0.95;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, 0.25, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
