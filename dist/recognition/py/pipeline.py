"""Sheet-music pages -> MusicXML. Runs unchanged natively (bench) and in Pyodide (browser).

Recognition is homr (staff detection + transformer); this module drives it page by
page and adds what homr lacks: octave clefs.
"""
import itertools
import json
import os
import sys
import tempfile
import time
import types
import xml.etree.ElementTree as ET

import cv2
import numpy as np

# homr imports these at module level but only uses them for downloads, PDF
# rendering and title OCR, none of which this pipeline calls.
for _name, _attrs in (("requests", {}), ("pypdfium2", {}), ("rapidocr", {"RapidOCR": None})):
    try:
        __import__(_name)
    except ImportError:
        _mod = types.ModuleType(_name)
        _mod.__dict__.update(_attrs)
        sys.modules[_name] = _mod

from homr import music_xml_generator, staff_parsing  # noqa: E402
from homr.debug import Debug  # noqa: E402
from homr.main import ProcessingConfig, detect_staffs_in_image  # noqa: E402
from homr.model import MultiStaff, Staff, StaffPoint  # noqa: E402
from homr.music_xml_generator import XmlGeneratorArguments  # noqa: E402
from homr.point_mapping import identity  # noqa: E402
from homr.relieur import process_concat  # noqa: E402
from homr.segmentation import inference_segnet as segmentation  # noqa: E402
from homr.simple_logging import eprint  # noqa: E402
from homr.system_repair import repair_systems  # noqa: E402
from homr.transformer import vocabulary  # noqa: E402
from homr.transformer.configs import Config  # noqa: E402
from homr.triplet_restoration import _as_triplet  # noqa: E402

_CONFIG = ProcessingConfig(
    enable_debug=False, enable_cache=False, write_staff_positions=False,
    read_staff_positions=False, selected_staff=-1, transformer_use_gpu=False,
    segnet_use_gpu=False, coreml_encoder=False, title_detection=False,
)
_TRANSFORMER = Config()
_TRANSFORMER.use_gpu_inference = False
_TRANSFORMER.use_coreml_encoder = False


def _ink(region):
    """Mask (0/255) of what is printed in a piece of the page. The cut is nearer to the
    paper than to the darkest ink, so that thin strokes a scanner turned grey still count."""
    if region.size == 0:
        return np.zeros((1, 1), np.uint8)
    paper, darkest = float(np.median(region)), float(region.min())
    if paper - darkest < 40:  # nothing printed here
        return np.zeros(region.shape, np.uint8)
    return (region < paper - 0.3 * (paper - darkest)).astype(np.uint8) * 255


