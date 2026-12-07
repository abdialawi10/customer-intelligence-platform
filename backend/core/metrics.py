"""Business and financial metric formulas.

This module is the single source of truth for every KPI formula used by the
pipeline, the API, and (mirrored in TypeScript) the frontend simulator. Each
function documents its formula in plain language so it can be explained in an
interview or a methodology review.

All functions return ``None`` when an input needed for the calculation is
missing or the denominator is zero, rather than inventing a value.
"""
from __future__ import annotations

from typing import Optional

Number = Optional[float]


def safe_div(numerator: Number, denominator: Number) -> Number:
    """numerator / denominator, or None if either is missing or denominator is 0."""
    if numerator is None or denominator is None or denominator == 0:
        return None
    return numerator / denominator


def average_order_value(revenue: float, orders: int) -> Number:
    """AOV = total revenue / number of orders (transactions)."""
    return safe_div(revenue, orders)


def repeat_purchase_rate(customers_with_2plus_orders: int, purchasing_customers: int) -> Number:
    """Share of purchasing customers who bought more than once in the period."""
    return safe_div(customers_with_2plus_orders, purchasing_customers)


def retention_rate(active_in_both_periods: int, active_in_first_period: int) -> Number:
    """Cohort retention = customers active in period 1 who were also active in
    period 2, divided by customers active in period 1. New customers acquired in
    period 2 are excluded by construction."""
    return safe_div(active_in_both_periods, active_in_first_period)


def revenue_growth(current: float, prior: float) -> Number:
    """Period-over-period growth = (current - prior) / prior."""
    if prior is None or current is None:
        return None
    return safe_div(current - prior, prior)


def contribution_margin(revenue: float, margin_rate: float, variable_marketing_cost: float = 0.0) -> float:
    """Contribution = revenue x contribution-margin rate - variable marketing cost.
    The margin rate is an assumption: neither dataset contains cost of goods."""
    return revenue * margin_rate - variable_marketing_cost


def customer_lifetime_value(monthly_revenue: float, margin_rate: float,
                            monthly_retention: float, monthly_discount_rate: float,
                            horizon_months: Optional[int] = 12) -> Number:
    """Retention-based customer lifetime value.

    Finite horizon (default, 12 months):

        CLV = sum over t = 0..H-1 of  m x r^t / (1 + d)^t

    Infinite horizon (horizon_months=None, Gupta & Lehmann 2003):

        CLV = m x r / (1 + d - r)

    m = monthly contribution (monthly revenue x margin), r = monthly retention
    probability, d = monthly discount rate. We default to a 12-month horizon
    because retention measured in a 30-day window is close to 100% in this
    data, which makes the infinite-horizon formula explode (r -> 1)."""
    if monthly_revenue is None or monthly_retention is None:
        return None
    if not 0 <= monthly_retention <= 1:
        return None
    m = monthly_revenue * margin_rate
    if horizon_months is None:
        if monthly_retention >= 1 + monthly_discount_rate:
            return None
        return m * monthly_retention / (1 + monthly_discount_rate - monthly_retention)
    q = monthly_retention / (1 + monthly_discount_rate)
    return m * sum(q ** t for t in range(int(horizon_months)))


def monthly_retention_from_half_month(half_month_retention: float) -> Number:
    """Convert an observed ~15-day retention rate to a monthly rate assuming a
    constant churn hazard: r_month = r_half ** 2."""
    if half_month_retention is None:
        return None
    return half_month_retention ** 2


def customer_acquisition_cost(acquisition_spend: float, new_customers: float) -> Number:
    """CAC = acquisition spend / new customers acquired."""
    return safe_div(acquisition_spend, new_customers)


def incremental_profit(incremental_revenue: float, margin_rate: float, marketing_spend: float) -> float:
    """Incremental profit = incremental revenue x margin - marketing spend."""
    return incremental_revenue * margin_rate - marketing_spend


def marketing_roi(incremental_revenue: float, margin_rate: float, marketing_spend: float) -> Number:
    """ROMI = (incremental gross profit - marketing spend) / marketing spend.
    Uses gross profit, not revenue, so a 100% ROI means each $1 returned $1 of
    profit on top of recovering its cost."""
    return safe_div(incremental_profit(incremental_revenue, margin_rate, marketing_spend), marketing_spend)


def break_even_revenue(marketing_spend: float, margin_rate: float) -> Number:
    """Incremental revenue needed for marketing spend to pay for itself:
    spend / margin."""
    return safe_div(marketing_spend, margin_rate)


def expected_orders(orders_per_month: float, monthly_retention: float, horizon_months: int) -> float:
    """Expected orders from one active customer over a horizon, if they stay
    active with probability r each month: orders_per_month x sum_{m=0}^{H-1} r^m."""
    return orders_per_month * sum(monthly_retention ** m for m in range(int(horizon_months)))
