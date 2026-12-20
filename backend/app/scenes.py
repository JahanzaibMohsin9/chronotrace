"""Local metric scene imports. All imported observation points are illustrative."""

import json
import math
import os
import re
from pathlib import Path

import httpx
from openai import OpenAI
from pydantic import BaseModel, Field

from .geometry import _point_inside_blocking_obstacle
from .models import (
    Actor,
    BoxSize,
    Claim,
    ForensicCase,
    Landmark,
    MotionKeyframe,
    Obstacle,
    SceneBounds,
    Vec2,
    Vec3,
)

CACHE = Path(__file__).parent / "maps"
PRESETS = {
    "times": "Times Square",
    "shibuya": "Shibuya Crossing",
    "trafalgar": "Trafalgar Square",
    "marina": "Marina Bay",
}


def base_scene(name, title, obstacles, roads, indoor=False):
    limit = 15 if indoor else 85

    # Select two free grid points for the initial demonstration ray.
    def free(z):
        cells = [(x, j) for x in range(-limit, limit) for j in range(-limit, limit)]
        return next(
            (x, j)
            for x, j in sorted(cells, key=lambda p: p[0] ** 2 + (p[1] - z) ** 2)
            if not _point_inside_blocking_obstacle(x, j, obstacles, 0.6)
        )

    markers, people = [], []
    for i, z in enumerate([limit * 0.38, -limit * 0.38]):
        x, z = free(z)
        markers.append(
            Landmark(
                id=f"L{i}",
                name=["Viewpoint", "Target"][i],
                position=Vec3(x=x, y=0, z=z),
            )
        )
        people.append(
            Actor(
                id=f"A{i}",
                name=["Observer", "Subject"][i],
                role=["witness", "suspect"][i],
                keyframes=[MotionKeyframe(t=0, x=x, z=z)],
            )
        )
    return ForensicCase(
        id=name,
        title=title,
        subtitle="Imported scene",
        attribution="" if indoor else "© OpenStreetMap contributors · ODbL",
        category="indoor_floorplan" if indoor else "outdoor_street",
        epoch_label="12:00:00",
        duration_sec=120,
        summary="Illustrative test positions. Verify imported geometry, heights and scale before use.",
        bounds=SceneBounds(
            min_x=-limit,
            max_x=limit,
            min_z=-limit,
            max_z=limit,
            grid_step=1 if indoor else 2,
        ),
        obstacles=obstacles,
        roads=roads,
        landmarks=markers,
        actors=people,
        documents=[],
        claims=[
            Claim(
                id="P1",
                source_id="TEST",
                source_name="Test observer",
                actor_id="A1",
                observer_id="A0",
                landmark_id="L1",
                observer_landmark_id="L0",
                claim_type="observation",
                t_center_sec=0,
                uncertainty_sec=0,
            )
        ],
    )


def project(elements, lat, lon):
    features = []
    for way in elements:
        tags = way.get("tags", {})
        pts = [
            [
                round((p["lon"] - lon) * 111320 * math.cos(math.radians(lat)), 2),
                round((lat - p["lat"]) * 111320, 2),
            ]
            for p in way.get("geometry", [])
        ]
        if len(pts) < 2:
            continue
        if tags.get("building") and pts[0] == pts[-1] and len(pts) >= 4:
            raw = tags.get("height", "")
            match = re.match(r"\d+(?:\.\d+)?", raw)
            levels = re.match(r"\d+", tags.get("building:levels", ""))
            height = (
                float(match[0]) * (0.3048 if "ft" in raw or "'" in raw else 1)
                if match
                else (3.2 * int(levels[0]) if levels else 12)
            )
            features.append([way["id"], round(max(1, height), 2), pts[:-1]])
        elif tags.get("highway") in {
            "primary",
            "secondary",
            "tertiary",
            "residential",
            "service",
            "trunk",
            "unclassified",
            "living_street",
            "pedestrian",
            "primary_link",
            "busway",
        }:
            features.append([way["id"], 0, pts])
    return features


def from_features(key, title, features):
    roads, blocks = [], []
    for num, height, points in features:
        poly = [Vec2(x=x, z=z) for x, z in points]
        if not height:
            roads.append(poly)
            continue
        xs, zs = zip(*points)
        blocks.append(
            Obstacle(
                id=str(num),
                name=f"OSM building {num}",
                footprint=poly,
                center=Vec2(x=(max(xs) + min(xs)) / 2, z=(max(zs) + min(zs)) / 2),
                size=BoxSize(
                    width=max(xs) - min(xs), depth=max(zs) - min(zs), height=height
                ),
            )
        )
    if not blocks and not roads:
        raise ValueError("No mapped features")
    return base_scene(key, title, blocks, roads)


