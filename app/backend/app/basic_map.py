def grid_offset(map_data: dict) -> tuple[int, int]:
    offset = map_data.get("posunMrizky")
    if isinstance(offset, list) and len(offset) == 2 and all(type(n) is int for n in offset):
        return offset[0], offset[1]
    return 0, 0


def terrain_cell(map_data: dict, x: int, y: int) -> list[int]:
    dx, dy = grid_offset(map_data)
    return [x - dx, y - dy]
