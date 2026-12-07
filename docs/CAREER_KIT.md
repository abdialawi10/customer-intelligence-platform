# Career kit

Material for describing this project on a resume, on LinkedIn and in interviews.

**Ground rules, so everything here holds up when someone asks a follow-up question:**

- Say it is an **independent project on public, simulated data**. Never say you worked with Starbucks or real customer data.
- Projected profit or savings figures are **scenario estimates**. Never present them as results you delivered.
- Only use a bullet or answer you can explain without notes. Before an interview, rerun the pipeline, open `pipeline/propensity.py`, `pipeline/promotions.py` and `backend/core/budget.py`, and make sure you can walk through each one. If part of the build is unfamiliar, study it until it isn't, or leave it out of what you claim.
- The numbers below come from the pipeline outputs. If you change the code and rebuild, check them again.

## Resume bullets (ATS-friendly)

Pick the version that matches the role. Each starts with a verb, names the tools, and gives a measurable outcome that is true of the project itself.

**Data science / analytics roles**

- Built a customer analytics platform in Python (pandas, scikit-learn, SHAP) on 306K simulated rewards-program events. Segmented 17,000 members with K-Means and 12-month CLV, and trained a leakage-safe inactivity model that identified at-risk customers at 1.8× the base rate on a held-out, later time window.
- Designed offer attribution that matched views and completions to each receipt, finding that 30% of completed offers ($49K of $165K in simulated rewards) went to customers who never viewed the offer. Turned the result into a break-even incrementality metric for every offer.
- Compared seven forecasting methods (ARIMA, Holt, harmonic regression, seasonal baselines) on 2 years of public retail data with a 13-week holdout. The selected seasonal model reached 17.5% MAPE versus 40.5% for ARIMA, with empirical prediction intervals.

**Full-stack / software roles**

- Built an eight-page analytics web app with React, TypeScript, Tailwind and Recharts on a FastAPI and SQLite backend, with filters, CSV export, dark mode, keyboard access, a mobile layout and an offline demo mode.
- Implemented a marketing budget optimizer with SciPy SLSQP and ±20% sensitivity analysis, mirrored in TypeScript for instant in-browser simulation, with a parity test that keeps the Python and TypeScript models identical.
- Wrote 66 automated tests (pytest, Vitest) covering financial formulas, optimizer correctness against brute force, SQL-injection safety and API exports. Containerized the app with Docker and added deploy configs for Render, Netlify and Vercel.

Suggested project line above the bullets:
`Customer Intelligence & Revenue Growth Platform | Independent project, public simulated data | Python, FastAPI, React, TypeScript`

## LinkedIn post

> I just finished an independent project: a customer intelligence platform built on the public, simulated Starbucks rewards dataset from Udacity. (Not affiliated with Starbucks; the data is simulated.)
>
> The question I wanted to answer: if you ran marketing for a rewards program, where should the next dollar go?
>
> A few things I learned:
>
> 1. Check what the data can support before modeling. The dataset covers 30 days, so I couldn't honestly predict churn. I predicted 7-day inactivity instead, tested on different customers in a later week.
> 2. The biggest finding came from data engineering. Once offer views and completions were matched to each receipt, 30% of completed offers turned out to come from customers who never viewed the offer. That reward money couldn't have changed behavior.
> 3. Simple baselines can win. On a separate retail dataset, a seasonal baseline beat ARIMA on a 13-week holdout (17.5% vs 40.5% MAPE).
> 4. Labeling every input as observed, derived or assumed made the budget optimizer more useful, because you can see which assumptions drive the answer.
>
> Built with Python (pandas, scikit-learn, SHAP, statsmodels, SciPy), FastAPI, SQLite, React and TypeScript.
>
> Code, methodology and limitations: [GitHub link]
>
> #DataScience #Analytics #MachineLearning #React #Python

## Interview questions and answers

Answers are short so you can expand them in your own words. Practice saying them aloud, then check them against the code.

### Project and framing

**1. Walk me through this project in two minutes.**
I built an analytics platform for a rewards program using a public, simulated dataset of 17,000 members over 30 days. It segments customers, predicts who will stop buying next week, measures which offers pay back, recommends a marketing budget split, and turns that into a 90-day plan. A separate page forecasts revenue on two years of public UK retail data. The stack is a Python pipeline, a FastAPI and SQLite backend, and a React and TypeScript front end.

**2. Why simulated data, and how does that limit your conclusions?**
It is the best public dataset with offers, views, completions and transactions linked per customer. The limit is that findings describe how the simulation behaves, not real customers. I say that on every page and in the report. The value is in the method: attribution, leakage-safe validation, and labeled assumptions would carry over to real data.

