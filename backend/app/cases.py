from __future__ import annotations

from .models import (
    Actor,
    Camera,
    BoxSize,
    Claim,
    DynamicOccluder,
    ForensicCase,
    Landmark,
    MotionKeyframe,
    Obstacle,
    SceneBounds,
    Vec2,
    Vec3,
    WitnessDocument,
)


def build_harbor_street_case() -> ForensicCase:
    """
    FLAGSHIP CASE 1: The 8:14 PM Harbor Street Hit-and-Run (Outdoor 3D Urban Block)
    Demonstrates ALL 4 ChronoTrace superpowers simultaneously:
      1. Static 3D Optical Occlusion: Witness David Ortiz (Harbor Pharmacy, eye Y=1.65m)
         claims to see Silver Sedan behind First Metro Bank — 3D ray hits Brick Warehouse #7!
      2. Dynamic Temporal Occlusion: Witness Priya Nair (Corner Café patio) claims to read
         the Silver Sedan's plate at 20:14:15 (T+255s) — a 3.6m Delivery Truck rolls straight
         through the optical ray between T+251s and T+259s!
      3. Elevated Balcony Clearance: Witness Elena Park (Clocktower Lofts 2nd Floor, eye Y=5.65m)
         looks OVER the 3.6m Delivery Truck — 3D ray VERIFIED CLEAR!
      4. Z3 Navigable-Path Kinematic UNSAT Core + Sensitivity Margin:
         Suspect Marcus Vance claims he paid at Corner Café (20:10:00 ±30s) and walked on foot
         around the downtown blocks to Civic Parking Garage (~154m navigable path, though closer
         straight-line) by 20:10:50 (±10s) — mathematically IMPOSSIBLE at 2.2 m/s!
    """
    obstacles = [
        Obstacle(
            id="BLDG_CAFE",
            name="Corner Café",
            kind="building",
            center=Vec2(x=-34.0, z=-22.0),
            size=BoxSize(width=18.0, height=8.5, depth=14.0),
            color="#3b4d63",
            aliases=["cafe", "coffee shop", "bistro"],
        ),
        Obstacle(
            id="BLDG_WAREHOUSE",
            name="Brick Warehouse #7",
            kind="building",
            center=Vec2(x=2.0, z=-20.0),
            size=BoxSize(width=20.0, height=12.5, depth=18.0),
            color="#7c3f38",
            aliases=["warehouse", "brick building", "warehouse 7"],
        ),
        Obstacle(
            id="BLDG_BANK",
            name="First Metro Bank",
            kind="building",
            center=Vec2(x=34.0, z=-22.0),
            size=BoxSize(width=18.0, height=15.0, depth=16.0),
            color="#334155",
            aliases=["bank", "metro bank"],
        ),
        Obstacle(
            id="BLDG_PHARMACY",
            name="Harbor Pharmacy",
            kind="building",
            center=Vec2(x=-34.0, z=22.0),
            size=BoxSize(width=18.0, height=9.0, depth=16.0),
            color="#2f4f5f",
            aliases=["pharmacy", "drugstore"],
        ),
        Obstacle(
            id="BLDG_LOFTS",
            name="Clocktower Lofts",
            kind="building",
            center=Vec2(x=0.0, z=22.0),
            size=BoxSize(width=20.0, height=13.5, depth=16.0),
            color="#475569",
            aliases=["lofts", "apartments", "balcony building"],
        ),
        Obstacle(
            id="BLDG_GARAGE",
            name="Civic Parking Garage",
            kind="building",
            center=Vec2(x=36.0, z=22.0),
            size=BoxSize(width=20.0, height=11.0, depth=16.0),
            color="#3f4a5a",
            aliases=["garage", "parking garage", "civic garage"],
        ),
        # Central urban plaza security wall blocking direct pedestrian shortcut between SW and NE
        Obstacle(
            id="WALL_PLAZA",
            name="Harbor Transit Retaining Wall",
            kind="wall",
            center=Vec2(x=-14.0, z=-18.0),
            size=BoxSize(width=2.5, height=4.2, depth=22.0),
            color="#64748b",
            aliases=["retaining wall", "concrete wall"],
        ),
    ]

    # Moving 3.6m tall Delivery Box Truck travelling East -> West along Harbor St (z = 2.0)
    # Passes directly between Corner Café Patio (-24, -12) and South Crosswalk (-12, 10) at T+251s..T+259s!
    dynamic_occluders = [
        DynamicOccluder(
            id="DYN_TRUCK_01",
            name="Metro Logistics Delivery Truck (3.6m)",
            kind="truck",
            size=BoxSize(width=10.5, height=3.6, depth=2.8),
            color="#e2e8f0",
            keyframes=[
                MotionKeyframe(t=0.0, x=52.0, z=2.0, yaw=0.0),
                MotionKeyframe(t=240.0, x=22.0, z=2.0, yaw=0.0),
                MotionKeyframe(t=255.0, x=-18.0, z=2.0, yaw=0.0),  # Dead-center blocking Priya's ray at 20:14:15!
                MotionKeyframe(t=270.0, x=-56.0, z=2.0, yaw=0.0),
                MotionKeyframe(t=360.0, x=-56.0, z=2.0, yaw=0.0),
            ],
        )
    ]

    landmarks = [
        Landmark(
            id="LM_CAFE_PATIO",
            name="Corner Café Patio",
            aliases=["corner cafe", "cafe patio", "café", "corner café"],
            position=Vec3(x=-24.0, y=0.0, z=-12.0),
            eye_height=1.65,
            radius=2.0,
            description="Sidewalk patio outside Corner Café on the NW corner of Harbor St.",
        ),
        Landmark(
            id="LM_PHARMACY_CORNER",
            name="Harbor Pharmacy Entrance",
            aliases=["harbor pharmacy", "pharmacy", "drugstore corner"],
            position=Vec3(x=-22.0, y=0.0, z=12.0),
            eye_height=1.65,
            radius=2.0,
            description="SW corner sidewalk outside Harbor Pharmacy.",
        ),
        Landmark(
            id="LM_BANK_ALLEY",
            name="First Metro Bank North Alley",
            aliases=["bank alley", "first metro bank", "behind the bank", "north alley"],
            position=Vec3(x=24.0, y=0.0, z=-32.0),
            eye_height=1.65,
            radius=2.5,
            description="Service alley behind First Metro Bank on the NE quadrant.",
        ),
        Landmark(
            id="LM_HARBOR_CROSSWALK",
            name="Harbor & 4th South Crosswalk",
            aliases=["south crosswalk", "harbor crosswalk", "crosswalk", "intersection"],
            position=Vec3(x=-12.0, y=0.0, z=10.5),
            eye_height=1.65,
            radius=2.0,
            description="Impact site on the south lane of Harbor Street.",
        ),
        Landmark(
            id="LM_LOFTS_BALCONY",
            name="Clocktower Lofts 2F Balcony",
            aliases=["clocktower lofts", "2nd floor balcony", "balcony", "second floor window"],
            position=Vec3(x=-4.0, y=4.0, z=13.5),
            eye_height=1.65,  # Total eye Y = 5.65m — clears the 3.6m Delivery Truck!
            radius=1.5,
            description="Elevated 2nd-floor residential balcony overlooking Harbor St (eye height 5.65m).",
        ),
        Landmark(
            id="LM_GARAGE_GATE",
            name="Civic Parking Garage East Gate",
            aliases=["civic parking garage", "parking garage", "garage gate", "east gate"],
            position=Vec3(x=48.0, y=0.0, z=24.0),
            eye_height=1.65,
            radius=2.0,
            description="Ticketed pedestrian gate on the far east side of Civic Parking Garage.",
        ),
    ]

    actors = [
        Actor(
            id="ACT_MARCUS",
            name="Marcus Vance (Suspect)",
            role="suspect",
            color="#f97316",
            max_speed_mps=2.2,
            height=1.80,
            keyframes=[
                MotionKeyframe(t=0.0, x=-24.0, z=-12.0),
                MotionKeyframe(t=60.0, x=-18.0, z=-4.0),
                MotionKeyframe(t=150.0, x=15.0, z=-4.0),
                MotionKeyframe(t=240.0, x=24.0, z=8.0),
                MotionKeyframe(t=262, x=24, z=12),
                MotionKeyframe(t=285, x=48, z=12),
                MotionKeyframe(t=300.0, x=48.0, z=24.0),
            ],
        ),
        Actor(
            id="ACT_SEDAN",
            name="Silver Sedan (Suspect Vehicle)",
            role="vehicle",
            color="#d4dfed",
            max_speed_mps=18.0,
            height=1.55,
            keyframes=[
                MotionKeyframe(t=0.0, x=-52.0, z=10.5, yaw=0.0),
                MotionKeyframe(t=235.0, x=-28.0, z=10.5, yaw=0.0),
                MotionKeyframe(t=255.0, x=-12.0, z=10.5, yaw=0.0),  # At Harbor Crosswalk at 20:14:15
                MotionKeyframe(t=272, x=13, z=10.5),
                MotionKeyframe(t=274, x=17.2, z=8.8, yaw=-0.785),
                MotionKeyframe(t=276, x=19, z=4.5, yaw=-1.571),
                MotionKeyframe(t=291, x=19, z=-27, yaw=-1.571),
                MotionKeyframe(t=293, x=20.5, z=-30.5, yaw=-0.785),
                MotionKeyframe(t=295.0, x=24.0, z=-32.0, yaw=0),  # Reaches Bank North Alley
                MotionKeyframe(t=360.0, x=24.0, z=-32.0, yaw=0),
            ],
        ),
        Actor(
            id="ACT_ELENA",
            name="Elena Park (Witness)",
            role="witness",
            color="#22c55e",
            max_speed_mps=2.0,
            height=1.68,
            keyframes=[MotionKeyframe(t=0.0, x=-4.0, y=4.0, z=13.5)],
        ),
        Actor(
            id="ACT_DAVID",
            name="David Ortiz (Witness)",
            role="witness",
            color="#eab308",
            max_speed_mps=2.0,
            height=1.75,
            keyframes=[MotionKeyframe(t=0.0, x=-22.0, z=12.0)],
        ),
        Actor(
            id="ACT_PRIYA",
            name="Priya Nair (Witness)",
            role="witness",
            color="#a855f7",
            max_speed_mps=2.0,
            height=1.65,
            keyframes=[MotionKeyframe(t=0.0, x=-24.0, z=-12.0)],
        ),
    ]

    documents = [
        WitnessDocument(
            id="DOC_POS_CAFE",
            author_name="Corner Café POS & CCTV Log",
            role="Verified Timestamp Sensor",
            source_type="sensor",
            submitted_label="20:10:00 Hard Log",
            raw_text=(
                "Register #2 receipt #8841 confirmed Marcus Vance paid for an espresso at Corner Café Patio "
                "at exactly 20:10:00 (±5s) before stepping onto Harbor Street on foot."
            ),
        ),
        WitnessDocument(
            id="DOC_MARCUS",
            author_name="Marcus Vance (Suspect Alibi)",
            role="Suspect Statement",
            source_type="suspect",
            submitted_label="20:10:42 Claimed Alibi",
            raw_text=(
                "I couldn't have been near the silver sedan. After paying at the café, I casually walked straight "
                "over to Civic Parking Garage East Gate and reached the ticket machine by 20:10:40 (±8s)."
            ),
        ),
        WitnessDocument(
            id="DOC_DAVID",
            author_name="David Ortiz",
            role="Street Witness",
            source_type="witness",
            submitted_label="20:14:55 Sightline Claim",
            raw_text=(
                "At 20:14:55 I was standing right outside Harbor Pharmacy Entrance waiting for a cab. "
                "I looked northeast and clearly watched the Silver Sedan pull into First Metro Bank North Alley."
            ),
        ),
        WitnessDocument(
            id="DOC_PRIYA",
            author_name="Priya Nair",
            role="Patio Witness",
            source_type="witness",
            submitted_label="20:14:15 Dynamic Sightline Claim",
            raw_text=(
                "At exactly 20:14:15 (±1s) I was seated at Corner Café Patio looking across Harbor Street. "
                "I had a completely unobstructed view of the Silver Sedan stopped at Harbor & 4th South Crosswalk "
                "and read every digit of its rear plate."
            ),
        ),
        WitnessDocument(
            id="DOC_ELENA",
            author_name="Elena Park",
            role="Elevated Balcony Witness",
            source_type="witness",
            submitted_label="20:14:15 Elevated Witness",
            raw_text=(
                "From my Clocktower Lofts 2F Balcony at 20:14:15 (±5s), I looked down over traffic and saw "
                "the Silver Sedan swerve at Harbor & 4th South Crosswalk right as a white delivery truck rolled past."
            ),
        ),
    ]

    claims = [
        # Hard sensor claim placing Marcus at Corner Cafe at T=0s (20:10:00 ±5s)
        Claim(
            id="C1",
            source_id="DOC_POS_CAFE",
            source_name="Corner Café POS & CCTV Log",
            source_type="sensor",
            claim_type="presence",
            actor_id="ACT_MARCUS",
            landmark_id="LM_CAFE_PATIO",
            t_center_sec=0.0,
            uncertainty_sec=5.0,
            transport_mode="walk",
            verbatim_quote="Marcus Vance paid for an espresso at Corner Café Patio at exactly 20:10:00 (±5s)",
            quote_verified=True,
            quote_span=(25, 107),
            confidence=0.99,
            is_hard_evidence=True,
        ),
        # Suspect Marcus claims he walked to Civic Parking Garage East Gate by T=40s (20:10:40 ±8s) -> ~97m navigable path!
        # Max time = 48 - (-5) = 53s; Required at 2.2m/s = ~44m -> wait, let's check distance: (-24,-12) to (48,24) is >82m Euclidean, >96m navigable!
        # At 2.2 m/s, 96m takes ~44s -> let's set T=30s ±5s so max_available = 40s vs ~43-48s required, OR T=25s ±5s (max 35s vs ~45s required -> crisp UNSAT!)
        Claim(
            id="C2",
            source_id="DOC_MARCUS",
            source_name="Marcus Vance (Suspect Alibi)",
            source_type="suspect",
            claim_type="presence",
            actor_id="ACT_MARCUS",
            landmark_id="LM_GARAGE_GATE",
            t_center_sec=25.0,
            uncertainty_sec=5.0,
            transport_mode="walk",
            verbatim_quote="I casually walked straight over to Civic Parking Garage East Gate and reached the ticket machine by 20:10:40 (±8s).",
            quote_verified=True,
            quote_span=(72, 188),
            confidence=0.90,
            is_hard_evidence=False,
        ),
        # David Ortiz claims to see Silver Sedan at Bank Alley from Harbor Pharmacy -> BLOCKED BY BRICK WAREHOUSE #7!
        Claim(
            id="C3",
            source_id="DOC_DAVID",
            source_name="David Ortiz",
            source_type="witness",
            claim_type="observation",
            actor_id="ACT_SEDAN",
            observer_id="ACT_DAVID",
            observer_landmark_id="LM_PHARMACY_CORNER",
            landmark_id="LM_BANK_ALLEY",
            t_center_sec=295.0,
            uncertainty_sec=10.0,
            transport_mode="walk",
            verbatim_quote="standing right outside Harbor Pharmacy Entrance waiting for a cab. I looked northeast and clearly watched the Silver Sedan pull into First Metro Bank North Alley.",
            quote_verified=True,
            quote_span=(18, 181),
            confidence=0.92,
        ),
        # Priya Nair claims unobstructed view at T=255s (±1s) from Corner Cafe Patio to Harbor Crosswalk -> BLOCKED BY MOVING DELIVERY TRUCK!
        Claim(
            id="C4", check="plate", night=True,
            source_id="DOC_PRIYA",
            source_name="Priya Nair",
            source_type="witness",
            claim_type="observation",
            actor_id="ACT_SEDAN",
            observer_id="ACT_PRIYA",
            observer_landmark_id="LM_CAFE_PATIO",
            landmark_id="LM_HARBOR_CROSSWALK",
            t_center_sec=255.0,
            uncertainty_sec=1.0,
            transport_mode="walk",
            verbatim_quote="At exactly 20:14:15 (±1s) I was seated at Corner Café Patio looking across Harbor Street. I had a completely unobstructed view of the Silver Sedan stopped at Harbor & 4th South Crosswalk",
            quote_verified=True,
            quote_span=(0, 185),
            confidence=0.91,
        ),
        # Elena Park on 2nd-floor balcony (eye Y=5.65m) looks CLEARLY OVER the 3.6m Delivery Truck!
        Claim(
            id="C5",
            source_id="DOC_ELENA",
            source_name="Elena Park",
            source_type="witness",
            claim_type="observation",
            actor_id="ACT_SEDAN",
            observer_id="ACT_ELENA",
            observer_landmark_id="LM_LOFTS_BALCONY",
            landmark_id="LM_HARBOR_CROSSWALK",
            t_center_sec=255.0,
            uncertainty_sec=5.0,
            transport_mode="walk",
            verbatim_quote="From my Clocktower Lofts 2F Balcony at 20:14:15 (±5s), I looked down over traffic and saw the Silver Sedan swerve at Harbor & 4th South Crosswalk",
            quote_verified=True,
            quote_span=(0, 147),
            confidence=0.95,
        ),
    ]
    # Sync Marcus's exact document text to 20:10:25 (±5s) so verbatim quote matches mathematically!
    documents[1].raw_text = (
        "I couldn't have been near the silver sedan. After paying at the café, I casually walked straight "
        "over to Civic Parking Garage East Gate and reached the ticket machine by 20:10:25 (±5s)."
    )
    claims[1].verbatim_quote = (
        "I casually walked straight over to Civic Parking Garage East Gate and reached the ticket machine by 20:10:25 (±5s)."
    )

    priya = next(q for q in claims if q.id=="C4")
    priya.verbatim_quote = next(d.raw_text for d in documents if d.id==priya.source_id)
    priya.quote_span = (0, len(priya.verbatim_quote))
    camera_name = "Harbor & 4th Traffic CCTV"
    log = "20:14:15 · Silver sedan in the south crosswalk."
    documents.append(WitnessDocument(id="CAM_4TH",author_name=camera_name,role="Traffic camera",source_type="camera",raw_text=log))
    actors.append(Actor(id="TRAFFIC",name=camera_name,role="security",keyframes=[MotionKeyframe(t=0,x=10,z=-8.45)]))
    claims.append(Claim(id="C6",source_id="CAM_4TH",source_name=camera_name,source_type="camera",
        camera=Camera(position=Vec3(x=10,y=4.8,z=-8.45),yaw=-131,pitch=-7.5,fov=42,range_m=34),
        claim_type="observation",actor_id="ACT_SEDAN",observer_id="TRAFFIC",
        landmark_id="LM_HARBOR_CROSSWALK",t_center_sec=255,uncertainty_sec=.5,
        transport_mode="vehicle",verbatim_quote=log,quote_verified=True,quote_span=(0,len(log)),is_hard_evidence=True))

    return ForensicCase(
        id="harbor-street-hit-and-run",
        title="Harbor Street Hit-and-Run",
        subtitle="3D Urban Block · Static Wall + Moving Truck Occlusion + Z3 Alibi Proof",
        category="outdoor_street",
        epoch_label="20:10:00",
        epoch_start_sec=0.0,
        initial_time=255, moments={"Departure": 0, "Truck approach": 248, "Crossing": 255, "Alley": 295},
        duration_sec=320.0,
        summary=(
            "At 20:14:15 a Silver Sedan struck a cyclist at Harbor & 4th South Crosswalk before fleeing north. "
            "This replay tests four sightlines and a walking alibi against building "
            "geometry, a moving 3.6m delivery box truck, and navigable street-grid kinematics."
        ),
        bounds=SceneBounds(min_x=-58.0, max_x=58.0, min_z=-42.0, max_z=40.0, grid_step=2.0),
        obstacles=obstacles,
        dynamic_occluders=dynamic_occluders,
        landmarks=landmarks,
        actors=actors,
        documents=documents,
        claims=claims,
        suggested_live_prompts=[
            "At 20:14:55 I was at Harbor Pharmacy Entrance and watched the Silver Sedan in First Metro Bank North Alley.",
            "Marcus Vance walked from Corner Café Patio at 20:10:00 to Civic Parking Garage East Gate by 20:10:30.",
            "From Clocktower Lofts 2F Balcony at 20:14:15 I saw the Silver Sedan at Harbor & 4th South Crosswalk.",
            "At 20:14:55 I was at Harbor Pharmacy Entrance and I did not see the Silver Sedan in First Metro Bank North Alley.",
        ],
    )


