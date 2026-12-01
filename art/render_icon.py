"""Render the app icon from the same Blender-authored rail and minted crest."""
from pathlib import Path
from mathutils import Vector
import bpy

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'art'/'motion-rush-transit.blend'))
scene = bpy.context.scene
for collection in list(scene.collection.children):
    if collection.name not in {'coin', 'rail'}:
        scene.collection.children.unlink(collection)

coin = bpy.data.objects['coin']
coin.location = (0, 0, .32)
coin.scale = (1.72, 1.72, 1.72)
rail = bpy.data.objects['rail']
rail.location = (-.57, 0, -.27)
rail.scale = (.52, .12, .87)
copy = next(iter(rail.children)).copy()
rail.users_collection[0].objects.link(copy)
copy.location.x += 2.19

bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -.53))
back = bpy.context.object
back.scale = (5, 5, .47)
back.data.materials.append(bpy.data.materials['Petrol enamel'])

bpy.ops.object.camera_add(location=(1.03, -3.72, 1.46))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, 0, .23))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 1.83
scene.camera = camera

def area(position, energy, size, tint):
    bpy.ops.object.light_add(type='AREA', location=position)
    light = bpy.context.object
    light.rotation_euler = (-light.location).to_track_quat('-Z','Y').to_euler()
    light.data.energy = energy
    light.data.shape = 'DISK'
    light.data.size = size
    light.data.color = tint

area((-2.2,-2.8,3.8),460,2.4,(1,.85,.67))
area((1.7,-1.2,.25),92,2.8,(.56,.84,1))
area((-.3,2.4,1.9),345,2,(1,.78,.42))
scene.world.color = (.13,.13,.13)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = scene.render.resolution_y = 512
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGB'
scene.render.filepath = str(ROOT/'public'/'icon-512.png')
bpy.ops.render.render(write_still=True)
