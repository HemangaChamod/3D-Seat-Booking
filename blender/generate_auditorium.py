
import json
import math
from pathlib import Path

import bpy
from mathutils import Vector

PROJECT_ROOT = Path(__file__).resolve().parent.parent
BLEND_PATH = PROJECT_ROOT / "model" / "cinema_auditorium_v1.blend"
GLB_PATH = PROJECT_ROOT / "exports" / "cinema_auditorium_v1.glb"
MANIFEST_PATH = PROJECT_ROOT / "data" / "seat_manifest.json"
PREVIEW_DIR = PROJECT_ROOT / "previews"
VALIDATION_JSON_PATH = PROJECT_ROOT / "validation" / "validation_report.json"
VALIDATION_MD_PATH = PROJECT_ROOT / "validation" / "validation_report.md"

ROW_LABELS = list("ABCDEFGHIJ")
SEATS_PER_ROW = 11
SEAT_BANKS = [4, 3, 4]  # Two aisles: four seats, three seats, four seats.
SEAT_SPACING = 1.18
ROW_SPACING = 1.75
ROW_RISE = 0.32
FRONT_ROW_Y = 6.4
BASE_PLATFORM_TOP = 0.34

HALL_WIDTH = 20.0
HALL_FRONT_Y = -2.0
HALL_REAR_Y = 26.0
HALL_HEIGHT = 8.4
WALL_THICKNESS = 0.28

SCREEN_WIDTH = 13.8
SCREEN_HEIGHT = 5.35
SCREEN_Y = -1.48
SCREEN_CENTER_Z = 4.25

SEAT_WIDTH = 0.92
SEAT_DEPTH = 0.90
SEATED_EYE_HEIGHT = 1.72
SEATED_EYE_FORWARD_OFFSET = -0.12

RENDER_WIDTH = 720
RENDER_HEIGHT = 405
RENDER_SAMPLES = 32

COLOURS = {
    "wall": (0.025, 0.035, 0.052, 1.0),
    "wall_panel": (0.065, 0.075, 0.095, 1.0),
    "floor": (0.035, 0.040, 0.050, 1.0),
    "carpet": (0.080, 0.025, 0.035, 1.0),
    "seat_fabric": (0.175, 0.008, 0.018, 1.0),
    "seat_shell": (0.025, 0.022, 0.026, 1.0),
    "metal": (0.14, 0.12, 0.10, 1.0),
    "gold": (0.70, 0.40, 0.10, 1.0),
    "warm_light": (1.0, 0.42, 0.12, 1.0),
    "screen": (0.96, 0.97, 0.98, 1.0),
}


# General Blender helpers

def ensure_output_folders():
    """Create every deliverable folder before Blender writes files."""
    for folder in [
        BLEND_PATH.parent,
        GLB_PATH.parent,
        MANIFEST_PATH.parent,
        PREVIEW_DIR,
        VALIDATION_JSON_PATH.parent,
    ]:
        folder.mkdir(parents=True, exist_ok=True)


def clear_scene():
    """Remove the startup cube, camera and light for a repeatable build."""
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)

    for collection in list(bpy.data.collections):
        if collection.name != "Collection":
            bpy.data.collections.remove(collection)


def create_collection(name):
    collection = bpy.data.collections.get(name)
    if collection is None:
        collection = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(collection)
    return collection


def move_to_collection(obj, collection):
    for current_collection in list(obj.users_collection):
        current_collection.objects.unlink(obj)
    collection.objects.link(obj)