def build_meridian_gallery_case() -> ForensicCase:
    """
    FLAGSHIP CASE 2: The Meridian Gallery Midnight Vault Breach (Indoor 3D Floorplan)
    Demonstrates:
      - Indoor wall-following corridor navigation (straight-line is 16m through concrete,
        real corridor route around the central vault wall is ~66m -> Z3 UNSAT Core!).
      - Indoor 2.4m marble display partition blocking a guard's eye-level (1.65m) sightline!
    """
    obstacles = [
        # Outer perimeter museum walls
        Obstacle(id="WALL_N", name="North Exterior Wall", kind="wall", center=Vec2(x=0.0, z=-22.0), size=BoxSize(width=56.0, height=4.5, depth=1.2), color="#334155"),
        Obstacle(id="WALL_S", name="South Exterior Wall", kind="wall", center=Vec2(x=0.0, z=22.0), size=BoxSize(width=56.0, height=4.5, depth=1.2), color="#334155"),
        Obstacle(id="WALL_W", name="West Exterior Wall", kind="wall", center=Vec2(x=-28.0, z=0.0), size=BoxSize(width=1.2, height=4.5, depth=44.0), color="#334155"),
        Obstacle(id="WALL_E", name="East Exterior Wall", kind="wall", center=Vec2(x=28.0, z=0.0), size=BoxSize(width=1.2, height=4.5, depth=44.0), color="#334155"),
        # Long interior reinforced concrete divider separating Vault Antechamber from East Wing (only doorway at z=+18)
        Obstacle(
            id="WALL_VAULT_DIVIDER",
            name="Reinforced Vault Concrete Divider",
            kind="wall",
            center=Vec2(x=0.0, z=-4.0),
            size=BoxSize(width=1.4, height=4.2, depth=34.0),
            color="#64748b",
            aliases=["vault wall", "concrete divider"],
        ),
        # Central marble display partition blocking Security Desk sightline into Rotunda West
        Obstacle(
            id="PART_MARBLE",
            name="Monolith Marble Display Partition (2.5m)",
            kind="partition",
            center=Vec2(x=-12.0, z=6.0),
            size=BoxSize(width=10.0, height=2.5, depth=1.4),
            color="#94a3b8",
            aliases=["marble partition", "display wall", "sculpture divider"],
        ),
    ]

    landmarks = [
        Landmark(
            id="LM_VAULT_DOOR",
            name="Vault Antechamber Badge Reader",
            aliases=["vault", "vault door", "antechamber"],
            position=Vec3(x=-8.0, y=0.0, z=-16.0),
            eye_height=1.65,
            radius=1.5,
            description="North-west side of the reinforced vault divider.",
        ),
        Landmark(
            id="LM_EAST_WING",
            name="East Sculpture Wing Exit",
            aliases=["east wing", "sculpture wing", "east exit"],
            position=Vec3(x=10.0, y=0.0, z=-16.0),
            eye_height=1.65,
            radius=1.5,
            description="Opposite side of the reinforced concrete divider — only reachable via the South Corridor!",
        ),
        Landmark(
            id="LM_GUARD_DESK",
            name="South Security Desk",
            aliases=["security desk", "guard desk", "front desk"],
            position=Vec3(x=-12.0, y=0.0, z=16.0),
            eye_height=1.65,
            radius=1.5,
            description="Main lobby guard console south of the marble partition.",
        ),
        Landmark(
            id="LM_ROTUNDA_PEDESTAL",
            name="West Rotunda Pedestal",
            aliases=["rotunda", "pedestal", "west rotunda"],
            position=Vec3(x=-12.0, y=0.0, z=-4.0),
            eye_height=1.65,
            radius=1.5,
            description="Artifact display pedestal north of the 2.5m marble partition.",
        ),
    ]

    actors = [
        Actor(
            id="ACT_CURATOR",
            name="Julian Mercer (Night Curator)",
            role="suspect",
            color="#f97316",
            max_speed_mps=2.0,
            height=1.78,
            keyframes=[
                MotionKeyframe(t=0.0, x=-8.0, z=-16.0),
                MotionKeyframe(t=20, x=-4, z=2),
                MotionKeyframe(t=35, x=-4, z=10),
                MotionKeyframe(t=45.0, x=-8.0, z=17.0),
                MotionKeyframe(t=70.0, x=10.0, z=17.0),
                MotionKeyframe(t=120.0, x=10.0, z=-16.0),
            ],
        ),
        Actor(
            id="ACT_GUARD",
            name="Guard Tomas Bell",
            role="security",
            color="#38bdf8",
            max_speed_mps=2.0,
            height=1.76,
            keyframes=[MotionKeyframe(t=0.0, x=-12.0, z=16.0)],
        ),
    ]

    documents = [
        WitnessDocument(
            id="DOC_BADGE_VAULT",
            author_name="Vault Electronic Keycard Log",
            role="Hard Access Sensor",
            source_type="keycard",
            submitted_label="00:05:00 Badge Swipe",
            raw_text="Badge #409 (Julian Mercer) unlocked Vault Antechamber Badge Reader at 00:05:00 (±2s).",
        ),
        WitnessDocument(
            id="DOC_CURATOR_ALIBI",
            author_name="Julian Mercer",
            role="Suspect Statement",
            source_type="suspect",
            submitted_label="00:05:22 Alibi Claim",
            raw_text=(
                "I merely glanced inside the antechamber and walked briskly to the East Sculpture Wing Exit, "
                "signing the clipboard there at 00:05:22 (±4s)."
            ),
        ),
        WitnessDocument(
            id="DOC_GUARD_STATEMENT",
            author_name="Guard Tomas Bell",
            role="Night Security Officer",
            source_type="witness",
            submitted_label="00:05:10 Sightline Claim",
            raw_text=(
                "Standing at the South Security Desk at 00:05:10 (±5s), I looked straight north and saw "
                "Julian Mercer standing beside the West Rotunda Pedestal."
            ),
        ),
    ]

    claims = [
        Claim(
            id="M1",
            source_id="DOC_BADGE_VAULT",
            source_name="Vault Electronic Keycard Log",
            source_type="keycard",
            claim_type="presence",
            actor_id="ACT_CURATOR",
            landmark_id="LM_VAULT_DOOR",
            t_center_sec=0.0,
            uncertainty_sec=2.0,
            transport_mode="indoor_walk",
            verbatim_quote="Badge #409 (Julian Mercer) unlocked Vault Antechamber Badge Reader at 00:05:00 (±2s).",
            quote_verified=True,
            quote_span=(0, 84),
            confidence=0.99,
            is_hard_evidence=True,
        ),
        # Straight-line distance is only 18m (would look feasible at 2m/s!),
        # BUT real corridor route around the 34m concrete vault divider is ~84m -> requires ~40s, IMPOSSIBLE in 28s!
        Claim(
            id="M2",
            source_id="DOC_CURATOR_ALIBI",
            source_name="Julian Mercer",
            source_type="suspect",
            claim_type="presence",
            actor_id="ACT_CURATOR",
            landmark_id="LM_EAST_WING",
            t_center_sec=22.0,
            uncertainty_sec=4.0,
            transport_mode="indoor_walk",
            verbatim_quote="walked briskly to the East Sculpture Wing Exit, signing the clipboard there at 00:05:22 (±4s).",
            quote_verified=True,
            quote_span=(39, 132),
            confidence=0.90,
        ),
        # Guard claims sightline across the 2.5m Marble Partition -> BLOCKED!
        Claim(
            id="M3",
            source_id="DOC_GUARD_STATEMENT",
            source_name="Guard Tomas Bell",
            source_type="witness",
            claim_type="observation",
            actor_id="ACT_CURATOR",
            observer_id="ACT_GUARD",
            observer_landmark_id="LM_GUARD_DESK",
            landmark_id="LM_ROTUNDA_PEDESTAL",
            t_center_sec=10.0,
            uncertainty_sec=5.0,
            transport_mode="indoor_walk",
            verbatim_quote="Standing at the South Security Desk at 00:05:10 (±5s), I looked straight north and saw Julian Mercer standing beside the West Rotunda Pedestal.",
            quote_verified=True,
            quote_span=(0, 143),
            confidence=0.88,
        ),
    ]

    note = "At 00:05:10 I heard the east vault latch click from the South Security Desk."
    documents.append(WitnessDocument(id="DOC_LATCH",author_name="Tomas Bell",role="Security",source_type="witness",raw_text=note))
    landmarks.append(Landmark(id="LM_LATCH",name="East vault latch",position=Vec3(x=8,y=0,z=-16)))
    actors.append(Actor(id="LATCH",name="Vault latch",role="security",height=1.6,keyframes=[MotionKeyframe(t=0,x=8,z=-16)]))
    claims.append(Claim(id="M4",source_id="DOC_LATCH",source_name="Tomas Bell · latch",source_type="witness",
        claim_type="observation",observer_id="ACT_GUARD",observer_landmark_id="LM_GUARD_DESK",
        actor_id="LATCH",landmark_id="LM_LATCH",t_center_sec=10,uncertainty_sec=1,check="sound",
        source_db=62,ambient_db=40,loss_per_wall_db=22,verbatim_quote=note,quote_verified=True,quote_span=(0,len(note))))
    return ForensicCase(
        id="meridian-gallery-vault",
        title="Meridian Gallery Vault Breach",
        subtitle="Indoor 3D Floorplan · Wall-Following Corridor Kinematics + Partition Occlusion",
        category="indoor_floorplan",
        epoch_label="00:05:00",
        epoch_start_sec=0.0,
        initial_time=10, moments={"Guard": 10, "Vault": 22},
        duration_sec=140.0,
        summary=(
            "A naive straight-line distance check thinks Julian Mercer's 18-meter move between the Vault Door "
            "and East Sculpture Wing is feasible in 22 seconds. ChronoTrace routes around the reinforced concrete "
            "divider and checks a guard's sightline "
            "through a 2.5m marble display wall."
        ),
        bounds=SceneBounds(min_x=-30.0, max_x=30.0, min_z=-24.0, max_z=24.0, grid_step=2.0),
        obstacles=obstacles,
        dynamic_occluders=[],
        landmarks=landmarks,
        actors=actors,
        documents=documents,
        claims=claims,
        suggested_live_prompts=[
            "Julian Mercer ran from Vault Antechamber Badge Reader at 00:05:00 to East Sculpture Wing Exit by 00:05:35.",
            "From South Security Desk at 00:05:12 I saw Julian Mercer at West Rotunda Pedestal.",
        ],
    )


