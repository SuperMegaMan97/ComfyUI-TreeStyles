from __future__ import annotations

import hashlib
import json
import random
from functools import lru_cache
from pathlib import Path
from typing import Any

from .json_creator import BASE_DIR, STYLES_DIR, TreeStylesCreator
from .wildcards import WildcardParser, has_wildcards, split_prompt, wildcard_snapshot

MAX_SEED = (1 << 53) - 1


def _style_dirs(include_legacy: bool) -> tuple[Path, ...]:
    return (STYLES_DIR, BASE_DIR) if include_legacy else (STYLES_DIR,)


def list_json_files(*, include_legacy: bool = True) -> list[str]:
    return sorted({
        p.name
        for directory in _style_dirs(include_legacy)
        for p in directory.glob("*")
        if p.suffix.lower() == ".json" and p.is_file() and p.resolve().parent == directory.resolve()
    })


def _resolve_style_path(filename: str, *, include_legacy: bool = True) -> Path | None:
    if not isinstance(filename, str) or Path(filename).suffix.lower() != ".json" or Path(filename).name != filename:
        return None
    for directory in _style_dirs(include_legacy):
        path = (directory / filename).resolve()
        if path.parent == directory.resolve() and path.is_file():
            return path
    return None


@lru_cache(maxsize=16)
def _decode_tree(content: bytes):
    """Read-only decoded style tree, shared by execution and preview."""
    return json.loads(content.decode("utf-8"))


def load_tree(filename: str, *, strict: bool = False, include_legacy: bool = True) -> dict[str, Any]:
    path = _resolve_style_path(filename, include_legacy=include_legacy)
    if path is None:
        if strict:
            raise FileNotFoundError(filename)
        return {}
    data = _decode_tree(path.read_bytes())
    if not isinstance(data, dict):
        if strict:
            raise ValueError("Expected a JSON object.")
        return {}
    return data


def _split_tags(text: str) -> list[str]:
    return [t.strip() for t in split_prompt(text) if t.strip()]


def _clean_prefix(text: str) -> str:
    return text.strip().rstrip(", \t\r\n")


def _selected_tags(tree, selected_paths):
    try:
        paths = json.loads(selected_paths) if selected_paths else []
    except (TypeError, ValueError):
        paths = []
    if not isinstance(paths, list):
        paths = []

    # A selected descendant implicitly includes its ancestors. Traverse the
    # JSON in display order instead of processing the order of mouse clicks.
    selected = set()
    for path in paths:
        if not isinstance(path, list) or not all(isinstance(key, str) for key in path):
            continue
        for i in range(1, len(path) + 1):
            selected.add(tuple(path[:i]))

    positive, negative = [], []

    def visit(branch, parent=()):
        if not isinstance(branch, dict):
            return
        for key, node in branch.items():
            path = (*parent, key)
            if path not in selected or not isinstance(node, dict):
                continue
            indexed = node.get("indexible") is True
            positive.extend((tag, indexed) for tag in _split_tags(str(node.get("positive", ""))))
            negative.extend((tag, indexed) for tag in _split_tags(str(node.get("negative", ""))))
            visit(node.get("children", {}), path)

    visit(tree)
    return positive, negative


def _resolve_tags(tags, parser, wildcard_index):
    # Duplicate ordinary style tags are removed; repeated wildcard expressions
    # must each roll independently. Parent nodes are already visited only once.
    seen = set()
    result = []
    for tag, indexed in tags:
        dynamic = has_wildcards(tag)
        if not dynamic and tag in seen:
            continue
        if not dynamic:
            seen.add(tag)
        if parser is not None and dynamic:
            result.extend(_split_tags(parser.expand(tag, index=wildcard_index if indexed else -1)))
        else:
            result.append(tag)
    return ", ".join(result)


