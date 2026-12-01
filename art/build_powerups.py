"""Model the original North Quay equipment and export it for the track renderer."""
from math import cos, pi, sin
from pathlib import Path
import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.name = "North Quay | Track Equipment"


def metal(name, rgb, roughness, metallic, tile=0, glow=0):
    material = bpy.data.materials.new(name)
    material.diffuse_color = (*rgb, 1)
    material.use_nodes = True
    shader = next(node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metallic
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Emission Color"].default_value = (*rgb, 1)
    shader.inputs["Emission Strength"].default_value = glow
    material["surfaceTile"] = tile
    material["surfaceDetailStrength"] = .29 if not glow else .08
    return material


black = metal("Graphite anodized housing", (.042, .057, .078), .49, .62)
steel = metal("Satin titanium", (.40, .54, .62), .39, .73)
yellow = metal("Safety amber enamel", (.93, .38, .035), .42, .3)
turquoise = metal("Deep teal enamel", (.026, .43, .43), .42, .39)
magenta = metal("Wine-red enamel", (.66, .045, .12), .42, .34)
violet = metal("Indigo ceramic", (.26, .12, .68), .40, .43)
gold = metal("Minted brass", (.92, .57, .13), .38, .6)
mint = metal("Mint indicators", (.13, .94, .68), .38, .12, glow=.57)
ice = metal("Ion blue", (.14, .64, .99), .42, .12, glow=.65)
amber = metal("Amber display", (.99, .61, .14), .39, .16, glow=.62)
white = metal("Porcelain enamel", (.85, .91, .98), .39, .18)
roots = []


def asset(name):
    global parent
    parent = bpy.data.objects.new(name, None)
    scene.collection.objects.link(parent)
    roots.append(parent)


def shape(name, material, smooth=False):
    obj = bpy.context.object
    obj.name = name
    obj.parent = parent
    obj.data.materials.append(material)
    if smooth:
        for face in obj.data.polygons:
            face.use_smooth = len(face.vertices) == 4
    return obj


def bevel(obj, width):
    modifier = obj.modifiers.new("Machined edges", "BEVEL")
    modifier.width = width
    modifier.segments = 2
    obj.modifiers.new("Face normals", "WEIGHTED_NORMAL")


def block(name, pos, dimensions, material, edge=.036):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    obj = shape(name, material)
    obj.dimensions = dimensions
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    bevel(obj, edge)
    return obj


def cylinder(name, start, end, radius, material, sides=18, tip=None):
    a, b = Vector(start), Vector(end)
    bpy.ops.mesh.primitive_cone_add(
        vertices=sides, radius1=radius, radius2=radius if tip is None else tip,
        depth=(b - a).length, location=(a + b) / 2,
    )
    obj = shape(name, material, True)
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = (b - a).to_track_quat("Z", "Y")
    return obj


def tube(name, points, radius, material):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.resolution_u = 1
    curve.bevel_depth = radius
    curve.bevel_resolution = 2
    spline = curve.splines.new("POLY")
    spline.points.add(len(points) - 1)
    for vertex, coordinates in zip(spline.points, points):
        vertex.co = (*coordinates, 1)
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    obj.parent = parent
    curve.materials.append(material)


asset("power-magnet")
for side in (-1, 1):
    tube("Magnetic flux yoke", [(side * .45 * sin(i*pi/20), 0, -.40 * cos(i*pi/20) + .11)
                               for i in range(11)] + [(side*.45, 0, .54)], .150, magenta)
    block("Ceramic pole shoe", (side*.45, 0, .48), (.315, .34, .27), white, .044)
    for z in (.19, .23, .27):
        cylinder("Copper coil binding", (side*.45, 0, z), (side*.45, 0, z+.022), .16, gold)
    block("Pole indicator", (side*.45, -.18, .49), (.15, .022, .068), mint, .010)
block("Flux controller", (0, -.12, -.25), (.37, .22, .29), black, .06)
block("Controller readout", (0, -.235, -.23), (.19, .022, .065), mint, .012)

asset("power-jetpack")
block("Molded flight frame", (0, .03, .04), (.67, .39, .86), black, .10)
block("Ceramic heat shield", (0, -.202, .06), (.50, .12, .66), turquoise, .074)
block("Vertical charge strip", (0, -.267, .07), (.088, .018, .41), mint, .012)
for side in (-1, 1):
    x = .415 * side
    cylinder("Microturbine body", (x, 0, -.38), (x, 0, .48), .19, steel)
    cylinder("Ceramic thrust jacket", (x, 0, -.20), (x, 0, .30), .212, yellow)
    cylinder("Heat exchanger rim", (x, 0, -.40), (x, 0, -.27), .203, black, 18, .155)
    cylinder("Ion chamber opening", (x, 0, -.405), (x, 0, -.390), .133, ice)
    cylinder("Turbine intake cap", (x, 0, .46), (x, 0, .56), .171, black, 18, .125)
    for z in (-.11, .13):
        block("Side mount", (side*.29, .026, z), (.26, .38, .104), black, .025)

asset("power-exhaust")
for side in (-1, 1):
    x = .415 * side
    cylinder("Narrow ion stream", (x, 0, -.92), (x, 0, -.405), .017, ice, 12, .12)
    cylinder("Bright ion core", (x, 0, -.74), (x, 0, -.409), .019, mint, 12, .08)

asset("power-pogo")
cylinder("Tempered piston", (0, 0, -.63), (0, 0, .61), .093, steel)
cylinder("Compressor shell", (0, 0, -.34), (0, 0, .25), .149, turquoise)
tube("Visible compression spring",
     [(.167*cos(i*pi/10), .167*sin(i*pi/10), -.37+i*.0068) for i in range(91)], .028, steel)
block("Folding footbar", (0, 0, -.25), (.81, .245, .11), black, .025)
for side in (-1, 1):
    block("Grip teeth", (side*.285, 0, -.186), (.21, .22, .041), amber, .013)
cylinder("Handlebar", (-.41, 0, .55), (.41, 0, .55), .075, steel)
for side in (-1, 1):
    cylinder("Ribbed grip", (side*.23, 0, .55), (side*.49, 0, .55), .105, black)
cylinder("Rubber impact foot", (0, 0, -.67), (0, 0, -.57), .155, violet)

asset("power-double")
for side in (-1, 1):
    x = side*.235
    y = side*.10
    z = side*.136
    cylinder("Octagonal score capacitor", (x, y-.15, z), (x, y+.15, z), .48, violet, 8)
    cylinder("Minted frame", (x, y-.184, z), (x, y-.153, z), .457, gold, 8)
    cylinder("Porcelain inlay", (x, y-.197, z), (x, y-.183, z), .372, black, 8)
    for slope in (-1, 1):
        block("Applied multiplier cross", (x, y-.216, z), (.42, .035, .098), amber, .015).rotation_euler.y = slope*pi*.24

asset("ride-board")
outline = (
    (-.14, -.98), (-.34, -.85), (-.41, -.58), (-.39, .62), (-.32, .91), (-.135, 1.03),
    (.135, 1.03), (.32, .91), (.39, .62), (.41, -.58), (.34, -.85), (.14, -.98),
)
vertices = [(x, y, z + max(0, abs(y) - .65) ** 2 * .64)
            for z in (.115, .181) for x, y in outline]
count = len(outline)
deck = bpy.data.meshes.new("Cruiser deck")
deck.from_pydata(vertices, [], [tuple(range(count)), tuple(reversed(range(count, 2 * count)))] +
                [(i, i + count, (i + 1) % count + count, (i + 1) % count) for i in range(count)])
deck.update()
deck.materials.append(turquoise)
deck.materials.append(black)
deck.polygons[1].material_index = 1
obj = bpy.data.objects.new("Concave maple and carbon deck", deck)
scene.collection.objects.link(obj)
obj.parent = parent
bevel(obj, .024)
for y in (-.58, .62):
    block("Anodized truck riser", (0, y, .085), (.43, .22, .09), black, .025)
    cylinder("Alloy axle", (-.41, y, .021), (.41, y, .021), .036, steel)
    for side in (-1, 1):
        x = side*.37
        cylinder("Amber urethane wheel", (x-.065, y, .022), (x+.065, y, .022), .108, yellow)
        cylinder("Machined hub cap", (x+side*.065, y, .022), (x+side*.076, y, .022), .058, steel)
block("Deck inlay", (0, 0, .185), (.10, .78, .012), mint, .005)
for side in (-1, 1):
    for y in (-.62, .62):
        block("Truck bolt", (side*.11, y, .185), (.046, .046, .016), steel, .008)

asset("board-splinter")
block("Broken composite and enamel", (0, 0, 0), (.19, .075, .035), turquoise, .012).rotation_euler.z = .29
block("Exposed lit inlay", (-.055, 0, .015), (.063, .054, .009), mint, .004)

# Convert editable curves to mesh in the game export while keeping them in the source.
for index, root in enumerate(roots):
    root.location.x = index * 2.4
for area in bpy.context.screen.areas if bpy.context.screen else []:
    if area.type == "VIEW_3D":
        area.spaces.active.region_3d.view_location = (7.2, 0, 0)
        area.spaces.active.region_3d.view_distance = 17
        area.spaces.active.shading.color_type = "MATERIAL"
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "art/motion-rush-equipment.blend"), compress=True)
for root in roots:
    root.location.x = 0
bpy.ops.object.select_all(action="DESELECT")
for obj in list(scene.objects):
    if obj.type != "CURVE":
        continue
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.convert(target="MESH")
    bpy.context.object.select_set(False)
bpy.ops.export_scene.gltf(
    filepath=str(ROOT / "public/assets/motion-rush-equipment.glb"),
    export_format="GLB", export_apply=True, export_materials="EXPORT", export_extras=True,
    export_texcoords=False, export_normals=True, export_cameras=False, export_lights=False,
)
