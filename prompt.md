# Lumina: Summer Business Plan Report

**Prepared by:** Abdul Saboor Hamedi
**Product:** Lumina Desktop & Lumina Tabula (`luminatabula.com`)
**Document Type:** Final Summer Business Plan

---

## 1. Executive Summary

Students, developers, and knowledge workers lose hours every week switching between a notes app, a web browser, an AI chat tab, and a spreadsheet tool. At the same time, most cloud-based productivity platforms lock personal notes behind proprietary servers and charge recurring fees just for basic access.

**Lumina** brings writing, research, visual thinking, and + assistance into one fast, local-first desktop workspace—paired with **Lumina Tabula** (`luminatabula.com`), its web companion for data analysis and publishing.

Lumina is built on a simple, trust-first business model:

- **100% Free Core Forever:** Every note-taking, browser, diagram, canvas, and export feature in Lumina Desktop is completely free with no paywalls.
- **Bring Your Own Key (BYOK):** Users who already have API keys (OpenAI, Claude, Gemini, OpenRouter, or local Ollama) can connect them freely at zero cost to Lumina.
- **Lumina Pro (Optional Managed AI):** Users who want instant built-in AI without setting up API keys can start with a free trial allowance and upgrade in one click—using Card, Apple Pay, or Google Pay via Polar.sh.

Because the desktop app, web companion, payment pipeline, and admin dashboard are already built and live, this business plan is backed by working software.

> **[Figure 1: Lumina Desktop Workspace Overview]**
> _Placeholder — I will upload a screenshot of Lumina Desktop (editor, built-in browser, and AI assistant) here._

---

## 2. Problem & Market Opportunity

Modern users face three common pain points: **subscription fatigue** from paying \$10–\$20/month per AI tool, **fragmented workflows** across disconnected apps, and a frustrating trade-off between **privacy** and **ease of use**. Local-first tools like Obsidian protect file ownership but require technical plugin setup for AI, while cloud apps like Notion are easy to start but lock user data in the cloud.

Demand for personal knowledge management and AI-assisted study and coding tools continues to grow rapidly. By offering a free local-first desktop app with zero-setup built-in AI, Lumina captures bottom-up organic adoption globally—using Polar.sh as Merchant of Record to handle international cards, Apple Pay, Google Pay, and global tax compliance automatically.

---

## 3. Product & Competitive Advantage

**Lumina Desktop** (built with Tauri, Rust, and React) stores notes as plain local Markdown files for instant offline speed. It includes a docked native browser for side-by-side research, Mermaid diagrams, web publishing (`share.luminatabula.com`), and an integrated AI assistant. **Lumina Tabula** extends the ecosystem to the web for CSV/Excel data analysis, shareable reports, and unified account administration.

| Criteria                   | **Lumina**        | **Notion AI**   | **Obsidian**        |
| :------------------------- | :---------------- | :-------------- | :------------------ |
| **Local-First Ownership**  | Yes (Markdown)    | No (cloud-only) | Yes (Markdown)      |
| **Core App Price**         | 100% Free         | Freemium        | Free (paid sync)    |
| **Zero-Setup Built-In AI** | Yes (Guest + Pro) | Paid add-on     | No (manual plugins) |
| **Unrestricted BYOK**      | Yes               | No              | Via plugins         |

Lumina stands out by combining **Obsidian-level speed and ownership** with **zero-friction managed AI**—while never penalizing users who prefer their own API keys.

> **[Figure 2: Competitive Positioning & Product Architecture]**
> _Placeholder — I will upload the positioning matrix and ecosystem diagram here._

---

## 4. Business Model & Go-To-Market

Users start immediately with no account required (**Guest trial**), can sign in with a passwordless 6-digit email code for expanded **Free** usage, or upgrade to **Lumina Pro** (\$9/month) via browser or phone QR scan with automatic desktop activation. Optional community donations (PayPal, Buy Me a Coffee, Saweria) provide additional support.

Growth is driven by low-cost, product-led channels:

1. **Shared Web Pages & Reports:** Every published Lumina Web Canvas and Lumina Tabula report links back to Lumina organically.
2. **Community Launches:** Demos on GitHub, Reddit (`r/PKMS`, `r/ObsidianMD`, `r/SideProject`), Hacker News, and Product Hunt.
3. **Frictionless Funnel:** Download → free local writing → try built-in Guest AI → email sign-in → one-click Pro upgrade.

> **[Figure 3: Lumina Subscription Menu & Conversion Funnel]**
> _Placeholder — I will upload a screenshot of the Lumina Subscription popover and conversion funnel here._

---

## 5. Financials, Roadmap & Risk Mitigation

At **\$9/month** per Pro subscriber, after Polar.sh fees (~\$0.76) and efficient DeepSeek inference costs (~\$1.50 average per active user), Lumina earns an estimated **~\$6.50 contribution margin (~72% gross margin)**. With lean serverless infrastructure (Vercel + Supabase) costing under **\$75/month** in Year 1, Lumina breaks even at just **12 paying subscribers**.

| Metric                       | **Year 1** | **Year 2** | **Year 3** |
| :--------------------------- | ---------: | ---------: | ---------: |
| **Active Free Users**        |      2,500 |     12,000 |     35,000 |
| **Paying Pro Subscribers**   |        100 |        500 |      1,600 |
| **Estimated Annual Revenue** |    \$6,200 |   \$34,000 |  \$118,000 |
| **Estimated Net Surplus**    |    \$3,600 |   \$22,100 |   \$80,000 |

> **[Figure 4: 3-Year Revenue & Subscriber Growth Chart]**
> _Placeholder — I will upload the 3-year financial projection chart here._

**12-Month Roadmap:** Stabilize public launch and reach first 100 Pro users (Q1–Q2), launch annual plans and embedded web checkout on `luminatabula.com/pro` (Q3), and introduce team/student lab plans (Q4).

**Key Risks & Mitigations:** Token abuse is controlled through IP-hashed guest limits and server-side metering; upstream AI outages are mitigated by proxy model switching and BYOK/Ollama fallback; billing sync is protected by Polar webhooks, instant checkout verification, and a unified Supabase admin dashboard.

---

## 6. Conclusion

Lumina proves productivity software can be **free, fast, and local-first** while still generating sustainable, high-margin recurring revenue through optional managed AI. With the product and payment infrastructure already live, the next phase focuses purely on community growth and user retention.