def resolve_prompt(tree, selected_paths="[]", seed=0, positive_input="", negative_input="", wildcard_index=-1):
    """Single deterministic implementation shared by preview and execution."""
    if type(wildcard_index) is not int or not -1 <= wildcard_index <= MAX_SEED:
        raise ValueError("Wildcard index must be an integer of -1 or greater.")
    pos_tags, neg_tags = _selected_tags(tree, selected_paths)
    pos_prefix = _clean_prefix(positive_input)
    neg_prefix = _clean_prefix(negative_input)
    dynamic = any(has_wildcards(tag) for tag, _ in pos_tags + neg_tags)
    parser = WildcardParser(random.Random(seed)) if dynamic or has_wildcards(pos_prefix) or has_wildcards(neg_prefix) else None

    # Roll selected styles first; upstream prompts may not have executed yet.
    # This keeps the local preview identical even if a connected input changes.
    pos_out = _resolve_tags(pos_tags, parser, wildcard_index)
    neg_out = _resolve_tags(neg_tags, parser, wildcard_index)

    def resolve_prefix(prefix):
        if parser is not None and has_wildcards(prefix):
            return ", ".join(_split_tags(parser.expand(prefix)))
        return prefix

    pos_prefix = resolve_prefix(pos_prefix)
    neg_prefix = resolve_prefix(neg_prefix)
    positive = ", ".join(filter(None, (pos_prefix, pos_out)))
    negative = ", ".join(filter(None, (neg_prefix, neg_out)))
    return positive, negative, pos_prefix, neg_prefix


class TreeStyles:
    @classmethod
    def INPUT_TYPES(cls):
        files = list_json_files() or ["example.json"]
        default_file = "example.json" if "example.json" in files else files[0]
        return {
            "required": {
                "style_file": (files, {"default": default_file}),
                "selected_paths": ("STRING", {"default": "[]", "multiline": False, "socketless": True}),
            },
            "optional": {
                "+Prompt": ("STRING", {"forceInput": True, "default": ""}),
                "-Prompt": ("STRING", {"forceInput": True, "default": ""}),
                "seed": ("INT", {"default": 0, "min": 0, "max": MAX_SEED, "control_after_generate": True}),
                "wildcard_index": ("INT", {"default": -1, "min": -1, "max": MAX_SEED,
                                           "tooltip": "-1 for random wildcard index"}),
            },
        }

    @classmethod
    def IS_CHANGED(cls, style_file: str, **inputs):
        # ComfyUI fingerprints the input values and upstream dependencies.
        # Include file contents so edits invalidate otherwise identical runs.
        path = _resolve_style_path(style_file)
        digest = hashlib.sha256(path.read_bytes() if path else b"")
        for name, content in wildcard_snapshot():
            digest.update(name.encode("utf-8") + b"\0" + hashlib.sha256(content).digest())
        return digest.hexdigest()

    RETURN_TYPES = ("STRING", "STRING")
    RETURN_NAMES = ("+Prompt", "-Prompt")
    FUNCTION = "generate"
    CATEGORY = "Tree Styles"

    def generate(self, style_file: str, selected_paths: str = "[]", seed: int = 0, wildcard_index: int = -1, **prefixes):
        # An unconnected or null upstream value contributes no prompt text.
        positive_input = prefixes.get("+Prompt")
        negative_input = prefixes.get("-Prompt")
        positive_input = "" if positive_input is None else str(positive_input)
        negative_input = "" if negative_input is None else str(negative_input)
        positive, negative, pos_prefix, neg_prefix = resolve_prompt(
            load_tree(style_file), selected_paths, seed, positive_input, negative_input, wildcard_index,
        )
        return {
            "ui": {
                "positive_prefix": [pos_prefix], "negative_prefix": [neg_prefix],
                "positive_input": [positive_input], "negative_input": [negative_input],
                "positive_output": [positive], "negative_output": [negative],
                "seed": [str(seed)],
                "wildcard_index": [str(wildcard_index)],
                "style_file": [style_file],
                "selected_paths": [selected_paths],
            },
            "result": (positive, negative),
        }


NODE_CLASS_MAPPINGS = {
    "TreeStyles": TreeStyles,
    "TreeStylesJSONCreator": TreeStylesCreator,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "TreeStyles": "Tree Styles",
    "TreeStylesJSONCreator": "Tree Styles Creator",
}
