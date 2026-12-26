from aiohttp import web
from server import PromptServer

from .nodes import (
    NODE_CLASS_MAPPINGS,
    NODE_DISPLAY_NAME_MAPPINGS,
    list_json_files,
    load_tree,
    resolve_prompt,
    MAX_SEED,
)

WEB_DIRECTORY = "./web"


@PromptServer.instance.routes.get("/tree_styles/files")
async def get_files(request):
    include_legacy = request.query.get("scope") != "styles"
    return web.json_response({"files": list_json_files(include_legacy=include_legacy)})


@PromptServer.instance.routes.get("/tree_styles/data")
async def get_data(request):
    filename = request.query.get("file", "example.json")
    include_legacy = request.query.get("scope") != "styles"
    try:
        return web.json_response(load_tree(filename, strict=True, include_legacy=include_legacy))
    except FileNotFoundError:
        raise web.HTTPNotFound(text="Style file not found.")
    except (OSError, ValueError):
        raise web.HTTPBadRequest(text="Could not read style JSON.")


@PromptServer.instance.routes.post("/tree_styles/preview")
async def get_preview(request):
    try:
        data = await request.json()
        if not isinstance(data, dict):
            raise ValueError("Invalid preview request.")
        filename = data.get("file", "example.json")
        selection = data.get("selected_paths", "[]")
        seed = data.get("seed", 0)
        wildcard_index = data.get("wildcard_index", -1)
        positive_input = data.get("positive_input", "")
        negative_input = data.get("negative_input", "")
        if not all(isinstance(value, str) for value in (filename, selection, positive_input, negative_input)):
            raise ValueError("Invalid preview fields.")
        if type(seed) is not int or not 0 <= seed <= MAX_SEED:
            raise ValueError("Invalid seed.")
        if type(wildcard_index) is not int or not -1 <= wildcard_index <= MAX_SEED:
            raise ValueError("Invalid wildcard index.")
        positive, negative, _, _ = resolve_prompt(
            load_tree(filename, strict=True), selection, seed, positive_input, negative_input, wildcard_index,
        )
        return web.json_response({"positive": positive, "negative": negative})
    except FileNotFoundError:
        raise web.HTTPNotFound(text="Style file not found.")
    except ValueError as exc:
        raise web.HTTPBadRequest(text=str(exc))
    except OSError:
        raise web.HTTPBadRequest(text="Could not resolve style preview.")


__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
