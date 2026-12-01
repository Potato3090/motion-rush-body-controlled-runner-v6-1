"""Model and export the original Motion Rush transit kit with Blender 5.2.

Run: blender --background --factory-startup --python art/build_assets.py
"""
from math import cos, exp, sin, pi
from pathlib import Path
from random import Random

import bpy
import bmesh
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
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
rod((0,.12,0),(0,4.0,0),.105,iron,10,tip=.055,name='Tapered lamp standard')
box((0,.13,0),(.44,.26,.44),concrete,.055,'Cast base')
rod((0,3.98,0),(-.69,4.21,0),.055,iron,8)
box((-.69,4.17,0),(.54,.18,.27),blue,.065,'Die-cast luminaire')
box((-.69,4.073,0),(.40,.025,.17),lamp,.01,'Prismatic diffuser')

begin('railing')
for z in (-3.82,0,3.82):
    box((0,.64,z),(.105,1.28,.13),blue,.02,'Enamel post')
    box((0,.07,z),(.28,.14,.30),iron,.02,'Anchor shoe')
for y in (.49,1.18):
    rod((0,y,-3.96),(0,y,3.96),.061,steel,8,name='Handrail')
for i in range(14):
    box((0,.69,(i-6.5)*.55),(.046,.8,.046),blue,.008,'Infill picket')

begin('planter')
box((0,.22,0),(1.37,.44,1.02),concrete,.075,'Cast planter')
box((0,.455,0),(1.18,.04,.86),soil,.04,'Soil inset')
for x in (-.43,0,.43):
    orb((x,.63,0),(.32,.23,.36),leaf[rng.randrange(1,4)],1,'Ground cover')

for form in range(3):
    for lod in ('near','far'):
        begin(f'tree-{form}-{lod}')
        h = [4.1,5.25,5.0][form]
        rod((0,.03,0),(.12,h*.77,.09),.19,bark,8,tip=.075,name='Tapered branching trunk')
        amount = 9 if lod == 'near' else 4
        for n in range(amount):
            a = n*2.399
            r = (.43+(.49 if n%2 else .21))*[1.05,.76,1.10][form]
            y = h*(.63 + (n/amount)*.29)
            x,z = cos(a)*r,sin(a)*r
            if lod == 'near':
                rod((.08,y*.68,.03),(x,y,z),.061,bark,6,tip=.024,name='Secondary branch')
            orb((x,y,z), (1.10,.83 if form!=1 else 1.01,1.0),
                leaf[(n+form)%len(leaf)],2 if lod=='near' else 1,'Sculpted crown')
for form in range(3):
    begin(f'shrub-{form}')
    for i in range(5):
        a = i*2.4
        orb((.33*cos(a),.28+i*.035,.28*sin(a)),(.45,.38,.43),leaf[(i+form)%4],1,'Layered foliage')
    if form == 2:
        for i in range(6):
            a = i*2.4
            orb((.39*cos(a),.56+i*.018,.3*sin(a)),(.095,.075,.092),amber,1,'Flower cluster')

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
box((0,6.42,0),(18.2,.46,3.1),concrete,.08,'Precast bridge deck')
for x in (-8.5,8.5):
    box((x,3.13,0),(.80,6.23,1.55),concrete,.09,'Rounded abutment pier')
for z in (-1.52,1.52):
    box((0,7.18,z),(18.15,.095,.105),blue,.018,'Bridge coping rail')
    box((0,6.83,z),(18.15,.11,.14),blue,.022,'Bridge bottom rail')
    for i in range(21):
        x=(i-10)*.86
        box((x,7.00,z),(.062,.44,.11),iron,.009,'Parapet rib')
    box((0,6.46,z*1.10),(4.1,.40,.09),blue,.045,'Wayfinding fascia')
    for x in (-.72,0,.72):
        insignia(x,6.46,z*1.14,.155,white)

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
            for j in (-1,1):
                box((offset+j*topw*.5,h*.65,0),(.09,h*.46,topd*.65),glass,.03,'Distance glazing band')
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

begin('station-tactile')
for sign in (-1,1):
    for j in range(36):
        for x in (6.19,6.29):
            box((sign*x,.660,(j-17.5)*.50),(.055,.021,.20),gold,name='Raised tactile strip')