def _has_eight_below(image, x0, x1, lines, limit, bass):
    """Is there a small "8" under a clef (an octave clef)? lines are the staff's five
    line positions there. An 8 is the only glyph with two small holes, one above the
    other. It may touch the clef or the bottom line, so look for the holes, not the
    glyph. Under a bass clef the 8 straddles the bottom line; a treble clef has loops
    of its own there, and its 8 hangs below the tail."""
    unit, bottom = (lines[4] - lines[0]) / 4, lines[4]
    y0, y1 = int(bottom - (1.2 if bass else 0.3) * unit), int(min(bottom + 5 * unit, limit))
    ink = _ink(image[y0:y1, max(int(x0), 0) : int(x1)])
    contours, hierarchy = cv2.findContours(ink, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if hierarchy is None:
        return False
    holes = [cv2.boundingRect(c) for c, h in zip(contours, hierarchy[0]) if h[3] != -1]
    holes = [
        (bx + w / 2, by + h / 2)
        for bx, by, w, h in holes  # wider holes are half notes cut by a ledger line
        if 0.15 * unit <= w <= 0.65 * unit and 0.15 * unit <= h <= 0.65 * unit
    ]
    return any(
        abs(ax - bx) < 0.25 * unit and 0.2 * unit < by - ay < 1.1 * unit
        for ax, ay in holes
        for bx, by in holes
    )


def _has_pitch(symbol):
    """A note the transformer gave a pitch like "C4" (now and then it gives none)."""
    return symbol.rhythm.startswith("note") and symbol.pitch[:1] in tuple("CDEFGAB") and symbol.pitch[1:].isdigit()


def _staff_name(symbol):
    return "lower" if symbol.position.startswith("lower") else "upper"


def _mark_octave_clefs(image, staff, symbols, carried):
    """Renames clefs with an 8 below to clef_.._8vb and lowers the notes they govern.
    The first clef of a staff sits at its start; a later one (a clef change) is looked
    for around where the transformer saw it. `carried` is how the line above ended,
    {staff name: (lowered, clef sign)}: a line starts as the last one ended, so an 8
    which is missed there is still known. Returns the same for this line."""
    state, started = dict(carried), set()
    for symbol in symbols:
        name = _staff_name(symbol)
        if symbol.rhythm.startswith(("note", "rest")):
            started.add(name)
            if state.get(name, (False,))[0] and _has_pitch(symbol):
                symbol.pitch = symbol.pitch[:-1] + str(int(symbol.pitch[-1]) - 1)
        elif symbol.rhythm.startswith("clef"):
            sign = symbol.rhythm.split("_")[1][0]
            change = name in started and symbol.image_coordinates
            point = staff.get_at(symbol.image_coordinates[0]) if change else staff.grid[0]
            k = 5 if name == "lower" else 0
            if point is None or len(point.y) < k + 5:
                continue
            lines = point.y[k : k + 5]
            unit = (lines[4] - lines[0]) / 4
            x = symbol.image_coordinates[0] if change else point.x + 1.5 * unit
            limit = point.y[5] - unit if k == 0 and len(point.y) > 5 else image.shape[0]
            found = _has_eight_below(image, x - 2.5 * unit, x + 2.5 * unit, lines, limit, sign == "F")
            lowered = found or (name not in started and carried.get(name) == (True, sign))
            state[name] = (lowered, sign)
            if lowered:
                symbol.rhythm += "_8vb"
    return state


_parse_staff_image = staff_parsing.parse_staff_image
_build_clef = music_xml_generator.build_clef
_line_above = None  # (top of the staff, how its octave clefs ended) of the last staff read


def _parse_staff_image_with_octave_clefs(debug, index, staff, image, *args, **kwargs):
    # (Placing notes far from the staff by their notehead blob instead of the transformer's
    # count of ledger lines was tried here: no gain, chord heads run together.)
    global _line_above
    symbols = _parse_staff_image(debug, index, staff, image, *args, **kwargs)
    # homr reads a part line by line down the page, then starts the next part at the top.
    carried = _line_above[1] if _line_above and _line_above[0] < staff.min_y else {}
    _line_above = (staff.min_y, _mark_octave_clefs(image, staff, symbols, carried))
    return symbols


def _build_clef_with_octave(model_clef, attributes):
    _build_clef(model_clef, attributes)
    if model_clef.rhythm.endswith("_8vb"):
        ET.SubElement(attributes.findall("clef")[-1], "clef-octave-change").text = "-1"


def _step(chord):
    """The notes and rests which decide how long a chord lasts (its shortest), and that length."""
    timed = [s for s in chord if s.rhythm.startswith(("note", "rest")) and s.get_duration().fraction > 0]
    if not timed:
        return [], 0
    shortest = min(s.get_duration().fraction for s in timed)
    return [s for s in timed if s.get_duration().fraction == shortest], shortest


def _fit_measure(measure, typical):
    """Bring a measure to the usual length by the fewest changes between plain and tuplet
    note values; if no such change fits exactly, it is left as read.
    Too long: a plain value next to tuplets is part of the tuplet (a quarter under a
    triplet bracket). Too short: tuplets which are none.
    (Also demanding that tuplet groups fill whole beats was tried and read worse.)"""
    total = vocabulary._get_duration_of_measure(measure)
    if not typical or total == typical:
        return measure
    steps = [shortest for shortest, length in map(_step, measure) if length]
    tuplets = [n for n, shortest in enumerate(steps) if any(s.is_tuplet() for s in shortest)]
    if total > typical:
        change = _as_triplet
        candidates = [
            n for n, shortest in enumerate(steps)
            if n not in tuplets and any(abs(n - t) <= 2 for t in tuplets)
            and all(change(s) is not s for s in shortest)
        ]
    else:
        change = lambda s: s.remove_tuplet()  # noqa: E731
        candidates = tuplets
    for size in range(1, min(len(candidates), 6) + 1):
        for chosen in itertools.combinations(candidates[:12], size):
            swap = {id(s): change(s) for n in chosen for s in steps[n]}
            trial = [[swap.get(id(s), s) for s in chord] for chord in measure]
            if vocabulary._get_duration_of_measure(trial) == typical:
                return trial
    return measure


def _repair_tuplets(chords):
    """Stands in for homr's _fix_over_eager_tuplets, which strips every tuplet from any
    measure shorter than the usual one - ruinous for music that is full of them."""
    measures = vocabulary._group_into_measures(chords)
    typical = vocabulary._get_typical_duration_of_measures(measures)
    return vocabulary._flatten_measures([_fit_measure(m, typical) for m in measures])


vocabulary._fix_over_eager_tuplets = _repair_tuplets

_page = 0  # index of the page being read, for note ids
_notes = 0


def _build_note_id(note, symbol):
    """Gives every note an id which says where it was seen: n<count>-p<page>-<x>-<y>,
    in pixels of the page image. The editor uses it to show a note's place on the scan."""
    global _notes
    _notes += 1
    at = symbol.image_coordinates
    where = f"-p{_page}-{max(round(at[0]), 0)}-{max(round(at[1]), 0)}" if at else ""
    note.set("id", f"n{_notes}{where}")


# The model predicts six labels per pixel. Keep compact labels instead of int64
# arrays, and use one tile at a time instead of retaining a float RGB page.
_segnet = None


def _segment_compact(gray, use_gpu_inference, batch_size, step_size, win_size):
    global _segnet
    eprint("Starting Inference.")
    start = time.perf_counter()
    if _segnet is None:
        _segnet = segmentation.Segnet(use_gpu_inference)
    if step_size < 0:
        step_size = win_size // 2
    height, width = gray.shape
    image = np.broadcast_to(gray, (3, height, width))
    labels = []
    for row in range(0, height, step_size):
        y = min(row, height - win_size)
        for column in range(0, width, step_size):
            x = min(column, width - win_size)
            tile = segmentation.extract_patch(image, y, x, win_size)
            scores = _segnet.run(tile[None, ...])
            labels.append(np.argmax(scores[0], axis=0).astype(np.uint8))
            del scores
    merged = segmentation.merge_patches(labels, gray.shape, win_size, step_size)
    eprint(f"Segnet Inference time: {time.perf_counter() - start}; batch_size 1")
    return tuple((merged == label).astype(np.uint8) for label in (4, 5, 1, 2, 3))


segmentation.inference = _segment_compact

# homr has no hooks; its functions look these up as module globals on every call.
staff_parsing.parse_staff_image = _parse_staff_image_with_octave_clefs
music_xml_generator.build_clef = _build_clef_with_octave
music_xml_generator.build_image_position = _build_note_id


def _are_joined(image, upper, lower):
    """Do two staves belong to one system? Then a line joins them at their left end."""
    a, b = upper.grid[0], lower.grid[0]
    unit = (a.y[4] - a.y[0]) / 4
    x = int(max(a.x, b.x))
    gap = image[int(a.y[-1] + unit / 2) : int(b.y[0] - unit / 2), max(int(x - 1.5 * unit), 0) : int(x + 1.5 * unit)]
    return gap.size > 0 and _ink(gap).any(axis=1).mean() > 0.95


def _split_unjoined_systems(image, rows):
    """homr guesses which staves form a system from the layout of the page, and e.g.
    takes a piano system followed by a single-staff line for a system of two parts
    sounding together. Keep only what the system line confirms."""
    result = []
    for row in rows:
        group = [row.staffs[0]]
        for staff in row.staffs[1:]:
            if _are_joined(image, group[-1], staff):
                group.append(staff)
            else:
                result.append(MultiStaff(group, []))
                group = [staff]
        result.append(row if len(group) == len(row.staffs) else MultiStaff(group, []))
    return result


def _staff_boxes(rows, to_input):
    """Where the staves are, for placing text found on the page: one
    [left, top line, right, bottom line, system index] per staff, in page-image pixels."""
    boxes = []
    for system, row in enumerate(rows):
        for staff in row.staffs:
            first, last = staff.grid[0], staff.grid[-1]
            for k in range(0, len(first.y) - 4, 5):
                left, top = to_input((first.x, first.y[k]))
                right, bottom = to_input((last.x, first.y[k + 4]))
                boxes.append([round(left), round(top), round(right), round(bottom), system])
    return boxes


def _recover_lower_staffs(image, rows):
    """Some sparse bass staves have too few symbols for the detector to anchor them."""
    grand = [row.staffs[0] for row in rows if len(row.staffs) == 1 and row.staffs[0].is_grandstaff]
    if len(grand) < 2:
        return rows
    gap = float(np.median([(p.y[5] - p.y[0]) / (p.y[1] - p.y[0]) for s in grand for p in s.grid]))
    for index, row in enumerate(rows):
        if len(row.staffs) != 1 or row.staffs[0].is_grandstaff:
            continue
        upper = row.staffs[0]
        unit = upper.average_unit_size
        left, right = int(upper.min_x), int(upper.max_x)
        margin = (right - left) // 10
        expected = upper.grid[len(upper.grid) // 2].y[0] + gap * unit
        top = max(round(expected - 2 * unit), round(upper.max_y + unit))
        next_top = rows[index + 1].staffs[0].min_y if index + 1 < len(rows) else image.shape[0]
        bottom = round(min(expected + 6 * unit, next_top - unit))
        if top >= bottom or right - left < 10:
            continue
        coverage = (image[top:bottom, left + margin:right - margin] < 170).mean(axis=1)
        offsets = np.round(np.arange(5) * unit).astype(int)
        candidates = np.arange(len(coverage) - offsets[-1])[:, None] + offsets
        if candidates.size == 0:
            continue
        # All five lines must run through most of the system, with one pixel of tolerance.
        bands = np.maximum.reduce([coverage, np.r_[0, coverage[:-1]], np.r_[coverage[1:], 0]])
        scores = bands[candidates].min(axis=1)
        best = int(scores.argmax())
        if scores[best] < 0.6:
            continue
        delta = top + best - upper.grid[len(upper.grid) // 2].y[0]
        lower = Staff([StaffPoint(p.x, [y + delta for y in p.y], p.angle) for p in upper.grid])
        if _are_joined(image, upper, lower):
            rows[index] = MultiStaff([upper.merge(lower)], row.connections)
    return rows


def _remove_empty_system_markers(score):
    """A system break can be followed by a duplicate barline, creating an empty measure."""
    for part in score.findall("part"):
        measures = part.findall("measure")
        for index, (measure, following) in enumerate(zip(measures, measures[1:])):
            marker_only = len(measure) > 0 and all(child.tag == "print" for child in measure)
            initial_setup = index == 0 and all(child.tag in ("attributes", "print") for child in measure)
            if not (marker_only or initial_setup):
                continue
            for child in reversed(list(measure)):
                if child.tag != "print" or following.find("print") is None:
                    following.insert(0, child)
            part.remove(measure)
        for index, measure in enumerate(part.findall("measure"), 1):
            measure.set("number", str(index))


def _straight_staffs(image):
    """Find complete five-line staves on a clean, horizontal printed page."""
    width = image.shape[1]
    ink = cv2.threshold(image, 185, 1, cv2.THRESH_BINARY_INV)[1]
    horizontal = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, max(width // 8, 1)), np.uint8))
    peaks = np.flatnonzero(horizontal.sum(axis=1) > width * 0.16)
    if not peaks.size:
        return []
    bands = np.split(peaks, np.flatnonzero(np.diff(peaks) > 1) + 1)
    if len(bands) % 5:
        return []
    staffs = []
    for offset in range(0, len(bands), 5):
        lines = bands[offset:offset + 5]
        centers = [float(band.mean()) for band in lines]
        gaps = np.diff(centers)
        unit = float(np.median(gaps))
        if unit < 4 or np.max(np.abs(gaps - unit)) > max(1.2, 0.14 * unit):
            return []
        if max(map(len, lines)) > unit / 2:
            return []
        spans = [np.flatnonzero(horizontal[band].any(axis=0))[[0, -1]] for band in lines]
        left, right = np.median(spans, axis=0).astype(int)
        if np.max(np.abs(np.array(spans) - [left, right])) > unit:
            return []
        staffs.append(_horizontal_staff(left, right, centers, unit))
    rows = []
    for staff in staffs:
        if rows and _are_joined(image, rows[-1].staffs[0], staff):
            upper = rows[-1].staffs[0]
            unit = upper.average_unit_size
            left = round(max(upper.min_x, staff.min_x))
            right = round(min(upper.max_x, staff.max_x))
            brace = ink[round(upper.max_y):round(staff.min_y), max(0, left - round(2.5 * unit)):max(0, left - round(.45 * unit))]
            if upper.is_grandstaff or brace.size == 0 or brace.any(axis=1).mean() < 0.55:
                return []
            lines = upper.grid[0].y + staff.grid[0].y
            pair = _horizontal_staff(left, right, lines, unit)
            pair.is_grandstaff = True
            rows[-1] = MultiStaff([pair], [])
        else:
            rows.append(MultiStaff([staff], []))
    return rows


def _horizontal_staff(left, right, lines, unit):
    points = [StaffPoint(x, lines, 0) for x in range(left, right, max(1, round(unit)))]
    return Staff(points + [StaffPoint(right, lines, 0)])


def _read_page(path):
    """One page image -> (MusicXML <score-partwise> element, staff boxes)."""
    global _line_above
    _line_above = None
    image = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
    rows = _straight_staffs(image) if image is not None else []
    straight = bool(rows)
    if straight:
        eprint("Detected straight staves:", len(rows))
        debug = Debug(image, path, False)
        to_input = identity
    else:
        del image
        rows, image, debug, _, _, to_input = detect_staffs_in_image(path, _CONFIG)
    try:
        if not straight:
            rows = _recover_lower_staffs(image, _split_unjoined_systems(image, repair_systems(debug, rows)))
        voices = staff_parsing.parse_staffs(debug, rows, image, config=_TRANSFORMER)
    finally:
        debug.clean_debug_files_from_previous_runs()
    for symbol in (s for voice in voices for s in voice):
        if symbol.image_coordinates:  # so far in the resized page homr works on
            symbol.image_coordinates = to_input(symbol.image_coordinates)
    xml = music_xml_generator.generate_xml(XmlGeneratorArguments(False, None, None), voices, "")
    _remove_empty_system_markers(xml)
    return xml, _staff_boxes(rows, to_input)


# The MusicXML schema fixes the order of children; homr writes some out of it (voice
# after type, alter after octave, clef before key). Most programs don't mind, Finale
# refuses the file. bench/validate.py checks the result against the schema.
_CHILD_ORDER = {
    "note": "grace cue chord pitch unpitched rest duration tie instrument footnote level voice type dot "
            "accidental time-modification stem notehead notehead-text staff beam notations lyric play listen",
    "pitch": "step alter octave",
    "attributes": "footnote level divisions key time staves part-symbol instruments clef staff-details "
                  "transpose for-part directive measure-style",
}


def _order_children(score):
    for tag, order in _CHILD_ORDER.items():
        rank = {name: i for i, name in enumerate(order.split())}
        for element in score.iter(tag):
            element[:] = sorted(element, key=lambda child: rank.get(child.tag, len(rank)))  # stable


def _give_every_staff_a_clef(score):
    """A staff that is silent at first (a piece opening on single-staff lines before the
    piano enters) gets its first clef only where it starts: put that clef at the beginning."""
    for part in score.findall("part"):
        first = part.find("measure/attributes")
        if first is None:
            continue
        have = {clef.get("number", "1") for clef in first.findall("clef")}
        for clef in part.iter("clef"):
            number = clef.get("number", "1")
            if number not in have:
                have.add(number)
                copy = ET.fromstring(ET.tostring(clef))
                last = first.findall("clef")
                first.insert(list(first).index(last[-1]) + 1 if last else len(first), copy)


def recognize_page(path, index):
    """Recognize one page and retain the original page index in its note positions."""
    global _page
    _page = index
    xml, layout = _read_page(path)
    return json.dumps({
        "xml": ET.tostring(xml, encoding="unicode", xml_declaration=True),
        "layout": layout,
    })


def assemble_score(pages_json):
    """Combine the recognized pages while keeping skipped-page positions for text matching."""
    pages = json.loads(pages_json)
    with tempfile.TemporaryDirectory() as tmp:
        xmls, layout = [], [[] for _ in pages]
        for index, result in enumerate(pages):
            if result is None:
                continue
            layout[index] = result["layout"]
            path = os.path.join(tmp, f"{index}.musicxml")
            with open(path, "w", encoding="utf-8") as file:
                file.write(result["xml"])
            xmls.append(path)
        if not xmls:
            raise ValueError("No music found on any page")
        merged = process_concat(xmls)[0] if len(xmls) > 1 else ET.parse(xmls[0]).getroot()
        _give_every_staff_a_clef(merged)
        _order_children(merged)
        identification = merged.find("identification")
        if identification is None:
            identification = ET.Element("identification")
            part_list = merged.find("part-list")
            merged.insert(list(merged).index(part_list), identification)
        section = ET.SubElement(identification, "miscellaneous")
        field = ET.SubElement(section, "miscellaneous-field", name="staff-layout")
        field.text = json.dumps(layout)
        return ET.tostring(merged, encoding="unicode", xml_declaration=True)


def scan(paths, progress=lambda done, total: None):
    pages = []
    for index, path in enumerate(paths):
        progress(index, len(paths))
        try:
            pages.append(json.loads(recognize_page(path, index)))
        except Exception as error:
            print(f"page {index + 1} skipped: {error}", file=sys.stderr)
            pages.append(None)
    progress(len(paths), len(paths))
    return assemble_score(json.dumps(pages))
