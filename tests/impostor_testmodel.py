# Builds the test model for tests/blender-impostor.test.mjs (known dimensions, measurable analytically):
#   body: box 0.4 (X) × 0.3 (high) × 0.2 (deep) m, bottom at y = 0, material "body" with a colour TEXTURE (0.8, 0.2, 0.1) sRGB
#   head: sphere radius 0.12 m, centre (0, 0.42, 0), 64 × 32 segments, smooth, material "head" colour (0.1, 0.6, 0.15) linear
#   hat: box 0.08 × 0.04 × 0.08 m, y 0.54 … 0.58, material "hat" colour (0.1, 0.2, 0.8) linear
# glTF frame (Y up, +Z forward); bounds L: x −0.2…0.2, y 0…0.58, z −0.12…0.12. About 4k triangles.
#   blender -b --factory-startup --disable-autoexec -P tests/impostor_testmodel.py -- ra.glb
import bpy, sys
out = sys.argv[sys.argv.index("--") + 1]
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgb, tex=False):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    p = [n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"][0]
    if tex:
        img = bpy.data.images.new(name + "_tex", 8, 8)
        img.pixels[:] = [c for _ in range(64) for c in (*rgb, 1.0)]
        img.pack()
        t = m.node_tree.nodes.new("ShaderNodeTexImage"); t.image = img
        m.node_tree.links.new(t.outputs["Color"], p.inputs["Base Color"])
    else:
        p.inputs["Base Color"].default_value = (*rgb, 1)
    return m

bpy.ops.mesh.primitive_cube_add(size=1); body = bpy.context.object; body.name = "body"
body.scale = (0.4, 0.2, 0.3); body.location = (0, 0, 0.15)                     # Blender Z up: depth 0.2 along Y
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.12, segments=64, ring_count=32, location=(0, 0, 0.42))
head = bpy.context.object; head.name = "head"
bpy.ops.object.shade_smooth()
bpy.ops.mesh.primitive_cube_add(size=1); hat = bpy.context.object; hat.name = "hat"
hat.scale = (0.08, 0.08, 0.04); hat.location = (0, 0, 0.56)
for o, m in ((body, mat("body", (0.8, 0.2, 0.1), tex=True)), (head, mat("head", (0.1, 0.6, 0.15))), (hat, mat("hat", (0.1, 0.2, 0.8)))):
    o.data.materials.append(m)
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_yup=True)
print("TESTMODEL", out)
