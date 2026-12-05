def grid_offset(map_data: dict) -> tuple[int, int]:
    offset = map_data.get("posunMrizky")
    if isinstance(offset, list) and len(offset) == 2 and all(type(n) is int for n in offset):
        return offset[0], offset[1]
    return 0, 0


def token_anchors(map_data: dict, x: int, y: int) -> dict:
    grid = map_data.get("mrizka") or []
    width = (len(grid[0]) if grid else 0) or 1
    height = len(grid) or 1
    dx, dy = grid_offset(map_data)
    return {"terrain": [x - dx, y - dy], "image": [(x + .5) / width, (y + .5) / height]}
