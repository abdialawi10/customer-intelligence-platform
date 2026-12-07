/* Response shapes for the API (only the fields the UI uses). */
export interface Kpis {
  revenue: number; transactions: number; members: number; purchasing_customers: number; aov: number | null
  revenue_per_day: number; repeat_purchase_rate: number | null; retention_rate: number | null; revenue_growth: number | null
  promo_offers_received: number; promo_conversion_rate: number | null; reward_cost: number; reward_cost_share: number | null
  clv_estimate: number | null; avg_risk_score: number | null; high_risk_share: number | null; at_risk_count: number
  cac: null; cac_note: string; romi: null; romi_note: string
}
export interface OverviewResp {
  kpis: Kpis; benchmark: Kpis | null
  daily: { day: number; revenue: number; transactions: number; customers: number; offers_received: number }[]
  segment_mix: { segment: string; customers: number; revenue: number }[]
  risk_tiers: { tier: string; customers: number }[]
  insights: string[]
  recommended_actions: { id: string; title: string; category: string; action: string; estimated_impact: string; impact_type: string }[]
  data_note: string
}
export interface Meta {
  built_at: string
  filters: { gender: string[]; age_band: string[]; income_band: string[]; segment: string[]; risk_tier: string[]; cohort_year: number[] }
  overview_stats: Record<string, number>
}
export interface Segment {
  segment: string; customers: number; customer_share: number; revenue: number; revenue_share: number; avg_spend: number
  median_spend: number; avg_frequency: number; median_recency_days: number; avg_ticket: number; influence_rate: number
  view_rate: number; unviewed_completion_share: number; reward_cost: number; half_month_retention: number | null
  monthly_retention_est: number | null; clv_estimate: number | null; mean_risk_score: number | null; high_risk_share: number
  median_tenure_days: number; median_age: number | null; median_income: number | null; female_share: number | null
  centroid_z: Record<string, number>; description: string; why_it_matters: string; strategy: string
}
export interface CustomerRow {
  customer_key: number; customer_id: string; display_id: string; gender: string; age: number | null; age_band: string | null
  income: number | null; income_band: string | null; member_since: string; tenure_days: number; segment: string
  frequency: number; monetary: number; avg_ticket: number; recency_days: number; offers_received: number; offers_viewed: number
  offers_completed: number; influenced_completions: number; unviewed_completions: number; influence_rate: number
  view_rate: number; reward_cost: number; clv_estimate: number | null; risk_score: number | null; risk_tier: string
}
export interface ModelMetrics {
  threshold: number; accuracy: number; precision: number; recall: number; f1: number; roc_auc: number; pr_auc: number; brier: number
  confusion_matrix: { tn: number; fp: number; fn: number; tp: number }
}
export interface ModelEntry {
  key: string; label: string; best_params: Record<string, unknown>; cv_pr_auc: number; cv_roc_auc: number; test: ModelMetrics
  roc_curve: { x: number; y: number }[]; pr_curve: { x: number; y: number }[]
  calibration: { predicted: number; observed: number }[]
  permutation_importance: { feature: string; importance: number; std: number }[]
}
export interface Recommendation {
  id: string; category: string; title: string; problem: string; supporting_data: string[]; action: string
  estimated_impact: string; impact_basis: string; impact_type: string; difficulty: string; priority: string; kpis: string[]; phase: number
}
