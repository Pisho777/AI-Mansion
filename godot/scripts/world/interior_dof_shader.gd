extends RefCounted

## Compute shader of InteriorDofEffect (VIS-DOF-01), compiled when the game starts. It is
## text here and not a .glsl file because Godot skips the .glsl importer in headless mode,
## which is how this project is imported and exported: the file would be missing in builds.

const SOURCE := """#version 450

// Blur of the outdoor area while the camera is inside a building (VIS-DOF-01).
// The camera is orthographic and isometric, so depth alone cannot tell the garden from
// the house. Each pixel is taken back to its world position and blurred by how far it
// is, on the ground plane, from the building the camera is in.
//   mode 0: scene colour + blur amount -> half resolution
//   mode 1: disc blur at half resolution, only gathering outdoor pixels
//   mode 2: blend over the full-resolution scene colour

layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;

#define MAX_RECTS 16

layout(set = 0, binding = 0) uniform sampler2D src_tex;
layout(set = 0, binding = 1) uniform sampler2D depth_tex;
layout(rgba16f, set = 0, binding = 2) uniform restrict image2D dst_img;
layout(set = 0, binding = 3, std140) uniform Buildings {
	vec4 rects[MAX_RECTS]; // min_x, min_z, max_x, max_z
} buildings;

layout(push_constant, std430) uniform Params {
	vec4 cam_x;    // world X of a view position: dot(cam_x, vec4(view, 1))
	vec4 cam_z;    // world Z
	vec4 lens;     // half width, half height (metres), depth scale, depth offset
	vec4 blur;     // amount 0..1, radius (half-res pixels), ramp start, ramp end (metres)
	ivec4 info;    // mode, rect count, sample count, unused
	ivec4 size;    // full width, full height, dst width, dst height
} p;

float outdoor_amount(ivec2 px) {
	px = clamp(px, ivec2(0), p.size.xy - 1);
	float d = texelFetch(depth_tex, px, 0).r;
	vec2 ndc = (vec2(px) + 0.5) / vec2(p.size.xy) * 2.0 - 1.0;
	// Orthographic: depth is linear in view Z.
	vec4 view = vec4(ndc.x * p.lens.x, -ndc.y * p.lens.y, (d - p.lens.w) / p.lens.z, 1.0);
	vec2 world = vec2(dot(p.cam_x, view), dot(p.cam_z, view));
	float dist = 1e6;
	for (int i = 0; i < p.info.y; i++) {
		vec4 r = buildings.rects[i];
		vec2 q = max(max(r.xy - world, world - r.zw), vec2(0.0));
		dist = min(dist, length(q));
	}
	return smoothstep(p.blur.z, p.blur.w, dist) * p.blur.x;
}

void main() {
	ivec2 px = ivec2(gl_GlobalInvocationID.xy);
	if (any(greaterThanEqual(px, p.size.zw))) {
		return;
	}

	if (p.info.x == 0) {
		vec3 sum = vec3(0.0);
		float weight = 0.0;
		float amount = 0.0;
		for (int i = 0; i < 4; i++) {
			ivec2 q = min(px * 2 + ivec2(i & 1, i >> 1), p.size.xy - 1);
			float a = outdoor_amount(q);
			// Lamps and sun glints are capped so they do not turn into flickering discs.
			vec3 c = min(texelFetch(src_tex, q, 0).rgb, vec3(8.0));
			sum += c * (a + 0.0001);
			weight += a + 0.0001;
			amount += a * 0.25;
		}
		imageStore(dst_img, px, vec4(sum / weight, amount));
		return;
	}

	vec2 texel = 1.0 / vec2(p.size.zw);
	vec2 uv = (vec2(px) + 0.5) * texel;

	if (p.info.x == 1) {
		vec4 center = textureLod(src_tex, uv, 0.0);
		// A texel at the edge of the house still needs outdoor colour for the blend.
		float radius = max(center.a * p.blur.y, 1.0);
		vec3 sum = center.rgb * (center.a + 0.0001);
		float weight = center.a + 0.0001;
		for (int i = 0; i < p.info.z; i++) {
			float r = sqrt((float(i) + 0.5) / float(p.info.z)) * radius;
			float t = float(i) * 2.39996323;
			vec4 s = textureLod(src_tex, uv + vec2(cos(t), sin(t)) * r * texel, 0.0);
			// Indoor pixels weigh nothing: the sharp house never smears into the garden.
			sum += s.rgb * s.a;
			weight += s.a;
		}
		imageStore(dst_img, px, vec4(sum / weight, center.a));
		return;
	}

	float amount = outdoor_amount(px);
	if (amount <= 0.002) {
		return;
	}
	vec4 sharp = imageLoad(dst_img, px);
	vec3 soft = textureLod(src_tex, uv, 0.0).rgb;
	imageStore(dst_img, px, vec4(mix(sharp.rgb, soft, smoothstep(0.0, 0.35, amount)), sharp.a));
}
"""
