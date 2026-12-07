"""Unit tests for the financial formulas, with hand-computed expected values."""
import math

import pytest

from backend.core import metrics as M


def test_safe_div_handles_missing_and_zero():
    assert M.safe_div(10, 4) == 2.5
    assert M.safe_div(10, 0) is None
    assert M.safe_div(None, 5) is None


def test_aov_and_repeat_rate():
    assert M.average_order_value(1000, 80) == 12.5
    assert M.average_order_value(1000, 0) is None
    assert M.repeat_purchase_rate(75, 100) == 0.75


def test_retention_and_growth():
    assert M.retention_rate(90, 100) == 0.9
    assert M.revenue_growth(120, 100) == pytest.approx(0.2)
    assert M.revenue_growth(80, 100) == pytest.approx(-0.2)
    assert M.revenue_growth(100, 0) is None


def test_clv_finite_horizon_matches_manual_sum():
    # m = 100 * 0.3 = 30; r = 0.9; d = 0.01; 3 months: 30 * (1 + q + q^2), q = 0.9/1.01
    q = 0.9 / 1.01
    assert M.customer_lifetime_value(100, 0.3, 0.9, 0.01, 3) == pytest.approx(30 * (1 + q + q * q))


def test_clv_infinite_horizon_formula():
    # 30 * 0.9 / (1 + 0.01 - 0.9) = 245.45...
    assert M.customer_lifetime_value(100, 0.3, 0.9, 0.01, None) == pytest.approx(27 / 0.11)


def test_clv_rejects_invalid_retention():
    assert M.customer_lifetime_value(100, 0.3, 1.5, 0.01) is None
    assert M.customer_lifetime_value(100, 0.3, 1.0, 0.0, None) is None  # infinite value


def test_clv_zero_retention_is_one_month_of_margin():
    assert M.customer_lifetime_value(100, 0.3, 0.0, 0.01, 12) == pytest.approx(30)


def test_monthly_from_half_month():
    assert M.monthly_retention_from_half_month(0.9) == pytest.approx(0.81)


def test_roi_profit_breakeven():
    # $10,000 incremental revenue at 30% margin = $3,000 gross profit on $2,000 spend.
    assert M.incremental_profit(10_000, 0.3, 2_000) == pytest.approx(1_000)
    assert M.marketing_roi(10_000, 0.3, 2_000) == pytest.approx(0.5)
    assert M.break_even_revenue(2_000, 0.3) == pytest.approx(6_666.67, rel=1e-4)
    assert M.marketing_roi(10_000, 0.3, 0) is None


def test_cac_and_contribution():
    assert M.customer_acquisition_cost(5_000, 100) == 50
    assert M.customer_acquisition_cost(5_000, 0) is None
    assert M.contribution_margin(1_000, 0.3, 50) == pytest.approx(250)


def test_expected_orders():
    assert M.expected_orders(4, 1.0, 3) == 12
    assert M.expected_orders(4, 0.5, 3) == pytest.approx(4 * 1.75)
    assert math.isclose(M.expected_orders(4, 0.9, 1), 4)
