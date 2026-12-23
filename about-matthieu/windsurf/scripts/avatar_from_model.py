"""Recover the rider alone from a published model (windsurfer.glb), when the original avatar export is not at hand.
The result is already shaped (rider_shape.py) and dressed: build with SHAPED=1 so that it is not reshaped twice.
Run: blender -b --python avatar_from_model.py -- windsurfer.glb avatar_shaped.glb"""
import bpy, sys
src, out = sys.argv[sys.argv.index("--") + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
keep = {arm} | {o for o in bpy.data.objects if o.type == "MESH" and any(m.type == "ARMATURE" for m in o.modifiers) and not o.name.startswith("Harness")}
for a in list(bpy.data.actions): bpy.data.actions.remove(a)
arm.animation_data_clear()
mw = arm.matrix_world.copy(); arm.parent = None; arm.matrix_world = mw
for o in list(bpy.data.objects):
    if o not in keep: bpy.data.objects.remove(o)
arm.matrix_world.identity()
for b in arm.pose.bones: b.matrix_basis.identity()
bpy.context.view_layer.update()
for o in keep: print("KEEP", o.name, o.type, [round(x, 3) for x in o.dimensions])
bpy.ops.object.select_all(action="SELECT")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True, export_animations=False, export_skins=True, export_image_format="WEBP", export_yup=True)
print("WROTE", out)
