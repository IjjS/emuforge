"""Heading and entry boundaries of a numbered state file."""
import re

HEADER = re.compile(r"^## ([1-9][0-9]*) · \d{4}-\d{2}-\d{2}T[^\n ]+ · [^\n]+$", re.M)


def entries(path):
    """Numbered entries as (number, text), in file order."""
    try:
        text = path.read_text()
    except FileNotFoundError:
        return []
    starts = list(HEADER.finditer(text))
    ends = [m.start() for m in starts[1:]] + [len(text)]
    return [(int(m[1]), text[m.start():end].rstrip()) for m, end in zip(starts, ends)]
