"""Resolve local TOML wildcard pools and inline prompt choices."""
from __future__ import annotations

import logging
import random
import re
from functools import lru_cache
from pathlib import Path

try:
    import tomllib
except ModuleNotFoundError:
    try:
        import tomli as tomllib
    except ModuleNotFoundError:
        tomllib = None

WILDCARDS_DIR = Path(__file__).resolve().parent / "Wildcards"
REFERENCE = re.compile(r"__([\w /.-]+?)__")
REFERENCE_OR_ESCAPE = re.compile(r"\\[\s\S]|__([\w /.-]+?)__")
COUNT = re.compile(r"^(\d{1,6})(?:-(\d{1,6}))?\$\$")
DYNAMIC = re.compile(r"__[^\n]+?__|\{[^\n]*\}")
LOGGER = logging.getLogger(__name__)
MAX_DEPTH = 32


def has_wildcards(text):
    return isinstance(text, str) and bool(DYNAMIC.search(text))


def split_prompt(text, delimiter=","):
    """Split at top level, keeping prompt weights, choices and escaped delimiters intact."""
    parts, start, stack, escaped = [], 0, [], False
    pairs = {"(": ")", "[": "]", "{": "}"}
    for i, char in enumerate(text):
        if escaped:
            escaped = False
            continue
        if char == "\\":
            escaped = True
        elif char in pairs:
            stack.append(pairs[char])
        elif stack and char == stack[-1]:
            stack.pop()
        elif char == delimiter and not stack:
            parts.append(text[start:i])
            start = i + 1
    parts.append(text[start:])
    return parts


def wildcard_files():
    """Include all direct TOML files; never follow file symlinks outside Wildcards."""
    root = WILDCARDS_DIR.resolve()
    return sorted(p for p in WILDCARDS_DIR.glob("*")
                  if p.suffix.lower() == ".toml" and p.is_file() and p.resolve().parent == root)


@lru_cache(maxsize=128)
def _read_version(path, version):
    return path.read_bytes()


def read_versioned(path):
    """Recheck metadata each time, including identity for atomic replacements."""
    st = path.stat()
    return _read_version(path, (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns, st.st_ctime_ns))


def wildcard_snapshot():
    """Rescan names so newly created and deleted pools take effect."""
    files = []
    for path in wildcard_files():
        try:
            files.append((path.name, read_versioned(path)))
        except OSError as exc:
            LOGGER.warning("Tree Styles: skipping wildcard file %s (%s)", path.name, exc)
    return tuple(files)


@lru_cache(maxsize=8)
def _index_pools(files):
    """Cache read-only pools by file contents, never by seed or selection."""
    pools, tables = {}, {}
    if tomllib is None:
        LOGGER.warning("Tree Styles: TOML parser unavailable; local wildcard references will pass through.")
        return pools, tables

    def freeze(value, depth=0):
        if depth >= MAX_DEPTH:
            return None
        if isinstance(value, list) and value and all(isinstance(x, str) for x in value):
            return tuple(value)
        if isinstance(value, dict):
            return {name: child for name, item in value.items()
                    if (child := freeze(item, depth + 1))}
        return None

    def index(tree, filename, parent=()):
        for name, value in tree.items():
            path = (*parent, name)
            aliases = {name, "/".join(path), f"{filename}/{name}", f"{filename}/{'/'.join(path)}"}
            target = tables if isinstance(value, dict) else pools
            for alias in {key.casefold() for key in aliases}:
                target.setdefault(alias, []).append(value)
            if isinstance(value, dict):
                index(value, filename, path)

    for filename, content in files:
        try:
            index(freeze(tomllib.loads(content.decode("utf-8"))) or {}, Path(filename).stem)
        except (UnicodeError, ValueError) as exc:
            LOGGER.warning("Tree Styles: skipping wildcard file %s (%s)", filename, exc)
    return pools, tables


class WildcardParser:
    def __init__(self, rng=None):
        self.rng = rng if rng is not None else random.Random()
        self._pools = None
        self.budget = 10000

    def _pool(self, name):
        if self._pools is None:
            self._pools = _index_pools(wildcard_snapshot())
        pools, tables = self._pools
        key = name.strip().casefold()
        # Keep existing array aliases authoritative; a table alias is used when
        # no array previously owned that name.
        matches = pools.get(key, ()) or tables.get(key, ())
        return matches[0] if len(matches) == 1 else None

    def _draw(self, pool, index, name):
        while isinstance(pool, dict):
            branches = tuple(pool.values())
            if index >= len(branches):
                raise ValueError(f"Wildcard index {index} is out of range for {name} "
                                 f"(valid: -1 or 0–{len(branches) - 1}).")
            pool = branches[index] if index >= 0 else self.rng.choice(branches)
            index = -1
        return self.rng.choice(pool)

    def _choice_end(self, text, start):
        depth, escaped = 0, False
        for i in range(start, len(text)):
            char = text[i]
            if escaped:
                escaped = False
                continue
            if char == "\\":
                escaped = True
            elif char == "{":
                depth += 1
            elif char == "}":
                depth -= 1
                if depth == 0:
                    return i
        return None

    def expand(self, text, depth=0, active=(), *, index=-1):
        self.budget -= 1
        if depth >= MAX_DEPTH or self.budget < 0:
            return text
        output, i = [], 0
        while i < len(text):
            if text[i] == "\\" and i + 1 < len(text):
                output.append(text[i:i + 2])
                i += 2
                continue
            if text[i] == "{":
                end = self._choice_end(text, i)
                if end is not None:
                    content = text[i + 1:end]
                    refs = [ref for ref in REFERENCE_OR_ESCAPE.finditer(content) if ref.group(1) is not None]
                    unresolved = [ref for ref in refs if self._pool(ref.group(1)) is None]
                    if unresolved:
                        # Leave all-unknown expressions byte-for-byte intact. For mixed
                        # groups, substitute local references but keep the surrounding
                        # choice/count syntax for the downstream parser.
                        if len(unresolved) == len(refs):
                            output.append(text[i:end + 1])
                        else:
                            output.append("{" + REFERENCE_OR_ESCAPE.sub(
                                lambda m: self.expand(m.group(0), depth + 1, active, index=index)
                                if m.group(1) is not None and self._pool(m.group(1)) is not None else m.group(0), content
                            ) + "}")
                    else:
                        match = COUNT.match(content)
                        options = split_prompt(content[match.end():] if match else content, "|")
                        if match:
                            low = int(match.group(1))
                            high = int(match.group(2) or low)
                            low, high = sorted((min(low, len(options)), min(high, len(options))))
                            indices = sorted(self.rng.sample(range(len(options)), self.rng.randint(low, high)))
                            output.append(", ".join(self.expand(options[i], depth + 1, active, index=index) for i in indices))
                        else:
                            output.append(self.expand(self.rng.choice(options), depth + 1, active, index=index))
                    i = end + 1
                    continue
                # Incomplete choice: don't damage syntax intended for another parser.
                output.append(text[i:])
                break
            match = REFERENCE.match(text, i)
            if match:
                pool = self._pool(match.group(1))
                if pool is not None and id(pool) not in active:
                    output.append(self.expand(self._draw(pool, index, match.group(1)), depth + 1, (*active, id(pool))))
                else:
                    output.append(match.group(0))
                i = match.end()
            else:
                output.append(text[i])
                i += 1
        return "".join(output)