begin('distant-sleeper')
box((0,0,0),(3,.13,.43),wood,name='Distance timber sleeper')
begin('catenary')
for x in (-3.15,0,3.15):
    rod((x,11.55,-9),(x,11.55,9),.019,iron,4,name='Overhead contact wire')

# Avatar is built in rigid articulated sections aligned to the game's pivots.
begin('avatar-pelvis')
orb((0,.03,0),(.49,.30,.33),fabric_dark,name='Tailored hip')
box((0,.231,0),(.92,.10,.53),rubber,.048,'Webbing waistband')
box((0,.23,-.279),(.21,.10,.045),steel,.02,'Belt buckle')
begin('avatar-torso')
orb((0,.66,0),(.70,.71,.40),fabric,name='Sculpted running shell')
orb((0,1.19,.25),(.40,.27,.25),white,name='Folded performance hood')
box((0,.72,.44),(.64,.67,.23),fabric_dark,.106,'Transit day pack')
box((0,.69,.574),(.51,.43,.052),blue,.062,'Molded pack pocket')
insignia(0,.70,.614,.21,lamp)
for x in (-.36,.36):
    rod((x,1.20,-.27),(x,.23,-.34),.043,rubber,6,name='Shoulder harness')
    box((x,.66,-.392),(.105,.12,.038),steel,.014,'Strap adjuster')
rod((0,.21,-.37),(0,1.20,-.31),.019,white,6,name='Jacket zipper')
begin('avatar-head')
rod((0,-.16,0),(0,.24,0),.18,skin,10,name='Neck')
orb((0,.48,-.012),(.415,.475,.40),skin,3,'Sculpted face')
for x in (-.4,.4):
    orb((x,.44,.012),(.096,.126,.093),skin,2,'Ear')
orb((0,.42,-.408),(.09,.10,.083),skin,2,'Nose')
orb((0,.74,.03),(.44,.275,.397),hair,2,'Swept crop')
for i in range(7):
    x=(i-3)*.10
    orb((x,.80+sin(i*.67)*.055,-.17),(.112,.173,.27),hair,2,'Hair lock')
for x in (-.171,.171):
    orb((x,.55,-.363),(.105,.061,.043),white,2,'Eye')
    orb((x,.551,-.402),(.042,.046,.017),hair,2,'Pupil')
rod((-.1,.292,-.365),(.1,.30,-.365),.018,hair,6,name='Mouth')
begin('avatar-shoulder')
orb((0,-.21,0),(.246,.32,.239),fabric,2,'Jacket sleeve')
orb((0,-.50,0),(.174,.285,.168),fabric_dark,2,'Compression sleeve')
box((0,-.35,.174),(.17,.17,.055),white,.025,'Sleeve patch')
begin('avatar-elbow')
orb((0,-.26,0),(.161,.305,.15),fabric_dark,2,'Forearm')
orb((0,-.62,-.016),(.157,.173,.141),skin,2,'Hand')
orb((.112,-.56,-.075),(.075,.12,.082),skin,2,'Thumb')
box((0,-.49,0),(.30,.105,.27),blue,.035,'Cuff')
begin('avatar-hip')
orb((0,-.36,0),(.237,.46,.231),fabric_dark,2,'Tapered running trousers')
box((0,-.35,.195),(.26,.26,.095),blue,.057,'Cargo pocket')
begin('avatar-knee')
orb((0,-.28,0),(.188,.43,.174),fabric_dark,2,'Lower leg')
orb((0,-.04,-.083),(.177,.19,.15),rubber,2,'Knee reinforcement')
begin('avatar-ankle')
box((0,-.213,-.16),(.51,.145,.83),white,.067,'Molded foam midsole')
orb((0,-.102,-.18),(.237,.186,.421),blue,2,'Technical sneaker upper')
box((0,-.273,-.16),(.47,.055,.77),rubber,.025,'Split traction outsole')
for i in range(4):
    box((0,-.005,-.27-i*.052),(.238,.028,.024),white,.011,'Laces')
box((0,-.12,.224),(.19,.132,.066),orange,.02,'Heel pull tab')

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
    orb((x,.56*size,z),(.40*size,.16*size,.25*size),leaf[1],1,'Planter foliage')
    for i in (-1,0,1):
        orb((x+i*.21*size,(.65+(.08 if i==0 else .03))*size,z+.09*size),
            (.107*size,.098*size,.102*size),amber if i==0 else orange,1,'Marigold bloom')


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
for i in range(9):
    x = (i-4)*.36
    z = sin(i*1.93)*.33
    orb((x,.43+(i%3)*.10,z),(.27,.29,.28),leaf[i%4],1,'Mixed border planting')
    if i % 2:
        orb((x,.68,z),(.102,.078,.099),amber if i % 3 else orange,1,'Border flower')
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