**3. What would you do differently with real company data?**
Run a randomized holdout so offer lift can be measured instead of bounded, use a longer history for survival-based churn modeling, and switch from propensity to uplift modeling for targeting.

### Data and attribution

**4. What was the hardest data problem?**
Attribution. Many customers received the same offer more than once, so I matched each view and completion to the earliest open receipt whose validity window contained it. Without that, you overcount views and can't tell whether an offer was seen before it was completed.

**5. How did you handle the `age = 118` values?**
They are a missing-value sentinel: all 2,175 of those profiles also lack gender and income. I set age to null, kept the rows for behavioral analysis, and excluded them from demographic breakdowns.

**6. You kept 397 duplicate rows. Why?**
I checked them. They were all offer-completed events where one purchase completed two open copies of the same offer, so they are legitimate. Dropping them would undercount rewards paid.

### Modeling

**7. Why predict 7-day inactivity instead of churn?**
Thirty days isn't long enough to observe churn. Seven-day inactivity is observable, can be validated on a later window, and supports the same decision: who should get a retention contact this week.

**8. How did you prevent data leakage?**
Features use only events before each cutoff. The test set uses different customers *and* a later week than training. Offers received during the label window are excluded. Five automated checks in the pipeline confirm this, such as no customer overlap and test labels later than all training labels.

**9. Why PR-AUC rather than accuracy?**
Only about 15% of customers are positive. Predicting "active" for everyone gets 85% accuracy and is useless. PR-AUC measures how well the model ranks the rare positives, which is what an outreach list needs.

**10. Your PR-AUC is 0.27. Isn't that weak?**
It is modest, and I report it that way. Against a 0.15 base rate, the flagged list is about 1.8× more efficient than random, and a simple recency rule scores 0.154. For a cheap intervention like an email, that is still useful. I'd want better features before using it for anything expensive.

**11. Random forest scored higher on test. Why did you pick gradient boosting?**
I fixed the selection rule in advance: best cross-validated PR-AUC on training data. Gradient boosting won on CV. Switching to the test winner would turn the test set into a validation set and inflate the reported result.

**12. How do you explain individual predictions?**
SHAP values from a tree explainer. Each scored customer gets their top three drivers, and the page shows a beeswarm plot plus permutation importance. I'm clear that SHAP explains the model, not what causes customers to lapse.

**13. How did you choose six segments when silhouette scores were low?**
Silhouette was flat around 0.2 for every k, which tells you the behavior is a continuum. So I picked k for usefulness: six is the smallest k that separates new members, who need a different action, while keeping every cluster above 5% of customers. I also checked stability with bootstrap refits (adjusted Rand 0.61–0.92).

### Business metrics

**14. What is break-even incrementality?**
The share of redeemers' spend that an offer must have caused for its reward cost to pay back: reward cost ÷ (margin × redeemers' spend in the offer window). It's useful without a control group because it turns "did this work?" into "how much would it need to work?", which a marketer can judge.

**15. Why can't you report ROMI or CAC?**
There's no marketing spend data and no control group, so any number would be invented. The app shows them as "not measurable" and only models them as clearly labeled scenarios in the budget tool.

**16. How does the budget optimizer work?**
Each lever has a saturating response curve, so returns diminish as spend rises. SciPy SLSQP maximizes net profit, revenue or customers saved under a budget constraint, starting from several points to avoid poor local optima. A unit test compares it with brute-force grid search.

**17. The optimizer says promotions get $0. Do you believe that?**
Only under the default assumptions. At 25% assumed incrementality promotions fall below their 35% break-even, so the optimizer moves money elsewhere. The sensitivity table shows which assumptions change that answer. The right next step is a holdout test to measure incrementality, which is a recommendation in the plan.

### Forecasting and engineering

**18. Why did a seasonal baseline beat ARIMA?**
The holdout includes the pre-holiday peak. ARIMA and Holt extrapolate recent levels and lag the ramp, while the seasonal baseline uses last year's same weeks, adjusted for growth. With two years of weekly data, there isn't enough history for complex models to learn the seasonal shape well.

**19. How do the Python and TypeScript budget models stay in sync?**
A script generates test cases with the Python model and saves them as a fixture. A Vitest test runs the TypeScript version on the same inputs and checks every output to six decimal places.

**20. How is the app deployed, and what happens if the API is down?**
One Docker image builds the front end, runs the pipeline and serves both on Render. The front end can also be deployed on Netlify or Vercel. If the API doesn't respond, for example while a free-tier server is waking up, the app loads precomputed snapshots, shows a banner, disables live filters, and runs the budget optimizer in the browser.
