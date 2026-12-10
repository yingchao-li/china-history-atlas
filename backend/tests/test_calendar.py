import pytest

from atlas.temporal.calendar import (Interval, InvalidYearError, add_years, count_years, format_year, from_astronomical,
                                     in_interval, iter_years, next_year, prev_year, to_astronomical, validate_year,
                                     years_between)


def test_no_year_zero_in_sequence():
    years = list(iter_years(-3, 3))
    assert years == [-3, -2, -1, 1, 2, 3]
    assert 0 not in list(iter_years())


def test_total_year_count_is_2796():
    assert count_years(-770, 2026) == 2796
    assert sum(1 for _ in iter_years()) == 2796


@pytest.mark.parametrize("y,d,exp", [(-1, 1, 1), (1, -1, -1), (-221, 221, 1), (-770, 770, 1), (2026, -2026, -1), (5, 3, 8)])
def test_add_years_skips_zero(y, d, exp):
    assert add_years(y, d) == exp


def test_next_prev():
    assert next_year(-1) == 1
    assert prev_year(1) == -1
    assert next_year(1999) == 2000


def test_astronomical_roundtrip():
    for y in [-770, -2, -1, 1, 2, 2026]:
        assert from_astronomical(to_astronomical(y)) == y
    assert to_astronomical(-1) == 0
    with pytest.raises(InvalidYearError):
        to_astronomical(0)


def test_years_between():
    assert years_between(-1, 1) == 1
    assert years_between(-221, -206) == 15
    assert years_between(-202, 8) == 209


def test_validate_year():
    assert validate_year(-221) == -221
    for bad in (0, -771, 2027):
        with pytest.raises(InvalidYearError):
            validate_year(bad)
    with pytest.raises(InvalidYearError):
        validate_year(True)  # bool is not a year


def test_format_year():
    assert format_year(-221) == "前221年"
    assert format_year(618) == "618年"
    assert format_year(-221, "en") == "221 BCE"
    assert format_year(1855, "en") == "1855 CE"
    assert format_year(None) == "—"


def test_interval_semantics():
    iv = Interval(-1, 2)
    assert iv.contains(-1) and iv.contains(1) and not iv.contains(2)
    assert Interval(None, 5).contains(-10000)
    assert iv.overlaps(Interval(1, 10)) and not iv.overlaps(Interval(2, 10))
    assert iv.length() == 2
    assert Interval(None, 5).length() is None
    with pytest.raises(InvalidYearError):
        Interval(0, 5)
    with pytest.raises(ValueError):
        Interval(5, 5)
    assert in_interval(1855, 1855, None) and not in_interval(1854, 1855, None)
