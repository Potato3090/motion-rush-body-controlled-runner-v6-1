"""Model and export the original Motion Rush transit kit with Blender 5.2.

Run: blender --background --factory-startup --python art/build_assets.py
"""
from math import cos, exp, sin, pi
from pathlib import Path
from random import Random
import sys

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'art'))
from pack_assets import rewrite_glb
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
assets = {}


def linear(value):
    return value / 12.92 if value < .04045 else ((value + .055) / 1.055) ** 2.4


def material(name, color, roughness=.66, metal=0, glow=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = next(node for node in mat.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    rgb = tuple(linear(int(color[i:i+2], 16) / 255) for i in (0, 2, 4))
    mat.diffuse_color = (*rgb, 1)
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Roughness'].default_value = roughness
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Emission Color'].default_value = (*rgb, 1)
    shader.inputs['Emission Strength'].default_value = glow
    return mat


iron = material('Graphite powder coat', '293842', .57, .38)
rubber = material('Molded graphite rubber', '272932', .87)
steel = material('Brushed rail steel', '929DA3', .37, .88)
concrete = material('Warm precast concrete', 'C4B49F', .88)
joint = material('Grout and recessed joints', '806E61', .92)
white = material('Porcelain enamel', 'F3E2C3', .5, .15)
blue = material('Petrol enamel', '2A6877', .48, .24)
lightblue = material('Sea-glass enamel', '63969E', .52, .16)
glass = material('Smoked laminated glass', '213C4A', .26, .24)
glint = material('Glazing reflections', '809E9D', .28, .18)
curtain = material('Window with linen blinds', 'B59B72', .65, .04, .08)
orange = material('Signal vermilion', 'EB623B', .55, .1)
amber = material('Tactile ochre', 'EFAD47', .62, .08)
lamp = material('Warm signal lens', 'FFF0BA', .28, .15, .55)
red = material('Brake lamp', 'F64238', .26, .15, .42)
gold = material('Satin minted gold', 'E8A536', .36, .74, .07)
gold_edge = material('Polished minted rim', 'FFD473', .28, .86, .18)
soil = material('Planter substrate', '504139', .92)
bark = material('Warm gray bark', '655041', .89)
leaf = [material(f'Canopy {i}', color, .86) for i, color in enumerate(
    ['365D52', '538365', '71A16B', '9BB77D'])]
stone = [material(f'Facade mineral {i}', color, .85) for i, color in enumerate(
    ['DCBA96', 'AF8775', 'C5C6AE', 'C78769', 'B5AFAC', '94A8A4'])]
fabric = material('Jacket ripstop', 'BC492D', .84)
fabric_dark = material('Technical indigo textile', '243A51', .92)
skin = material('Terracotta skin', 'B97755', .72)
hair = material('Dark auburn hair', '392D32', .88)
ballast = [material(f'Crushed stone {i}', color, .94) for i, color in enumerate(
    ['6F6257', '85766A', '958374', '584F4C'])]
wood = material('Creosote stained wood', '594350', .94)
rng = Random(26012026)


def begin(name):
    global parent
    parent = bpy.data.objects.new(name, None)
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    collection.objects.link(parent)
    assets[name] = collection


def coords(point):
    x, y, z = point
    return (x, -z, y)


def piece(obj, mat, name):
    collection = assets[parent.name]
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    collection.objects.link(obj)
    obj.parent = parent
    obj.name = name
    obj.data.materials.append(mat)
    return obj


def box(point, size, mat, bevel=0, name='Panel', rotation=None):
    w, d, h = (size[0]/2, size[2]/2, size[1]/2)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(
        [(-w,-d,-h),(w,-d,-h),(w,d,-h),(-w,d,-h),
         (-w,-d,h),(w,-d,h),(w,d,h),(-w,d,h)],
        [], [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],
    )
    obj = bpy.data.objects.new(name, mesh)
    obj.location = coords(point)
    if bevel and min(size) >= .075:
        mod = obj.modifiers.new('Manufactured edge radius', 'BEVEL')
        mod.width, mod.segments = bevel, 1
        mod = obj.modifiers.new('Face-weighted shading', 'WEIGHTED_NORMAL')
        mod.keep_sharp = True
    if rotation is not None:
        obj.rotation_euler = rotation
    return piece(obj, mat, name)


def orb(point, size, mat, detail=2, name='Sculpted volume'):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = coords(point)
    obj.scale = (size[0], size[2], size[1])
    if detail > 1:
        for face in obj.data.polygons:
            face.use_smooth = True
    return piece(obj, mat, name)


def rod(start, end, radius, mat, sides=8, tip=None, name='Tube'):
    a, b = Vector(coords(start)), Vector(coords(end))
    delta = b-a
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=sides,
        radius1=radius, radius2=radius if tip is None else tip, depth=delta.length)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = (a+b)/2
    obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
    return piece(obj, mat, name)


def polygon(points, depth, mat, name):
    """Extrude a filled profile along its normal, in Three.js coordinates."""
    a, b, c = map(Vector, points[:3])
    normal = (b-a).cross(c-a).normalized() * depth
    n = len(points)
    verts = [coords(p) for p in points] + [coords(Vector(p)+normal) for p in points]
    faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
    faces += [(i, (i+1) % n, (i+1) % n+n, i+n) for i in range(n)]
    if depth < 0:
        faces = [face[::-1] for face in faces]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    return piece(obj, mat, name)


def insignia(x, y, z, s, mat):
    points = [(-.45,-.75),(.06,-.12),(-.28,-.12),(.42,.75),(.21,.08),(.52,.08)]
    polygon([(x+u*s, y+v*s, z) for u,v in points], .012, mat, 'Cast lightning crest')


# Rolling stock. Wagons use independent profiles for front, middle and rear.
for theme, accent in enumerate([blue, orange, lightblue, amber]):
    for role in ('front', 'middle', 'rear'):
        for route, crown in [('route', 2.5)]:
            begin(f'train-{theme}-{role}-{route}')
            rounded = theme % 2 == 1
            inset = .31 if rounded else .13
            body_size = (2.38, crown-.48, 6.54)
            box((0, (crown+.4)/2-.04, 0), body_size, white, inset, 'Formed carriage body')
            box((0, crown-.085, 0), (2.27,.17,6.6), iron, .05, 'Walkable roof deck')
            box((0,.48,0), (2.05,.34,6.33), iron, .07, 'Underframe')
            for side in (-1, 1):
                box((side*1.193,.96,0), (.035,.34,6.22), accent, .012, 'Fleet enamel stripe')
                box((side*1.187,.72,0), (.043,.05,6.27), steel, name='Body tread')
                for z in (-2.32, -.3, 1.72):
                    h = (crown-1.0)*.46
                    box((side*1.191,crown-.52-h/2,z), (.046,h,1.02), iron, .018, 'Window gasket')
                    box((side*1.22,crown-.52-h/2,z), (.023,h-.09,.94), glass, .01, 'Recessed glazing')
                    box((side*1.234,crown-.59,z), (.006,.027,.69), glint, name='Glazing kick')
                for z in (-1.30, .71):
                    box((side*1.196,(crown+.9)/2,z), (.04,crown-1.13,.77), iron, .016, 'Sliding door reveal')
                    box((side*1.225,(crown+.9)/2,z), (.034,crown-1.20,.68), accent, .01, 'Sliding door leaves')
                    box((side*1.245,crown-.83,z), (.012,.34,.45), glass, .005, 'Door window')
                for z in (-2.13, 2.13):
                    rod((side*.89,.35,z),(side*1.07,.35,z),.32,rubber,10,name='Wheel')
                    rod((side*1.06,.35,z),(side*1.093,.35,z),.19,steel,8,name='Wheel hub')
            for z in (-2.25, 0, 2.25):
                box((0,crown-.017,z), (1.63,.028,.055), steel, name='Roof grip seam')
            if role in ('front','rear'):
                direction = 1 if role == 'front' else -1
                end = 3.24*direction
                box((0,crown*.62,end), (2.12,crown*.57,.32), accent, .13, 'Cab fascia')
                box((0,crown*.75,end+direction*.17),(1.72,crown*.29,.065), glass, .03,'Wraparound windscreen')
                box((0,crown*.90,end+direction*.17),(.84,.12,.071),iron,.018,'Destination panel')
                for i in range(7):
                    box(((i-3)*.10,crown*.9,end+direction*.212),(.067,.038,.012),lamp,name='Destination pixels')
                for x in (-.79,.79):
                    box((x,.99,end+direction*.17),(.45,.19,.085),iron,.025,'Lamp housing')
                    box((x,.99,end+direction*.218),(.36,.09,.015),lamp if direction==1 else red,.006,'Light bar')
                box((0,.39,end), (2.18,.24,.46), rubber,.07,'Anti-climber bumper')
                for x in (-.6,-.4,-.2,0,.2,.4,.6):
                    box((x,.40,end+direction*.23),(.07,.08,.016),steel,name='Bumper ribs')
for name, h in [('route', 2.5),('traffic', 3.0)]:
    begin(f'coupler-{name}')
    for z in (-.13,0,.13):
        box((0,h/2,z), (1.83,h-.42,.09),rubber,.035,'Accordion bellows')
    box((0,h-.05,0), (2.21,.1,.38),iron,.024,'Roof crossover plate')

for direction, name in [(1,'up'),(-1,'down')]:
    begin(f'ramp-{name}')
    length, height = 4.25, 2.5
    def level(z):
        return height*(.5-direction*z/length)
    for x,width,mat in [(0,2.52,iron),(-1.16,.22,amber),(1.16,.22,amber)]:
        raise_by = -.014 if x == 0 else .024
        polygon([(x-width/2, level(-length/2)+raise_by,-length/2),
                 (x+width/2, level(-length/2)+raise_by,-length/2),
                 (x+width/2, level(length/2)+raise_by,length/2),
                 (x-width/2, level(length/2)+raise_by,length/2)],
                .13,mat,'Pressed ramp deck')
    for x in (-1.12,1.12):
        st = (x,.05,direction*(length/2-.2))
        en = (x,height-.12,-direction*(length/2-.2))
        rod(st,en,.083,steel,6,name='Deck edge channel')
        for z in (-1.7,-.55,.55,1.7):
            h = level(z)-.12
            if h > .15:
                box((x,h/2,z),(.14,h,.18),iron,.022,'Rivet post')
                box((x,.06,z),(.34,.11,.44),concrete,.025,'Footplate')
    for i in range(13):
        z = (i-6)*.28
        for sign in (-1,1):
            start = (0,level(z)+.017,z-.10*direction)
            end = (sign*.77,level(z+.11*direction)+.017,z+.11*direction)
            rod(start,end,.03,white if i%4==0 else steel,4,name='Embossed grip chevron')

for name, center, h, width, foot in [('jump',.88,.82,2.72,.50),('slide',2.30,1.02,2.76,.52)]:
    begin(f'barrier-{name}')
    for x in (-1.21,1.21):
        box((x,.125,0),(foot,.16,1.18),iron,.043,'Rubber-isolated foot')
        box((x,center/2+.065,0),(.21,center-.13,.31),iron,.03,'Anodized support')
        for z in (-.43,.43):
            rod((x,.205,z),(x,.228,z),.052,steel,6,name='Anchor bolt')
    box((0,center,0),(width,h,.42),iron,.07,'Extruded frame')
    for z in (-.23,.23):
        box((0,center,z),(width-.13,h-.12,.063),white,.023,'Ceramic warning plate')
        for i in range(4):
            x = (i-1.5)*.49
            y0, y1 = center-h/2+.09, center+h/2-.09
            points = [(x-.15,y0,z*1.17),(x+.09,y0,z*1.17),
                      (x+.34,y1,z*1.17),(x+.10,y1,z*1.17)]
            polygon(points if z>0 else list(reversed(points)),.014,orange,'Baked enamel diagonal')
        for x in (-width/2+.16,width/2-.16):
            box((x,center+h*.29,z*1.24),(.16,.10,.045),lamp,.018,'Amber retroreflector')

begin('coin')
for depth, radius, mat in [(.084,.31,gold),(.107,.285,gold_edge)]:
    rod((0,0,-depth/2),(0,0,depth/2),radius,mat,20,name='Minted token')
for z in (-.059,.059):
    rod((0,0,z-.003),(0,0,z+.003),.243,gold,20,name='Recessed seal')
    insignia(0,0,z*1.12,.249,gold_edge)
for i in range(20):
    angle = i*pi/10
    rod((.30*cos(angle),.30*sin(angle),-.03),(.30*cos(angle),.30*sin(angle),.03),
        .011,gold_edge,4,name='Reeded edge')

# Industrial station furniture and landscape.
begin('lamp-post')
rod((0,.13,0),(0,3.54,0),.105,iron,10,tip=.055,name='Tapered lamp standard')
box((0,.13,0),(.46,.26,.45),concrete,.055,'Cast limestone pedestal')
rod((0,.25,0),(0,.44,0),.141,blue,10,name='Foot shroud')
rod((0,1.08,0),(0,1.137,0),.097,steel,10,name='Identification band')
arm = [(0,3.43,0),(-.035,3.77,0),(-.20,4.01,0),(-.43,4.10,0),(-.68,4.10,0)]
for start,end in zip(arm,arm[1:]):
    rod(start,end,.055,iron,8,name='Curved cast luminaire bracket')
rod((-.66,4.11,0),(-.66,4.24,0),.25,blue,12,tip=.10,name='Weathered enamel lamp shade')
rod((-.66,4.071,0),(-.66,4.11,0),.23,iron,12,name='Cast lens trim')
rod((-.66,4.041,0),(-.66,4.072,0),.196,lamp,12,name='Warm prismatic lens')
for i in range(6):
    angle = i*pi/3
    x,z = -.66+.219*cos(angle),.219*sin(angle)
    rod((x,4.063,z),(x,4.086,z),.018,steel,5,name='Service screw')


begin('railing')
for z in (-3.82,0,3.82):
    box((0,.64,z),(.105,1.28,.13),blue,.02,'Enamel post')
    box((0,.07,z),(.28,.14,.30),iron,.02,'Anchor shoe')
for y in (.49,1.18):
    rod((0,y,-3.96),(0,y,3.96),.061,steel,8,name='Handrail')
for i in range(14):
    box((0,.69,(i-6.5)*.55),(.046,.8,.046),blue,.008,'Infill picket')

def tapered_bough(points, radii, material, name, sides=7):
    """Continuous curved trunk or branch with a scalloped cross-section."""
    rings = []
    for index, (point, radius) in enumerate(zip(points, radii)):
        center = Vector(coords(point))
        tangent = Vector(coords(points[min(index+1,len(points)-1)]))-Vector(coords(points[max(0,index-1)]))
        tangent.normalize()
        u = tangent.cross(Vector((0,1,0))).normalized()
        v = tangent.cross(u)
        for side in range(sides):
            a = side * 2*pi / sides
            r = radius*(1 + .11*sin(a*3+index*.8))
            rings.append(center + r*(u*cos(a)+v*sin(a)))
    faces = [tuple(reversed(range(sides)))]
    for band in range(len(points)-1):
        for i in range(sides):
            a = band*sides+i
            b = band*sides+(i+1)%sides
            faces.append((a,b,b+sides,a+sides))
    faces.append(tuple((len(points)-1)*sides+i for i in range(sides)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(rings, [], faces)
    obj = bpy.data.objects.new(name, mesh)
    for face in mesh.polygons[1:-1]:
        face.use_smooth = True
    return piece(obj, material, name)


def canopy_volume(point, size, material, detail, phase, name='Sculpted foliage mass'):
    obj = orb(point, size, material, detail, name)
    for vertex in obj.data.vertices:
        x,y,z = vertex.co
        wave = sin(5*x+3*y+phase) * cos(4*z-3*y+phase)
        fold = sin(7*z+5*x+phase) * .047
        vertex.co *= 1 + .14*wave + fold
    return obj


def leaf_cluster(center, spread, phase, material, count, size, name='Leaf spray'):
    """Model the pointed, folded leaves as one Blender mesh per spray."""
    verts, faces = [], []
    for i in range(count):
        theta = phase+i*2.399
        radial = spread*(.38+.58*(i%5)/4)
        x = center[0]+cos(theta)*radial
        z = center[2]+sin(theta)*radial
        y = center[1] + (i%4-1.3)*size*.33
        length = size*(.78+.22*sin(i+phase)**2)
        dx,dz = cos(theta)*length,sin(theta)*length
        wx,wz = -sin(theta)*length*.26,cos(theta)*length*.26
        base = len(verts)
        verts.extend(coords(p) for p in [
            (x,y,z),(x+dx*.44+wx,y+length*.23,z+dz*.44+wz),
            (x+dx,y+length*.11,z+dz),
            (x+dx*.48-wx,y+length*.26,z+dz*.48-wz),
            (x+dx*.47,y+length*.35,z+dz*.47),
            (x+dx*.47,y+length*.19,z+dz*.47),
        ])
        for j in range(4):
            k = (j+1)%4
            faces.extend(((base+j,base+k,base+4),(base+k,base+j,base+5)))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    return piece(bpy.data.objects.new(name,mesh), material, name)


def flowering_border(center, scale, form, count=7):
    offsets = [(0,0),(.37,.23),(-.39,.14),(.32,-.35),(-.20,-.39),(0,.48),(-.57,-.13)]
    for index,(dx,dz) in enumerate(offsets[:count]):
        x,y,z = center[0]+dx*scale,center[1],center[2]+dz*scale
        foliage_y = y+scale*(.29+(index%3)*.10)
        width = scale*(.35 if index < 3 else .25)
        canopy_volume((x,foliage_y,z),(width,.31*scale,width*.86),
            plant_tones[(index+form)%len(plant_tones)],1,index+form,'Irregular shrub crown')
        leaf_cluster((x,foliage_y+.15*scale,z),width*.68,index*2.1,
            plant_tones[(index+form+1)%len(plant_tones)],5,.19*scale)
        if form == 2 and index%2 == 0:
            for bud in range(3):
                a = bud*2.11 + index
                stem = (x+cos(a)*.12*scale,foliage_y+.35*scale,z+sin(a)*.14*scale)
                rod((x,foliage_y,z),stem,.012*scale,plant_tones[0],4,name='Flower stem')
                orb(stem,(.070*scale,.055*scale,.075*scale),
                    amber if bud==0 else orange,1,'Marigold bloom')


plant_tones = [material(f'Botanical foliage {i}',color,.83)
               for i,color in enumerate(['355335','426B3A','5F883E','72954C','879F56','294A40'])]

begin('planter')
box((0,.22,0),(1.39,.44,1.03),concrete,.080,'Cast limestone planter')
box((0,.426,0),(1.43,.14,1.07),concrete,.042,'Lip with integrated drip edge')
box((0,.502,0),(1.22,.024,.88),soil,.016,'Mulched planter inset')
flowering_border((0,.49,0),.78,2)

# Three recognizable silhouettes, rebuilt with distinct branch systems and
# smaller secondary sprays rather than stacked identical crown volumes.
for form, (h, width, tilt) in enumerate([(4.7,1.47,.38),(5.5,.94,-.20),(4.9,1.59,.18)]):
    for lod in ('near','far'):
        begin(f'tree-{form}-{lod}')
        near = lod == 'near'
        tapered_bough(
            [(0,0,0),(.02,.46,0),(tilt*.23,h*.31,.06),(tilt*.82,h*.57,-.06),
             (tilt,h*.80,0)],
            [.26,.176,.144,.102,.036],bark,'Rooted, organically tapered trunk',
        )
        if near:
            for index in range(4):
                a=index*pi/2+.24
                root=(cos(a)*.43,.021,sin(a)*.40)
                tapered_bough([root,(root[0]*.5,.079,root[2]*.54),(0,.28,0)],
                    [.036,.087,.11],bark,'Surface root flare',5)
        for index in range(10 if near else 5):
            n = index if near else index*2
            a = n*2.399 + form*.32
            spread = (.44+.19*(n%3)) * width
            if form == 1: spread *= (1 - n*.035)
            y = h*(.63+n*.030)
            x,z = tilt*.58 + cos(a)*spread, sin(a)*spread
            if near:
                branch_base = (tilt*.28,y*.67,-.03)
                branch_arc = (x*.47,y*.86,z*.45)
                tapered_bough([branch_base,branch_arc,(x,y-.16,z)],
                    [.071,.056,.020],bark,'Forked canopy branch',6)
                tapered_bough([branch_arc,(x-.19*cos(a+.7),y-.26,z+.18*sin(a+.7))],
                    [.040,.014],bark,'Secondary canopy twig',5)
            cluster_radius = width*(.36 + .10*(n%3))
            cluster_height = [.54,.76,.53][form] + .043*(n%4)
            canopy_volume((x,y,z),(cluster_radius,cluster_height,cluster_radius*.89),
                plant_tones[(n+form)%5],2 if near else 1,n*1.41,'Asymmetric crown cluster')
            if near:
                for spray in range(3):
                    wing=a+spray*2.09
                    leaf_cluster((x+cos(wing)*cluster_radius*.73,y+(spray-1)*.25,z+sin(wing)*cluster_radius*.71),
                        .29,n*2.7+spray,plant_tones[(n+spray+form+1)%5],6,.24 if form!=1 else .185,
                        'Individual folded canopy leaves')
        canopy_volume((tilt,h*.965,.08),(width*.39,.51,width*.43),
            plant_tones[(form+2)%5],2 if near else 1,form,'Crown apex')

for i in range(3):
    begin(f'shrub-{i}')
    flowering_border((0,0,0),1.0,i)


begin('gantry')
for x in (-8.3,8.3):
    box((x,.24,0),(.94,.48,.93),concrete,.08,'Concrete gantry foundation')
    box((x,6.05,0),(.52,11.65,.58),blue,.06,'Steel upright')
    for side in (-1,1):
        rod((x,9.3,side*.4),(x*.70,11.74,side*.4),.09,steel,6,name='Knee tie')
for z in (-.39,.39):
    for y in (11.03,11.83):
        box((0,y,z),(16.96,.14,.18),iron,.025,'Portal chord')
    for i in range(12):
        x=(i-6)*1.4
        rod((x,11.04,z),(x+1.4,11.81,z),.065,steel,6,name='Truss web')
for x in (-3.15,0,3.15):
    box((x,10.83,0),(.68,.24,.58),iron,.035,'Signal box')
    box((x,10.83,.31),(.49,.12,.028),lamp,.015,'Signal lens')

begin('bridge')
box((0,7.57,0),(18.2,.46,3.1),concrete,.08,'Precast bridge deck')
for x in (-8.5,8.5):
    box((x,3.705,0),(.80,7.38,1.55),concrete,.09,'Rounded abutment pier')
for z in (-1.52,1.52):
    box((0,8.33,z),(18.15,.095,.105),blue,.018,'Bridge coping rail')
    box((0,7.98,z),(18.15,.11,.14),blue,.022,'Bridge bottom rail')
    for i in range(21):
        x=(i-10)*.86
        box((x,8.15,z),(.062,.44,.11),iron,.009,'Parapet rib')
    box((0,7.61,z*1.10),(4.1,.40,.09),blue,.045,'Wayfinding fascia')
    for x in (-.72,0,.72):
        insignia(x,7.61,z*1.14,.155,white)

begin('tunnel')
profile = [(cos(i*pi/16)*6.55,.30+sin(i*pi/16)*6.55,0) for i in range(17)]
for i in range(16):
    x1,y1,_=profile[i]
    x2,y2,_=profile[i+1]
    rod((x1,y1,0),(x2,y2,0),.43,concrete,6,name='Cast arch voussoir')
for x in (-6.55,6.55):
    box((x,.4,0),(.8,.8,1.2),iron,.075,'Tunnel springer')

# Distinct building silhouettes share a dimensional facade grammar.
building_specs = [
    ('broad-block', 6.7, 9.0, 7.6, 4), ('narrow-midrise', 5.4, 12.5, 6.0, 6),
    ('podium-block', 7.4, 11.6, 7.2, 5), ('stepped-block', 6.4, 14.2, 6.8, 6),
    ('compact-tower', 6.3, 18.5, 6.2, 8), ('asymmetric-block', 7.0, 13.4, 7.0, 6),
]
for band in ('near','near-shell','mid','far'):
    for idx, (name,w,h,d,floors) in enumerate(building_specs):
        begin(f'building-{band}-{name}')
        h *= {'near':1,'near-shell':1,'mid':1.32,'far':1.7}[band]
        podium = 2.2 if idx in (0,1) else 3.4
        box((0,podium/2,0),(w,podium,d),stone[idx],.09,'Street-level podium')
        offset = .31 if idx >= 3 else 0
        topw = w*(.76 if idx>=2 else .94)
        topd = d*.88
        if idx == 0:
            topw, topd = w*.97, d*.96
        trim_h = .16 if band=='far' else .082
        box((offset,(h+podium)/2,0),(topw,h-podium,topd),stone[idx],.10,'Upper mass')
        box((offset,podium,0),(w+.11,.16,d+.12),concrete,.025,'Belt course')
        box((offset,h+.06,0),(topw+.19,.14,topd+.18),iron,.035,'Copper coping')
        box((offset+.6,h+.30,-.85),(topw*.53,.42,topd*.46),concrete,.04,'Roof penthouse')
        if idx in (3,4,5):
            box((offset+.32,h+.63,-1.15),(topw*.63,.75,topd*.41),stone[idx],.11,'Setback crown')
        if band=='far':
            # Real sill and glazing meshes retain skyline rhythm at a low cost.
            column_count = 3 if idx%2 else 4
            rows = 4 if idx == 0 else 5
            for sign in (-1,1):
                face_x = offset+sign*topw*.50
                face_z = sign*topd*.50
                for row in range(rows):
                    floor = podium+(h-podium)*(.36+row)/(rows+.10)
                    row_h = min(1.47,(h-podium)/rows*.54)
                    box((face_x+sign*.055,floor-row_h*.59,0),
                        (.13,.10,topd*.90),concrete,name='Distant sill band')
                    for column in range(column_count):
                        z=(column-(column_count-1)/2)*topd/(column_count+.30)
                        box((face_x+sign*.028,floor,z),
                            (.075,row_h,topd/(column_count+.30)*.69),
                            curtain if (row+column*3+idx)%8==0 else glass,name='Distant recessed window')
                    for x in (-topw*.23,topw*.23):
                        box((offset+x,floor,face_z+sign*.03),(topw*.25,row_h,.076),
                            glass,name='Distant end facade window')
            continue
        for sign in (-1,1):
            face = offset+sign*topw/2
            for row in range(floors):
                floor = podium+(h-podium)*(row+.52)/floors
                row_h = min(1.33,(h-podium)/floors*.58)
                if band in ('mid','near-shell'):
                    if band == 'near-shell':
                        count = 4 if idx in (0,2,5) else 3
                        for bay in range(count):
                            z = (bay-(count-1)/2)*(topd/(count+.27))
                            box((face+sign*.035,floor,z),(.065,row_h,topd/(count+.27)*.73),glass,name='Glazing')
                    else:
                        box((face+sign*.026,floor,0),(.075,row_h,topd*.82),glass,name='Ribbon glazing')
                    box((face+sign*.072,floor-row_h*.48,0),(.13,trim_h,topd*.86),concrete,name='Window sill')
                    continue
                count = 4 if idx in (0,2,5) else 3
                for bay in range(count):
                    z = (bay-(count-1)/2)*(topd/(count+.27))
                    width=topd/(count+.27)*.73
                    box((face+sign*.018,floor,z),(.066,row_h+.18,width+.08),iron,.019,'Recess frame')
                    finish = [glass, glass, glass, glass, curtain, glass, glint][(idx*3+row*2+bay*5)%7]
                    box((face+sign*.057,floor,z),(.028,row_h,width),finish,.01,'Window inset')
                    box((face+sign*.08,floor-row_h*.25,z),(.045,.044,width),steel,name='Mullion')
                box((face+sign*.074,floor-row_h*.62,0),(.17,.088,topd*.95),concrete,.01,'Deep sill')
            if band in ('near','near-shell'):
                wall = sign*w/2
                trim = [blue, iron, lightblue, white, iron, blue][idx]
                for z in (-2.0,0,2.0):
                    box((wall+sign*.038,1.08,z),(.068,1.7,1.42),trim,.025,'Deep storefront frame')
                    box((wall+sign*.081,1.12,z),(.026,1.51,1.24),
                        glint if (idx+int(z))%5==0 else glass,.016,'Street window')
                box((wall+sign*.40,1.96,0),(.91,.14,2.56),trim,.029,'Projecting entrance canopy')
                box((wall+sign*.86,1.96,0),(.05,.12,2.61),white,.012,'Canopy bright edge')
                if idx in (0,1,3,5):
                    for row in (1,3):
                        floor = podium+(h-podium)*(row+.52)/floors
                        depth = .56 if idx in (0,5) else .34
                        for z in (-topd*.26,topd*.26):
                            box((face+sign*depth*.45,floor-.60,z),(depth,.11,1.25),concrete,.017,'Projecting balcony slab')
                            box((face+sign*(depth+.023),floor-.32,z),(.054,.14,1.21),
                                lightblue if idx==5 else trim,name='Balcony guard')
                else:
                    for z in (-topd*.42,0,topd*.42):
                        box((face+sign*.072,(h+podium)/2,z),(.18,h-podium,.14),
                            concrete,.011,'Full height facade rib')
                if band=='near':
                    for z in (-d*.45,d*.45):
                        box((wall+sign*.021,podium/2,z),(.12,podium,.145),trim,.02,'Arcade corner pier')
                    for z in (-.85,.85):
                        box((wall+sign*.69,1.875,z),(.12,.055,.56),lamp,.01,'Wall wash strip')
                    for dy in (.28,.46,.64):
                        box((wall+sign*.063,dy,0),(.105,.025,d*.94),joint,name='Plinth stone joint')
                    for z in (-1.88,1.90):
                        box((wall+sign*.12,1.62,z),(.105,.20,.205),iron,.028,'Facade sconce')
                        box((wall+sign*.187,1.62,z),(.034,.12,.143),lamp,.011,'Sconce diffuser')
        if band=='near':
            for side in (-1,1):
                for row in range(max(2,floors-1)):
                    floor=podium+(h-podium)*(row+.55)/floors
                    for x in (-topw*.31,0,topw*.31):
                        box((offset+x,floor,side*(topd/2+.033)),(topw*.195,1.18,.065),glass,.021,'End elevation glazing')
            for n in range(4):
                box((offset+.68,h+.53,-1.35+n*.17),(topw*.44,.054,.06),steel,name='Roof plant fins')

begin('track-bed')
box((0,-.165,0),(11.3,.16,18),ballast[0],.04,'Layered ballast shoulder')
for x in (-3.15,0,3.15):
    box((x,-.095,0),(2.81,.075,18),ballast[1],.022,'Compacted ballast strip')
begin('rail')
section=[(-.17,0),(.17,0),(.17,.022),(.067,.041),(.055,.105),(.109,.112),
         (.1125,.142),(.099,.152),(-.099,.152),(-.1125,.142),(-.109,.112),
         (-.055,.105),(-.067,.041),(-.17,.022)]
polygon([(x,y,9) for x,y in section],-18,steel,'Rolled flat-bottom rail')
begin('sleeper')
box((0,0,0),(3,.13,.43),wood,.035,'Beveled timber sleeper')
for x in (-1.25,1.25):
    box((x,.065,0),(.25,.01,.34),joint,name='End grain plate')
begin('rail-plate')
for z in (-1.5,0,1.5):
    for x in (-.83,.83):
        box((x,.059,z),(.48,.028,.66),iron,.008,'Pressed tie plate')
begin('rail-clip')
for z in (-1.5,0,1.5):
    for x in (-.83,.83):
        for direction in (-1,1):
            a=x+direction*.145
            rod((a,.081,z-.095),(a+direction*.05,.120,z+.065),.035,steel,4,name='Spring clip')
            box((a+direction*.06,.09,z+.062),(.10,.061,.142),iron,.008,'Clip socket')
begin('ballast')
for i in range(24):
    z=(i//8-1)*1.48+rng.uniform(-.42,.42)
    x=(i%8-3.5)*.367+rng.uniform(-.105,.105)
    orb((x,-.056,z),(.16+rng.random()*.06,.051,.15),rng.choice(ballast),1,'Crushed stone')
begin('station-floor')
box((0,-.39,0),(12.1,.38,18),joint,.025,'Station substructure')
for sign in (-1,1):
    for x,width,h,mat in [(6.99,2.08,.64,concrete),(9.39,2.72,.46,concrete),
                          (13.38,5.25,.36,stone[4]),(58,84,.30,stone[5])]:
        box((sign*x,(h-.33)/2,0),(width,h+.33,18),mat,.012,'Station pavement')
    box((sign*6.02,.58,0),(.18,.13,18),white,.012,'Platform nosing')
    box((sign*6.24,.646,0),(.29,.021,18),amber,.009,'Tactile warning edge')
    for z in (-8.94,-5.95,-2.97,0,2.97,5.95,8.94):
        box((sign*7.31,.642,z),(1.39,.012,.035),joint,name='Stone tile joint')
        box((sign*9.39,.463,z),(2.6,.01,.037),joint,name='Sidewalk expansion joint')
    box((sign*8.15,.49,0),(.18,.12,18),joint,.013,'Chamfered curb')

paving_colors = [material(f'Paving mineral {i}', color, .89) for i,color in enumerate(
    ['A99C87','BEAE95','B7A58D','C5B59E','9C8D7D','897B6D','B87E63']
)]


def paving_stone(x,z,width,depth,top,mat):
    k = .016
    left,right,front,back = x-width/2,x+width/2,z+depth/2,z-depth/2
    outline = [(left+k,top,front),(right-k,top,front),
               (right,top,front-k),(right,top,back+k),
               (right-k,top,back),(left+k,top,back),
               (left,top,back+k),(left,top,front-k)]
    name = 'Individual chamfered paving stone'
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([coords(point) for point in outline], [], [tuple(range(len(outline)))])
    piece(bpy.data.objects.new(name,mesh), mat, name)


begin('station-pavement-detail')
paving_rng = Random(90)
for sign in (-1,1):
    for center,wide,cols,start_y,stone_len in [(7.21,1.50,3,.655,.84),(9.42,2.52,4,.486,.72)]:
        stone_width = wide/cols
        for column in range(cols):
            x = center+(column-(cols-1)/2)*stone_width
            z = -9 - (column%2)*stone_len*.5
            while z < 9:
                back,front = max(-9,z),min(9,z+stone_len)
                span=front-back
                if span > .06:
                    tone = paving_rng.choices(paving_colors[:6], weights=(21,21,24,17,14,3))[0]
                    paving_stone(sign*x,(back+front)/2,stone_width-.022,span-.026,start_y,tone)
                z += stone_len
    for j in range(25):
        z=-8.64+.72*j
        for x in (8.19,10.72):
            paving_stone(sign*x,z,.16,.688,.476,paving_colors[6 if j%5==1 else 4])
    for j in range(14):
        z=-8.35+1.285*j
        paving_stone(sign*8.01,z,.185,1.254,.654,paving_colors[3])
    for z in (-6.3,1.54,6.12):
        box((sign*8.41,.481,z),(.23,.021,.44),iron,.009,'Flushed drainage mouth')
        for d in (-.148,-.07,0,.071,.149):
            box((sign*8.41,.495,z+d),(.187,.018,.022),steel,name='Recessed stormwater slot')
    for j in range(38):
        x1 = sign*6.244
        z1 = (j-18.5)*.466
        for dx in (-.054,.054):
            paving_stone(x1+dx,z1,.080,.397,.663,amber)

begin('distant-sleeper')
box((0,0,0),(3,.13,.43),wood,name='Distance timber sleeper')
begin('catenary')
for x in (-3.15,0,3.15):
    rod((x,11.55,-9),(x,11.55,9),.019,iron,4,name='Overhead contact wire')

courier = material('Courier ripstop teal', '167477', .76)
courier_shadow = material('Courier stretch side panels', '224650', .86)
courier_trim = material('Courier reflective orange tape', 'F49B48', .55, .18, .035)
courier_lining = material('Courier collar lining', 'D5DDD3', .81)
courier_webbing = material('Courier pack webbing', '3A4852', .91)
hair_sheen = material('Dark auburn hair strand highlights', '493337', .71)


def garment(name, rings, mat, sides=14):
    """Pattern-cut fabric silhouette with independent width and depth at each seam."""
    vertices = []
    for level,x_center,z_center,half_width,half_depth in rings:
        for i in range(sides):
            a = i*2*pi/sides
            vertices.append(coords((x_center+half_width*cos(a),level,z_center+half_depth*sin(a))))
    faces = [tuple(range(sides))]
    for row in range(len(rings)-1):
        for i in range(sides):
            a,b = row*sides+i,row*sides+(i+1)%sides
            faces.append((a,a+sides,b+sides,b))
    faces.append(tuple(reversed(range((len(rings)-1)*sides,len(rings)*sides))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    # Normalize face orientation for lofts specified from ankle to shoulder.
    bm=bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for face in mesh.polygons[1:-1]:
        face.use_smooth=True
    return piece(bpy.data.objects.new(name,mesh),mat,name)


begin('avatar-pelvis')
garment('Patterned running trouser seat',[
    (-.29,0,0,.375,.264),(-.15,0,.012,.444,.306),(.12,0,.018,.436,.281),
    (.29,0,0,.377,.241)],fabric_dark)
garment('Flat woven waistband',[(.197,0,.002,.404,.252),(.282,0,.002,.389,.24)],courier_shadow)

begin('avatar-torso')
garment('Tailored quarter-zip running shell',[
    (.00,0,.01,.379,.251),(.17,0,.018,.408,.263),(.41,0,.002,.449,.271),
    (.72,0,-.015,.523,.309),(1.02,0,-.019,.601,.290),(1.143,0,-.016,.650,.278),
    (1.236,0,-.014,.590,.253),(1.318,0,-.014,.425,.222),
    (1.397,0,-.017,.280,.190),(1.450,0,-.018,.217,.177)],courier)
garment('Turned fabric collar with low front opening',[
    (1.376,0,-.012,.269,.211),(1.446,0,.002,.233,.192),
    (1.505,0,.016,.202,.171)],courier_shadow,18)
for side in (-1,1):
    points=[(side*.366,.20,.129),(side*.414,.42,.158),(side*.497,.71,.181),
            (side*.521,.99,.157)]
    for start,end in zip(points,points[1:]):
        rod(start,end,.015,courier_lining,5,name='Running-shell flatlock seam')
    rod((side*.40,.90,-.217),(side*.36,.32,-.245),.028,courier_webbing,6,name='Low-profile harness')
rod((0,.15,-.252),(0,1.30,-.272),.021,courier_shadow,6,name='Covered quarter zip')
box((0,1.12,-.296),(.069,.09,.028),courier_trim,.015,'Reflective zip pull')
box((0,.80,.314),(.58,.65,.22),courier_webbing,.097,'Compact hydration pack')
box((0,.80,.439),(.48,.50,.040),courier_shadow,.036,'Hydration pack stretch pocket')
for side in (-1,1):
    rod((side*.197,1.018,.451),(side*.197,.59,.451),.014,courier_trim,5,name='Reflective piping')
insignia(0,.84,.467,.186,courier_trim)
rod((-.18,.54,.442),(.18,.54,.442),.033,courier_trim,5,name='Lower visibility strip')

begin('avatar-head')
garment('Short neck with a sculpted trapezius',[
    (-.091,0,.009,.207,.173),(-.035,0,.007,.180,.155),
    (.047,0,-.002,.155,.143),(.145,0,-.018,.165,.141),
    (.191,0,-.036,.186,.158)],skin,20)
garment('Sculpted jaw, cheek and forehead profile',[
    (.103,0,-.065,.105,.133),(.17,0,-.070,.202,.176),(.30,0,-.051,.289,.227),
    (.45,0,-.021,.319,.276),(.61,0,-.018,.312,.269),(.73,0,-.01,.266,.232),
    (.80,0,0,.130,.154)],skin,20)
for side in (-1,1):
    orb((side*.306,.405,.016),(.064,.117,.072),skin,2,'Shaped ear')
    orb((side*.116,.49,-.277),(.059,.025,.02),courier_lining,2,'Eye with upper lid')
    orb((side*.113,.492,-.294),(.025,.025,.009),hair,2,'Iris')
    rod((side*.065,.537,-.272),(side*.174,.543,-.258),.015,hair,5,name='Brow')
orb((0,.396,-.287),(.057,.071,.050),skin,2,'Nasal bridge')
rod((-.062,.274,-.273),(.055,.269,-.273),.009,hair,6,name='Mouth seam')
def sculpt_courier_hair():
    rows, sides = 8, 28
    shell = [(0.007,.864,.008)]
    for row in range(1,rows+1):
        for i in range(sides):
            a = i*2*pi/sides
            # The front stops above the forehead and the back wraps into the nape.
            cut = 1.565-.282*cos(a)+.027*sin(a)*cos(a)
            theta = row*cut/rows
            sweep = .012*sin(a*5+theta*1.6)+.006*sin(a*9+theta*5)
            x = .016*sin(theta)**2 + (.354+sweep*.75)*sin(theta)*sin(a)
            y = .538+(.325+sweep)*cos(theta)
            z = .014-(.325+sweep*.70)*sin(theta)*cos(a)
            shell.append((x,y,z))
    faces = [(0,1+i,1+(i+1)%sides) for i in range(sides)]
    for row in range(rows-1):
        for i in range(sides):
            a = 1+row*sides+i
            b = 1+row*sides+(i+1)%sides
            faces.append((a,a+sides,b+sides,b))
    # Close the edge into the scalp so the nape reads as a cut, not a helmet rim.
    faces.append(tuple(reversed(range(1+(rows-1)*sides,len(shell)))))
    mesh = bpy.data.meshes.new('Tapered swept-back hair')
    mesh.from_pydata([coords(point) for point in shell],[],faces)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    piece(bpy.data.objects.new('Tapered swept-back hair',mesh),hair,'Tapered swept-back hair')

    # Offset, overlapping sculpted locks follow a diagonal part across the crown.
    for i in range(7):
        x = -.239 + i*.072
        rise = .038*sin(i*.67)
        side_weight = abs(i-2.85)/3.2
        path = [
            (x,.697+rise*.23,-.223+side_weight*.045),
            (x+.019,.776+rise*.24,-.219+side_weight*.042),
            (x+.059,.837-side_weight*.053+rise,-.132),
            (x+.086,.865-side_weight*.109,.005),
            (x+.076,.817-side_weight*.090,.141),
            (x+.039,.725-side_weight*.07,.237),
        ]
        tapered_bough(path,[.022,.050,.050,.046,.034,.014],
            hair_sheen if i in (0,2,5) else hair,'Swept crown lock',8)

    for i in range(5):
        x = (i-2)*.103
        taper = abs(i-2)*.013
        tapered_bough(
            [(x+.049,.774-taper,.209),(x+.028,.675-taper,.280),
             (x+.004,.565-taper,.304-abs(x)*.20)],
            [.036,.031,.011],hair_sheen if i==1 else hair,'Tapered nape ridge',7,
        )


sculpt_courier_hair()


begin('avatar-shoulder')
garment('Sleeve with shaped armhole and tapered elbow',[
    (-.77,0,0,.132,.132),(-.55,0,.004,.156,.143),(-.32,0,.010,.177,.153),
    (-.14,0,.004,.202,.174),(.028,0,-.002,.223,.201),
    (.153,0,-.010,.187,.173),(.207,0,-.012,.108,.107)],courier,18)
garment('Elastic elbow cuff',[(-.77,0,0,.138,.138),(-.711,0,0,.140,.136)],courier_shadow)
box((0,-.25,.164),(.137,.051,.035),courier_trim,.012,'Upper sleeve visibility tab')

begin('avatar-elbow')
garment('Compression sleeve and articulated wrist',[
    (-.563,0,-.02,.097,.100),(-.34,0,0,.130,.128),(-.155,0,.006,.153,.149),
    (.048,0,0,.136,.132)],courier_shadow)
garment('Sealed wrist cuff',[(-.565,0,-.02,.103,.106),(-.507,0,-.014,.111,.111)],courier_trim)
garment('Relaxed, partially closed running hand',[
    (-.817,0,-.02,.087,.081),(-.734,0,-.029,.111,.105),(-.634,0,-.021,.110,.095),
    (-.55,0,-.020,.092,.086)],skin,10)
orb((.082,-.673,-.088),(.047,.093,.042),skin,2,'Relaxed thumb')

begin('avatar-hip')
garment('Tapered nylon trouser thigh',[
    (-.82,0,-.012,.142,.144),(-.61,0,.002,.169,.162),(-.33,0,.018,.196,.183),
    (-.08,0,.01,.207,.19),(.113,0,.008,.210,.193)],fabric_dark)
box((0,-.25,.191),(.185,.217,.070),courier_shadow,.042,'Bonded rear cargo pocket')
rod((-.072,-.181,.231),(.071,-.181,.231),.011,courier_trim,5,name='Pocket pull line')

begin('avatar-knee')
garment('Shaped trouser calf with gusseted knee',[
    (-.744,0,-.021,.102,.107),(-.59,0,-.011,.127,.120),(-.38,0,.004,.151,.146),
    (-.193,0,.005,.158,.146),(.067,0,-.012,.147,.147)],fabric_dark)
garment('Taped ankle hem',[(-.746,0,-.022,.106,.113),(-.674,0,-.017,.108,.113)],courier_shadow)
rod((0,-.49,.136),(0,-.342,.153),.016,courier_trim,5,name='Heel visibility accent')

begin('avatar-ankle')
garment('Fitted molded running shoe vamp',[
    (-.251,0,-.146,.202,.355),(-.167,0,-.149,.209,.360),(-.048,0,-.134,.183,.309),
    (.016,0,-.074,.133,.216),(.052,0,.002,.115,.126)],courier_shadow)
garment('Rocker foam running midsole',[
    (-.284,0,-.151,.197,.355),(-.224,0,-.151,.213,.361),(-.194,0,-.150,.210,.361)],
    courier_lining)
for i in range(3):
    box((0,-.283,.09-.206*i),(.28,.023,.143),rubber,.008,'Segmented traction tread')
for i in range(4):
    rod((-.074,-.028-i*.019,-.16-i*.048),(.076,-.028-i*.019,-.16-i*.048),
        .012,courier_lining,5,name='Flat woven lace')
box((0,-.051,.175),(.088,.115,.043),courier_trim,.015,'Shoe pull loop')


begin('bench')
for x in (-.81,.81):
    box((x,.26,0),(.16,.53,.52),iron,.028,'Cast seat support')
    box((x,.63,.24),(.08,.51,.08),iron,.016,'Backrest strut')
for z in (-.21,-.073,.073,.21):
    box((0,.485,z),(2.14,.095,.113),wood,.03,'Rounded wood seat slat')
for y in (.63,.78,.92):
    box((0,y,.27),(2.14,.11,.08),wood,.025,'Wood backrest slat')

begin('utility')
box((0,.65,0),(.73,1.30,.59),blue,.064,'Signal relay cabinet')
box((0,.75,-.30),(.61,1.06,.051),iron,.025,'Service door')
box((-.20,.65,-.34),(.104,.045,.045),steel,.008,'Quarter-turn latch')
for i in range(7):
    box((0,.92+i*.034,-.335),(.34,.018,.036),steel,.005,'Vent louver')
box((0,.084,0),(.87,.168,.69),concrete,.027,'Precast plinth')
insignia(.14,.46,-.351,.13,amber)

# Streetscape clusters remain independent of collisions and use the station kit's material palette.
canvas = material('Weatherproof ochre canvas', 'D99D46', .89)
linen = material('Cream awning textile', 'F3E2BB', .94)
celadon = material('Glazed ceramic sage', '628E7A', .48)
brick = material('Fired rose clay', '9D594B', .88)
brick_accents = [brick, material('Sienna brick', 'AC6754', .87),
                 material('Red oxide brick', '955446', .89),
                 material('Kiln-warm clay', 'B37662', .87)]
paper = material('Warm illuminated poster', 'E3C895', .63, 0, .13)
greenery = material('Young climbing foliage', '548A59', .87)
trail = material('Repaired station paving', 'A5907F', .93)


def legend(body, point, size, mat):
    """Engraved lettering using Blender's bundled typeface."""
    curve = bpy.data.curves.new(body, 'FONT')
    curve.body, curve.align_x, curve.align_y, curve.size = body, 'CENTER', 'CENTER', size
    curve.resolution_u = 2
    source = bpy.data.objects.new(body, curve)
    bpy.context.scene.collection.objects.link(source)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(source.evaluated_get(depsgraph), depsgraph=depsgraph)
    bpy.data.objects.remove(source, do_unlink=True)
    bpy.data.curves.remove(curve)
    obj = bpy.data.objects.new(body, mesh)
    obj.location = coords(point)
    obj.rotation_euler.x = pi / 2
    return piece(obj, mat, body)


def awning(width, depth, y, z, color, center=0):
    for i in range(7):
        x0 = center + (i/7-.5)*width
        x1 = center + ((i+1)/7-.5)*width
        cloth = color if i % 2 == 0 else linen
        polygon([(x0,y+.24,z),(x1,y+.24,z),(x1,y,z+depth),(x0,y,z+depth)],
                .023,cloth,'Stitched canvas awning')
        box(((x0+x1)/2,y-.085,z+depth+.012),
            (x1-x0,.17,.029),cloth,name='Hanging scallop')


def crate(x,y,z,color):
    box((x,y+.17,z),(.49,.34,.41),color,.021,'Stacking crate')
    for dy in (.06,.26):
        box((x,y+dy,z+.213),(.36,.044,.024),white,name='Crate runner')


def flower_box(x, z, color, size=1):
    box((x,.26*size,z),(.86*size,.52*size,.55*size),color,.05,'Glazed planter pot')
    box((x,.524*size,z),(.75*size,.022,.47*size),soil,.013,'Recessed planting soil')
    flowering_border((x,.49*size,z),size*.55,2,4)


for name, color, title in [('coffee', blue, 'ROAST & RAIL'),('market', brick, 'NORTH MARKET')]:
    begin(f'street-{name}')
    box((0,.058,0),(3.50,.116,2.52),trail,.025,'Shop forecourt')
    box((0,.27,-.23),(2.70,.41,1.52),iron,.05,'Raised shop base')
    box((0,1.28,-.35),(2.71,1.84,1.58),color,.045,'Timber kiosk shell')
    for x in (-1.20,-.94,.94,1.20):
        box((x,1.32,.454),(.07,1.53,.08),white,name='Painted corner trim')
    box((0,1.42,.482),(2.08,1.12,.08),iron,.041,'Recessed service window')
    box((0,1.51,.528),(1.94,.84,.034),glass,name='Shop interior')
    box((0,1.05,.60),(2.12,.11,.32),white,.023,'Service counter')
    box((0,2.25,-.32),(2.90,.17,1.75),iron,.046,'Standing seam roof fascia')
    box((0,2.39,.51),(2.35,.41,.13),color,.035,'Shop name sign')
    legend(title,(0,2.38,.592),.245,white)
    awning(2.65,.78,1.90,.58,canvas if name=='coffee' else brick)
    for x in (-.68,0,.68):
        box((x,1.79,.573),(.075,.052,.054),lamp,name='Counter light')
    if name == 'coffee':
        for x,z in [(-.72,.72),(-.59,.66),(.86,.64)]:
            rod((x,1.105,z),(x,1.247,z),.056,white,8,tip=.064,name='Coffee cup')
        rod((1.42,.14,1.05),(1.42,.81,1.05),.06,iron,name='Cafe table pedestal')
        rod((1.42,.81,1.05),(1.42,.875,1.05),.34,wood,12,name='Cafe table')
    else:
        for i in range(5):
            orb((-.71+i*.30,1.20,.69),(.11,.09,.11),amber if i % 2 else red,1,'Produce on counter')
        crate(1.43,.12,.59,wood)
        crate(1.43,.46,.63,brick)
    flower_box(-1.38,.90,celadon,.85)


begin('platform-shelter')
box((0,.04,0),(4.43,.08,1.67),trail,.015,'Shelter pavement pad')
for x in (-2.03,2.03):
    for z in (-.63,.63):
        box((x,1.23,z),(.10,2.45,.105),blue,.018,'Bolted shelter upright')
        box((x,.10,z),(.215,.14,.23),iron,.025,'Shelter anchor plate')
for i in range(5):
    box(((i-2)*.86,2.52,-.04),(.89,.15,1.67),lightblue if i==2 else blue,.032,'Segmented canopy panel')
box((0,2.46,.82),(4.47,.12,.066),white,.012,'Shelter enamel nosing')
box((0,2.352,.47),(3.58,.032,.083),lamp,name='Platform strip lighting')
box((0,.66,-.42),(3.06,.105,.36),wood,.035,'Long platform seat')
for x in (-1.36,0,1.36):
    box((x,.35,-.42),(.11,.60,.25),iron,.025,'Seat mount')
for x in (-1.36,-.45,.45,1.36):
    box((x,1.35,-.69),(.85,.96,.042),glass,name='Tinted windbreak')
    box((x,1.00,-.66),(.70,.033,.026),glint,name='Frosted stripe')
box((0,2.19,.67),(1.85,.30,.075),blue,.025,'Station identification panel')
legend('NORTH QUAY',(0,2.185,.715),.183,white)


begin('platform-information')
box((0,.06,0),(.57,.12,.50),concrete,.045,'Totem foundation')
box((0,1.21,0),(.42,2.31,.27),blue,.049,'Wayfinding totem')
box((0,1.53,.148),(.35,1.07,.043),white,.022,'Transit map plate')
for i in range(3):
    x = (i-1)*.091
    box((x,1.45,.176),(.023,.61,.009),[blue,brick,amber][i],name='Network map line')
    for y in (1.22,1.48,1.71):
        rod((x,y,.180),(x,y,.195),.022,iron,8,name='Interchange marker')
box((0,2.06,.17),(.35,.239,.045),iron,.023,'Platform number plaque')
legend('02',(0,2.064,.203),.186,white)


begin('street-newsstand')
box((0,.73,0),(.76,1.39,.58),blue,.072,'Ticket vending cabinet')
box((0,1.01,.31),(.57,.48,.067),iron,.045,'Ticket machine surround')
box((0,1.06,.355),(.43,.29,.037),paper,.022,'Backlit ticket selector')
for i in range(3):
    box((-.118+.116*i,.90,.38),(.07,.043,.018),[celadon,orange,steel][i],name='Ticket selection key')
box((0,.59,.325),(.30,.076,.026),iron,.014,'Ticket tray')
box((0,1.42,.31),(.64,.204,.044),blue,.024,'Vending sign')
legend('TICKETS',(0,1.427,.342),.131,white)
box((.71,.46,-.04),(.47,.91,.49),iron,.057,'Waste and recycling service bin')
box((.71,.78,.214),(.34,.096,.033),glint,.017,'Recycling flap')
box((.71,.67,.219),(.20,.095,.012),amber,.009,'Collection label')


begin('street-poster')
for x in (-.54,.54):
    box((x,1.06,0),(.12,2.12,.13),iron,.023,'Poster gantry legs')
box((0,1.45,0),(1.15,1.42,.19),blue,.063,'Framed poster case')
box((0,1.45,.105),(.95,1.22,.037),brick,.013,'North Quay poster')
polygon([(-.46,1.01,.132),(.46,1.01,.132),(.46,1.72,.132)],.005,canvas,'Printed abstract coastline')
for dx in (-.28,-.04,.20):
    rod((dx,1.84,.134),(dx,1.84,.144),.09,white,10,name='Poster crest')
legend('QUAY',(0,1.25,.148),.175,white)


def thin_ring(center, radius, thickness, mat):
    x,y,z = center
    for i in range(12):
        a,b = i*pi/6, (i+1)*pi/6
        rod((x+radius*cos(a),y+radius*sin(a),z),
            (x+radius*cos(b),y+radius*sin(b),z),thickness,mat,4,name='Bike rim segment')


begin('street-cycles')
for index in range(2):
    x = (index-.5)*1.12
    z = (index-.5)*.49
    finish = brick if index else celadon
    for wheel in (-.34,.34):
        thin_ring((x+wheel,.275,z),.255,.024,rubber)
        rod((x+wheel,.275,z-.038),(x+wheel,.275,z+.038),.047,steel,6,name='Hub')
    a,b,c,d,e = (x-.34,.275,z),(x-.12,.62,z),(x+.035,.29,z),(x+.25,.61,z),(x+.34,.275,z)
    for start,end in ((a,b),(b,c),(c,a),(b,d),(d,c),(d,e)):
        rod(start,end,.023,finish,5,name='Bike frame tube')
    box((x-.12,.664,z),(.17,.034,.116),rubber,.01,'Bike saddle')
    rod((x+.25,.61,z),(x+.34,.775,z),.022,steel,6,name='Handle stem')
    rod((x+.34,.775,z-.15),(x+.34,.775,z+.15),.017,iron,6,name='Handlebar')
for x in (-.69,0,.69):
    rod((x,0,-.55),(x,.53,-.55),.034,steel,6,name='Bike rack upright')
    rod((x,.53,-.55),(x,.53,-.25),.034,steel,6,name='Bike rack hoop')
    rod((x,.53,-.25),(x,0,-.25),.034,steel,6,name='Bike rack upright')


begin('street-pocket-garden')
box((0,.14,0),(3.58,.28,1.40),brick,.07,'Raised linear garden')
box((0,.303,0),(3.42,.055,1.25),soil,.04,'Planting bed')
for index in range(3):
    flowering_border(((index-1)*.92,.30,sin(index*1.93)*.12),
        .66,(index+1)%3,5)
for x in (-1.54,1.52):
    rod((x,.31,0),(x,1.09,-.09),.043,bark,6,name='Ornamental stem')
    orb((x,1.10,-.08),(.30,.40,.31),greenery,2,'Ornamental topiary')


begin('street-service')
for i in range(3):
    crate((i-1)*.56,0,sin(i*2)*.29,wood if i%2 else blue)
crate(-.56,.34,.02,wood)
box((.91,.54,-.27),(.66,1.08,.61),celadon,.065,'Maintenance locker')
box((.90,.66,.051),(.44,.082,.021),iron,.009,'Locker vent')
box((.90,.40,.052),(.20,.20,.012),white,.015,'Pasted maintenance label')
rod((-.98,0,.04),(-.98,.60,.04),.084,amber,6,name='Corner bollard')
rod((1.42,0,.04),(1.42,.60,.04),.084,amber,6,name='Corner bollard')


begin('street-corner-house')
box((0,2.12,-.40),(4.18,4.24,2.78),brick,.046,'Masonry corner unit')
for x in (-1.49,-.50,.50,1.49):
    box((x,3.15,1.012),(.67,1.27,.086),white,.017,'Stone window surround')
    box((x,3.16,1.07),(.53,1.10,.033),glass,name='Upper sash window')
    box((x,3.12,1.097),(.57,.057,.027),steel,name='Sash bar')
box((0,4.30,-.40),(4.34,.15,2.93),concrete,.031,'Brick parapet cap')
box((0,1.04,1.02),(3.44,1.64,.12),blue,.059,'Recessed gallery front')
box((0,1.11,1.089),(3.09,1.32,.042),glass,.018,'Gallery glazing')
for x in (-1.02,0,1.02):
    box((x,1.10,1.121),(.059,1.30,.036),white,name='Shopfront glazing bar')
box((0,2.04,1.07),(3.34,.26,.092),iron,.016,'Gallery fascia')
legend('QUAY WORKS',(0,2.044,1.124),.181,white)
awning(3.55,.64,1.78,1.11,blue)


begin('street-banner')
rod((0,.14,0),(0,3.7,0),.059,iron,8,tip=.039,name='Banner pole')
box((0,.10,0),(.32,.20,.33),concrete,.042,'Banner footing')
for y in (2.31,3.55):
    rod((0,y,0),(.79,y,0),.033,steel,6,name='Banner arm')
polygon([(0,2.32,0),(.79,2.32,0),(.79,3.55,0),(0,3.55,0)],.029,blue,'Double sided station flag')
for z in (-.012,.041):
    insignia(.4,2.98,z,.31,white)


begin('station-wayfinding')
for x in (-1.47,1.47):
    rod((x,10.03,0),(x,11.05,0),.041,steel,6,name='Gantry sign hanger')
    box((x,10.37,0),(.13,.41,.13),iron,.021,'Vibration bracket')
box((0,10.06,0),(3.34,.66,.17),blue,.064,'North Quay suspended station sign')
box((0,10.06,.095),(3.18,.49,.032),iron,.024,'Enamel station sign plate')
box((0,9.792,.117),(3.04,.025,.018),amber,name='Line identity stripe')
legend('NORTH QUAY',(0,10.053,.122),.36,white)
for x in (-1.43,1.43):
    rod((x,10.064,.126),(x,10.064,.149),.053,amber,8,name='Line marker')

begin('street-pavement-detail')
for x,z in [(-.60,-.81),(-.05,-.38),(.91,.34),(.89,1.08)]:
    box((x,.015,z),(.39,.028,.44),trail,.01,'Replacement paving stone')
    box((x-.13,.031,z),(.04,.007,.08),joint,name='Paving repair edge')
box((-.57,.022,1.05),(.48,.044,.66),iron,.029,'Storm drain set in sidewalk')
for z in (.82,.91,1,1.09,1.18,1.27):
    box((-.57,.048,z),(.33,.020,.030),steel,name='Drain grate bar')
begin('street-distant-canopy')
box((0,2.25,0),(3.56,.18,1.60),blue,.041,'Distance shelter roof')
box((0,2.26,.84),(3.60,.07,.07),white,name='Distance shelter stripe')
box((0,.83,-.63),(3.27,1.66,.08),iron,.017,'Distance support wall')
for x in (-1.62,1.62):
    box((x,1.09,.61),(.12,2.19,.12),blue,.019,'Distance support post')

def arch_face(cx, spring, base, z, radius, border, inner, steps=12):
    """Segmented masonry arch with inset glazing in its actual opening."""
    face = [(cx-radius, base, z), (cx+radius, base, z)]
    face += [(cx+radius*cos(i*pi/steps), spring+radius*sin(i*pi/steps), z)
             for i in range(steps+1)]
    polygon(face, .031, inner, 'Arched window glazing')
    for x in (cx-radius-.07,cx+radius+.07):
        box((x,(spring+base)/2,z+.045),(.14,spring-base,.13),border,.012,'Ashlar jamb')
    for i in range(steps):
        a,b = i*pi/steps,(i+1)*pi/steps
        outer = radius+.14
        points = [(cx+radius*cos(a),spring+radius*sin(a),z+.035),
                  (cx+outer*cos(a),spring+outer*sin(a),z+.035),
                  (cx+outer*cos(b),spring+outer*sin(b),z+.035),
                  (cx+radius*cos(b),spring+radius*sin(b),z+.035)]
        polygon(points,.13,border,'Masonry voussoir')
    box((cx,base-.043,z+.068),(2*radius+.39,.086,.25),border,.013,'Window sill')
    box((cx,(spring+base)/2,z+.049),(.048,spring-base,.043),steel,name='Vertical sash')
    box((cx,spring,z+.06),(2*radius,.045,.055),iron,name='Arched transom')


def roof_pitch(width, low, rise, length, color, center=0, depth_center=0):
    front, back = depth_center + length/2, depth_center - length/2
    for side in (-1,1):
        left,right = [0,side*width/2] if side > 0 else [side*width/2,0]
        left, right = center + left, center + right
        y0,y1 = (low+rise,low) if side > 0 else (low,low+rise)
        polygon([(left,y0,back),(right,y1,back),(right,y1,front),(left,y0,front)],
                -.065,color,'Standing seam roof weave')
        for k in range(8):
            z = depth_center + (k-3.5)*length/8
            rod((center,low+rise+.035,z),(center+side*width/2,low+.028,z),
                .023,iron,4,name='Hand folded roof seam')
    for z in (back,front):
        polygon([(center-width*.47,low,z),(center+width*.47,low,z),(center,low+rise,z)],
                .035,color,'Triangular roof gable')
    rod((center,low+rise+.04,back),(center,low+rise+.04,front),.052,steel,6,name='Ridge cap')


for lod in ('detail','shell'):
    begin(f'quay-hall-{lod}')
    detailed = lod == 'detail'
    box((0,3.8,0),(7.22,7.60,6.20),brick,.083,'Original station hall masonry')
    box((0,.35,0),(7.35,.70,6.28),concrete,.052,'Exposed foundation course')
    box((0,7.54,0),(7.42,.25,6.40),concrete,.045,'Deep stone cornice')
    roof_pitch(7.52,7.66,1.42,6.51,blue)
    box((-2.20,8.96,-1.62),(1.60,2.50,1.59),brick,.054,'Station clock tower')
    box((-2.20,10.22,-1.62),(1.83,.24,1.81),concrete,.035,'Clock tower cornice')
    for i in range(4):
        a,b=i*pi/2,(i+1)*pi/2
        shell = [( -2.20+.96*cos(a),10.32,-1.62+.96*sin(a)),
                 ( -2.20+.96*cos(b),10.32,-1.62+.96*sin(b)),
                 ( -2.20,11.35,-1.62)]
        polygon(shell,.035,blue,'Copper tower roof')
    rod((-2.20,11.18,-1.62),(-2.20,11.91,-1.62),.041,steel,6,name='Tower finial')
    for sign in (-1,1):
        z = sign*3.144
        for x in (-2.46,0,2.46):
            box((x,4.14,z),(.23,6.49,.18),concrete,.018,'Engaged pilaster')
        for x in (-1.23,1.23):
            if detailed and sign == 1:
                arch_face(x,5.25,2.91,z+.054,.88,concrete,glass)
            else:
                box((x,4.30,z), (1.80,2.74,.073),glass,.024,'Tall concourse windows')
        box((0,2.51,z),(7.18,.19,.28),concrete,.033,'Continuous stringcourse')
        box((0,1.44,z),(3.48,2.40,.11),iron,.036,'Concourse entrance')
        box((0,1.44,z+sign*.080),(3.14,2.22,.041),glint,.017,'Frosted entrance glazing')
        for x in (-1.1,0,1.1):
            box((x,1.38,z+sign*.113),(.074,2.20,.072),white,name='Concourse door mullion')
    box((0,2.48,3.35),(3.63,.43,.134),blue,.064,'Historic station name fascia')
    if detailed:
        legend('NORTH QUAY',(0,2.47,3.424),.272,white)
        rod((-2.20,9.32,-.79),(-2.20,9.32,-.74),.60,iron,20,name='Clock bezel')
        rod((-2.20,9.32,-.73),(-2.20,9.32,-.70),.51,white,20,name='Clock enamel dial')
        rod((-2.20,9.32,-.676),(-2.37,9.62,-.676),.018,iron,4,name='Clock minute hand')
        rod((-2.20,9.32,-.674),(-1.91,9.43,-.674),.024,iron,4,name='Clock hour hand')
        for i in range(12):
            a = i*pi/6
            rod((-2.20+.425*cos(a),9.32+.425*sin(a),-.685),
                (-2.20+.478*cos(a),9.32+.478*sin(a),-.685),.014,iron,4,name='Clock index')
        for x,y in [(-2.87,.78),(2.87,.78),(-2.87,2.63),(2.87,2.63)]:
            box((x,y,3.21),(.25,.36,.176),iron,.048,'Concourse lantern')
            box((x,y,3.306),(.16,.25,.041),lamp,.017,'Lantern amber glazing')
        for x in (-3.05,3.05):
            flower_box(x,3.62,celadon)
        # Contrasting hand-set brick runs near the facade edges and arch heads.
        masonry = Random(1092)
        for course in range(24):
            y = .73 + course*.273
            for column in range(14):
                x = (column-6.5)*.49 + ((course%2)*.24)
                if abs(x) > 3.40 or abs(x) < .16:
                    continue
                x_window = abs(abs(x)-1.23)
                in_arch = y >= 2.77 and x_window < 1.08 and (
                    y < 5.25 or x_window*x_window+(y-5.25)**2 < 1.07**2
                )
                if in_arch or (abs(x) < 1.94 and y < 2.69):
                    continue
                tone = masonry.choices(brick_accents, weights=(62,19,14,5))[0]
                box((x,y,3.108),(.439,.233,.018),tone,name='Relief brick')
        for x in (-2.46,0,2.46):
            box((x,6.70,3.292),(.38,.31,.10),concrete,.025,'Carved pilaster capital')
            insignia(x,6.70,3.348,.13,blue)
    for x in (-3.58,3.58):
        for z in (-1.69,0,1.69):
            box((x,4.45,z),(.09,3.21,.96),iron,.027,'Factory sash')
            box((x,4.44,z),(.102,.062,.92),glint,name='End transom')


for lod in ('detail','shell'):
    begin(f'quay-terrace-{lod}')
    detailed = lod == 'detail'
    for i, facade in enumerate([stone[0], brick, lightblue]):
        x = (i-1)*2.61
        height = [7.28,8.25,7.68][i]
        box((x,height/2,-.4),(2.62,height,4.10),facade,.06,'Harbour townhouse')
        box((x,height+.042,-.4),(2.68,.17,4.19),concrete,.024,'Townhouse drip course')
        roof_pitch(2.80,height+.125,1.02,4.22,iron if i!=1 else blue,center=x,depth_center=-.4)
        box((x+.48,height+.99,-.92),(.42,1.01,.44),brick,.03,'Brick chimney stack')
        box((x+.48,height+1.49,-.92),(.54,.13,.55),concrete,.028,'Stack cap')
        for j in range(3):
            y = 2.45+j*1.50
            for b in (-.58,.58):
                box((x+b,y,1.68),(.73,1.16,.11),white,.037 if detailed else 0,'Painted sash frame')
                finish = [glass, glint, glass, curtain, glass][(j*2+i+(b>0))%5]
                box((x+b,y,1.75),(.57,1.02,.04),finish,name='Sash glass')
                if detailed:
                    box((x+b,y-.08,1.78),(.58,.061,.045),iron,name='Sash meeting rail')
                    box((x+b,y-.59,1.82),(.85,.123,.27),concrete,.017,'Townhouse projecting sill')
        box((x-.51,.88,1.69),(.78,1.76,.11),iron,.026,'Townhouse entrance')
        box((x+.55,1.04,1.70),(.93,1.20,.10),blue,.027,'Corner shop display')
        box((x+.55,1.08,1.76),(.73,.97,.033),glint,name='Display glazing')
        if detailed:
            awning(1.16,.49,1.66,1.79,canvas if i!=1 else blue,center=x+.55)
            flower_box(x+.86,2.2,celadon,.56)
            box((x-.51,1.42,1.767),(.41,.44,.038),glint,.013,'Door fanlight')
            box((x-.17,.94,1.777),(.055,.108,.055),steel,.008,'Door latch')
            if i==1:
                for y in (4.11,5.60):
                    box((x,y-.70,1.91),(1.86,.13,.38),iron,.019,'Juliet balcony base')
                    box((x,y-.40,2.10),(1.92,.13,.065),blue,.012,'Balcony handrail')
                    for bx in (-.8,-.4,0,.4,.8):
                        box((x+bx,y-.52,2.10),(.034,.32,.052),iron,name='Balcony picket')


# Continuous perimeter blocks frame open street ends behind the detailed shops.
# Every 13.5 m section meets the next section at the plinth.
for variant in range(3):
    begin(f'quay-perimeter-{variant}')
    box((0,.63,0),(3.48,1.26,13.50),concrete,.028,'Continuous quay backing plinth')
    for cell in range(3):
        z = (cell-1)*4.5
        h = (6.2,8.35,7.15,9.0,6.65)[(variant*2+cell)%5]
        finish = [stone[0],stone[2],brick,stone[4],stone[5]][(variant*3+cell)%5]
        depth = 3.4 + (cell%2)*.49
        box((0,h/2+.64,z),(depth,h,4.49),finish,.055,'Continuous rear street block')
        front = -depth/2
        box((front-.019,1.32,z),(.12,1.56,4.48),concrete,.027,'Recessed circulation base')
        box((front-.052,h+.66,z),(.35,.15,4.50),iron,.026,'Parapet metal coping')
        box((.86,h+.77,z+.24),(1.24,.39,1.34),concrete,.068,'Capped roof enclosure')
        for floor in range(3):
            y=(floor+.70)*(h-1.6)/3+1.47
            for bay in (-1.10,0,1.10):
                window = glint if (variant+cell+floor+int(bay))%6==0 else glass
                box((front-.032,y,z+bay),(.13,1.13,.77),concrete,.024,'Inset sash surround')
                box((front-.103,y,z+bay),(.035,.99,.63),window,.01,'Glazed rear street window')
            box((front-.11,y-.55,z),(.225,.086,4.34),finish,.018,'Continuous masonry sill course')
        for bay in (-1.13,1.13):
            box((front-.107,1.07,z+bay),(.035,1.24,.78),blue,.018,'Street-level enamel service door')
            box((front-.116,1.66,z+bay),(.053,.081,.87),steel,.012,'Drain rain hood')
        box((front-.080,2.13,z),(.210,.137,4.34),iron,.023,'Arcade cornice')

begin('quay-rooftop')
for x in (-.68,.68):
    box((x,.36,0),(.15,.72,.16),iron,.026,'Rooftop tank legs')
    box((x,.06,0),(.26,.12,.31),concrete,.016,'Tank footing')
rod((0,.70,0),(0,2.18,0),.88,lightblue,12,name='Water tower vessel')
rod((0,2.17,0),(0,2.68,0),.92,blue,12,tip=.12,name='Standing seam tank cap')
for y in (.80,1.23,1.91):
    rod((0,y-.039,0),(0,y+.039,0),.908,iron,12,name='Water tank hoop')
for x in (-.19,.19):
    rod((x,.17,.89),(x,2.12,.89),.029,steel,5,name='Tank access ladder rail')
for i in range(7):
    y=.32+i*.24
    rod((-.19,y,.89),(.19,y,.89),.023,steel,5,name='Tank ladder rung')

begin('quay-yard-arcade')
box((0,.24,-.05),(6.22,.48,.56),concrete,.049,'Yard boundary plinth')
for x in (-2.55,-.85,.85,2.55):
    box((x,1.31,-.03),(.36,2.62,.49),brick,.027,'Reused brick yard pier')
    box((x,2.65,-.03),(.51,.13,.61),concrete,.029,'Pillar coping cap')
    box((x,.68,-.03),(.45,.14,.56),concrete,.023,'Pillar base beam')
for x in (-1.71,0,1.71):
    box((x,.96,.04),(1.21,.68,.16),blue,.009,'Decorative iron yard gate')
    for post in (-.43,-.21,0,.21,.43):
        box((x+post,1.47,.05),(.043,.99,.078),iron,name='Iron yard gate bar')
    box((x,1.92,.05),(1.24,.090,.089),iron,.009,'Yard gate header')
    flower_box(x,.43,celadon,.65)

begin('track-shoulder-services')
for side in (-1,1):
    for x in (5.16,5.27):
        rod((side*x,-.041,-9),(side*x,-.041,9),.041,iron,4,name='Square cable conduit')
    for z in (-6.10,.08,6.11):
        box((side*5.22,-.019,z),(.39,.085,.67),concrete,.013,'Cable culvert footing')
        box((side*5.22,.034,z),(.37,.042,.61),iron,.009,'Inspection cover')
        for d in (-.22,-.11,0,.11,.22):
            box((side*5.22,.058,z+d),(.29,.012,.022),steel,name='Cover grip tread')
    for z in (-3.21,4.23):
        box((side*5.48,.021,z),(.28,.11,.41),joint,.017,'Relay mounting pad')
        box((side*5.48,.159,z),(.22,.217,.34),blue,.025,'Shoulder relay switch box')
        box((side*5.48,.175,z+.174),(.14,.071,.013),amber,.009,'Reflective maintenance label')
    for z in (-8.74,-.45,8.52):
        box((side*5.71,.045,z),(.18,.16,.29),iron,.02,'Edge locator shoe')
        box((side*5.71,.132,z),(.15,.021,.24),white,.008,'Positive track-edge marker')

begin('track-junction-hardware')
for side in (-1,1):
    x=side*1.575
    rod((x,-.074,-8.98),(x,-.074,8.98),.038,iron,4,name='Flush inter-track conduit')
    for z in (-6.22,.46,5.88):
        box((x,-.025,z),(.39,.085,.70),concrete,.013,'Cable inspection bedding')
        box((x,.031,z),(.32,.048,.52),iron,.009,'Ribbed service hatch')
        for d in (-.185,-.103,-.021,.061,.143):
            box((x,.061,z+d),(.252,.018,.024),steel,name='Hatch rib')
        box((x,.057,z+.279),(.20,.022,.049),amber,name='Inspection safety strip')
    for z in (-8.05,3.3,8.25):
        box((x,.012,z),(.216,.11,.41),blue,.018,'Low track reference beacon')
        box((x,.075,z),(.13,.017,.24),orange,.005,'Beacon visibility tab')
        box((x,.023,z+.211),(.104,.045,.014),lamp,.005,'Beacon approach reflector')
    for z in (-3.81,2.77):
        box((x,.035,z),(.676,.042,.92),iron,.012,'Cross-track maintenance step')
        for row in range(5):
            box((x,.059,z+(row-2)*.153),(.571,.023,.079),concrete,
                name='Framed maintenance tread')

begin('quay-service-cab')
box((0,.091,0),(2.21,.182,1.63),concrete,.039,'Service cabin plinth')
box((0,1.16,-.16),(1.98,2.20,1.38),blue,.061,'Painted rail-side cabin')
box((0,2.25,-.11),(2.19,.18,1.63),iron,.058,'Folded cabin roof')
box((0,2.354,-.20),(1.61,.14,1.06),lightblue,.034,'Standing seam roof panel')
for x in (-.58,.44):
    box((x,1.48,.561),(.61,.74,.071),iron,.033,'Cabin window gasket')
    box((x,1.484,.608),(.48,.62,.037),glass,.011,'Cabin observation window')
    box((x,1.65,.636),(.41,.028,.018),glint,name='Glazing reflection strip')
box((0,.499,.568),(1.50,.50,.083),courier_shadow,.037,'Enamel access panels')
for i in range(5):
    box((.21+i*.093,.511,.619),(.046,.306,.025),steel,name='Crew room vent')
box((0,2.015,.594),(1.30,.191,.056),iron,.021,'Cabin sign plate')
legend('QUAY SIGNAL',(0,2.016,.631),.134,white)
for x in (-1.20,1.20):
    rod((x,.02,.43),(x,.91,.43),.064,iron,7,name='Galvanized safety post')
    rod((x,.72,.43),(x,.86,.43),.067,amber,7,name='Safety post jacket')

begin('quay-street-vendor')
box((0,.88,-.25),(1.49,1.25,1.07),brick,.043,'Timber stall body')
box((0,1.33,.406),(1.61,.096,.47),wood,.035,'Vendor countertop')
for x in (-.69,.69):
    rod((x,1.21,.27),(x,2.42,.24),.040,iron,7,name='Vendor canopy frame')
awning(1.76,.79,2.30,-.46,blue)
box((0,2.52,-.30),(1.59,.235,.079),brick,.019,'Vendor sign')
legend('QUAY FRUIT',(0,2.52,-.251),.126,white)
for side in (-1,1):
    box((side*.52,1.43,.30),(.47,.126,.42),wood,.014,'Soft wood fruit crate')
    for i in range(6):
        x=side*.52+(i%3-1)*.12
        z=.23+(i//3)*.10
        orb((x,1.54,z),(.068,.063,.065),
            [orange,amber,red][(i+(1 if side>0 else 0))%3],1,'Market fruit')
for x in (-.65,.62):
    rod((x,.31,-.42),(x,.31,-.08),.217,rubber,10,name='Rolling cart wheel')
    rod((x,.31,-.078),(x,.31,-.06),.073,steel,8,name='Cart axle hub')

begin('quay-dispatch-totem')
box((0,.079,0),(.68,.16,.51),concrete,.042,'Post base')
box((0,1.34,0),(.24,2.68,.22),iron,.024,'Enamel wayfinding post')
box((0,2.34,.056),(1.19,.50,.107),blue,.059,'Double faced district sign')
box((0,2.33,.123),(1.08,.40,.044),courier_shadow,.031,'Letterboard bezel')
legend('NORTH QUAY',(0,2.369,.155),.126,white)
legend('MARKET WALK',(0,2.216,.155),.087,amber)
box((0,1.62,.125),(.55,.35,.095),iron,.031,'Transit arrival board')
for i in range(4):
    box((0,1.52+i*.056,.18),(.39,.023,.016),lamp if i==3 else amber,.006,'Backlit departure row')
for side in (-1,1):
    box((side*.20,.52,.06),(.126,.88,.13),blue,.014,'Rounded sign post brace')

begin('diagnostic-box')
box((0,0,0),(1,1,1),iron,name='Unit clearance proxy for developer wireframes')
begin('contact-shadow')
rod((0,-.002,0),(0,.002,0),1,rubber,24,name='Contact decal')
begin('landing-ring')
for i in range(24):
    a,b=i*pi/12,(i+1)*pi/12
    polygon([(cos(a)*.55,sin(a)*.55,0),(cos(a)*.76,sin(a)*.76,0),
             (cos(b)*.76,sin(b)*.76,0),(cos(b)*.55,sin(b)*.55,0)],.003,lamp,'Ring segment')
begin('spark')
orb((0,0,0),(.095,.135,.095),gold_edge,1,'Coin shard')

SURFACE_TILES = ('mineral', 'brick', 'paint', 'steel', 'fabric', 'rubber', 'organic', 'glass')
TILE_SIZE, TILE_BORDER = 128, 8


def smoothstep(start, end, value):
    u = min(1, max(0, (value-start)/(end-start)))
    return u*u*(3-2*u)


def periodic_noise(seed, across, high=None):
    rng = Random(seed)
    if high is None:
        high = across
    grid = [[rng.random() for _ in range(across)] for _ in range(high)]

    def sample(u, v):
        fx, fy = (u%1)*across, (v%1)*high
        x, y = int(fx), int(fy)
        tx, ty = fx-x, fy-y
        tx, ty = tx*tx*(3-2*tx), ty*ty*(3-2*ty)
        a = grid[y][x]*(1-tx) + grid[y][(x+1)%across]*tx
        b = grid[(y+1)%high][x]*(1-tx) + grid[(y+1)%high][(x+1)%across]*tx
        return a*(1-ty)+b*ty

    return sample


def bake_surface_atlas():
    """RGB channels hold luminance variation, roughness variation and relief."""
    low = periodic_noise(201, 5)
    middle = periodic_noise(88, 18)
    grain = periodic_noise(11, 64)
    brushing = periodic_noise(39, 68, 6)
    wood = periodic_noise(38, 22, 4)
    specks = periodic_noise(50, 36)
    pixels = []
    inner = TILE_SIZE-2*TILE_BORDER
    for py in range(TILE_SIZE*2):
        for px in range(TILE_SIZE*4):
            kind = SURFACE_TILES[(py//TILE_SIZE)*4+px//TILE_SIZE]
            u = (px%TILE_SIZE-TILE_BORDER)/inner
            v = (py%TILE_SIZE-TILE_BORDER)/inner
            cloud, mottling, grit = low(u,v)-.5, middle(u,v)-.5, grain(u,v)-.5
            pores = smoothstep(.60,.83,specks(u,v))
            if kind == 'mineral':
                albedo = .5 + cloud*.54 + mottling*.37 + grit*.12 - pores*.21
                rough = .5 + cloud*.36 + pores*.16
                relief = .5 + mottling*.39 + grit*.17 - pores*.32
            elif kind == 'brick':
                dragged = wood(u,v)-.5
                albedo = .5 + cloud*.45 + dragged*.27 + mottling*.25 - pores*.19
                rough = .5 + mottling*.27 - pores*.16
                relief = .5 + dragged*.31 + grit*.15 - pores*.26
            elif kind == 'paint':
                chips = smoothstep(.71,.91,specks(u,v)) * smoothstep(.43,.64,low(u,v))
                albedo = .5 + cloud*.31 + mottling*.13 - chips*.42
                rough = .5 + cloud*.23 + grit*.11 + chips*.32
                relief = .5 + grit*.05 - chips*.29
            elif kind == 'steel':
                brushes = brushing(u,v)-.5
                albedo = .5 + brushes*.31 + cloud*.24 - pores*.12
                rough = .5 + brushes*.43 - grit*.13
                relief = .5 + brushes*.12 - pores*.11
            elif kind == 'fabric':
                weave = sin(u*pi*52)*sin(v*pi*52)
                albedo = .5 + weave*.14 + cloud*.25 + mottling*.12
                rough = .5 + weave*.11 + grit*.11
                relief = .5 + weave*.22 + grit*.09
            elif kind == 'rubber':
                albedo = .5 + cloud*.18 + grit*.16 - pores*.10
                rough = .5 + mottling*.27
                relief = .5 + mottling*.17 + grit*.15 - pores*.23
            elif kind == 'organic':
                dragged = wood(u,v)-.5
                albedo = .5 + cloud*.32 + mottling*.30 + dragged*.38
                rough = .5 + dragged*.28 + mottling*.12
                relief = .5 + dragged*.31 + grit*.11
            else:
                runoff = brushing(u,v)-.5
                albedo = .5 + cloud*.12 + runoff*.12
                rough = .5 + cloud*.25 + runoff*.27
                relief = .5
            pixels.extend((albedo, rough, relief, 1))
    return write_texture('North Quay surface atlas', 'transit-surface.png', TILE_SIZE*4, TILE_SIZE*2, pixels)


def write_texture(name, filename, width, height, pixels):
    image = bpy.data.images.new(name, width=width, height=height)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels)
    image.filepath_raw = str(ROOT/'public'/'assets'/filename)
    image.file_format = 'PNG'
    image.save()
    image.pack()
    image.use_fake_user = True
    image.filepath_raw = '//../public/assets/'+filename
    return image


def surface_kind(name):
    if any(key in name for key in ('brick', 'clay', 'Grout')):
        return 'brick'
    if any(key in name for key in ('concrete', 'mineral', 'paving', 'Paving', 'Crushed stone', 'substrate')):
        return 'mineral'
    if any(key in name for key in ('laminated glass', 'Glazing', 'signal lens', 'Brake lamp')):
        return 'glass'
    if any(key in name for key in ('steel', 'minted')):
        return 'steel'
    if any(key in name for key in ('textile', 'canvas', 'ripstop', 'linen')):
        return 'fabric'
    if any(key in name for key in ('rubber', 'skin', 'hair')):
        return 'rubber'
    if any(key in name for key in ('Canopy', 'Botanical', 'bark', 'foliage', 'wood')):
        return 'organic'
    return 'paint'


def dominant_surface_projection():
    group = bpy.data.node_groups.new('North Quay surface projection', 'ShaderNodeTree')
    group.interface.new_socket(name='Coordinates', in_out='OUTPUT', socket_type='NodeSocketVector')
    surface = group.nodes.new('ShaderNodeNewGeometry')
    position = group.nodes.new('ShaderNodeSeparateXYZ')
    group.links.new(surface.outputs['Position'], position.inputs[0])
    absolute = group.nodes.new('ShaderNodeVectorMath')
    absolute.operation = 'ABSOLUTE'
    group.links.new(surface.outputs['Normal'], absolute.inputs[0])
    normals = group.nodes.new('ShaderNodeSeparateXYZ')
    group.links.new(absolute.outputs[0], normals.inputs[0])

    def vector(first, second):
        node = group.nodes.new('ShaderNodeCombineXYZ')
        group.links.new(position.outputs[first], node.inputs[0])
        group.links.new(position.outputs[second], node.inputs[1])
        return node.outputs[0]

    def compare(first, second, operation):
        node = group.nodes.new('ShaderNodeMath')
        node.operation = operation
        group.links.new(first, node.inputs[0])
        group.links.new(second, node.inputs[1])
        return node.outputs[0]

    def pick(factor, first, second):
        node = group.nodes.new('ShaderNodeMixRGB')
        group.links.new(factor, node.inputs[0])
        group.links.new(first, node.inputs[1])
        group.links.new(second, node.inputs[2])
        return node.outputs[0]

    front_on = compare(normals.outputs['X'], normals.outputs['Y'], 'GREATER_THAN')
    strongest_side = compare(normals.outputs['X'], normals.outputs['Y'], 'MAXIMUM')
    top = compare(normals.outputs['Z'], strongest_side, 'GREATER_THAN')
    upright = pick(front_on, vector('X','Z'), vector('Y','Z'))
    result = group.nodes.new('NodeGroupOutput')
    group.links.new(pick(top, upright, vector('X','Y')), result.inputs['Coordinates'])
    return group


def surface_detail_strength(name):
    name = name.lower()
    if 'skin' in name:
        return .055
    if 'hair' in name:
        return .24
    if name.startswith('courier') or 'indigo textile' in name:
        return .38
    return 1


def attach_blender_materials(atlas):
    """Match the in-game appearance on Blender's editable material slots."""
    item_shaders = []
    projection = dominant_surface_projection()
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        tree = mat.node_tree
        base = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
        index = SURFACE_TILES.index(surface_kind(mat.name))
        mat['surfaceTile'] = index
        strength = surface_detail_strength(mat.name)
        mat['surfaceDetailStrength'] = strength
        values = {key: base.inputs[key].default_value
                  for key in ('Roughness', 'Metallic')}
        rgb = tuple(base.inputs['Base Color'].default_value)
        material_detail = tree.nodes.new('ShaderNodeTexImage')
        material_detail.label = 'North Quay material atlas'
        material_detail.image = atlas
        material_detail.projection = 'FLAT'
        material_detail.interpolation = 'Linear'
        project = tree.nodes.new('ShaderNodeGroup')
        project.node_tree = projection
        split = tree.nodes.new('ShaderNodeSeparateXYZ')
        combine = tree.nodes.new('ShaderNodeCombineXYZ')
        tree.links.new(project.outputs['Coordinates'], split.inputs[0])
        axes = ('X','Y')
        for component, extent, column in zip(axes, (4,2), (index%4,index//4)):
            scale = tree.nodes.new('ShaderNodeMath')
            scale.operation = 'MULTIPLY'
            scale.inputs[1].default_value = 1.15 if index < 2 else 2.3 if index == 4 else 1.65
            tree.links.new(split.outputs[component], scale.inputs[0])
            modulo = tree.nodes.new('ShaderNodeMath')
            modulo.operation = 'FRACT'
            tree.links.new(scale.outputs[0], modulo.inputs[0])
            remap = tree.nodes.new('ShaderNodeMath')
            remap.operation = 'MULTIPLY_ADD'
            remap.inputs[1].default_value = (TILE_SIZE-2*TILE_BORDER)/(extent*TILE_SIZE)
            remap.inputs[2].default_value = (TILE_BORDER+column*TILE_SIZE)/(extent*TILE_SIZE)
            tree.links.new(modulo.outputs[0], remap.inputs[0])
            tree.links.new(remap.outputs[0], combine.inputs[component])
        tree.links.new(combine.outputs[0], material_detail.inputs['Vector'])
        channels = tree.nodes.new('ShaderNodeSeparateColor')
        tree.links.new(material_detail.outputs['Color'], channels.inputs[0])
        tone = tree.nodes.new('ShaderNodeMath')
        tone.operation = 'MULTIPLY_ADD'
        tone.inputs[1].default_value, tone.inputs[2].default_value = .64*strength, 1-.32*strength
        tree.links.new(channels.outputs['Red'], tone.inputs[0])
        color = tree.nodes.new('ShaderNodeMixRGB')
        color.blend_type = 'MULTIPLY'
        color.inputs[0].default_value, color.inputs[1].default_value = 1, rgb
        tree.links.new(tone.outputs[0], color.inputs[2])
        tree.links.new(color.outputs[0], base.inputs['Base Color'])
        gloss = tree.nodes.new('ShaderNodeMath')
        gloss.operation = 'MULTIPLY_ADD'
        gloss.inputs[1].default_value, gloss.inputs[2].default_value = .22*strength, values['Roughness']-.11*strength
        tree.links.new(channels.outputs['Green'], gloss.inputs[0])
        tree.links.new(gloss.outputs[0], base.inputs['Roughness'])
        if index != SURFACE_TILES.index('glass'):
            bump = tree.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value = .24*strength
            bump.inputs['Distance'].default_value = .017
            tree.links.new(channels.outputs['Blue'], bump.inputs['Height'])
            tree.links.new(bump.outputs[0], base.inputs['Normal'])
        item_shaders.append((tree,base))

    return item_shaders


def bake_atmosphere():
    width, height = 768, 384
    fog, zenith = (.68,.75,.80), (.075,.285,.49)
    low_sky, ground = (.24,.53,.73), (.25,.23,.22)
    peach, warm_white = (.96,.71,.50), (1.0,.91,.76)
    fine = periodic_noise(326, 77, 36)
    billows = periodic_noise(140, 21, 17)
    cloud_mass = periodic_noise(166, 12, 9)
    banks = (
        (.156,.599,.082,.026,.55), (.304,.612,.063,.029,.66),
        (.398,.562,.108,.020,.48), (.745,.619,.13,.021,.5),
        (.962,.560,.22,.022,.28),
    )

    def mix(first, second, amount):
        return tuple(a * (1-amount) + b*amount for a,b in zip(first,second))

    panorama, lighting = [], []
    for y in range(height):
        v = (y+.5)/height
        height_factor = smoothstep(.5,.615,v)
        reflected = mix(ground, fog, smoothstep(.06,.52,v)) if v < .5 else mix(fog, zenith, height_factor*.7)
        high = mix(mix(fog, low_sky, height_factor),zenith,smoothstep(.57,.98,v))
        for x in range(width):
            angle = x/width
            azimuth = abs(angle-.59)
            azimuth = min(azimuth,1-azimuth)
            glow = exp(-(azimuth**2/.056+(v-.55)**2/.020))
            sky = mix(high,peach,glow*(1-height_factor)*.47)
            if .514 < v < .717:
                flow = sin(angle*pi*10+.68)*.015
                mass = cloud_mass(angle+.036,v*1.72+flow)
                texture = billows(angle,v*1.56+flow)
                grain = fine(angle+.08,v*2.15+flow)
                envelope = 0
                for center, altitude, width_u, width_v, opacity in banks:
                    dx = abs(angle-center)
                    dx = min(dx,1-dx)
                    envelope += exp(-((dx/width_u)**2 + ((v-altitude)/width_v)**2))*opacity
                opacity = smoothstep(.22,.62, envelope*(.49+mass*.45+texture*.31+grain*.08))
                highlight = smoothstep(.28,.77,texture*.65 + smoothstep(.52,.67,v)*.38)
                tone = mix((.52,.59,.68), warm_white, highlight*.74+glow*.23)
                sky = mix(sky,tone,opacity*.84)
            panorama.extend((*[linear(c) for c in sky],1))
            if x%4==0 and y%4==0:
                specular = exp(-(azimuth**2/.0039+(v-.624)**2/.004))
                reflection = mix(reflected,warm_white,specular*.74+glow*.16)
                lighting.extend((*[linear(c) for c in reflection],1))
    write_texture('North Quay late-afternoon sky', 'transit-sky.png', width, height, panorama)
    write_texture('North Quay late-afternoon reflection', 'transit-reflection.png', width//4, height//4, lighting)


def subdivide_track_spans():
    """Add axial sections so adjacent meshes follow the same projected curve."""
    bpy.context.view_layer.update()
    names = ('station-floor','track-bed','rail','catenary','track-shoulder-services','track-junction-hardware')
    for name in names:
        for obj in bpy.data.objects[name].children:
            world = obj.matrix_world
            bounds = [-(world @ Vector(v)).y for v in obj.bound_box]
            if max(bounds) - min(bounds) < 3:
                continue
            inverse = world.inverted()
            direction = world.to_3x3().transposed() @ Vector((0,1,0))
            mesh = obj.data
            bm = bmesh.new()
            bm.from_mesh(mesh)
            for i in range(-5,6):
                z = i * 1.5
                if min(bounds)+.01 < z < max(bounds)-.01:
                    bmesh.ops.bisect_plane(
                        bm, geom=list(bm.verts)+list(bm.edges)+list(bm.faces),
                        dist=.00005, plane_co=inverse @ Vector((0,-z,0)), plane_no=direction,
                    )
            bm.to_mesh(mesh)
            bm.free()


subdivide_track_spans()
atlas = bake_surface_atlas()
bake_atmosphere()
blender_materials = attach_blender_materials(atlas)


def arrange_authoring_view():
    # Keep every named model editable and spatially separated in the .blend file.
    from mathutils import Quaternion
    for index, name in enumerate(sorted(assets)):
        obj = bpy.data.objects[name]
        obj.location = ((index%8-3.5)*19, (index//8)*26, 0)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                viewport = area.spaces.active
                viewport.region_3d.view_distance = 185
                viewport.region_3d.view_location = (0,106,0)
                viewport.region_3d.view_rotation = Quaternion((.84,.49,.11,.21)).normalized()
                viewport.shading.color_type = 'MATERIAL'
                viewport.clip_end = 1500


# Preserve all named editable parts, then export a single model library. The
# browser flattens each asset into a single draw-call geometry with PBR channels.
arrange_authoring_view()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/'motion-rush-transit.blend'), compress=True)
# Keep the atlas shader in the editable .blend. The web renderer applies the
# same maps after combining primitives, so export only the base PBR values.
for tree, shader in blender_materials:
    for key in ('Base Color', 'Roughness', 'Normal'):
        for link in list(shader.inputs[key].links):
            tree.links.remove(link)
for name in assets:
    bpy.data.objects[name].location = (0,0,0)
bpy.context.view_layer.update()
glb = ROOT/'public'/'assets'/'motion-rush-transit.glb'
bpy.ops.export_scene.gltf(
    filepath=str(glb),
    export_format='GLB', export_apply=True, export_materials='EXPORT', export_extras=True,
    export_texcoords=False, export_normals=True, export_cameras=False, export_lights=False,
)

# Blender's exporter omits custom properties on some evaluated material copies.
# Write the atlas slots from the authored materials before packing the GLB.
def set_surface_extras(document):
    for material in document['materials']:
        name = material['name']
        extras = material.setdefault('extras', {})
        extras['surfaceTile'] = SURFACE_TILES.index(surface_kind(name))
        extras['surfaceDetailStrength'] = surface_detail_strength(name)


rewrite_glb(glb, glb, set_surface_extras)