def preset(key):
    return from_features(
        key, PRESETS[key], json.loads((CACHE / (key + ".json")).read_text())
    )


def lookup(query):
    if query in PRESETS:
        return preset(query)
    with httpx.Client(
        timeout=10, headers={"User-Agent": "ChronoTrace/1.0 (local scene import)"}
    ) as client:
        try:
            lat, lon = map(float, query.split(","))
        except ValueError:
            r = (
                client.get(
                    "https://nominatim.openstreetmap.org/search",
                    params={"q": query, "format": "json", "limit": 1},
                )
                .raise_for_status()
                .json()[0]
            )
            lat, lon = float(r["lat"]), float(r["lon"])
        if not (-85 < lat < 85 and -180 <= lon <= 180):
            raise ValueError("Invalid coordinates")
        dy = 85 / 111320
        dx = dy / math.cos(math.radians(lat))
        bounds = f"({lat - dy},{lon - dx},{lat + dy},{lon + dx})"
        script = f'[out:json][timeout:8];(way["building"]{bounds};way["highway"]{bounds};);out geom;'
        try:
            data = (
                client.get(
                    "https://overpass-api.de/api/interpreter", params={"data": script}
                )
                .raise_for_status()
                .json()
            )
        except (httpx.HTTPError, ValueError):
            bbox = f"{lon - dx},{lat - dy},{lon + dx},{lat + dy}"
            data = (
                client.get(
                    "https://api.openstreetmap.org/api/0.6/map.json",
                    params={"bbox": bbox},
                )
                .raise_for_status()
                .json()
            )
            nodes = {p["id"]: p for p in data["elements"] if p["type"] == "node"}
            data["elements"] = [
                dict(p, geometry=[nodes[n] for n in p["nodes"]])
                for p in data["elements"]
                if p["type"] == "way"
            ]
        return from_features(
            f"map-{lat}-{lon}", query, project(data["elements"], lat, lon)
        )


class Wall(BaseModel):
    x: float = Field(ge=-15, le=15)
    z: float = Field(ge=-15, le=15)
    width: float = Field(gt=0, le=30)
    depth: float = Field(gt=0, le=30)


class Plan(BaseModel):
    rooms: list[str]
    doors: list[Vec2]
    walls: list[Wall] = Field(min_length=1, max_length=100)


def floorplan(image=None):
    if image:
        if (
            not image.startswith("data:image/")
            or len(image) > 8_000_000
            or not os.getenv("OPENAI_API_KEY")
        ):
            raise ValueError("Vision unavailable")
        res = OpenAI(timeout=25, max_retries=0).chat.completions.parse(
            model=os.getenv("OPENAI_MODEL", "gpt-6-luna"),
            response_format=Plan,
            messages=[
                {
                    "role": "user",
                    "content": [
                        {
                            "type": "text",
                            "text": "Trace the floorplan in a 30 m square centered at (0,0), x right z down. "
                            "Give room names, door centers, axis-aligned wall rectangles by center and size. "
                            "Split walls at door openings so they can be traversed.",
                        },
                        {"type": "image_url", "image_url": {"url": image}},
                    ],
                }
            ],
        )
        plan = res.choices[0].message.parsed
    else:
        plan = Plan(
            rooms=["Lobby", "Archive", "Reading room"],
            doors=[Vec2(x=0, z=0), Vec2(x=-6, z=0)],
            walls=[
                Wall(x=x, z=z, width=w, depth=d)
                for x, z, w, d in [
                    (0, -12, 24, 0.4),
                    (0, 12, 24, 0.4),
                    (-12, 0, 0.4, 24),
                    (12, 0, 0.4, 24),
                    (0, -6.6, 0.4, 10.8),
                    (0, 6.6, 0.4, 10.8),
                    (-9.5, 0, 5, 0.4),
                    (-3.5, 0, 5, 0.4),
                ]
            ],
        )
    case = base_scene(
        "plan",
        "Floorplan · " + ("Vision" if image else "Reading room"),
        [
            Obstacle(
                id=f"W{i}",
                name=f"Wall {i + 1}",
                kind="wall",
                center=Vec2(x=w.x, z=w.z),
                size=BoxSize(width=w.width, depth=w.depth, height=3),
            )
            for i, w in enumerate(plan.walls)
        ],
        [],
        True,
    )
    case.summary += (
        " Rooms: " + ", ".join(plan.rooms) + f". {len(plan.doors)} door openings."
    )
    case.landmarks.extend(
        Landmark(id=f"D{i}", name=f"Door {i + 1}", position=Vec3(x=p.x, y=0, z=p.z))
        for i, p in enumerate(plan.doors)
    )
    return case
