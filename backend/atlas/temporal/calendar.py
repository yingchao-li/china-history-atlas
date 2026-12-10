"""Historical year arithmetic.

Convention used across the project (and in every data file):

* Years are *historical* signed integers: ``-221`` is 221 BCE, ``1`` is 1 CE.
* There is **no year 0**: 1 BCE (``-1``) is immediately followed by 1 CE (``1``).
* Validity intervals are half-open: ``valid_from <= year < valid_to``.
  ``None`` on either side means open-ended.

Astronomical numbering (1 BCE = 0, 2 BCE = -1) is used internally only for
arithmetic, never for storage.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterator

MIN_YEAR = -770   # 770 BCE, start of the Spring and Autumn period (Eastern Zhou)
MAX_YEAR = 2026
OPEN_START = -99999
OPEN_END = 99999


class InvalidYearError(ValueError):
    """Raised for year 0 or out-of-range years."""


def validate_year(year: int, *, lo: int = MIN_YEAR, hi: int = MAX_YEAR) -> int:
    if not isinstance(year, int) or isinstance(year, bool):
        raise InvalidYearError(f"year must be an integer, got {year!r}")
    if year == 0:
        raise InvalidYearError("year 0 does not exist in the historical calendar (1 BCE is followed by 1 CE)")
    if year < lo or year > hi:
        raise InvalidYearError(f"year {year} outside supported range {format_year(lo)}–{format_year(hi)}")
    return year


def to_astronomical(year: int) -> int:
    if year == 0:
        raise InvalidYearError("year 0 does not exist")
    return year + 1 if year < 0 else year


def from_astronomical(astro: int) -> int:
    return astro - 1 if astro <= 0 else astro


def add_years(year: int, delta: int) -> int:
    """Shift a historical year by ``delta`` calendar years, skipping the non-existent year 0."""
    return from_astronomical(to_astronomical(year) + delta)


def next_year(year: int) -> int:
    return add_years(year, 1)


def prev_year(year: int) -> int:
    return add_years(year, -1)


def years_between(a: int, b: int) -> int:
    """Number of calendar years from ``a`` to ``b`` (b - a in astronomical numbering)."""
    return to_astronomical(b) - to_astronomical(a)


def iter_years(start: int = MIN_YEAR, end: int = MAX_YEAR) -> Iterator[int]:
    """Inclusive iteration that skips year 0."""
    y = start
    while y <= end:
        yield y
        y = next_year(y)


def count_years(start: int = MIN_YEAR, end: int = MAX_YEAR) -> int:
    return years_between(start, end) + 1


def format_year(year: int, lang: str = "zh") -> str:
    if year is None:
        return "—"
    if year <= OPEN_START:
        return "始" if lang == "zh" else "open"
    if year >= OPEN_END:
        return "今" if lang == "zh" else "present"
    if lang == "zh":
        return f"前{-year}年" if year < 0 else f"{year}年"
    return f"{-year} BCE" if year < 0 else f"{year} CE"


def in_interval(year: int, valid_from: int | None, valid_to: int | None) -> bool:
    lo = OPEN_START if valid_from is None else valid_from
    hi = OPEN_END if valid_to is None else valid_to
    return lo <= year < hi


@dataclass(frozen=True)
class Interval:
    valid_from: int | None
    valid_to: int | None

    def __post_init__(self) -> None:
        if self.valid_from == 0 or self.valid_to == 0:
            raise InvalidYearError("interval bounds may not be year 0")
        lo = OPEN_START if self.valid_from is None else self.valid_from
        hi = OPEN_END if self.valid_to is None else self.valid_to
        if lo >= hi:
            raise ValueError(f"empty interval [{self.valid_from}, {self.valid_to})")

    def contains(self, year: int) -> bool:
        return in_interval(year, self.valid_from, self.valid_to)

    def overlaps(self, other: "Interval") -> bool:
        a0 = OPEN_START if self.valid_from is None else self.valid_from
        a1 = OPEN_END if self.valid_to is None else self.valid_to
        b0 = OPEN_START if other.valid_from is None else other.valid_from
        b1 = OPEN_END if other.valid_to is None else other.valid_to
        return a0 < b1 and b0 < a1

    def length(self) -> int | None:
        if self.valid_from is None or self.valid_to is None:
            return None
        return years_between(self.valid_from, self.valid_to)