def create_material(name, colour, roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    material.diffuse_color = colour
    principled = material.node_tree.nodes.get("Principled BSDF")
    principled.inputs["Base Color"].default_value = colour
    principled.inputs["Roughness"].default_value = roughness
    principled.inputs["Metallic"].default_value = metallic
    if emission is not None:
        emission_input = principled.inputs.get("Emission Color") or principled.inputs.get("Emission")
        if emission_input is not None:
            emission_input.default_value = emission
        strength_input = principled.inputs.get("Emission Strength")
        if strength_input is not None:
            strength_input.default_value = emission_strength
    return material


def assign_material(obj, material):
    if obj.data and hasattr(obj.data, "materials"):
        obj.data.materials.append(material)


def create_box(name, size, location, material, collection, bevel=0.0):
    """Create a simple box and optionally soften its edges."""
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    assign_material(obj, material)
    if bevel > 0.0:
        modifier = obj.modifiers.new(name="Soft_Edges", type="BEVEL")
        modifier.width = bevel
        modifier.segments = 2
    move_to_collection(obj, collection)
    return obj


def create_cylinder(name, radius, depth, location, material, collection, rotation=(0, 0, 0), vertices=24):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    assign_material(obj, material)
    move_to_collection(obj, collection)
    return obj


def create_text(name, body, location, rotation, size, material, collection, extrude=0.008, align="CENTER"):
    bpy.ops.object.text_add(location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.body = body
    obj.data.align_x = align
    obj.data.align_y = "CENTER"
    obj.data.size = size
    obj.data.extrude = extrude
    obj.data.bevel_depth = 0.003
    obj.data.bevel_resolution = 1
    assign_material(obj, material)
    move_to_collection(obj, collection)
    return obj


def point_object_at(obj, target, track_axis="-Z", up_axis="Y"):
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat(track_axis, up_axis).to_euler()


def create_area_light(name, location, target, energy, colour, size, collection):
    light_data = bpy.data.lights.new(name=name, type="AREA")
    light_data.energy = energy
    light_data.color = colour[:3]
    light_data.shape = "RECTANGLE"
    light_data.size = size
    light_data.size_y = size * 0.55
    light = bpy.data.objects.new(name, light_data)
    collection.objects.link(light)
    light.location = location
    point_object_at(light, target)
    return light


def create_point_light(name, location, energy, colour, radius, collection):
    light_data = bpy.data.lights.new(name=name, type="POINT")
    light_data.energy = energy
    light_data.color = colour[:3]
    light_data.shadow_soft_size = radius
    light = bpy.data.objects.new(name, light_data)
    collection.objects.link(light)
    light.location = location
    return light


def create_camera(name, location, target, focal_length, collection):
    camera_data = bpy.data.cameras.new(name)
    camera_data.lens = focal_length
    camera_data.sensor_width = 36.0
    camera = bpy.data.objects.new(name, camera_data)
    collection.objects.link(camera)
    camera.location = location
    point_object_at(camera, target)
    return camera



# Auditorium geometry

def build_materials():
    materials = {
        "wall": create_material("MAT_Wall_Navy", COLOURS["wall"], roughness=0.72),
        "panel": create_material("MAT_Acoustic_Panel", COLOURS["wall_panel"], roughness=0.88),
        "floor": create_material("MAT_Floor", COLOURS["floor"], roughness=0.82),
        "carpet": create_material("MAT_Carpet_Wine", COLOURS["carpet"], roughness=0.95),
        "seat": create_material("MAT_Seat_Available", COLOURS["seat_fabric"], roughness=0.28),
        "shell": create_material("MAT_Seat_Shell", COLOURS["seat_shell"], roughness=0.40),
        "metal": create_material("MAT_Dark_Metal", COLOURS["metal"], roughness=0.30, metallic=0.75),
        "gold": create_material("MAT_Brushed_Gold", COLOURS["gold"], roughness=0.34, metallic=0.78),
        "screen": create_material(
            "MAT_Screen_Neutral",
            COLOURS["screen"],
            roughness=0.24,
            emission=COLOURS["screen"],
            emission_strength=0.62,
        ),
        "warm_emission": create_material(
            "MAT_Warm_Light",
            COLOURS["warm_light"],
            roughness=0.25,
            emission=COLOURS["warm_light"],
            emission_strength=7.0,
        ),
    }

    # A restrained clear coat gives the red upholstery a leather-like highlight.
    leather_shader = materials["seat"].node_tree.nodes.get("Principled BSDF")
    coat_weight = leather_shader.inputs.get("Coat Weight")
    coat_roughness = leather_shader.inputs.get("Coat Roughness")
    if coat_weight is not None:
        coat_weight.default_value = 0.30
    if coat_roughness is not None:
        coat_roughness.default_value = 0.22
    return materials


def create_architecture(materials, collections):
    architecture = collections["architecture"]
    details = collections["details"]

    # Main shell. The rear wall is continuous so the raised seating does not sit above
    # an unusable doorway or suggest an inaccessible exit.
    create_box("Floor_Main", (HALL_WIDTH, HALL_REAR_Y - HALL_FRONT_Y, 0.22), (0, 12.0, -0.11), materials["floor"], architecture)
    create_box("Wall_Left", (WALL_THICKNESS, 28.0, HALL_HEIGHT), (-HALL_WIDTH / 2, 12.0, HALL_HEIGHT / 2), materials["wall"], architecture)
    create_box("Wall_Right", (WALL_THICKNESS, 28.0, HALL_HEIGHT), (HALL_WIDTH / 2, 12.0, HALL_HEIGHT / 2), materials["wall"], architecture)
    create_box("Wall_Front", (HALL_WIDTH, WALL_THICKNESS, HALL_HEIGHT), (0, HALL_FRONT_Y, HALL_HEIGHT / 2), materials["wall"], architecture)
    create_box("Wall_Rear", (HALL_WIDTH, WALL_THICKNESS, HALL_HEIGHT), (0, HALL_REAR_Y, HALL_HEIGHT / 2), materials["wall"], architecture)
    create_box("Ceiling_Main", (HALL_WIDTH, 28.0, 0.24), (0, 12.0, HALL_HEIGHT), materials["wall"], architecture)

    # Ten broad platforms form stepped rows. Aisles remain open because no seats are placed there.
    for row_index, row_label in enumerate(ROW_LABELS):
        row_y = FRONT_ROW_Y + row_index * ROW_SPACING
        platform_top = BASE_PLATFORM_TOP + row_index * ROW_RISE
        platform_depth = ROW_SPACING
        create_box(
            f"Row_Platform_{row_label}",
            (18.6, platform_depth, platform_top),
            (0, row_y + 0.18, platform_top / 2),
            materials["carpet"],
            architecture,
            bevel=0.025,
        )

    # Two unobstructed aisles are highlighted by dark runners and step-edge lights.
    aisle_x_values = [-2.30, 2.30]
    for aisle_number, aisle_x in enumerate(aisle_x_values, start=1):
        create_box(
            f"Aisle_{aisle_number}_Runner",
            (1.05, 20.2, 0.045),
            (aisle_x, 15.0, 0.04),
            materials["floor"],
            details,
        )

    # Acoustic panels and vertical lights break up the long side walls.
    for side_name, side_x, panel_x, light_x in [
        ("Left", -9.98, -9.78, -9.61),
        ("Right", 9.98, 9.78, 9.61),
    ]:
        for panel_index, panel_y in enumerate([1.0, 4.6, 8.2, 11.8, 15.4, 19.0, 22.6]):
            create_box(
                f"WallPanel_{side_name}_{panel_index + 1:02d}",
                (0.22, 2.70, 4.55),
                (panel_x, panel_y, 4.1),
                materials["panel"],
                details,
                bevel=0.04,
            )
            if panel_index < 6:
                light_y = panel_y + 1.65
                create_box(
                    f"WallLight_{side_name}_{panel_index + 1:02d}",
                    (0.12, 0.09, 3.55),
                    (light_x, light_y, 4.25),
                    materials["warm_emission"],
                    details,
                    bevel=0.025,
                )

    for baffle_index, baffle_y in enumerate([1.0, 4.2, 7.4, 10.6, 13.8, 17.0, 20.2, 23.4]):
        create_box(
            f"Ceiling_Baffle_{baffle_index + 1:02d}",
            (17.6, 0.48, 0.28),
            (0, baffle_y, 7.72),
            materials["panel"],
            details,
            bevel=0.05,
        )


def create_screen(materials, collections):
    screen_collection = collections["screen"]
    details = collections["details"]

    screen = create_box(
        "Cinema_Screen_Surface",
        (SCREEN_WIDTH, 0.15, SCREEN_HEIGHT),
        (0, SCREEN_Y, SCREEN_CENTER_Z),
        materials["screen"],
        screen_collection,
        bevel=0.06,
    )
    screen["browser_role"] = "cinema_screen"
    screen["faces_toward"] = "+Y"

    frame_y = SCREEN_Y - 0.01
    frame_thickness = 0.22
    create_box("Cinema_Screen_Frame_Top", (SCREEN_WIDTH + 0.55, 0.28, frame_thickness), (0, frame_y, SCREEN_CENTER_Z + SCREEN_HEIGHT / 2 + 0.18), materials["metal"], screen_collection, bevel=0.035)
    create_box("Cinema_Screen_Frame_Bottom", (SCREEN_WIDTH + 0.55, 0.28, frame_thickness), (0, frame_y, SCREEN_CENTER_Z - SCREEN_HEIGHT / 2 - 0.18), materials["metal"], screen_collection, bevel=0.035)
    create_box("Cinema_Screen_Frame_Left", (frame_thickness, 0.28, SCREEN_HEIGHT + 0.55), (-SCREEN_WIDTH / 2 - 0.18, frame_y, SCREEN_CENTER_Z), materials["metal"], screen_collection, bevel=0.035)
    create_box("Cinema_Screen_Frame_Right", (frame_thickness, 0.28, SCREEN_HEIGHT + 0.55), (SCREEN_WIDTH / 2 + 0.18, frame_y, SCREEN_CENTER_Z), materials["metal"], screen_collection, bevel=0.035)

    create_box("Stage_Main", (16.6, 2.0, 0.38), (0, 0.20, 0.19), materials["floor"], screen_collection, bevel=0.08)
    for side_name, speaker_x in [("Left", -7.55), ("Right", 7.55)]:
        create_box(f"Speaker_{side_name}_Base", (0.70, 0.65, 1.30), (speaker_x, -0.55, 1.02), materials["metal"], details, bevel=0.08)
        create_cylinder(f"Speaker_{side_name}_Woofer", 0.22, 0.05, (speaker_x, -0.18, 0.85), materials["panel"], details, rotation=(math.radians(90), 0, 0), vertices=24)
        create_cylinder(f"Speaker_{side_name}_Tweeter", 0.11, 0.05, (speaker_x, -0.18, 1.30), materials["panel"], details, rotation=(math.radians(90), 0, 0), vertices=20)


def create_seat_templates(materials, collections):
    """Create a plush recliner-style source seat based on the supplied views."""
    template_collection = collections["templates"]

    cushion = create_box(
        "Seat_Template_Selectable",
        (SEAT_WIDTH, SEAT_DEPTH * 0.94, 0.28),
        (0, -0.08, 0.58),
        materials["seat"],
        template_collection,
        bevel=0.15,
    )
    cushion.rotation_euler.x = math.radians(-4.0)
    bpy.context.view_layer.objects.active = cushion
    cushion.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bpy.context.scene.cursor.location = (0.0, 0.0, 0.0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR", center="MEDIAN")


    shell_parts = []
    shell_parts.append(create_box("Seat_Template_Back_Core", (0.96, 0.25, 1.02), (0, 0.31, 1.09), materials["seat"], template_collection, bevel=0.13))
    for channel_index, channel_x in enumerate([-0.30, 0.0, 0.30], start=1):
        channel = create_box(
            f"Seat_Template_Back_Channel_{channel_index}",
            (0.245, 0.19, 0.66),
            (channel_x, 0.135, 1.07),
            materials["seat"],
            template_collection,
            bevel=0.075,
        )
        channel.rotation_euler.x = math.radians(-4.5)
        shell_parts.append(channel)
    headrest = create_box("Seat_Template_Headrest", (0.96, 0.31, 0.30), (0, 0.10, 1.51), materials["seat"], template_collection, bevel=0.13)
    headrest.rotation_euler.x = math.radians(-4.5)
    shell_parts.append(headrest)

    shell_parts.append(create_box("Seat_Template_Base_Skirt", (0.90, 0.76, 0.18), (0, 0.05, 0.36), materials["seat"], template_collection, bevel=0.085))
    shell_parts.append(create_box("Seat_Template_Base_Support", (0.72, 0.58, 0.32), (0, 0.13, 0.20), materials["shell"], template_collection, bevel=0.050))

    for side_name, arm_x in [("Left", -0.55), ("Right", 0.55)]:
        shell_parts.append(create_box(f"Seat_Template_{side_name}_Arm_Support", (0.19, 0.76, 0.50), (arm_x, 0.03, 0.46), materials["shell"], template_collection, bevel=0.050))
        shell_parts.append(create_box(f"Seat_Template_{side_name}_Arm_Pad", (0.23, 1.00, 0.22), (arm_x, -0.05, 0.76), materials["seat"], template_collection, bevel=0.095))

    shell_parts.append(create_box("Seat_Template_Rear_Trim", (1.01, 0.065, 1.12), (0, 0.475, 1.10), materials["gold"], template_collection, bevel=0.105))
    shell_parts.append(create_box("Seat_Template_Rear_Panel", (0.95, 0.070, 1.06), (0, 0.515, 1.10), materials["seat"], template_collection, bevel=0.095))


    for part in shell_parts:
        bpy.context.view_layer.objects.active = part
        for modifier in list(part.modifiers):
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        if any(abs(angle) > 0.0001 for angle in part.rotation_euler):
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)

    bpy.ops.object.select_all(action="DESELECT")
    for part in shell_parts:
        part.select_set(True)
    bpy.context.view_layer.objects.active = shell_parts[0]
    bpy.ops.object.join()
    shell = bpy.context.active_object
    shell.name = "Seat_Template_Shell"

    bpy.context.scene.cursor.location = (0.0, 0.0, 0.0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR", center="MEDIAN")

    cushion.hide_render = True
    cushion.hide_set(True)
    shell.hide_render = True
    shell.hide_set(True)
    return cushion, shell


def seat_x_positions():
    """Return eleven X positions in the visible 4–3–4 bank arrangement."""
    return [-7.05, -5.87, -4.69, -3.51, -1.18, 0.0, 1.18, 3.51, 4.69, 5.87, 7.05]


def duplicate_linked_object(template, name, location, collection):
    obj = template.copy()
    obj.data = template.data
    obj.name = name
    obj.location = location
    obj.hide_render = False
    obj.hide_set(False)
    collection.objects.link(obj)
    return obj


def create_seats_and_manifest(materials, collections):
    seats_collection = collections["seats"]
    anchors_collection = collections["anchors"]
    cushion_template, shell_template = create_seat_templates(materials, collections)

    manifest_seats = []
    x_positions = seat_x_positions()
    screen_target = Vector((0.0, SCREEN_Y + 0.10, SCREEN_CENTER_Z))

    for row_index, row_label in enumerate(ROW_LABELS):
        row_y = FRONT_ROW_Y + row_index * ROW_SPACING
        platform_top = BASE_PLATFORM_TOP + row_index * ROW_RISE

        for seat_index, seat_x in enumerate(x_positions, start=1):
            seat_id = f"{row_label}-{seat_index:02d}"
            seat_location = Vector((seat_x, row_y, platform_top))

            selectable = duplicate_linked_object(
                cushion_template,
                f"Seat_{seat_id}_Selectable",
                seat_location,
                seats_collection,
            )
            selectable["seat_id"] = seat_id
            selectable["row"] = row_label
            selectable["number"] = seat_index
            selectable["browser_role"] = "seat_selectable"
            selectable["default_state"] = "available"
            selectable["allowed_states"] = "available,selected,held,booked,blocked"

            shell = duplicate_linked_object(
                shell_template,
                f"Seat_{seat_id}_Shell",
                seat_location,
                seats_collection,
            )
            shell["seat_id"] = seat_id
            shell["browser_role"] = "seat_shell"

            view_position = Vector((
                seat_x,
                row_y + SEATED_EYE_FORWARD_OFFSET,
                platform_top + SEATED_EYE_HEIGHT,
            ))
            view_direction = (screen_target - view_position).normalized()

            anchor = bpy.data.objects.new(f"ViewAnchor_{seat_id}", None)
            anchors_collection.objects.link(anchor)
            anchor.location = view_position
            anchor.empty_display_type = "ARROWS"
            anchor.empty_display_size = 0.24
            anchor["seat_id"] = seat_id
            anchor["browser_role"] = "seat_view_anchor"
            anchor["view_direction_x"] = round(view_direction.x, 8)
            anchor["view_direction_y"] = round(view_direction.y, 8)
            anchor["view_direction_z"] = round(view_direction.z, 8)
            point_object_at(anchor, screen_target)

            manifest_seats.append({
                "id": seat_id,
                "row": row_label,
                "number": seat_index,
                "position": [round(value, 4) for value in seat_location],
                "view_position": [round(value, 4) for value in view_position],
                "view_direction": [round(value, 8) for value in view_direction],
                "selectable_node": selectable.name,
                "shell_node": shell.name,
                "view_anchor_node": anchor.name,
            })

    return manifest_seats


def create_lighting(materials, collections):
    lighting = collections["lighting"]
    warm = COLOURS["warm_light"][:3]
    neutral = (0.62, 0.72, 0.90)

    create_area_light("Light_Screen_Wash", (0, 2.2, 6.5), (0, SCREEN_Y, SCREEN_CENTER_Z), 1050, neutral, 7.5, lighting)
    for index, y_position in enumerate([5.5, 10.0, 14.5, 19.0, 23.0], start=1):
        create_area_light(
            f"Light_Ceiling_{index:02d}",
            (0, y_position, 7.35),
            (0, y_position, 0.6 + index * 0.25),
            720,
            warm,
            7.0,
            lighting,
        )

    for side_x in [-9.35, 9.35]:
        for y_position in [4.6, 10.0, 15.4, 20.8]:
            create_point_light(
                f"Light_Wall_{'L' if side_x < 0 else 'R'}_{int(y_position * 10):03d}",
                (side_x, y_position, 4.3),
                90,
                warm,
                0.55,
                lighting,
            )


def configure_scene():
    scene = bpy.context.scene

    bpy.context.preferences.filepaths.save_version = 0
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.length_unit = "METERS"
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = RENDER_WIDTH
    scene.render.resolution_y = RENDER_HEIGHT
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.render.use_file_extension = True
    scene.world.color = (0.004, 0.006, 0.012)
    scene.world.use_nodes = True
    background = scene.world.node_tree.nodes.get("Background")
    background.inputs["Color"].default_value = (0.006, 0.009, 0.018, 1.0)
    background.inputs["Strength"].default_value = 0.12
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene["project_title"] = "Original 3D Cinema Auditorium Prototype"
    scene["prototype_note"] = "All dimensions are editable assumptions; this is not a measured venue copy."
    scene["units"] = "metres"
    scene["source_coordinate_system"] = "Right-handed; X right, Y toward rear, Z up"


def create_preview_cameras(collections, manifest_seats):
    cameras = collections["cameras"]
    overhead_camera = create_camera(
        "Camera_Overhead",
        (0.0, 12.0, 7.35),
        (0.0, 12.0, 0.0),
        18,
        cameras,
    )
    overhead_camera.data.type = "ORTHO"
    overhead_camera.data.ortho_scale = 29.5

    previews = {
        "rear_toward_screen": create_camera(
            "Camera_Rear_Toward_Screen",
            (0.0, 25.0, 4.65),
            (0.0, 1.0, 3.65),
            22,
            cameras,
        ),
        "front_toward_seating": create_camera(
            "Camera_Front_Toward_Seating",
            (0.0, 2.0, 2.65),
            (0.0, 16.8, 2.7),
            24,
            cameras,
        ),
        "middle_toward_screen": create_camera(
            "Camera_Middle_Toward_Screen",
            (-2.30, 15.1, 2.70),
            (0.0, SCREEN_Y, SCREEN_CENTER_Z),
            28,
            cameras,
        ),
        "seat_design_closeup": create_camera(
            "Camera_Seat_Design_Closeup",
            (-1.20, 1.90, 2.70),
            (0.0, FRONT_ROW_Y, 0.95),
            48,
            cameras,
        ),
        "seat_design_top": create_camera(
            "Camera_Seat_Design_Top",
            (-0.45, 4.70, 4.35),
            (0.0, FRONT_ROW_Y, 0.78),
            52,
            cameras,
        ),
        "seat_design_rear": create_camera(
            "Camera_Seat_Design_Rear",
            (2.30, 8.80, 3.60),
            (0.0, FRONT_ROW_Y, 1.10),
            40,
            cameras,
        ),
        "overhead": overhead_camera,
    }

    seat_lookup = {seat["id"]: seat for seat in manifest_seats}
    for seat_id, output_name in [
        ("A-06", "seat_A-06_front"),
        ("E-06", "seat_E-06_middle"),
        ("J-06", "seat_J-06_back"),
    ]:
        view_position = seat_lookup[seat_id]["view_position"]
        previews[output_name] = create_camera(
            f"Camera_View_{seat_id}",
            tuple(view_position),
            (0.0, SCREEN_Y + 0.1, SCREEN_CENTER_Z),
            28,
            cameras,
        )
    return previews


def write_manifest(manifest_seats):
    manifest = {
        "schema_version": 1,
        "project": "Original 3D Cinema Auditorium Prototype",
        "prototype_notice": "Dimensions and aisle positions are assumptions for review, not real venue measurements.",
        "seat_count": len(manifest_seats),
        "rows": ROW_LABELS,
        "seats_per_row": SEATS_PER_ROW,
        "seat_banks": SEAT_BANKS,
        "units": "metres",
        "coordinate_system": {
            "manifest": "Blender right-handed: +X right, +Y toward the rear wall, +Z up. Seats view generally toward -Y.",
            "glb": "glTF 2.0 right-handed, +Y up. Blender's exporter performs the axis conversion.",
        },
        "state_material_guidance": {
            "selectable_node_suffix": "_Selectable",
            "default_material": "MAT_Seat_Available",
            "supported_future_states": ["available", "selected", "held", "booked", "blocked"],
            "note": "Clone or replace the material on each selectable node at runtime; seats are not permanently coloured as booked.",
        },
        "screen_node": "Cinema_Screen_Surface",
        "rear_wall_node": "Wall_Rear",
        "aisle_nodes": ["Aisle_1_Runner", "Aisle_2_Runner"],
        "seats": manifest_seats,
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def render_previews(preview_cameras):
    scene = bpy.context.scene
    for output_name, camera in preview_cameras.items():
        scene.camera = camera
        scene.render.filepath = str(PREVIEW_DIR / f"{output_name}.png")
        bpy.ops.render.render(write_still=True)


def save_editable_model():
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND_PATH), compress=True)


def export_glb():
    # Extras preserve seat IDs and browser roles as glTF node metadata.
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_extras=True,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
    )


# Fresh-scene validation of the exported website model

def point_inside_object_bounds(point, obj, margin=0.015):
    if obj.type != "MESH" or not obj.bound_box:
        return False
    world_points = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    minimum = Vector((min(p.x for p in world_points), min(p.y for p in world_points), min(p.z for p in world_points)))
    maximum = Vector((max(p.x for p in world_points), max(p.y for p in world_points), max(p.z for p in world_points)))
    return (
        minimum.x + margin < point.x < maximum.x - margin
        and minimum.y + margin < point.y < maximum.y - margin
        and minimum.z + margin < point.z < maximum.z - margin
    )


def validate_export(manifest):
    """Import the GLB into a clean Blender scene, then validate its browser nodes."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(GLB_PATH))

    all_objects = list(bpy.context.scene.objects)
    selectable_objects = [obj for obj in all_objects if obj.get("browser_role") == "seat_selectable"]
    seat_ids = [obj.get("seat_id") for obj in selectable_objects if obj.get("seat_id")]
    unique_seat_ids = sorted(set(seat_ids))
    manifest_ids = sorted(seat["id"] for seat in manifest["seats"])

    anchors = [obj for obj in all_objects if obj.get("browser_role") == "seat_view_anchor"]
    anchor_ids = sorted(obj.get("seat_id") for obj in anchors if obj.get("seat_id"))
    screen = next((obj for obj in all_objects if obj.get("browser_role") == "cinema_screen"), None)

    architecture_for_anchor_test = [
        obj for obj in all_objects
        if obj.type == "MESH"
        and (
            obj.name.startswith("Wall_")
            or obj.name.startswith("Row_Platform_")
            or obj.name.startswith("Floor_")
            or obj.name.startswith("Ceiling_")
        )
    ]
    shell_by_id = {
        obj.get("seat_id"): obj
        for obj in all_objects
        if obj.get("browser_role") == "seat_shell" and obj.get("seat_id")
    }
    anchors_inside_geometry = []
    for anchor in anchors:
        for obj in architecture_for_anchor_test:
            if point_inside_object_bounds(anchor.matrix_world.translation, obj):
                anchors_inside_geometry.append({"anchor": anchor.name, "object": obj.name})
                break
        else:

            shell = shell_by_id.get(anchor.get("seat_id"))
            if shell is not None:
                local_point = shell.matrix_world.inverted() @ anchor.matrix_world.translation
                clear_seated_eye_zone = (
                    abs(local_point.x) < 0.34
                    and local_point.y < 0.02
                    and local_point.z > 1.20
                )
                if not clear_seated_eye_zone:
                    anchors_inside_geometry.append({"anchor": anchor.name, "object": shell.name})

    view_direction_errors = []
    if screen is not None:
        screen_position = screen.matrix_world.translation
        for anchor in anchors:
            stored = Vector((
                float(anchor.get("view_direction_x", 0.0)),
                float(anchor.get("view_direction_y", -1.0)),
                float(anchor.get("view_direction_z", 0.0)),
            )).normalized()
            actual = (screen_position - anchor.matrix_world.translation).normalized()
            if stored.dot(actual) < 0.985:
                view_direction_errors.append(anchor.get("seat_id"))

    screen_faces_seats = False
    if screen is not None and selectable_objects:
        average_seat_y = sum(obj.matrix_world.translation.y for obj in selectable_objects) / len(selectable_objects)
        screen_faces_seats = screen.get("faces_toward") == "+Y" and average_seat_y > screen.matrix_world.translation.y

    glb_size = GLB_PATH.stat().st_size
    blend_size = BLEND_PATH.stat().st_size
    checks = {
        "exactly_110_unique_seat_ids": len(unique_seat_ids) == 110 and len(seat_ids) == 110,
        "seat_ids_match_manifest": unique_seat_ids == manifest_ids,
        "each_seat_has_view_anchor": anchor_ids == manifest_ids and len(anchors) == 110,
        "screen_node_retained": screen is not None,
        "screen_faces_seats": screen_faces_seats,
        "view_anchors_outside_chairs_and_walls": len(anchors_inside_geometry) == 0,
        "view_directions_target_screen": len(view_direction_errors) == 0,
        "glb_names_and_extras_retained": all(obj.name for obj in selectable_objects) and all(obj.get("seat_id") for obj in selectable_objects),
        "glb_size_reasonable_for_browser": glb_size < 25 * 1024 * 1024,
        "blend_size_reasonable": blend_size < 75 * 1024 * 1024,
    }

    report = {
        "status": "PASS" if all(checks.values()) else "FAIL",
        "fresh_scene_import": True,
        "checks": checks,
        "counts": {
            "selectable_seat_nodes": len(selectable_objects),
            "unique_seat_ids": len(unique_seat_ids),
            "view_anchors": len(anchors),
            "manifest_entries": len(manifest_ids),
            "imported_objects_total": len(all_objects),
        },
        "file_sizes": {
            "glb_bytes": glb_size,
            "glb_megabytes": round(glb_size / (1024 * 1024), 3),
            "blend_bytes": blend_size,
            "blend_megabytes": round(blend_size / (1024 * 1024), 3),
        },
        "details": {
            "anchors_inside_geometry": anchors_inside_geometry,
            "view_direction_errors": view_direction_errors,
            "missing_manifest_ids_in_glb": sorted(set(manifest_ids) - set(unique_seat_ids)),
            "extra_glb_ids": sorted(set(unique_seat_ids) - set(manifest_ids)),
        },
        "approximations": [
            "All dimensions, row rise, aisle widths and camera heights are prototype assumptions.",
            "Sightlines are visually reviewed from representative front, middle and rear centre seats; no real venue survey was supplied.",
            "Materials and lighting are authored for this prototype and may be tuned after art-direction feedback.",
        ],
    }

    VALIDATION_JSON_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    lines = [
        "# Auditorium export validation",
        "",
        f"**Overall status:** {report['status']}",
        "",
        "The GLB was reopened in a fresh Blender scene before these checks were run.",
        "",
        "## Checks",
        "",
    ]
    for check_name, passed in checks.items():
        lines.append(f"- {'PASS' if passed else 'FAIL'} — {check_name.replace('_', ' ')}")
    lines.extend([
        "",
        "## Counts and sizes",
        "",
        f"- Selectable seats: {len(selectable_objects)}",
        f"- Unique seat IDs: {len(unique_seat_ids)}",
        f"- View anchors: {len(anchors)}",
        f"- GLB size: {report['file_sizes']['glb_megabytes']} MB",
        f"- BLEND size: {report['file_sizes']['blend_megabytes']} MB",
        "",
        "## Prototype approximations",
        "",
    ])
    lines.extend(f"- {item}" for item in report["approximations"])
    VALIDATION_MD_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return report


def main():
    ensure_output_folders()
    clear_scene()
    configure_scene()

    collections = {
        "architecture": create_collection("Architecture"),
        "screen": create_collection("Screen"),
        "seats": create_collection("Seats_Bookable"),
        "anchors": create_collection("Seat_View_Anchors"),
        "details": create_collection("Auditorium_Details"),
        "lighting": create_collection("Lighting"),
        "cameras": create_collection("Preview_Cameras"),
        "templates": create_collection("Generation_Templates"),
    }

    materials = build_materials()
    create_architecture(materials, collections)
    create_screen(materials, collections)
    manifest_seats = create_seats_and_manifest(materials, collections)
    create_lighting(materials, collections)
    preview_cameras = create_preview_cameras(collections, manifest_seats)
    manifest = write_manifest(manifest_seats)

    template_collection = collections["templates"]
    for obj in list(template_collection.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.collections.remove(template_collection)

    render_previews(preview_cameras)
    save_editable_model()
    export_glb()
    report = validate_export(manifest)

    print("\nCinema auditorium generation complete")
    print(f"BLEND: {BLEND_PATH}")
    print(f"GLB: {GLB_PATH}")
    print(f"Manifest: {MANIFEST_PATH}")
    print(f"Validation: {report['status']}")


if __name__ == "__main__":
    main()
