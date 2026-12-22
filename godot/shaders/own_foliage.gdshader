// Our own trees, bushes, hedges and flowers (VIS-EXT-01), built by own_foliage.gd.
// Every leaf and petal is real geometry (no alpha cut-outs), so edges stay clean with
// MSAA and nothing shimmers. The colour is in the vertices; NORMAL is the soft normal of
// the whole crown, not of the leaf, which is what gives the painted, rounded volume.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_disabled;

#include "res://shaders/own_foliage.gdshaderinc"