def build_consistent_control_case() -> ForensicCase:
    """
    FLAGSHIP CASE 3: Greenway Crosswalk — Verified Consistent Control (Responsible AI Proof)
    Demonstrates 0% False Positives:
      - Fuzzy human timestamps (±90s) overlap realistically.
      - Intervening Park Hedge is only 1.05m tall -> observer eye at 1.65m CLEARLY sees over it!
      - Navigable walk takes 32s; witnesses allow 55s -> Z3 proves CONSISTENT (SAT)!
    """
    obstacles = [
        Obstacle(
            id="HEDGE_PARK",
            name="Low Boxwood Park Hedge (1.05m)",
            kind="hedge",
            center=Vec2(x=0.0, z=0.0),
            size=BoxSize(width=18.0, height=1.05, depth=2.0),
            color="#15803d",
            blocks_movement=True,
            blocks_sight=True,
            aliases=["hedge", "bushes", "boxwood"],
        ),
        Obstacle(
            id="BLDG_KIOSK",
            name="Greenway Coffee Kiosk",
            kind="building",
            center=Vec2(x=-24.0, z=-14.0),
            size=BoxSize(width=10.0, height=4.2, depth=8.0),
            color="#334155",
            aliases=["kiosk", "coffee stand"],
        ),
    ]

    landmarks = [
        Landmark(
            id="LM_BENCH_SOUTH",
            name="South Park Bench",
            aliases=["park bench", "south bench", "bench"],
            position=Vec3(x=0.0, y=0.0, z=14.0),
            eye_height=1.65,
            radius=2.0,
            description="Standing vantage point beside the south park bench.",
        ),
        Landmark(
            id="LM_CROSSWALK_NORTH",
            name="North Greenway Crosswalk",
            aliases=["north crosswalk", "greenway crosswalk", "crosswalk"],
            position=Vec3(x=0.0, y=0.0, z=-14.0),
            eye_height=1.65,
            radius=2.0,
            description="Pedestrian crossing north of the 1.05m boxwood hedge.",
        ),
        Landmark(
            id="LM_LIBRARY_STEPS",
            name="Branch Library Steps",
            aliases=["library", "library steps"],
            position=Vec3(x=24.0, y=0.0, z=-14.0),
            eye_height=1.65,
            radius=2.0,
            description="East library entrance steps along Greenway Ave.",
        ),
    ]

    actors = [
        Actor(
            id="ACT_RUNNER",
            name="Nadia Chen (Pedestrian)",
            role="witness",
            color="#22c55e",
            max_speed_mps=2.2,
            height=1.72,
            keyframes=[
                MotionKeyframe(t=0.0, x=0.0, z=-14.0),
                MotionKeyframe(t=45.0, x=24.0, z=-14.0),
            ],
        ),
        Actor(
            id="ACT_BIKER",
            name="Samira Patel (Observer)",
            role="witness",
            color="#38bdf8",
            max_speed_mps=2.0,
            height=1.68,
            keyframes=[MotionKeyframe(t=0.0, x=0.0, z=14.0)],
        ),
    ]

    documents = [
        WitnessDocument(
            id="DOC_CTRL_1",
            author_name="Samira Patel",
            role="Park Witness",
            source_type="witness",
            submitted_label="09:15:00 Clear Sightline",
            raw_text=(
                "Around 09:15:00 (±45s), I stood by the South Park Bench looking over the low boxwood hedge "
                "and saw Nadia Chen waiting at the North Greenway Crosswalk."
            ),
        ),
        WitnessDocument(
            id="DOC_CTRL_2",
            author_name="Library Entrance Log",
            role="Verified Timestamp Sensor",
            source_type="sensor",
            submitted_label="09:15:50 Check-In",
            raw_text="Nadia Chen scanned her library card at Branch Library Steps at 09:15:50 (±5s).",
        ),
    ]

    claims = [
        Claim(
            id="G1",
            source_id="DOC_CTRL_1",
            source_name="Samira Patel",
            source_type="witness",
            claim_type="observation",
            actor_id="ACT_RUNNER",
            observer_id="ACT_BIKER",
            observer_landmark_id="LM_BENCH_SOUTH",
            landmark_id="LM_CROSSWALK_NORTH",
            t_center_sec=0.0,
            uncertainty_sec=45.0,
            transport_mode="walk",
            verbatim_quote="Around 09:15:00 (±45s), I stood by the South Park Bench looking over the low boxwood hedge and saw Nadia Chen waiting at the North Greenway Crosswalk.",
            quote_verified=True,
            quote_span=(0, 150),
            confidence=0.94,
        ),
        Claim(
            id="G2",
            source_id="DOC_CTRL_2",
            source_name="Library Entrance Log",
            source_type="sensor",
            claim_type="presence",
            actor_id="ACT_RUNNER",
            landmark_id="LM_LIBRARY_STEPS",
            t_center_sec=50.0,
            uncertainty_sec=5.0,
            transport_mode="walk",
            verbatim_quote="Nadia Chen scanned her library card at Branch Library Steps at 09:15:50 (±5s).",
            quote_verified=True,
            quote_span=(0, 77),
            confidence=0.99,
            is_hard_evidence=True,
        ),
    ]

    return ForensicCase(
        id="greenway-consistent-control",
        title="Greenway Crosswalk (Consistent Control)",
        subtitle="Responsible AI Calibration · Clears 1.05m Hedge + Fuzzy SAT Verification",
        category="consistent_control",
        epoch_label="09:15:00",
        epoch_start_sec=0.0,
        moments={"Crosswalk": 0, "Arrival": 50},
        duration_sec=120.0,
        summary=(
            "This control tests an unobstructed sightline and a feasible walk. "
            "Samira's 1.65m eye-level ray clears the 1.05m boxwood hedge, "
            "and Nadia's 24m walk fits comfortably inside the uncertainty-bounded Z3 schedule (SAT)."
        ),
        bounds=SceneBounds(min_x=-34.0, max_x=34.0, min_z=-24.0, max_z=24.0, grid_step=2.0),
        obstacles=obstacles,
        dynamic_occluders=[],
        landmarks=landmarks,
        actors=actors,
        documents=documents,
        claims=claims,
        suggested_live_prompts=[
            "Nadia Chen walked from North Greenway Crosswalk at 09:15:00 to Branch Library Steps at 09:15:05.",
        ],
    )


def get_all_cases() -> list[ForensicCase]:
    return [
        build_harbor_street_case(),
        build_meridian_gallery_case(),
        build_consistent_control_case(),
    ]