begin('cloud')
orb((0,0,0),(1,.78,.92),white,2,'Atmospheric lobe')
begin('contact-shadow')
rod((0,-.002,0),(0,.002,0),1,rubber,24,name='Contact decal')
begin('landing-ring')
for i in range(24):
    a,b=i*pi/12,(i+1)*pi/12
    polygon([(cos(a)*.55,sin(a)*.55,0),(cos(a)*.76,sin(a)*.76,0),
             (cos(b)*.76,sin(b)*.76,0),(cos(b)*.55,sin(b)*.55,0)],.003,lamp,'Ring segment')
begin('spark')
orb((0,0,0),(.095,.135,.095),gold_edge,1,'Coin shard')

def export_surface_grain():
    size = 128
    tile = Random(26012026)
    fine = [[tile.random() for _ in range(size)] for _ in range(size)]
    large = [[tile.random() for _ in range(16)] for _ in range(16)]

    def sample(x, y):
        i, j = x//8, y//8
        u, v = (x%8)/8, (y%8)/8
        u, v = u*u*(3-2*u), v*v*(3-2*v)
        a = large[j][i]*(1-u) + large[j][(i+1)%16]*u
        b = large[(j+1)%16][i]*(1-u) + large[(j+1)%16][(i+1)%16]*u
        return a*(1-v)+b*v

    pixels = []
    for y in range(size):
        for x in range(size):
            coarse = sample(x,y)
            grain = fine[y][x]
            aggregate = .58 + (coarse-.5)*.32 + (grain-.5)*.44
            brushing = .53 + (fine[y][x//16]-.5)*.27 + (grain-.5)*.22
            textile = .55 + .15*cos(x*pi/2)*cos(y*pi/2) + (grain-.5)*.14
            pixels.extend((aggregate, brushing, textile, 1))
    write_texture('Seamless material grain', 'transit-surface.png', size, size, pixels)


def write_texture(name, filename, width, height, pixels):
    image = bpy.data.images.new(name, width=width, height=height)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels)
    image.filepath_raw = str(ROOT/'public'/'assets'/filename)
    image.file_format = 'PNG'
    image.save()
    image.pack()
    image.use_fake_user = True


def bake_atmosphere():
    width, height = 128, 64
    fog = (0.78, 0.87, 0.88)
    zenith = (0.15, 0.38, 0.60)
    low_sky = (0.40, 0.65, 0.76)
    station = (.23,.27,.25)
    warm = (.99,.81,.56)

    def mix(first, second, amount):
        return tuple(a * (1-amount) + b*amount for a,b in zip(first,second))

    panorama, lighting = [], []
    for y in range(height):
        v = (y+.5)/height
        height_factor = max(0, min(1, (v-.5)*8))
        reflected = mix(station, fog, min(1,v*2)) if v < .5 else mix(fog, zenith, height_factor*.72)
        high = mix(fog, low_sky, height_factor)
        high = mix(high, zenith, max(0,(v-.60)/.4)**.65)
        for x in range(width):
            angle = x/width
            azimuth = abs(angle-.92)
            azimuth = min(azimuth,1-azimuth)
            glow = exp(-(azimuth**2/.013+(v-.61)**2/.015))
            sky = mix(high,warm,glow*.23*height_factor)
            reflected_color = mix(reflected,warm,glow*.48)
            panorama.extend((*[linear(c) for c in sky],1))
            lighting.extend((*[linear(c) for c in reflected_color],1))
    write_texture('Station afternoon panorama', 'transit-sky.png', width, height, panorama)
    write_texture('Station afternoon reflection', 'transit-reflection.png', width, height, lighting)


export_surface_grain()
bake_atmosphere()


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
for name in assets:
    bpy.data.objects[name].location = (0,0,0)
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(
    filepath=str(ROOT/'public'/'assets'/'motion-rush-transit.glb'),
    export_format='GLB', export_apply=True, export_materials='EXPORT',
    export_texcoords=False, export_normals=True, export_cameras=False, export_lights=False,
)
