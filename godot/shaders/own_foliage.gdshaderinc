// Body of own_foliage.gdshader and own_tree.gdshader.
#include "res://shaders/painted_lawn.gdshaderinc"
#include "res://shaders/plant_motion.gdshaderinc"

uniform float model_height = 4.0;
uniform float sway = 0.045;
uniform float flutter = 0.035;
uniform float leafy = 1.0; // 0 = bark
uniform float inertia = 0.45;
uniform float natural_freq = 0.80;

varying float v_h;
varying float v_cloud;
varying vec3 v_col;

void vertex() {
	float h = clamp(VERTEX.y / max(0.05, model_height), 0.0, 1.0);
	v_h = h;
	vec3 origin = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	vec3 wv = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 off = pm_offset(origin, wv, h, model_height, sway, flutter * leafy, inertia, natural_freq);
	VERTEX += inverse(mat3(MODEL_MATRIX)) * off;
	v_cloud = pl_cloud(origin.xz);
	// Vertex colours are painted in sRGB; COLOR.a is the light that reaches the leaf.
	v_col = pow(COLOR.rgb, vec3(2.2)) * COLOR.a;
	// Neighbouring plants of the same mesh differ a little in value and warmth.
	float id = pm_hash21(floor(origin.xz * 7.0));
	v_col *= mix(vec3(0.92, 0.94, 1.0), vec3(1.08, 1.04, 0.94), id);
}

void fragment() {
#ifdef SEE_THROUGH
	// A crown between the camera and the Master opens a soft hole, so the wood never hides
	// who is being played. grass_actor_0 is always the Master. Shadows stay whole.
	if (!IN_SHADOW_PASS && grass_actor_0.w > 0.01) {
		vec3 who = (VIEW_MATRIX * vec4(grass_actor_0.xyz + vec3(0.0, 0.6, 0.0), 1.0)).xyz;
		if (VERTEX.z > who.z - 0.2) {
			float open = smoothstep(2.3, 1.1, length(VERTEX.xy - who.xy));
			ivec2 g = ivec2(FRAGCOORD.xy) % 4;
			int q = g.x ^ g.y;
			float step4 = float((q & 1) * 8 + (g.y & 1) * 4 + (q & 2) + (g.y >> 1)) / 16.0;
			if (step4 < open * 0.95) {
				discard;
			}
		}
	}
#endif
	ALBEDO = v_col;
	// The crown normal holds for both faces of a leaf.
	NORMAL = FRONT_FACING ? NORMAL : -NORMAL;
	ROUGHNESS = 0.92;
}

void light() {
	pl_light(NORMAL, LIGHT, LIGHT_COLOR, ATTENUATION, v_cloud, 0.55 * leafy, VIEW, ALBEDO, LIGHT_IS_DIRECTIONAL, DIFFUSE_LIGHT);
}
